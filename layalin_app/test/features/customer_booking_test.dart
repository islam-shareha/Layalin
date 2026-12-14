import 'dart:convert';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:layalin_app/core/auth/models.dart';
import 'package:layalin_app/core/auth/visibility_provider.dart';
import 'package:layalin_app/core/l10n/app_strings.dart';
import 'package:layalin_app/core/network/api_client.dart';
import 'package:layalin_app/core/network/providers.dart';
import 'package:layalin_app/core/theme/layalin_theme.dart';
import 'package:layalin_app/features/customer/data/customer_repository.dart';
import 'package:layalin_app/features/customer/models/customer_models.dart';
import 'package:layalin_app/features/customer/presentation/customer_shell.dart';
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

Future<T> _pumpFuture<T>(WidgetTester tester, Future<T> future) async {
  T? result;
  Object? error;
  StackTrace? stackTrace;
  var done = false;

  future.then(
    (value) {
      result = value;
      done = true;
    },
    onError: (Object err, StackTrace st) {
      error = err;
      stackTrace = st;
      done = true;
    },
  );

  while (!done) {
    await tester.pump(const Duration(milliseconds: 20));
  }
  await tester.pumpAndSettle();

  if (error != null) {
    Error.throwWithStackTrace(error!, stackTrace!);
  }
  return result as T;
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

  Map<String, dynamic> buildCustomerUserJson() => {
    'id': 15,
    'username': 'customer1',
    'email': 'customer@layalin.com',
    'full_name': 'Omar Hassan Ali Ibrahim',
    'phone': '01001234567',
    'role': 'customer',
    'gender': 'male',
  };

  Map<String, dynamic> baseMockData() => {
    'events': [
      {
        'id': 1,
        'title': 'Royal Wedding Night',
        'category': 'زفاف',
        'venue_name': 'Royal Hall',
        'capacity': 250,
        'chairs_count': 200,
        'photography_price': 2000,
        'event_date': '2026-12-25',
        'time_slot': '07:00 PM - 11:00 PM',
        'price': 15000,
        'description': 'Full wedding hall package',
        'image_url': '',
        'audience': 'mixed',
      },
    ],
    'gallery': [
      {
        'id': 10,
        'imageUrl': '/photos/hall1.jpg',
        'captionAr': 'قاعة ليالي الرئيسية',
        'sortOrder': 1,
      },
    ],
    'offers': [
      {
        'id': 20,
        'venueName': 'Alegria Lounge',
        'eventDate': '2026-12-30',
        'eventTime': '21:00',
        'audience': 'mixed',
        'audienceAr': 'للأولاد والبنات',
        'audienceEn': 'Boys and girls',
        'ticketPrice': 350,
        'ticketLimit': 100,
        'sold': 25,
        'remaining': 75,
        'imageUrl': '',
        'isActive': true,
      },
    ],
    'venues': [
      {
        'id': 3,
        'name': 'Royal Hall',
        'capacity': 300,
        'price_half': 5000,
        'price_full': 9000,
        'pkg450_half': 4000,
        'pkg450_full': 7500,
        'pkg650_half': 4500,
        'pkg650_full': 8200,
        'is_active': true,
      },
    ],
    'settings': {
      'photography': 2000,
      'soundSystem': 2500,
      'chairs': [
        {'style': 'كراسي شيفاري ذهبي', 'price': 60},
        {'style': 'كراسي أبيض مبطن', 'price': 50},
      ],
    },
    'equipment': [
      {
        'id': 'led-screen',
        'slug': 'led-screen',
        'name': 'LED Screen',
        'price': 1500,
      },
    ],
    'slots': ['06:00 PM - 10:00 PM', '08:00 PM - 12:00 AM'],
    'policy': {
      'deadlineHours': 48,
      'refundPercent': 100,
      'lateRefundPercent': 50,
    },
  };

  test('Booking payload matches POST /api/bookings contract for package and custom venue bookings', () async {
    final postedBodies = <Map<String, dynamic>>[];
    final mock = baseMockData();
    final adapter = _FakeHttpClientAdapter((options, _, _) async {
      if (options.path == '/api/bookings' && options.method == 'POST') {
        final body = Map<String, dynamic>.from(options.data as Map);
        postedBodies.add(body);
        return _jsonResponse(201, {
          'booking': {
            'id': 99,
            'booking_code': 'REQ-123ABC',
            'party_title': body['partyTitle'],
            'requested_date': body['requestedDate'],
            'guest_count': body['guestCount'],
            'total_price': 17000,
            'promo_code': body['promoCode'] ?? '',
            'discount_amount': 0,
            'payment_mode': body['paymentMode'] ?? 'full',
            'deposit_percent': body['paymentMode'] == 'deposit' ? 30 : 0,
            'status': 'pending_manager',
          },
        });
      }
      if (options.path == '/api/promos/validate') {
        return _jsonResponse(200, {
          'valid': true,
          'code': 'SAVE10',
          'discountType': 'percent',
          'discountValue': 10,
          'discountAmount': 1700,
          'finalAmount': 15300,
        });
      }
      if (options.path == '/api/venues/availability') {
        return _jsonResponse(200, {
          'venue': options.queryParameters['venue'],
          'month': options.queryParameters['month'],
          'bookedDates': [
            {
              'date': '2026-12-25',
              'venue_name': 'Royal Hall',
              'bookings_count': 1,
            },
          ],
        });
      }
      if (options.path == '/api/price-settings') {
        return _jsonResponse(200, {'settings': mock['settings']});
      }
      return _jsonResponse(404, {'error': 'Not found'});
    });

    final container = await createContainer(adapter);
    addTearDown(container.dispose);

    final repo = container.read(customerRepositoryProvider);

    // 1. Package booking contract
    final pkgBooking = await repo.createBooking(
      const BookingRequestPayload.package(
        eventId: 1,
        partyTitle: 'Graduation Celebration',
        requestedDate: '2026-12-28',
        guestCount: 120,
        wantsPhotography: true,
        promoCode: 'SAVE10',
        paymentMode: 'deposit',
        customerNotes: 'Need gold lighting',
      ),
    );
    expect(pkgBooking.bookingCode, equals('REQ-123ABC'));
    expect(postedBodies[0]['bookingType'], equals('package'));
    expect(postedBodies[0]['eventId'], equals(1));
    expect(postedBodies[0]['wantsPhotography'], isTrue);
    expect(postedBodies[0]['promoCode'], equals('SAVE10'));
    expect(postedBodies[0]['paymentMode'], equals('deposit'));
    expect(postedBodies[0].containsKey('redeemPoints'), isFalse);
    expect(postedBodies[0].containsKey('referralCode'), isFalse);

    // 2. Custom booking payload & estimate calculation parity
    final venue = VenueOption.fromJson(
      mock['venues'][0] as Map<String, dynamic>,
    );
    final settings = PriceSettings.fromJson(
      mock['settings'] as Map<String, dynamic>,
    );
    final equip = [
      EquipmentItem.fromJson(mock['equipment'][0] as Map<String, dynamic>),
    ];

    final estimate = CustomerPricingCalculator.estimateCustomTotal(
      venue: venue,
      durationPackage: 'half_450',
      guestCount: 100,
      coffeeBreakId: 'cb1',
      mealId: 'kofta',
      selectedEquipment: equip,
      wantsChairs: true,
      chairStyle: 'كراسي شيفاري ذهبي',
      chairsCount: 100,
      wantsSoundSystem: true,
      soundSystemCount: 2,
      wantsPhotography: true,
      priceSettings: settings,
    );
    // 4000 (pkg450_half) + 450*100 (45000) + 155*100 (15500) + 315*100 (31500) + 1500 (equip) + 60*100 (6000) + 2*2500 (5000) + 2000 (photo) = 110500
    expect(estimate, equals(110500));

    await repo.createBooking(
      const BookingRequestPayload.custom(
        customVenue: 'Royal Hall',
        customDurationPackage: 'half_450',
        customCoffeeBreakId: 'cb1',
        customMealId: 'kofta',
        customEquipmentIds: ['led-screen'],
        wantsChairs: true,
        chairStyle: 'كراسي شيفاري ذهبي',
        chairsCount: 100,
        wantsSoundSystem: true,
        soundSystemCount: 2,
        wantsPhotography: true,
        partyTitle: 'Annual Tech Summit',
        requestedDate: '2026-12-29',
        timeSlot: '06:00 PM - 10:00 PM',
        guestCount: 100,
        paymentMode: 'full',
        customerNotes: 'Stage front setup',
      ),
    );
    expect(postedBodies[1]['bookingType'], equals('custom'));
    expect(postedBodies[1]['customVenue'], equals('Royal Hall'));
    expect(postedBodies[1]['customDurationPackage'], equals('half_450'));
    expect(postedBodies[1]['customEquipmentIds'], equals(['led-screen']));
    expect(postedBodies[1]['chairsCount'], equals(100));
    expect(postedBodies[1]['soundSystemCount'], equals(2));

    // 3. Promo & availability parsing
    final promo = await repo.validatePromo(code: 'SAVE10', amount: 17000);
    expect(promo.valid, isTrue);
    expect(promo.finalAmount, equals(15300));

    final availability = await repo.getVenueAvailability(
      venue: 'Royal Hall',
      month: '2026-12',
    );
    expect(availability.bookedDates.single.date, equals('2026-12-25'));
  });

  testWidgets(
    'Hidden client.gallery or client.party_offers or client.promo_code hides respective UI sections',
    (tester) async {
      final calledPaths = <String>[];
      final mock = baseMockData();
      var visibilityMap = <String, bool>{
        for (final k in PortalVisibility.clientKeys) k: true,
        'gallery': false,
        'party_offers': false,
        'promo_code': false,
        'custom_booking': false,
      };

      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        calledPaths.add(options.path);
        switch (options.path) {
          case '/api/auth/me':
            return _jsonResponse(200, {'user': buildCustomerUserJson()});
          case '/api/portal-visibility':
            return _jsonResponse(200, {
              'visibility': {
                'staff': PortalVisibility.defaultStaff,
                'client': visibilityMap,
              },
            });
          case '/api/events':
            return _jsonResponse(200, {
              'events': mock['events'],
              'pagination': {'nextCursor': null, 'hasMore': false},
            });
          case '/api/gallery':
            return _jsonResponse(200, {'photos': mock['gallery']});
          case '/api/party-offers':
            return _jsonResponse(200, {'offers': mock['offers']});
          case '/api/venues':
            return _jsonResponse(200, {'venues': mock['venues']});
          case '/api/price-settings':
            return _jsonResponse(200, {'settings': mock['settings']});
          case '/api/time-slots':
            return _jsonResponse(200, {'slots': mock['slots']});
          case '/api/event-equipment':
            return _jsonResponse(200, {'items': mock['equipment']});
          case '/api/cancellation-policy':
            return _jsonResponse(200, {'policy': mock['policy']});
          case '/api/venues/availability':
            return _jsonResponse(200, {
              'venue': 'Royal Hall',
              'month': '2026-12',
              'bookedDates': [],
            });
          default:
            return _jsonResponse(404, {'error': 'Not found'});
        }
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      await tester.pumpWidget(
        wrapApp(container, const CustomerShell(initialPanel: 'events')),
      );
      await tester.pumpAndSettle();

      // Events load, but hidden gallery & party offers sections are not rendered or fetched.
      expect(find.text('Royal Wedding Night'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('customer_gallery_section')),
        findsNothing,
      );
      expect(
        find.byKey(const ValueKey('customer_offers_section')),
        findsNothing,
      );
      expect(calledPaths, isNot(contains('/api/gallery')));
      expect(calledPaths, isNot(contains('/api/party-offers')));

      // Switch to Party Booking tab.
      await tester.tap(find.text('Book Party').first);
      await tester.pumpAndSettle();

      // Custom booking toggle and promo code field are hidden when disabled.
      expect(
        find.byKey(const ValueKey('booking_mode_custom_chip')),
        findsNothing,
      );
      expect(find.byKey(const ValueKey('booking_promo_input')), findsNothing);
      expect(
        find.textContaining('48'),
        findsWidgets,
      ); // Cancellation policy hours shown

      // Enable all client flags and verify hidden sections appear on refresh.
      visibilityMap = {for (final k in PortalVisibility.clientKeys) k: true};
      await _pumpFuture(
        tester,
        container.read(visibilityProvider.notifier).refresh(),
      );

      expect(
        find.byKey(const ValueKey('booking_mode_custom_chip')),
        findsOneWidget,
      );
      expect(find.byKey(const ValueKey('booking_promo_input')), findsOneWidget);

      await tester.tap(find.text('Discover').first);
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('customer_gallery_section')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('customer_offers_section')),
        findsOneWidget,
      );
      expect(find.text('Alegria Lounge'), findsOneWidget);
    },
  );

  testWidgets(
    'PartyBookingTab checks venue availability, applies promo code, and submits booking',
    (tester) async {
      final mock = baseMockData();
      Map<String, dynamic>? submittedBooking;

      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        switch (options.path) {
          case '/api/auth/me':
            return _jsonResponse(200, {'user': buildCustomerUserJson()});
          case '/api/portal-visibility':
            return _jsonResponse(200, {
              'visibility': {
                'staff': PortalVisibility.defaultStaff,
                'client': PortalVisibility.defaultClient,
              },
            });
          case '/api/events':
            return _jsonResponse(200, {
              'events': mock['events'],
              'pagination': {'nextCursor': null, 'hasMore': false},
            });
          case '/api/gallery':
            return _jsonResponse(200, {'photos': mock['gallery']});
          case '/api/party-offers':
            return _jsonResponse(200, {'offers': mock['offers']});
          case '/api/venues':
            return _jsonResponse(200, {'venues': mock['venues']});
          case '/api/price-settings':
            return _jsonResponse(200, {'settings': mock['settings']});
          case '/api/time-slots':
            return _jsonResponse(200, {'slots': mock['slots']});
          case '/api/event-equipment':
            return _jsonResponse(200, {'items': mock['equipment']});
          case '/api/cancellation-policy':
            return _jsonResponse(200, {'policy': mock['policy']});
          case '/api/venues/availability':
            return _jsonResponse(200, {
              'venue': 'Royal Hall',
              'month': '2026-12',
              'bookedDates': [
                {
                  'date': '2026-12-25',
                  'venue_name': 'Royal Hall',
                  'bookings_count': 1,
                },
              ],
            });
          case '/api/promos/validate':
            return _jsonResponse(200, {
              'valid': true,
              'code': 'LAYALIN20',
              'discountType': 'fixed',
              'discountValue': 2000,
              'discountAmount': 2000,
              'finalAmount': 13000,
            });
          case '/api/bookings':
            submittedBooking = Map<String, dynamic>.from(options.data as Map);
            return _jsonResponse(201, {
              'booking': {
                'id': 501,
                'booking_code': 'REQ-777AAA',
                'party_title': submittedBooking!['partyTitle'],
                'requested_date': submittedBooking!['requestedDate'],
                'guest_count': submittedBooking!['guestCount'],
                'total_price': 13000,
                'promo_code': 'LAYALIN20',
                'discount_amount': 2000,
                'status': 'pending_manager',
              },
            });
          default:
            return _jsonResponse(404, {'error': 'Not found'});
        }
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      await tester.pumpWidget(
        wrapApp(container, const CustomerShell(initialPanel: 'book')),
      );
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byKey(const ValueKey('booking_title_input')),
        'Winter Gala Party',
      );
      await tester.enterText(
        find.byKey(const ValueKey('booking_date_input')),
        '2026-12-25',
      );
      await tester.tap(
        find.byKey(const ValueKey('booking_check_availability_button')),
      );
      await tester.pumpAndSettle();
      expect(
        find.text('Warning: this date is already booked for this venue.'),
        findsOneWidget,
      );

      await tester.ensureVisible(
        find.byKey(const ValueKey('booking_promo_input')),
      );
      await tester.enterText(
        find.byKey(const ValueKey('booking_promo_input')),
        'LAYALIN20',
      );
      await tester.tap(
        find.byKey(const ValueKey('booking_apply_promo_button')),
      );
      await tester.pumpAndSettle();
      expect(find.text('13000 EGP'), findsOneWidget);

      await tester.ensureVisible(
        find.byKey(const ValueKey('booking_submit_button')),
      );
      await tester.tap(find.byKey(const ValueKey('booking_submit_button')));
      await tester.pumpAndSettle();

      expect(submittedBooking, isNotNull);
      expect(submittedBooking!['partyTitle'], equals('Winter Gala Party'));
      expect(submittedBooking!['promoCode'], equals('LAYALIN20'));
    },
  );
}
