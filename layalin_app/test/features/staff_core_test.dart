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
import 'package:layalin_app/features/staff/data/staff_repository.dart';
import 'package:layalin_app/features/staff/presentation/notifications_email_panel.dart';
import 'package:layalin_app/features/staff/presentation/party_offers_panel.dart';
import 'package:layalin_app/features/staff/presentation/qr_scanner_panel.dart';
import 'package:layalin_app/features/staff/presentation/staff_shell.dart';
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

  testWidgets(
    'StaffShell hides disabled staff.* panels and skips loading their endpoints',
    (tester) async {
      final calledPaths = <String>[];
      final staffVis = <String, bool>{
        for (final k in PortalVisibility.staffKeys) k: false,
        'qr': true,
        'offers': true,
      };

      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        calledPaths.add(options.path);
        switch (options.path) {
          case '/api/auth/me':
            return _jsonResponse(200, {
              'user': {
                'id': 2,
                'username': 'staff1',
                'email': 'staff@layalin.com',
                'full_name': 'Sara Ali Hassan Omar',
                'phone': '01001234567',
                'role': 'staff',
              },
            });
          case '/api/portal-visibility':
            return _jsonResponse(200, {
              'visibility': {
                'staff': staffVis,
                'client': PortalVisibility.defaultClient,
              },
            });
          case '/api/party-offers':
            return _jsonResponse(200, {'offers': []});
          default:
            return _jsonResponse(404, {'error': 'Not found'});
        }
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      await tester.pumpWidget(
        wrapApp(container, const StaffShell(initialPanel: 'bookings')),
      );
      await tester.pumpAndSettle();

      // Bookings was disabled -> never loaded /api/staff/bookings, fell back to qr.
      expect(calledPaths, isNot(contains('/api/staff/bookings')));
      expect(calledPaths, isNot(contains('/api/emails/recipients')));
      expect(find.byType(QrScannerPanel), findsOneWidget);

      // Navigation only displays enabled sections (qr & offers).
      expect(find.text('QR Check-in'), findsWidgets);
      expect(find.text('Party Offers'), findsWidgets);
      expect(find.text('Bookings'), findsNothing);
      expect(find.text('CRM'), findsNothing);
    },
  );

  testWidgets(
    'QrScannerPanel submits POST /api/passes/verify and renders accepted/rejected verdict',
    (tester) async {
      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        if (options.path == '/api/passes/verify' && options.method == 'POST') {
          final token = (options.data as Map)['qrToken']?.toString() ?? '';
          if (token == 'LAYALI-10-VALID') {
            return _jsonResponse(200, {
              'verdict': 'accepted',
              'statusLabel': 'ACCEPTED',
              'guestName': 'Mona Tarek',
              'partyTitle': 'Royal Gala',
              'venueName': 'Royal Hall',
              'bookingCode': 'REQ-100',
              'requestedDate': '2026-12-30',
              'qrToken': token,
              'scanCount': 1,
            });
          }
          return _jsonResponse(200, {
            'verdict': 'rejected',
            'statusLabel': 'REJECTED',
            'reason': 'التذكرة غير مفعلة أو الحجز غير معتمد.',
          });
        }
        return _jsonResponse(404, {'error': 'Not found'});
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: QrScannerPanel())),
      );
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byKey(const ValueKey('qr_manual_input')),
        'LAYALI-10-VALID',
      );
      await tester.tap(find.byKey(const ValueKey('qr_verify_button')));
      await tester.pumpAndSettle();

      expect(find.text('ACCEPTED'), findsOneWidget);
      expect(find.textContaining('Mona Tarek'), findsOneWidget);

      await tester.enterText(
        find.byKey(const ValueKey('qr_manual_input')),
        'BAD-TOKEN',
      );
      await tester.tap(find.byKey(const ValueKey('qr_verify_button')));
      await tester.pumpAndSettle();

      expect(find.text('REJECTED'), findsOneWidget);
      expect(
        find.text('التذكرة غير مفعلة أو الحجز غير معتمد.'),
        findsOneWidget,
      );
    },
  );

  test('StaffRepository supports booking decision and pass issue', () async {
    final calls = <String>[];
    final adapter = _FakeHttpClientAdapter((options, _, _) async {
      calls.add('${options.method} ${options.path}');
      switch (options.path) {
        case '/api/staff/bookings/5/decision':
          return _jsonResponse(200, {
            'booking': {'id': 5, 'status': 'approved'},
          });
        case '/api/staff/bookings/5/passes':
          return _jsonResponse(201, {
            'passes': [
              {
                'id': 70,
                'booking_id': 5,
                'guest_name': 'Guest A',
                'qr_token': 'QR-70',
              },
            ],
          });
        default:
          return _jsonResponse(404, {'error': 'Not found'});
      }
    });

    final container = await createContainer(adapter);
    addTearDown(container.dispose);

    final repo = container.read(staffRepositoryProvider);
    await repo.decideBooking(bookingId: 5, decision: 'approved', note: 'OK');
    final passes = await repo.issuePasses(
      bookingId: 5,
      guestNames: ['Guest A'],
    );
    expect(passes.single.qrToken, equals('QR-70'));
    expect(calls, contains('POST /api/staff/bookings/5/decision'));
    expect(calls, contains('POST /api/staff/bookings/5/passes'));
  });

  testWidgets(
    'Reusable panels support manager delete gating and email send',
    (tester) async {
      final calls = <String>[];
      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        calls.add('${options.method} ${options.path}');
        switch (options.path) {
          case '/api/party-offers':
            if (options.method == 'GET') {
              return _jsonResponse(200, {
                'offers': [
                  {
                    'id': 33,
                    'venueName': 'Happy Dolphin',
                    'eventDate': '2026-12-30',
                    'eventTime': '20:00',
                    'audience': 'mixed',
                    'audienceAr': 'للأولاد والبنات',
                    'audienceEn': 'Boys and girls',
                    'ticketPrice': 250,
                    'ticketLimit': 50,
                    'sold': 10,
                    'remaining': 40,
                    'imageUrl': '',
                    'isActive': true,
                  },
                ],
              });
            }
            return _jsonResponse(201, {'offer': {'id': 34}});
          case '/api/party-offers/33':
            return _jsonResponse(200, {'deleted': true, 'id': 33});
          case '/api/notifications':
            return _jsonResponse(200, {
              'notifications': [],
              'unreadCount': 0,
              'pagination': {'nextCursor': null, 'hasMore': false},
            });
          case '/api/emails/recipients':
            return _jsonResponse(200, {
              'recipients': [
                {
                  'id': 1,
                  'full_name': 'Client User',
                  'email': 'client@layalin.com',
                  'role': 'customer',
                },
              ],
              'history': [],
              'smtpConfigured': true,
            });
          case '/api/emails/send':
            return _jsonResponse(201, {'email': {'id': 1}});
          default:
            return _jsonResponse(404, {'error': 'Not found'});
        }
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      // Staff PartyOffersPanel hides delete button; Manager PartyOffersPanel shows it.
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: PartyOffersPanel(isManager: false))),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('delete_offer_33')), findsNothing);

      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: PartyOffersPanel(isManager: true))),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('delete_offer_33')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('delete_offer_33')));
      await tester.pumpAndSettle();
      expect(calls, contains('DELETE /api/party-offers/33'));

      // NotificationsEmailPanel sends email
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: NotificationsEmailPanel())),
      );
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const ValueKey('email_recipient_input')),
        'client@layalin.com',
      );
      await tester.enterText(
        find.byKey(const ValueKey('email_subject_input')),
        'Reminder',
      );
      await tester.enterText(
        find.byKey(const ValueKey('email_body_input')),
        'Party starts at 8 PM',
      );
      await tester.ensureVisible(find.byKey(const ValueKey('email_send_button')));
      await tester.tap(find.byKey(const ValueKey('email_send_button')));
      await tester.pumpAndSettle();
      expect(calls, contains('POST /api/emails/send'));
    },
  );
}
