import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:layalin_app/core/auth/auth_provider.dart';
import 'package:layalin_app/core/auth/models.dart';
import 'package:layalin_app/core/auth/visibility_provider.dart';
import 'package:layalin_app/core/config/server_config.dart';
import 'package:layalin_app/core/l10n/app_strings.dart';
import 'package:layalin_app/core/l10n/locale_provider.dart';
import 'package:layalin_app/core/network/api_client.dart';
import 'package:layalin_app/core/network/api_exception.dart';
import 'package:layalin_app/core/network/providers.dart';
import 'package:layalin_app/core/router/app_router.dart';
import 'package:layalin_app/core/theme/layalin_theme.dart';
import 'package:layalin_app/core/utils/image_data_url.dart';
import 'package:layalin_app/features/auth/presentation/login_screen.dart';
import 'package:layalin_app/features/auth/presentation/password_reset_dialog.dart';
import 'package:layalin_app/features/auth/presentation/register_sheet.dart';
import 'package:layalin_app/features/auth/presentation/server_url_dialog.dart';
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

ResponseBody _jsonResponse(
  int statusCode,
  Object body, {
  Map<String, List<String>> headers = const {},
}) {
  return ResponseBody.fromString(
    jsonEncode(body),
    statusCode,
    headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
      ...headers,
    },
  );
}

/// Pumps FakeAsync frames until [future] settles, avoiding deadlocks on
/// Dio/Riverpod timers inside `testWidgets`.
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
  late Directory tempCookieDir;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    tempCookieDir = await Directory.systemTemp.createTemp('layalin_auth_test_');
  });

  tearDown(() async {
    if (tempCookieDir.existsSync()) {
      await tempCookieDir.delete(recursive: true);
    }
  });

  Future<ProviderContainer> createContainer(
    _FakeHttpClientAdapter adapter,
  ) async {
    final prefs = await SharedPreferences.getInstance();
    final jar = CookieJar();
    return ProviderContainer(
      overrides: [
        sharedPreferencesProvider.overrideWithValue(prefs),
        cookieJarProvider.overrideWithValue(jar),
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

  Widget buildApp(ProviderContainer container) {
    return UncontrolledProviderScope(
      container: container,
      child: Consumer(
        builder: (context, ref, _) {
          final router = ref.watch(routerProvider);
          final themeMode = ref.watch(themeModeProvider);
          final locale = ref.watch(localeProvider);
          return MaterialApp.router(
            routerConfig: router,
            theme: buildLayalinTheme(Brightness.light, fontFamily: 'Cairo'),
            darkTheme: buildLayalinTheme(Brightness.dark, fontFamily: 'Cairo'),
            themeMode: themeMode,
            locale: locale,
            supportedLocales: AppStrings.supportedLocales,
            localizationsDelegates: AppStrings.localizationsDelegates,
          );
        },
      ),
    );
  }

  group('Auth & PortalVisibility models', () {
    test('AppUser and PortalVisibility parse backend JSON including bigint string id', () {
      final user = AppUser.fromJson({
        'id': '9007199254740993',
        'username': 'staff1',
        'email': 'staff@layalin.test',
        'full_name': 'سارة محمد علي حسن',
        'phone': '01001234567',
        'role': 'staff',
        'gender': 'female',
        'avatar_url': '/uploads/avatar.png',
      });

      expect(user.id, equals(9007199254740993));
      expect(user.role, equals(UserRole.staff));
      expect(user.fullName, equals('سارة محمد علي حسن'));
      expect(user.avatarUrl, equals('/uploads/avatar.png'));

      final vis = PortalVisibility.fromJson({
        'visibility': {
          'staff': {'bookings': false, 'qr': true},
          'client': {'reviews': false},
        },
      });
      expect(vis.staffEnabled('bookings'), isFalse);
      expect(vis.staffEnabled('qr'), isTrue);
      expect(vis.clientEnabled('reviews'), isFalse);
      expect(vis.clientEnabled('booking'), isTrue);
      expect(vis.firstEnabledStaffPanel(), equals('qr'));

      final allDisabled = PortalVisibility(
        staff: {for (final key in PortalVisibility.staffKeys) key: false},
        client: PortalVisibility.defaultClient,
      );
      expect(allDisabled.firstEnabledStaffPanel(), isNull);
    });
  });

  group('GoRouter role redirects & API hooks', () {
    testWidgets(
      'Unauthenticated redirects to /login; customer->/customer; staff->/staff; manager->/manager',
      (tester) async {
        Map<String, dynamic>? currentUser;
        final adapter = _FakeHttpClientAdapter((options, _, _) async {
          if (options.path == '/api/auth/me') {
            return _jsonResponse(200, {'user': currentUser});
          }
          if (options.path == '/api/portal-visibility') {
            return _jsonResponse(200, {
              'visibility': {
                'staff': PortalVisibility.defaultStaff,
                'client': PortalVisibility.defaultClient,
              },
            });
          }
          if (options.path == '/api/auth/login') {
            final body = options.data as Map;
            final id = body['identifier'].toString();
            final role = switch (id) {
              'staff@layalin.test' => 'staff',
              'manager@layalin.test' => 'manager',
              _ => 'customer',
            };
            currentUser = {
              'id': 1,
              'username': id,
              'email': id,
              'full_name': 'Test User Name Here',
              'phone': '01001234567',
              'role': role,
              'gender': 'male',
              'avatar_url': '',
            };
            return _jsonResponse(200, {'user': currentUser});
          }
          if (options.path == '/api/auth/logout') {
            currentUser = null;
            return _jsonResponse(200, {'ok': true});
          }
          return _jsonResponse(404, {'error': 'Not found'});
        });

        final container = await createContainer(adapter);
        addTearDown(container.dispose);

        await tester.pumpWidget(buildApp(container));
        await tester.pumpAndSettle();

        final router = container.read(routerProvider);
        expect(
          router.routerDelegate.currentConfiguration.uri.path,
          equals('/login'),
        );
        expect(find.byType(LoginScreen), findsOneWidget);

        // Attempting /customer while unauthenticated redirects back to /login.
        router.go('/customer');
        await tester.pumpAndSettle();
        expect(
          router.routerDelegate.currentConfiguration.uri.path,
          equals('/login'),
        );

        // Customer login -> /customer
        await _pumpFuture(
          tester,
          container
              .read(authProvider.notifier)
              .login(
                identifier: 'customer@layalin.test',
                password: 'password123',
              ),
        );
        expect(
          router.routerDelegate.currentConfiguration.uri.path,
          equals('/customer'),
        );

        // Cross-role attempt by customer -> /customer
        router.go('/manager');
        await tester.pumpAndSettle();
        expect(
          router.routerDelegate.currentConfiguration.uri.path,
          equals('/customer'),
        );

        // Logout -> /login
        await _pumpFuture(
          tester,
          container.read(authProvider.notifier).logout(),
        );
        expect(
          router.routerDelegate.currentConfiguration.uri.path,
          equals('/login'),
        );

        // Staff login -> /staff
        await _pumpFuture(
          tester,
          container
              .read(authProvider.notifier)
              .login(identifier: 'staff@layalin.test', password: 'password123'),
        );
        expect(
          router.routerDelegate.currentConfiguration.uri.path,
          equals('/staff'),
        );

        // Logout -> /login
        await _pumpFuture(
          tester,
          container.read(authProvider.notifier).logout(),
        );
        expect(
          router.routerDelegate.currentConfiguration.uri.path,
          equals('/login'),
        );

        // Manager login -> /manager
        await _pumpFuture(
          tester,
          container
              .read(authProvider.notifier)
              .login(
                identifier: 'manager@layalin.test',
                password: 'password123',
              ),
        );
        expect(
          router.routerDelegate.currentConfiguration.uri.path,
          equals('/manager'),
        );
      },
    );

    testWidgets('401 clears auth state; 403 triggers visibility refresh', (
      tester,
    ) async {
      var staffBookingsEnabled = true;
      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        if (options.path == '/api/auth/me') {
          return _jsonResponse(200, {
            'user': {
              'id': '7',
              'username': 'staff',
              'email': 'staff@layalin.test',
              'full_name': 'Staff Member Full Name',
              'phone': '01001234567',
              'role': 'staff',
            },
          });
        }
        if (options.path == '/api/portal-visibility') {
          return _jsonResponse(200, {
            'visibility': {
              'staff': {
                ...PortalVisibility.defaultStaff,
                'bookings': staffBookingsEnabled,
              },
              'client': PortalVisibility.defaultClient,
            },
          });
        }
        if (options.path == '/api/bookings/staff') {
          staffBookingsEnabled = false;
          return _jsonResponse(403, {
            'error': 'هذا القسم غير متاح حالياً بقرار الإدارة.',
          });
        }
        if (options.path == '/api/protected') {
          return _jsonResponse(401, {'error': 'يجب تسجيل الدخول أولاً.'});
        }
        return _jsonResponse(404, {'error': 'Not found'});
      });

      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      await tester.pumpWidget(buildApp(container));
      await tester.pumpAndSettle();

      final router = container.read(routerProvider);
      expect(
        router.routerDelegate.currentConfiguration.uri.path,
        equals('/staff'),
      );
      expect(
        container.read(visibilityProvider).value!.staffEnabled('bookings'),
        isTrue,
      );

      // 403 portal visibility block refreshes visibilityProvider.
      final api = container.read(apiClientProvider);
      ApiException? blockedError;
      try {
        await _pumpFuture(tester, api.getJson('/api/bookings/staff'));
      } on ApiException catch (err) {
        blockedError = err;
      }
      expect(blockedError, isNotNull);
      expect(blockedError!.isVisibilityBlocked, isTrue);
      await tester.pumpAndSettle();
      expect(
        container.read(visibilityProvider).value!.staffEnabled('bookings'),
        isFalse,
      );

      // 401 clears authProvider and redirects GoRouter to /login.
      ApiException? unauthError;
      try {
        await _pumpFuture(tester, api.getJson('/api/protected'));
      } on ApiException catch (err) {
        unauthError = err;
      }
      expect(unauthError, isNotNull);
      expect(unauthError!.isUnauthorized, isTrue);
      await tester.pumpAndSettle();
      expect(container.read(authProvider).value, isNull);
      expect(
        router.routerDelegate.currentConfiguration.uri.path,
        equals('/login'),
      );
    });

    testWidgets(
      'Staff cannot route to disabled staff panel; all-disabled falls back cleanly without redirect loop',
      (tester) async {
        var staffVis = <String, bool>{
          for (final key in PortalVisibility.staffKeys) key: true,
          'bookings': false,
        };

        final adapter = _FakeHttpClientAdapter((options, _, _) async {
          if (options.path == '/api/auth/me') {
            return _jsonResponse(200, {
              'user': {
                'id': 3,
                'username': 'staff',
                'email': 'staff@layalin.test',
                'full_name': 'Staff Member Full Name',
                'phone': '01001234567',
                'role': 'staff',
              },
            });
          }
          if (options.path == '/api/portal-visibility') {
            return _jsonResponse(200, {
              'visibility': {
                'staff': staffVis,
                'client': PortalVisibility.defaultClient,
              },
            });
          }
          return _jsonResponse(404, {'error': 'Not found'});
        });

        final container = await createContainer(adapter);
        addTearDown(container.dispose);

        await tester.pumpWidget(buildApp(container));
        await tester.pumpAndSettle();

        final router = container.read(routerProvider);
        router.go('/staff/bookings');
        await tester.pumpAndSettle();

        // Redirected from disabled 'bookings' to first enabled panel ('qr').
        expect(
          router.routerDelegate.currentConfiguration.uri.path,
          equals('/staff/qr'),
        );

        // Now disable ALL staff panels and refresh visibility.
        staffVis = {for (final key in PortalVisibility.staffKeys) key: false};
        await _pumpFuture(
          tester,
          container.read(visibilityProvider.notifier).refresh(),
        );

        // Must land cleanly on /staff empty-state without any redirect loop.
        expect(
          router.routerDelegate.currentConfiguration.uri.path,
          equals('/staff'),
        );
        expect(
          find.byKey(const ValueKey('staff_all_disabled_empty')),
          findsOneWidget,
        );
      },
    );
  });

  group('Auth screens & dialogs', () {
    testWidgets(
      'LoginScreen authenticates, opens ServerUrlDialog, PasswordResetDialog, and RegisterSheet',
      (tester) async {
        Map<String, dynamic>? currentUser;
        String? lastLoginIdentifier;
        String? resetRequestedFor;
        String? resetCompletedCode;
        Map<String, dynamic>? registerPayload;

        final adapter = _FakeHttpClientAdapter((options, _, _) async {
          switch (options.path) {
            case '/api/auth/me':
              return _jsonResponse(200, {'user': currentUser});
            case '/api/portal-visibility':
              return _jsonResponse(200, {
                'visibility': {
                  'staff': PortalVisibility.defaultStaff,
                  'client': PortalVisibility.defaultClient,
                },
              });
            case '/api/auth/login':
              final body = options.data as Map;
              lastLoginIdentifier = body['identifier'].toString();
              currentUser = {
                'id': 11,
                'username': 'ali@example.com',
                'email': 'ali@example.com',
                'full_name': 'علي محمد حسن إبراهيم',
                'phone': '01001234567',
                'role': 'customer',
              };
              return _jsonResponse(200, {'user': currentUser});
            case '/api/auth/password-reset/request':
              final body = options.data as Map;
              resetRequestedFor = body['identifier'].toString();
              return _jsonResponse(200, {
                'ok': true,
                'message': 'تم إرسال الرمز',
                'devCode': '123456',
                'expiresInMinutes': 10,
              });
            case '/api/auth/password-reset/complete':
              final body = options.data as Map;
              resetCompletedCode = body['code'].toString();
              return _jsonResponse(200, {
                'ok': true,
                'message': 'تم تغيير كلمة المرور بنجاح.',
              });
            case '/api/auth/register':
              registerPayload = Map<String, dynamic>.from(options.data as Map);
              currentUser = {
                'id': 12,
                'username': registerPayload!['email'],
                'email': registerPayload!['email'],
                'full_name': registerPayload!['fullName'],
                'phone': registerPayload!['phone'],
                'role': 'customer',
                'gender': registerPayload!['gender'] ?? 'unspecified',
              };
              return _jsonResponse(201, {'user': currentUser});
            case '/api/auth/logout':
              currentUser = null;
              return _jsonResponse(200, {'ok': true});
            default:
              return _jsonResponse(404, {'error': 'Not found'});
          }
        });

        final container = await createContainer(adapter);
        addTearDown(container.dispose);

        await tester.pumpWidget(buildApp(container));
        await tester.pumpAndSettle();

        // 1. Open Server URL dialog and update URL.
        await tester.tap(find.byKey(const ValueKey('login_server_url_button')));
        await tester.pumpAndSettle();
        expect(find.byType(ServerUrlDialog), findsOneWidget);

        await tester.enterText(
          find.byKey(const ValueKey('server_url_input')),
          'http://192.168.1.99:4000/',
        );
        await tester.tap(find.byKey(const ValueKey('server_url_save_button')));
        await tester.pumpAndSettle();
        expect(
          container.read(serverConfigProvider).baseUrl,
          equals('http://192.168.1.99:4000'),
        );

        // 2. Open Password Reset dialog and complete two-step flow with devCode.
        await tester.tap(
          find.byKey(const ValueKey('login_forgot_password_button')),
        );
        await tester.pumpAndSettle();
        expect(find.byType(PasswordResetDialog), findsOneWidget);

        await tester.enterText(
          find.byKey(const ValueKey('reset_identifier_input')),
          'ali@example.com',
        );
        await tester.tap(find.byKey(const ValueKey('reset_request_button')));
        await tester.pumpAndSettle();
        expect(resetRequestedFor, equals('ali@example.com'));
        expect(find.textContaining('123456'), findsWidgets);

        await tester.enterText(
          find.byKey(const ValueKey('reset_code_input')),
          '123456',
        );
        await tester.enterText(
          find.byKey(const ValueKey('reset_new_password_input')),
          'NewPass123',
        );
        await tester.enterText(
          find.byKey(const ValueKey('reset_confirm_password_input')),
          'NewPass123',
        );
        await tester.tap(find.byKey(const ValueKey('reset_complete_button')));
        await tester.pumpAndSettle();
        expect(resetCompletedCode, equals('123456'));
        expect(find.byType(PasswordResetDialog), findsNothing);

        // 3. Open Register sheet, fill valid 4-part name, phone, email, password, and submit.
        await tester.ensureVisible(
          find.byKey(const ValueKey('login_register_button')),
        );
        await tester.tap(find.byKey(const ValueKey('login_register_button')));
        await tester.pumpAndSettle();
        expect(find.byType(RegisterSheet), findsOneWidget);

        await tester.enterText(
          find.byKey(const ValueKey('register_fullname_input')),
          'أحمد محمد علي حسن',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_phone_input')),
          '+20 100 123 4567',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_email_input')),
          'ahmed@example.com',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_password_input')),
          'Secret1234',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_confirm_password_input')),
          'Secret1234',
        );
        await tester.ensureVisible(
          find.byKey(const ValueKey('register_submit_button')),
        );
        await tester.tap(find.byKey(const ValueKey('register_submit_button')));
        await tester.pumpAndSettle();

        expect(registerPayload, isNotNull);
        expect(registerPayload!['phone'], equals('01001234567'));
        expect(registerPayload!['email'], equals('ahmed@example.com'));
        expect(
          container
              .read(routerProvider)
              .routerDelegate
              .currentConfiguration
              .uri
              .path,
          equals('/customer'),
        );

        // 4. Logout and sign in via LoginScreen form.
        await _pumpFuture(
          tester,
          container.read(authProvider.notifier).logout(),
        );

        await tester.enterText(
          find.byKey(const ValueKey('login_identifier_input')),
          'ali@example.com',
        );
        await tester.enterText(
          find.byKey(const ValueKey('login_password_input')),
          'NewPass123',
        );
        await tester.ensureVisible(
          find.byKey(const ValueKey('login_submit_button')),
        );
        await tester.tap(find.byKey(const ValueKey('login_submit_button')));
        await tester.pumpAndSettle();

        expect(lastLoginIdentifier, equals('ali@example.com'));
        expect(
          container
              .read(routerProvider)
              .routerDelegate
              .currentConfiguration
              .uri
              .path,
          equals('/customer'),
        );
      },
    );

    testWidgets(
      'AuthController updateAvatar and clearAvatar update user avatarUrl',
      (tester) async {
        String? uploadedImageData;
        var deletedAvatar = false;

        final adapter = _FakeHttpClientAdapter((options, _, _) async {
          switch (options.path) {
            case '/api/auth/me':
              return _jsonResponse(200, {
                'user': {
                  'id': 5,
                  'username': 'cust@layalin.test',
                  'email': 'cust@layalin.test',
                  'full_name': 'عمر خالد محمود حسن',
                  'phone': '01001234567',
                  'role': 'customer',
                  'avatar_url': '',
                },
              });
            case '/api/portal-visibility':
              return _jsonResponse(200, {
                'visibility': {
                  'staff': PortalVisibility.defaultStaff,
                  'client': PortalVisibility.defaultClient,
                },
              });
            case '/api/me/avatar':
              if (options.method == 'PUT') {
                uploadedImageData = (options.data as Map)['imageData']
                    ?.toString();
                return _jsonResponse(200, {
                  'user': {'id': 5, 'avatar_url': '/uploads/custom-avatar.png'},
                });
              }
              if (options.method == 'DELETE') {
                deletedAvatar = true;
                return _jsonResponse(200, {
                  'user': {'id': '5', 'avatar_url': ''},
                });
              }
              return _jsonResponse(405, {'error': 'Method not allowed'});
            default:
              return _jsonResponse(404, {'error': 'Not found'});
          }
        });

        final container = await createContainer(adapter);
        addTearDown(container.dispose);

        await tester.pumpWidget(buildApp(container));
        await tester.pumpAndSettle();

        final updated = await _pumpFuture(
          tester,
          container
              .read(authProvider.notifier)
              .updateAvatar('data:image/png;base64,AAAA'),
        );
        expect(uploadedImageData, equals('data:image/png;base64,AAAA'));
        expect(updated?.avatarUrl, equals('/uploads/custom-avatar.png'));
        expect(
          container.read(authProvider).value?.avatarUrl,
          equals('/uploads/custom-avatar.png'),
        );

        final cleared = await _pumpFuture(
          tester,
          container.read(authProvider.notifier).clearAvatar(),
        );
        expect(deletedAvatar, isTrue);
        expect(cleared?.avatarUrl, equals(''));
        expect(container.read(authProvider).value?.avatarUrl, equals(''));
      },
    );

    testWidgets(
      'RegisterSheet encodes <= 6 MB avatar to base64 Data URL and rejects > 6 MB',
      (tester) async {
        Map<String, dynamic>? capturedRegister;
        final smallPng = base64Decode(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        );
        final oversized = Uint8List(6 * 1024 * 1024 + 1);
        var returnOversized = true;

        final adapter = _FakeHttpClientAdapter((options, _, _) async {
          if (options.path == '/api/auth/me') {
            return _jsonResponse(200, {'user': null});
          }
          if (options.path == '/api/portal-visibility') {
            return _jsonResponse(200, {
              'visibility': {
                'staff': PortalVisibility.defaultStaff,
                'client': PortalVisibility.defaultClient,
              },
            });
          }
          if (options.path == '/api/auth/register') {
            capturedRegister = Map<String, dynamic>.from(options.data as Map);
            return _jsonResponse(201, {
              'user': {
                'id': 20,
                'username': capturedRegister!['email'],
                'email': capturedRegister!['email'],
                'full_name': capturedRegister!['fullName'],
                'phone': capturedRegister!['phone'],
                'role': 'customer',
                'avatar_url': '/uploads/avatar.png',
              },
            });
          }
          return _jsonResponse(404, {'error': 'Not found'});
        });

        final container = await createContainer(adapter);
        addTearDown(container.dispose);

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp(
              theme: buildLayalinTheme(Brightness.dark, fontFamily: 'Cairo'),
              locale: const Locale('ar'),
              supportedLocales: AppStrings.supportedLocales,
              localizationsDelegates: AppStrings.localizationsDelegates,
              home: Scaffold(
                body: RegisterSheet(
                  avatarPicker: () async => returnOversized
                      ? (bytes: oversized, ext: 'png')
                      : (bytes: smallPng, ext: 'png'),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Oversized > 6 MB shows validation error and does not attach avatarData.
        await tester.tap(
          find.byKey(const ValueKey('register_pick_avatar_button')),
        );
        await tester.pumpAndSettle();
        expect(
          find.text('حجم الصورة يجب ألا يتجاوز 6 ميجابايت.'),
          findsOneWidget,
        );

        // Valid <= 6 MB attaches data:image/png;base64,...
        returnOversized = false;
        await tester.tap(
          find.byKey(const ValueKey('register_pick_avatar_button')),
        );
        await tester.pumpAndSettle();

        await tester.enterText(
          find.byKey(const ValueKey('register_fullname_input')),
          'منى سعيد أحمد محمود',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_phone_input')),
          '01112345678',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_email_input')),
          'mona@example.com',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_password_input')),
          'Pass12345',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_confirm_password_input')),
          'Pass12345',
        );
        await tester.ensureVisible(
          find.byKey(const ValueKey('register_submit_button')),
        );
        await tester.tap(find.byKey(const ValueKey('register_submit_button')));
        await tester.pumpAndSettle();

        expect(capturedRegister, isNotNull);
        expect(
          capturedRegister!['avatarData'],
          equals('data:image/png;base64,${base64Encode(smallPng)}'),
        );
      },
    );

    test('ImageDataUrl sniffs PNG/JPEG/GIF/WEBP magic bytes and rejects invalid payloads', () {
      final png = base64Decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      );
      final jpeg = Uint8List.fromList([
        0xFF,
        0xD8,
        0xFF,
        0xE0,
        0x00,
        0x10,
        0x4A,
        0x46,
        0x49,
        0x46,
        0x00,
        0x01,
      ]);
      final gif = Uint8List.fromList([
        ...ascii.encode('GIF89a'),
        0x01,
        0x00,
        0x01,
        0x00,
        0x00,
        0x00,
      ]);
      final webp = Uint8List.fromList([
        ...ascii.encode('RIFF'),
        0x24,
        0x00,
        0x00,
        0x00,
        ...ascii.encode('WEBP'),
      ]);
      final pdf = Uint8List.fromList(
        ascii.encode('%PDF-1.4 fake image payload'),
      );

      // Sniffs magic bytes even when extension is missing or mismatched.
      expect(ImageDataUrl.detectImageMime(png), equals('image/png'));
      expect(
        ImageDataUrl.detectImageMime(png, fileName: 'mismatched.jpg'),
        equals('image/png'),
      );
      expect(
        ImageDataUrl.detectImageMime(jpeg, fileName: 'noext'),
        equals('image/jpeg'),
      );
      expect(ImageDataUrl.detectImageMime(gif), equals('image/gif'));
      expect(ImageDataUrl.detectImageMime(webp), equals('image/webp'));

      expect(
        ImageDataUrl.encode(webp, fileName: 'photo.jpg'),
        startsWith('data:image/webp;base64,'),
      );

      // Rejects invalid magic bytes even when filename has .png extension.
      expect(ImageDataUrl.detectImageMime(pdf, fileName: 'fake.png'), isNull);
      expect(
        () => ImageDataUrl.encode(pdf, fileName: 'fake.png'),
        throwsFormatException,
      );
    });

    testWidgets(
      'ServerUrlDialog Reset Default restores Android 10.0.2.2 URL on Android',
      (tester) async {
        final prefs = await SharedPreferences.getInstance();
        final androidConfig = ServerConfig(prefs, isAndroid: true);
        await androidConfig.setBaseUrl('http://192.168.1.50:4000');

        final container = ProviderContainer(
          overrides: [
            sharedPreferencesProvider.overrideWithValue(prefs),
            serverConfigProvider.overrideWithValue(androidConfig),
          ],
        );
        addTearDown(container.dispose);

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp(
              theme: buildLayalinTheme(Brightness.dark, fontFamily: 'Cairo'),
              locale: const Locale('en'),
              supportedLocales: AppStrings.supportedLocales,
              localizationsDelegates: AppStrings.localizationsDelegates,
              home: const Scaffold(body: ServerUrlDialog()),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('http://192.168.1.50:4000'), findsOneWidget);
        await tester.tap(find.byKey(const ValueKey('server_url_reset_button')));
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const ValueKey('server_url_save_button')));
        await tester.pumpAndSettle();

        expect(androidConfig.baseUrl, equals('http://10.0.2.2:3000'));
      },
    );

    testWidgets(
      'RegisterSheet sniffs PNG magic bytes despite missing/wrong extension and rejects non-image bytes',
      (tester) async {
        Map<String, dynamic>? capturedRegister;
        final smallPng = base64Decode(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        );
        final invalidBytes = Uint8List.fromList(
          ascii.encode('%PDF-1.4 invalid'),
        );
        var mode = 'invalid';

        final adapter = _FakeHttpClientAdapter((options, _, _) async {
          if (options.path == '/api/auth/me') {
            return _jsonResponse(200, {'user': null});
          }
          if (options.path == '/api/portal-visibility') {
            return _jsonResponse(200, {
              'visibility': {
                'staff': PortalVisibility.defaultStaff,
                'client': PortalVisibility.defaultClient,
              },
            });
          }
          if (options.path == '/api/auth/register') {
            capturedRegister = Map<String, dynamic>.from(options.data as Map);
            return _jsonResponse(201, {
              'user': {
                'id': 21,
                'username': capturedRegister!['email'],
                'email': capturedRegister!['email'],
                'full_name': capturedRegister!['fullName'],
                'phone': capturedRegister!['phone'],
                'role': 'customer',
              },
            });
          }
          return _jsonResponse(404, {'error': 'Not found'});
        });

        final container = await createContainer(adapter);
        addTearDown(container.dispose);

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp(
              theme: buildLayalinTheme(Brightness.dark, fontFamily: 'Cairo'),
              locale: const Locale('en'),
              supportedLocales: AppStrings.supportedLocales,
              localizationsDelegates: AppStrings.localizationsDelegates,
              home: Scaffold(
                body: RegisterSheet(
                  avatarPicker: () async => mode == 'invalid'
                      ? (bytes: invalidBytes, ext: 'png')
                      : (bytes: smallPng, ext: ''),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Non-image bytes renamed .png are rejected.
        await tester.tap(
          find.byKey(const ValueKey('register_pick_avatar_button')),
        );
        await tester.pumpAndSettle();
        expect(
          find.text(
            'Unsupported image format. Choose a JPG, PNG, WEBP, or GIF image.',
          ),
          findsOneWidget,
        );

        // PNG bytes with empty extension are sniffed as image/png.
        mode = 'png';
        await tester.tap(
          find.byKey(const ValueKey('register_pick_avatar_button')),
        );
        await tester.pumpAndSettle();

        await tester.enterText(
          find.byKey(const ValueKey('register_fullname_input')),
          'Ahmed Mohamed Ali Hassan',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_phone_input')),
          '01001234567',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_email_input')),
          'sniff@example.com',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_password_input')),
          'Secret1234',
        );
        await tester.enterText(
          find.byKey(const ValueKey('register_confirm_password_input')),
          'Secret1234',
        );
        await tester.ensureVisible(
          find.byKey(const ValueKey('register_submit_button')),
        );
        await tester.tap(find.byKey(const ValueKey('register_submit_button')));
        await tester.pumpAndSettle();

        expect(capturedRegister, isNotNull);
        expect(
          capturedRegister!['avatarData'],
          equals('data:image/png;base64,${base64Encode(smallPng)}'),
        );
      },
    );
  });
}
