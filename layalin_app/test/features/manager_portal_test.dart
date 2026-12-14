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
import 'package:layalin_app/features/manager/data/manager_repository.dart';
import 'package:layalin_app/features/manager/presentation/account_audit_visibility_panel.dart';
import 'package:layalin_app/features/manager/presentation/gallery_promos_reviews_panel.dart';
import 'package:layalin_app/features/manager/presentation/manager_bookings_panel.dart';
import 'package:layalin_app/features/manager/presentation/manager_shell.dart';
import 'package:layalin_app/features/manager/presentation/prices_and_venues_panel.dart';
import 'package:layalin_app/features/manager/presentation/staff_and_customers_panel.dart';
import 'package:layalin_app/features/manager/presentation/tickets_admin_and_reports_panel.dart';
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
    'ManagerRepository handles booking assign/payment, dashboard sales, and customer force delete',
    () async {
      final calls = <String>[];
      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        calls.add('${options.method} ${options.path}');
        if (options.path == '/api/manager/bookings/9/assign-staff' &&
            options.method == 'POST') {
          return _jsonResponse(200, {'ok': true});
        }
        if (options.path == '/api/bookings/9/payments' &&
            options.method == 'POST') {
          final body = Map<String, dynamic>.from(options.data as Map);
          return _jsonResponse(201, {
            'payment': {'id': 1, 'amount': body['amount'], 'kind': body['kind']},
          });
        }
        if (options.path == '/api/dashboard/sales') {
          return _jsonResponse(200, {
            'month': '2026-12',
            'currency': 'EGP',
            'summary': {
              'totalSales': 125000,
              'totalCollected': 80000,
              'totalOutstanding': 45000,
              'totalRefunds': 2000,
              'netSales': 123000,
              'bookingsCount': 14,
            },
            'staff': [
              {
                'userId': 2,
                'name': 'Sara',
                'sales': 35000,
                'collected': 20000,
                'bookings': 4,
                'target': 50000,
                'percent': 70.0,
              },
            ],
            'topEvents': [],
          });
        }
        if (options.uri.path == '/api/manager/customers/5' &&
            options.method == 'DELETE') {
          final force = options.uri.queryParameters['force'] == 'true';
          if (!force) {
            return _jsonResponse(409, {
              'error': 'Has linked bookings',
              'can_force': true,
              'bookings_count': 2,
            });
          }
          return _jsonResponse(200, {'deleted': true, 'id': 5});
        }
        return _jsonResponse(404, {'error': 'Not found'});
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);
      final repo = container.read(managerRepositoryProvider);

      await repo.assignStaffToBooking(bookingId: 9, staffUserId: 2);
      await repo.recordBookingPayment(
        bookingId: 9,
        amount: 5000,
        kind: 'deposit',
        method: 'cash',
      );
      final sales = await repo.getSalesDashboard();
      expect(sales.totalSales, equals(125000));
      expect(sales.staffRows.single.name, equals('Sara'));

      final res1 = await repo.deleteCustomerAccount(5, force: false);
      expect(res1.needsForceConfirmation, isTrue);
      final res2 = await repo.deleteCustomerAccount(5, force: true);
      expect(res2.deleted, isTrue);
    },
  );

  testWidgets(
    'AccountAuditVisibilityPanel updates portal visibility and triggers visibilityProvider refresh',
    (tester) async {
      Map<String, dynamic>? savedVisibility;
      var visibilityFetches = 0;

      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        switch (options.path) {
          case '/api/portal-visibility':
            visibilityFetches++;
            return _jsonResponse(200, {
              'visibility': {
                'staff': PortalVisibility.defaultStaff,
                'client': PortalVisibility.defaultClient,
              },
            });
          case '/api/manager/portal-visibility':
            if (options.method == 'PUT') {
              savedVisibility = Map<String, dynamic>.from(options.data as Map);
              return _jsonResponse(200, {
                'visibility': savedVisibility,
              });
            }
            return _jsonResponse(200, {
              'visibility': {
                'staff': PortalVisibility.defaultStaff,
                'client': PortalVisibility.defaultClient,
              },
            });
          case '/api/manager/account':
            return _jsonResponse(200, {
              'account': {
                'id': 1,
                'username': 'admin',
                'email': 'admin@layalin.com',
                'phone': '01000000001',
                'full_name': 'Layalin General Manager Admin',
              },
            });
          case '/api/manager/audit-logs':
            return _jsonResponse(200, {
              'logs': [
                {
                  'id': 501,
                  'action': 'booking.approved',
                  'actor_name': 'admin',
                  'created_at': '2026-12-14T11:00:00Z',
                },
              ],
              'pagination': {'nextCursor': null, 'hasMore': false},
            });
          default:
            return _jsonResponse(404, {'error': 'Not found'});
        }
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: AccountAuditVisibilityPanel())),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('booking.approved'), findsWidgets);
      final saveBtn = find.byKey(const ValueKey('save_visibility_button'));
      await tester.ensureVisible(saveBtn);
      await tester.tap(saveBtn);
      await tester.pumpAndSettle();

      expect(savedVisibility, isNotNull);
      expect(savedVisibility!['staff'], isA<Map>());
      expect(savedVisibility!['client'], isA<Map>());
      expect(visibilityFetches, greaterThanOrEqualTo(1));
    },
  );

  testWidgets(
    'ManagerShell stays unrestricted even when staff visibility keys are all false',
    (tester) async {
      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        switch (options.path) {
          case '/api/auth/me':
            return _jsonResponse(200, {
              'user': {
                'id': 1,
                'username': 'admin',
                'email': 'admin@layalin.com',
                'full_name': 'Layalin General Manager Admin',
                'phone': '01000000001',
                'role': 'manager',
              },
            });
          case '/api/portal-visibility':
            return _jsonResponse(200, {
              'visibility': {
                'staff': {for (final k in PortalVisibility.staffKeys) k: false},
                'client': {for (final k in PortalVisibility.clientKeys) k: false},
              },
            });
          case '/api/manager/bookings':
            return _jsonResponse(200, {
              'bookings': [
                {
                  'id': 41,
                  'booking_code': 'BK-MGR1',
                  'party_title': 'Royal Gala',
                  'status': 'pending_manager',
                  'total_price': 15000,
                },
              ],
              'pagination': {'nextCursor': null, 'hasMore': false},
            });
          case '/api/manager/staff':
            return _jsonResponse(200, {
              'staff': [
                {
                  'id': 2,
                  'username': 'staff1',
                  'full_name': 'Sara',
                  'phone': '01001112233',
                },
              ],
            });
          case '/api/price-settings':
            return _jsonResponse(200, {
              'settings': {
                'chairBase': 50,
                'vipChairPrice': 100,
                'chairStyleLabel1': 'Classic',
                'chairStyleLabel2': 'Royal',
              },
            });
          case '/api/manager/venues':
            return _jsonResponse(200, {'venues': []});
          case '/api/rg/catalog':
            return _jsonResponse(200, {'venues': [], 'items': [], 'packages': []});
          case '/api/manager/customers':
            return _jsonResponse(200, {
              'customers': [],
              'summary': {'total': 0, 'active': 0, 'inactive': 0},
            });
          case '/api/cancellation-policy':
            return _jsonResponse(200, {
              'policy': {'deadlineHours': 48, 'refundPercent': 70, 'lateRefundPercent': 20},
            });
          case '/api/gallery':
            return _jsonResponse(200, {'items': []});
          case '/api/manager/promos':
            return _jsonResponse(200, {'promos': []});
          case '/api/manager/reviews':
            return _jsonResponse(200, {'reviews': []});
          case '/api/manager/tickets/waitlist':
            return _jsonResponse(200, {'waitlist': []});
          case '/api/dashboard/sales':
            return _jsonResponse(200, {
              'month': '2026-12',
              'currency': 'EGP',
              'summary': {
                'totalSales': 95000,
                'totalCollected': 60000,
                'totalOutstanding': 35000,
                'totalRefunds': 0,
                'netSales': 95000,
                'bookingsCount': 5,
              },
              'staff': [],
              'topEvents': [],
            });
          default:
            return _jsonResponse(404, {'error': 'Not found'});
        }
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      // Smoke check ManagerBookingsPanel, PricesAndVenuesPanel, StaffAndCustomersPanel,
      // GalleryPromosReviewsPanel, TicketsAdminAndReportsPanel, and ManagerShell.
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: ManagerBookingsPanel())),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('BK-MGR1'), findsWidgets);

      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: PricesAndVenuesPanel())),
      );
      await tester.pumpAndSettle();
      expect(find.byType(PricesAndVenuesPanel), findsOneWidget);

      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: StaffAndCustomersPanel())),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('Sara'), findsWidgets);

      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: GalleryPromosReviewsPanel())),
      );
      await tester.pumpAndSettle();
      expect(find.byType(GalleryPromosReviewsPanel), findsOneWidget);

      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: TicketsAdminAndReportsPanel())),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('95000'), findsWidgets);

      await tester.pumpWidget(wrapApp(container, const ManagerShell()));
      await tester.pumpAndSettle();
      expect(find.byType(ManagerBookingsPanel), findsOneWidget);
    },
  );
}
