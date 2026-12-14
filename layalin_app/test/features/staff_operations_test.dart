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
import 'package:layalin_app/features/staff/models/staff_models.dart';
import 'package:layalin_app/features/staff/presentation/crm_panel.dart';
import 'package:layalin_app/features/staff/presentation/quote_orders_panel.dart';
import 'package:layalin_app/features/staff/presentation/royal_gate_panel.dart';
import 'package:layalin_app/features/staff/presentation/staff_reports_panel.dart';
import 'package:layalin_app/features/staff/presentation/staff_shell.dart';
import 'package:layalin_app/features/staff/presentation/tickets_desk_panel.dart';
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

  test('Tickets desk blocks Paymob method for desk collection and allows Fawry/InstaPay/Cash', () async {
    final postedMethods = <String>[];
    final adapter = _FakeHttpClientAdapter((options, _, _) async {
      if (options.path == '/api/tickets/collect' && options.method == 'POST') {
        final body = Map<String, dynamic>.from(options.data as Map);
        postedMethods.add(body['method'].toString());
        return _jsonResponse(201, {
          'booking': {
            'id': 31,
            'booking_code': 'TKT-DESK1',
            'party_title': 'Gala Night',
            'ticket_count': 2,
            'total_price': 600,
            'payment_method': body['method'],
            'payment_status': 'paid',
            'status': 'approved',
          },
          'passes': [
            {
              'id': 10,
              'booking_id': 31,
              'guest_name': 'Omar',
              'qr_token': 'QR-10',
            },
          ],
        });
      }
      return _jsonResponse(404, {'error': 'Not found'});
    });

    final container = await createContainer(adapter);
    addTearDown(container.dispose);

    final repo = container.read(staffRepositoryProvider);

    // Paymob must be rejected locally before calling POST /api/tickets/collect.
    await expectLater(
      () => repo.collectDeskTickets(
        const DeskTicketCollectPayload(
          customerId: 4,
          eventId: 1,
          tickets: 2,
          method: 'paymob',
        ),
      ),
      throwsFormatException,
    );
    expect(postedMethods, isEmpty);

    // Fawry, InstaPay, and Cash succeed cleanly.
    for (final m in const ['fawry', 'instapay', 'cash']) {
      await repo.collectDeskTickets(
        DeskTicketCollectPayload(
          customerId: 4,
          eventId: 1,
          tickets: 2,
          method: m,
          transferImage: m == 'instapay' ? 'data:image/png;base64,AAA=' : null,
        ),
      );
    }
    expect(postedMethods, equals(['fawry', 'instapay', 'cash']));
  });

  test('CRM staff update calls PATCH /api/crm/tasks/:id/staff-update with validated status/notes', () async {
    Map<String, dynamic>? capturedPatch;
    final adapter = _FakeHttpClientAdapter((options, _, _) async {
      if (options.path == '/api/crm/tasks/12/staff-update' &&
          options.method == 'PATCH') {
        capturedPatch = Map<String, dynamic>.from(options.data as Map);
        return _jsonResponse(200, {
          'task': {
            'id': 12,
            'customer_name': 'Hassan Ali',
            'status': capturedPatch!['status'],
            'last_comment': capturedPatch!['lastComment'],
            'meetings_count': capturedPatch!['meetingsCount'],
          },
        });
      }
      return _jsonResponse(404, {'error': 'Not found'});
    });

    final container = await createContainer(adapter);
    addTearDown(container.dispose);

    final repo = container.read(staffRepositoryProvider);

    // Rejects invalid status locally.
    await expectLater(
      () => repo.updateCrmTaskAsStaff(
        taskId: 12,
        status: 'invalid_status',
        lastComment: 'Called client',
      ),
      throwsFormatException,
    );

    final updated = await repo.updateCrmTaskAsStaff(
      taskId: 12,
      status: 'in_progress',
      lastComment: 'Confirmed hall tour tomorrow',
      meetingsCount: 2,
    );
    expect(updated.status, equals('in_progress'));
    expect(capturedPatch!['status'], equals('in_progress'));
    expect(
      capturedPatch!['lastComment'],
      equals('Confirmed hall tour tomorrow'),
    );
    expect(capturedPatch!['meetingsCount'], equals(2));
  });

  testWidgets(
    'CRM, RoyalGate, QuoteOrders, TicketsDesk, and StaffReports panels render inside StaffShell',
    (tester) async {
      final adapter = _FakeHttpClientAdapter((options, _, _) async {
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
                'staff': PortalVisibility.defaultStaff,
                'client': PortalVisibility.defaultClient,
              },
            });
          case '/api/crm/tasks':
            return _jsonResponse(200, {
              'tasks': [
                {
                  'id': 12,
                  'customer_code': 'CRM-01',
                  'customer_name': 'Hassan Ali',
                  'contact_number': '01001234567',
                  'status': 'pending',
                  'last_comment': 'Initial inquiry',
                  'meetings_count': 1,
                },
              ],
              'pagination': {'nextCursor': null, 'hasMore': false},
              'summary': {
                'total': 1,
                'active': 1,
                'completed': 0,
                'approved': 0,
              },
            });
          case '/api/crm/customers':
            return _jsonResponse(200, {
              'customers': [
                {
                  'id': 4,
                  'full_name': 'Hassan Ali',
                  'phone': '01001234567',
                  'email': 'hassan@example.com',
                },
              ],
              'pagination': {'nextCursor': null, 'hasMore': false},
            });
          case '/api/crm/reminders':
            return _jsonResponse(200, {
              'due': [],
              'upcoming': [],
              'counts': {'due': 0, 'upcoming': 0},
            });
          case '/api/rg/catalog':
            return _jsonResponse(200, {
              'venues': [
                {
                  'id': 1,
                  'slug': 'rg-main',
                  'nameAr': 'القاعة الرئيسية',
                  'nameEn': 'Conference Hall',
                  'priceHalfDay': 6800,
                  'priceFullDay': 10000,
                  'pkg450': {'half': 3400, 'full': 5000, 'free': false},
                  'pkg650': {'half': 0, 'full': 0, 'free': false},
                },
              ],
              'items': [
                {
                  'id': 10,
                  'slug': 'datashow',
                  'category': 'equipment',
                  'nameAr': 'داتا شو',
                  'nameEn': 'Data Show',
                  'price': 1250,
                  'perPax': false,
                },
              ],
              'packages': [],
            });
          case '/api/rg/quote':
            return _jsonResponse(200, {
              'quote': {
                'total': 8050,
                'lines': [
                  {
                    'labelAr': 'القاعة الرئيسية',
                    'labelEn': 'Conference Hall',
                    'total': 6800,
                  },
                  {'labelAr': 'داتا شو', 'labelEn': 'Data Show', 'total': 1250},
                ],
              },
            });
          case '/api/rg/quote-orders':
            return _jsonResponse(200, {
              'orders': [
                {
                  'id': 77,
                  'created_by_name': 'Sara',
                  'quote_snapshot': {'total': 8050},
                  'created_at': '2026-12-14T12:00:00Z',
                },
              ],
            });
          case '/api/rg/site-bookings':
            return _jsonResponse(200, {'bookings': [], 'type': 'all'});
          case '/api/tickets/upcoming':
            return _jsonResponse(200, {
              'events': [
                {
                  'id': 1,
                  'title': 'Winter Party',
                  'venueName': 'Royal Hall',
                  'eventDate': '2026-12-30',
                  'ticketPrice': 300,
                  'sold': 5,
                  'remaining': 95,
                },
              ],
              'settings': {'instapayNumber': '01001112233', 'fawryCode': '555'},
              'payableMethods': {
                'instapay': true,
                'fawry': true,
                'paymob': true,
              },
            });
          case '/api/tickets/customers':
            return _jsonResponse(200, {
              'customers': [
                {
                  'id': 4,
                  'name': 'Hassan Ali',
                  'phone': '01001234567',
                  'email': 'hassan@example.com',
                  'userId': 15,
                },
              ],
            });
          case '/api/tickets/pending':
            return _jsonResponse(200, {'tickets': [], 'settled': []});
          case '/api/dashboard/me':
            return _jsonResponse(200, {
              'month': '2026-12',
              'currency': 'EGP',
              'me': {
                'userId': '2',
                'name': 'Sara',
                'sales': 35000,
                'collected': 20000,
                'outstanding': 15000,
                'bookings': 4,
                'target': 50000,
                'percent': 70.0,
                'rank': 1,
                'staffCount': 3,
              },
              'breakdown': [],
              'recent': [],
            });
          default:
            return _jsonResponse(404, {'error': 'Not found'});
        }
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      // 1. CrmPanel
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: CrmPanel())),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('Hassan Ali'), findsWidgets);

      // 2. RoyalGatePanel calculates quote
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: RoyalGatePanel())),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('rg_calculate_quote_button')));
      await tester.pumpAndSettle();
      expect(find.textContaining('8050'), findsWidgets);

      // 3. QuoteOrdersPanel
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: QuoteOrdersPanel())),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('RG-77'), findsWidgets);

      // 4. TicketsDeskPanel hides Paymob option
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: TicketsDeskPanel())),
      );
      await tester.pumpAndSettle();
      expect(find.text('Winter Party'), findsOneWidget);
      expect(find.textContaining('Paymob'), findsNothing);

      // 5. StaffReportsPanel
      await tester.pumpWidget(
        wrapApp(container, const Scaffold(body: StaffReportsPanel())),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('35000'), findsWidgets);

      // 6. StaffShell routes to crm
      await tester.pumpWidget(
        wrapApp(container, const StaffShell(initialPanel: 'crm')),
      );
      await tester.pumpAndSettle();
      expect(find.byType(CrmPanel), findsOneWidget);
    },
  );
}
