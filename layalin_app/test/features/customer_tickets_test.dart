import 'dart:convert';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:layalin_app/core/auth/models.dart';
import 'package:layalin_app/core/l10n/app_strings.dart';
import 'package:layalin_app/core/network/api_client.dart';
import 'package:layalin_app/core/network/providers.dart';
import 'package:layalin_app/core/theme/layalin_theme.dart';
import 'package:layalin_app/features/customer/data/customer_repository.dart';
import 'package:layalin_app/features/customer/models/customer_models.dart';
import 'package:layalin_app/features/customer/presentation/customer_shell.dart';
import 'package:layalin_app/features/customer/presentation/my_bookings_tab.dart';
import 'package:layalin_app/features/customer/presentation/reviews_sheet.dart';
import 'package:layalin_app/features/customer/presentation/tickets_tab.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:shared_preferences/shared_preferences.dart';

typedef _AdapterHandler = Future<ResponseBody> Function(
  RequestOptions options,
  Stream<Uint8List>? requestStream,
  Future<void>? cancelFuture,
);

class _FakeHttpClientAdapter implements HttpClientAdapter {
  _FakeHttpClientAdapter(this.handler);

  final _AdapterHandler handler;
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    requests.add(options);
    return handler(options, requestStream, cancelFuture);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody _jsonResponse(int statusCode, Object body) {
  return ResponseBody.fromString(
    jsonEncode(body),
    statusCode,
    headers: const {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    },
  );
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  Future<ProviderContainer> createContainer(
    _FakeHttpClientAdapter adapter,
  ) async {
    final prefs = await SharedPreferences.getInstance();
    return ProviderContainer(
      overrides: [
        sharedPreferencesProvider.overrideWithValue(prefs),
        cookieJarProvider.overrideWithValue(CookieJar()),
        apiClientProvider.overrideWith((ref) {
          return ApiClient(
            serverConfig: ref.watch(serverConfigProvider),
            cookieJar: ref.watch(cookieJarProvider),
            httpClientAdapter: adapter,
          );
        }),
      ],
    );
  }

  Widget wrapApp(ProviderContainer container, Widget child) {
    return UncontrolledProviderScope(
      container: container,
      child: Consumer(
        builder: (context, ref, _) {
          return MaterialApp(
            theme: buildLayalinTheme(Brightness.light, fontFamily: 'Cairo'),
            darkTheme: buildLayalinTheme(Brightness.dark, fontFamily: 'Cairo'),
            themeMode: ref.watch(themeModeProvider),
            locale: const Locale('en'),
            supportedLocales: AppStrings.supportedLocales,
            localizationsDelegates: AppStrings.localizationsDelegates,
            home: child,
          );
        },
      ),
    );
  }

  test(
    'Ticket order validation enforces InstaPay screenshot when method is instapay and allows Paymob redirectUrl handling',
    () async {
      final postedPayloads = <Map<String, dynamic>>[];
      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        if (options.path == '/api/tickets' && options.method == 'POST') {
          final body = Map<String, dynamic>.from(options.data as Map);
          postedPayloads.add(body);
          return _jsonResponse(201, {
            'booking': {
              'id': 88,
              'booking_code': 'TKT-9988AA',
              'party_title': 'Nile Summer Night',
              'requested_date': '2026-12-31',
              'ticket_count': body['tickets'],
              'total_price': 600,
              'payment_method': body['method'],
              'payment_status': 'pending',
              'status': 'pending_manager',
            },
            'payment': {
              'mode': body['method'] == 'paymob' ? 'live' : 'manual',
              'status': 'pending',
              'providerRef': 'ORD-4455',
              'redirectUrl': body['method'] == 'paymob'
                  ? 'https://accept.paymob.com/api/acceptance/iframes/123?payment_token=tok'
                  : null,
              'instructions': 'Transfer to InstaPay',
            },
            'settings': {
              'instapayNumber': '01001112233',
              'fawryCode': '12345',
            },
          });
        }
        return _jsonResponse(404, {'error': 'Not found'});
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      final repo = container.read(customerRepositoryProvider);

      // Missing screenshot when method is instapay throws FormatException before HTTP call.
      await expectLater(
        () => repo.purchaseTickets(
          const TicketPurchasePayload(
            eventId: 5,
            tickets: 2,
            method: 'instapay',
            transferImage: '',
          ),
        ),
        throwsFormatException,
      );
      expect(postedPayloads, isEmpty);

      // Paymob ticket checkout sends payload cleanly and returns redirectUrl.
      final paymobResult = await repo.purchaseTickets(
        const TicketPurchasePayload(
          eventId: 5,
          tickets: 2,
          method: 'paymob',
        ),
      );
      expect(paymobResult.booking.bookingCode, equals('TKT-9988AA'));
      expect(
        paymobResult.payment.redirectUrl,
        startsWith('https://accept.paymob.com/'),
      );
      expect(postedPayloads.single['method'], equals('paymob'));
      expect(postedPayloads.single['tickets'], equals(2));
    },
  );

  test(
    'Referral validation & redeemPoints apply only to ticket checkout payload',
    () async {
      Map<String, dynamic>? capturedTicketPost;
      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        if (options.path == '/api/loyalty/me') {
          return _jsonResponse(200, {
            'referralCode': 'LAYALI-ABC123',
            'loyaltyPoints': 120,
            'pointValueEgp': 1,
            'referrerBonusPoints': 50,
            'referredBonusPoints': 25,
            'transactions': [
              {
                'id': 1,
                'points': 50,
                'reason': 'Referral bonus',
                'booking_id': 70,
                'created_at': '2026-12-01T12:00:00Z',
              },
            ],
          });
        }
        if (options.path == '/api/loyalty/validate-referral') {
          return _jsonResponse(200, {
            'valid': true,
            'referrerId': 9,
            'referrerName': 'Sara Ali',
            'code': 'LAYALI-FRIEND',
            'discountAmount': 50,
          });
        }
        if (options.path == '/api/tickets' && options.method == 'POST') {
          capturedTicketPost = Map<String, dynamic>.from(options.data as Map);
          return _jsonResponse(201, {
            'booking': {
              'id': 91,
              'booking_code': 'TKT-LOYAL1',
              'party_title': 'Gala',
              'requested_date': '2026-12-30',
              'ticket_count': 2,
              'total_price': 550,
              'payment_method': 'fawry',
              'payment_status': 'pending',
              'status': 'pending_manager',
              'referral_code_used': 'LAYALI-FRIEND',
              'loyalty_points_used': 100,
              'loyalty_discount_amount': 150,
            },
            'payment': {
              'mode': 'manual',
              'status': 'pending',
              'providerRef': 'FR-1234',
              'redirectUrl': null,
              'instructions': 'Pay via Fawry',
            },
            'settings': {'instapayNumber': '01001112233', 'fawryCode': '999'},
          });
        }
        return _jsonResponse(404, {'error': 'Not found'});
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      final repo = container.read(customerRepositoryProvider);

      final loyalty = await repo.getLoyaltyProfile();
      expect(loyalty.referralCode, equals('LAYALI-ABC123'));
      expect(loyalty.loyaltyPoints, equals(120));

      final referral = await repo.validateReferral(
        code: 'LAYALI-FRIEND',
        orderAmount: 700,
      );
      expect(referral.valid, isTrue);
      expect(referral.discountAmount, equals(50));

      await repo.purchaseTickets(
        const TicketPurchasePayload(
          eventId: 4,
          tickets: 2,
          method: 'fawry',
          promoCode: 'SAVE10',
          referralCode: 'LAYALI-FRIEND',
          redeemPoints: 100,
        ),
      );
      expect(capturedTicketPost, isNotNull);
      expect(capturedTicketPost!['referralCode'], equals('LAYALI-FRIEND'));
      expect(capturedTicketPost!['redeemPoints'], equals(100));
      expect(capturedTicketPost!['promoCode'], equals('SAVE10'));
    },
  );

  testWidgets(
    'TicketsTab, MyBookingsTab (passes QR + cancel + notifications), and ReviewsSheet integrate cleanly',
    (tester) async {
      var cancelled = false;
      var reviewSubmitted = false;
      var joinedWaitlist = false;

      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        switch (options.path) {
          case '/api/auth/me':
            return _jsonResponse(200, {
              'user': {
                'id': 15,
                'username': 'customer1',
                'email': 'customer@layalin.com',
                'full_name': 'Omar Hassan Ali Ibrahim',
                'phone': '01001234567',
                'role': 'customer',
              },
            });
          case '/api/portal-visibility':
            return _jsonResponse(200, {
              'visibility': {
                'staff': PortalVisibility.defaultStaff,
                'client': PortalVisibility.defaultClient,
              },
            });
          case '/api/tickets/upcoming':
            return _jsonResponse(200, {
              'events': [
                {
                  'id': 7,
                  'title': 'Sold Out Concert',
                  'category': 'vip',
                  'venueName': 'Royal Hall',
                  'eventDate': '2026-12-30',
                  'timeSlot': '21:00',
                  'capacity': 100,
                  'ticketPrice': 400,
                  'ticketLimit': 100,
                  'sold': 100,
                  'remaining': 0,
                },
              ],
              'settings': {'instapayNumber': '01001112233', 'fawryCode': '555'},
              'payableMethods': {'instapay': true, 'fawry': true, 'paymob': true},
            });
          case '/api/party-offers':
            return _jsonResponse(200, {'offers': []});
          case '/api/tickets/mine':
            return _jsonResponse(200, {
              'tickets': [
                {
                  'id': 201,
                  'booking_code': 'TKT-PASS1',
                  'party_title': 'VIP Gala',
                  'ticket_count': 1,
                  'total_price': 400,
                  'payment_method': 'fawry',
                  'payment_status': 'paid',
                  'status': 'approved',
                  'requested_date': '2026-12-28',
                  'venue_name': 'Royal Hall',
                  'passes': [
                    {
                      'id': 301,
                      'booking_id': 201,
                      'guest_name': 'Omar Hassan',
                      'qr_token': 'QR-TOKEN-XYZ-301',
                      'scan_count': 0,
                      'pdfUrl': '/api/passes/301/pdf',
                    },
                  ],
                },
              ],
            });
          case '/api/tickets/waitlist/mine':
            return _jsonResponse(200, {'waitlist': []});
          case '/api/tickets/waitlist':
            joinedWaitlist = true;
            return _jsonResponse(201, {
              'entry': {
                'id': 1,
                'event_id': 7,
                'tickets_wanted': 1,
                'status': 'waiting',
              },
              'alreadyWaiting': false,
            });
          case '/api/loyalty/me':
            return _jsonResponse(200, {
              'referralCode': 'LAYALI-ME99',
              'loyaltyPoints': 75,
              'pointValueEgp': 1,
              'transactions': [],
            });
          case '/api/bookings/mine':
            return _jsonResponse(200, {
              'bookings': [
                {
                  'id': 401,
                  'booking_code': 'REQ-401',
                  'party_title': 'Engagement Party',
                  'requested_date': '2026-12-29',
                  'guest_count': 80,
                  'total_price': 12000,
                  'status': cancelled ? 'cancelled' : 'approved',
                  'venue_name': 'Royal Hall',
                  'time_slot': '07:00 PM',
                  'passes': [
                    {
                      'id': 501,
                      'booking_id': 401,
                      'guest_name': 'Guest 1',
                      'qr_token': 'PASS-QR-501',
                      'scan_count': 0,
                      'pdfUrl': '/api/passes/501/pdf',
                    },
                  ],
                },
              ],
              'pagination': {'nextCursor': null, 'hasMore': false},
            });
          case '/api/bookings/401/cancel':
            cancelled = true;
            return _jsonResponse(200, {'bookingId': 401, 'status': 'cancelled'});
          case '/api/notifications':
            return _jsonResponse(200, {
              'notifications': [
                {
                  'id': 11,
                  'title': 'Booking Confirmed',
                  'message': 'Your booking REQ-401 is approved.',
                  'is_read': false,
                  'created_at': '2026-12-14T10:00:00Z',
                },
              ],
              'unreadCount': 1,
              'pagination': {'nextCursor': null, 'hasMore': false},
            });
          case '/api/reviews':
            if (options.method == 'POST') {
              reviewSubmitted = true;
              return _jsonResponse(201, {
                'review': {
                  'id': 12,
                  'customer_name': 'Omar',
                  'rating': 5,
                  'comment': 'Amazing venue and service!',
                  'party_type': 'Wedding',
                },
                'message': 'Thanks for your review!',
              });
            }
            return _jsonResponse(200, {
              'reviews': [
                {
                  'id': 1,
                  'customer_name': 'Mona',
                  'rating': 5,
                  'comment': 'Great night!',
                  'party_type': 'Graduation',
                  'created_at': '2026-12-10T10:00:00Z',
                },
              ],
              'averageRating': 5.0,
              'count': 1,
              'pagination': {'nextCursor': null, 'hasMore': false},
            });
          default:
            return _jsonResponse(404, {'error': 'Not found'});
        }
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      // 1. TicketsTab renders Loyalty Card + Sold-out waitlist action
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: TicketsTab())),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('LAYALI-ME99'), findsOneWidget);
      expect(find.text('Sold Out Concert'), findsOneWidget);
      expect(find.byType(QrImageView), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('waitlist_join_event_7')));
      await tester.pumpAndSettle();
      expect(joinedWaitlist, isTrue);

      // 2. MyBookingsTab renders booking + QR pass + notifications + cancel
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: MyBookingsTab())),
      );
      await tester.pumpAndSettle();

      expect(find.text('Engagement Party'), findsOneWidget);
      expect(find.text('Booking Confirmed'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('cancel_booking_401')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('confirm_cancel_booking_button')));
      await tester.pumpAndSettle();
      expect(cancelled, isTrue);

      // 3. ReviewsSheet loads reviews and submits a new review
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: ReviewsSheet())),
      );
      await tester.pumpAndSettle();

      expect(find.text('Great night!'), findsOneWidget);
      await tester.enterText(
        find.byKey(const ValueKey('review_comment_input')),
        'Amazing venue and service!',
      );
      await tester.tap(find.byKey(const ValueKey('review_submit_button')));
      await tester.pumpAndSettle();
      expect(reviewSubmitted, isTrue);

      // 4. CustomerShell exposes Tickets, My Bookings, and Reviews tabs
      await tester.pumpWidget(
        wrapApp(container, const CustomerShell(initialPanel: 'tickets')),
      );
      await tester.pumpAndSettle();
      expect(find.byType(TicketsTab), findsOneWidget);
    },
  );
}
