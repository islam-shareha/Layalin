import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:layalin_app/core/auth/models.dart';
import 'package:layalin_app/core/l10n/app_strings.dart';
import 'package:layalin_app/core/l10n/locale_provider.dart';
import 'package:layalin_app/core/network/api_client.dart';
import 'package:layalin_app/core/network/api_exception.dart';
import 'package:layalin_app/core/network/providers.dart';
import 'package:layalin_app/core/theme/layalin_theme.dart';
import 'package:layalin_app/core/widgets/adaptive_shell.dart';
import 'package:layalin_app/core/widgets/async_state_view.dart';
import 'package:layalin_app/core/widgets/kpi_card.dart';
import 'package:layalin_app/core/widgets/pdf_download_button.dart';
import 'package:layalin_app/core/widgets/status_badge.dart';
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

final Uint8List _validPng = Uint8List.fromList(<int>[
  0x89,
  0x50,
  0x4E,
  0x47,
  0x0D,
  0x0A,
  0x1A,
  0x0A,
  0x00,
  0x00,
  0x00,
  0x0D,
  0x49,
  0x48,
  0x44,
  0x52,
]);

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

  Widget wrapWithApp(ProviderContainer container, Widget child, {Size? size}) {
    return UncontrolledProviderScope(
      container: container,
      child: Consumer(
        builder: (context, ref, _) {
          final themeMode = ref.watch(themeModeProvider);
          final locale = ref.watch(localeProvider);
          final app = MaterialApp(
            theme: buildLayalinTheme(Brightness.light, fontFamily: 'Cairo'),
            darkTheme: buildLayalinTheme(Brightness.dark, fontFamily: 'Cairo'),
            themeMode: themeMode,
            locale: locale,
            supportedLocales: AppStrings.supportedLocales,
            localizationsDelegates: AppStrings.localizationsDelegates,
            home: child,
          );
          if (size == null) return app;
          return MediaQuery(
            data: MediaQueryData(size: size),
            child: SizedBox(width: size.width, height: size.height, child: app),
          );
        },
      ),
    );
  }

  final sampleDestinations = <NavDestinationItem>[
    const NavDestinationItem(
      id: 'bookings',
      label: 'Bookings',
      icon: Icons.event_note_outlined,
      badgeCount: 3,
    ),
    const NavDestinationItem(
      id: 'qr',
      label: 'QR Check-in',
      icon: Icons.qr_code_scanner,
    ),
    const NavDestinationItem(
      id: 'offers',
      label: 'Offers',
      icon: Icons.local_offer_outlined,
    ),
    const NavDestinationItem(
      id: 'crm',
      label: 'CRM',
      icon: Icons.people_outline,
      badgeCount: 1,
    ),
    const NavDestinationItem(
      id: 'reports',
      label: 'Reports',
      icon: Icons.bar_chart_outlined,
    ),
  ];

  _FakeHttpClientAdapter authenticatedAdapter({
    AppUser? user,
    List<String>? recordedCalls,
  }) {
    final activeUser =
        user ??
        const AppUser(
          id: 7,
          username: 'staff_user',
          email: 'staff@layalin.com',
          fullName: 'Sara Ahmed Hassan Ali',
          phone: '01001234567',
          role: UserRole.staff,
        );
    return _FakeHttpClientAdapter((options, stream, _) async {
      recordedCalls?.add('${options.method} ${options.path}');
      if (options.path == '/api/auth/me') {
        return _jsonResponse(200, {'user': activeUser.toJson()});
      }
      if (options.path == '/api/me/avatar' && options.method == 'PUT') {
        return _jsonResponse(200, {
          'user': activeUser
              .copyWith(
                avatarUrl: 'data:image/png;base64,${base64Encode(_validPng)}',
              )
              .toJson(),
        });
      }
      if (options.path == '/api/me/avatar' && options.method == 'DELETE') {
        return _jsonResponse(200, {'ok': true});
      }
      if (options.path == '/api/auth/logout') {
        return _jsonResponse(200, {'ok': true});
      }
      if (options.path == '/api/reports/export.pdf') {
        return ResponseBody.fromBytes(
          utf8.encode('%PDF-1.4\n%Layalin'),
          200,
          headers: const {
            Headers.contentTypeHeader: ['application/pdf'],
          },
        );
      }
      return _jsonResponse(404, {'error': 'Not found'});
    });
  }

  testWidgets(
    'AdaptiveShell renders NavigationBar on 375px width and NavigationRail on 1024px width',
    (tester) async {
      final adapter = authenticatedAdapter();
      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      var selected = 'bookings';

      // Mobile width: 375px
      tester.view.physicalSize = const Size(375, 812);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(
        wrapWithApp(
          container,
          StatefulBuilder(
            builder: (context, setState) {
              return AdaptiveShell(
                title: 'Staff Portal',
                destinations: sampleDestinations,
                selectedId: selected,
                onSelect: (id) => setState(() => selected = id),
                body: Center(child: Text('Body:$selected')),
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(NavigationBar), findsOneWidget);
      expect(find.byType(NavigationRail), findsNothing);
      // Capped at 4 primary items on mobile NavigationBar.
      expect(
        find.descendant(
          of: find.byType(NavigationBar),
          matching: find.byType(NavigationDestination),
        ),
        findsNWidgets(4),
      );
      expect(find.text('Body:bookings'), findsOneWidget);

      // Selecting destination via NavigationBar updates active view.
      await tester.tap(find.text('QR Check-in'));
      await tester.pumpAndSettle();
      expect(find.text('Body:qr'), findsOneWidget);

      // Drawer lists all 5 destinations including 'Reports'.
      await tester.tap(find.byTooltip('Open navigation menu'));
      await tester.pumpAndSettle();
      expect(find.byType(Drawer), findsOneWidget);
      expect(
        find.descendant(
          of: find.byType(Drawer),
          matching: find.text('Reports'),
        ),
        findsOneWidget,
      );
      await tester.tap(
        find.descendant(
          of: find.byType(Drawer),
          matching: find.text('Reports'),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Body:reports'), findsOneWidget);

      // Desktop width: 1024px
      tester.view.physicalSize = const Size(1024, 768);
      await tester.pumpAndSettle();

      expect(find.byType(NavigationRail), findsOneWidget);
      expect(find.byType(NavigationBar), findsNothing);
      final rail = tester.widget<NavigationRail>(find.byType(NavigationRail));
      expect(rail.destinations.length, equals(5));
      expect(rail.extended, isFalse);

      // Toggle collapsible rail expansion.
      await tester.tap(find.byKey(const ValueKey('shell_rail_toggle')));
      await tester.pumpAndSettle();
      final expandedRail = tester.widget<NavigationRail>(
        find.byType(NavigationRail),
      );
      expect(expandedRail.extended, isTrue);
    },
  );

  testWidgets(
    'AdaptiveShell renders empty state safely when destinations has 0 or 1 items without NavigationBar assertion',
    (tester) async {
      final adapter = authenticatedAdapter();
      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      tester.view.physicalSize = const Size(375, 812);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      // 0 destinations -> clean empty state, no NavigationBar/NavigationRail
      await tester.pumpWidget(
        wrapWithApp(
          container,
          AdaptiveShell(
            destinations: const [],
            selectedId: null,
            onSelect: (_) {},
            body: const Text('Should be replaced by empty state'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(find.byType(NavigationBar), findsNothing);
      expect(find.byType(NavigationRail), findsNothing);
      expect(find.byKey(const ValueKey('shell_empty_state')), findsOneWidget);

      // 1 destination -> renders body safely without NavigationBar assertion
      await tester.pumpWidget(
        wrapWithApp(
          container,
          AdaptiveShell(
            destinations: const [
              NavDestinationItem(
                id: 'only',
                label: 'Only Section',
                icon: Icons.dashboard_outlined,
              ),
            ],
            selectedId: 'only',
            onSelect: (_) {},
            body: const Center(child: Text('Single section body')),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(find.byType(NavigationBar), findsNothing);
      expect(find.text('Single section body'), findsOneWidget);
    },
  );

  testWidgets(
    'AdaptiveShell top bar supports theme/locale toggles, server settings, and avatar menu',
    (tester) async {
      final calls = <String>[];
      final adapter = authenticatedAdapter(recordedCalls: calls);
      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      tester.view.physicalSize = const Size(1024, 768);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(
        wrapWithApp(
          container,
          AdaptiveShell(
            destinations: sampleDestinations,
            selectedId: 'bookings',
            onSelect: (_) {},
            avatarPicker: () async => (bytes: _validPng, ext: 'png'),
            body: const SizedBox.shrink(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Default Arabic RTL & dark theme.
      expect(container.read(localeProvider).languageCode, equals('ar'));
      expect(container.read(themeModeProvider), equals(ThemeMode.dark));

      await tester.tap(find.byKey(const ValueKey('shell_lang_toggle')));
      await tester.pumpAndSettle();
      expect(container.read(localeProvider).languageCode, equals('en'));

      await tester.tap(find.byKey(const ValueKey('shell_theme_toggle')));
      await tester.pumpAndSettle();
      expect(container.read(themeModeProvider), equals(ThemeMode.light));

      // Open ServerUrlDialog from shell.
      await tester.tap(find.byKey(const ValueKey('shell_server_settings')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('server_url_input')), findsOneWidget);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();

      // Upload avatar via avatar menu.
      await tester.tap(find.byKey(const ValueKey('shell_avatar_menu')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('shell_upload_avatar')));
      await tester.pumpAndSettle();
      expect(calls, contains('PUT /api/me/avatar'));

      // Remove avatar now available.
      await tester.tap(find.byKey(const ValueKey('shell_avatar_menu')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('shell_remove_avatar')));
      await tester.pumpAndSettle();
      expect(calls, contains('DELETE /api/me/avatar'));

      // Logout button.
      await tester.tap(find.byKey(const ValueKey('shell_logout_button')));
      await tester.pumpAndSettle();
      expect(calls, contains('POST /api/auth/logout'));
    },
  );

  testWidgets(
    'Shared widgets KpiCard, StatusBadge, AsyncStateView, and PdfDownloadButton work',
    timeout: const Timeout(Duration(seconds: 10)),
    (tester) async {
      final tempDir = await tester.runAsync(
        () => Directory.systemTemp.createTemp('layalin_pdf_test_'),
      );
      if (tempDir == null) {
        fail('Failed to create temp dir');
      }
      addTearDown(() async {
        await tester.runAsync(() async {
          if (tempDir.existsSync()) {
            await tempDir.delete(recursive: true);
          }
        });
      });

      final adapter = authenticatedAdapter();
      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      File? downloadedFile;
      var retried = false;

      await tester.pumpWidget(
        wrapWithApp(
          container,
          Scaffold(
            body: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const KpiCard(
                    title: 'Total Revenue',
                    value: '45,000 EGP',
                    subtitle: '+12% this month',
                    icon: Icons.payments_outlined,
                  ),
                  const SizedBox(height: 8),
                  const Wrap(
                    spacing: 8,
                    children: [
                      StatusBadge(status: 'approved'),
                      StatusBadge(status: 'pending_manager'),
                      StatusBadge(status: 'pending_staff'),
                      StatusBadge(status: 'rejected'),
                    ],
                  ),
                  const SizedBox(height: 8),
                  AsyncStateView<List<String>>(
                    value: AsyncValue.error(
                      const ApiException(message: 'Network timeout'),
                      StackTrace.empty,
                    ),
                    onRetry: () => retried = true,
                    builder: (items) => Text(items.join(',')),
                  ),
                  const SizedBox(height: 8),
                  PdfDownloadButton(
                    path: '/api/reports/export.pdf',
                    fileName: 'report.pdf',
                    tempDirectoryOverride: tempDir,
                    onFileReady: (file, name) async {
                      downloadedFile = file;
                    },
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Total Revenue'), findsOneWidget);
      expect(find.text('45,000 EGP'), findsOneWidget);
      expect(find.byType(StatusBadge), findsNWidgets(4));
      expect(find.text('Network timeout'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('async_state_retry_button')));
      await tester.pump();
      expect(retried, isTrue);

      await tester.ensureVisible(find.byType(PdfDownloadButton));
      await tester.tap(find.byType(PdfDownloadButton));
      await tester.pump();
      for (
        var i = 0;
        i < 100 &&
            (downloadedFile == null ||
                find.byType(CircularProgressIndicator).evaluate().isNotEmpty);
        i++
      ) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 20)),
        );
        await tester.pump(const Duration(milliseconds: 20));
      }
      await tester.pumpAndSettle();

      expect(downloadedFile, isNotNull);
      expect(downloadedFile!.existsSync(), isTrue);
      final downloadedText = await tester.runAsync(
        () async => utf8.decode(await downloadedFile!.readAsBytes()),
      );
      expect(downloadedText, equals('%PDF-1.4\n%Layalin'));
    },
  );

  testWidgets(
    'AdaptiveShell caches decoded data:image avatar MemoryImage identity across rebuilds',
    (tester) async {
      final dataUrl = 'data:image/png;base64,${base64Encode(_validPng)}';
      final userWithAvatar = AppUser(
        id: 42,
        username: 'avatar_user',
        email: 'avatar@layalin.com',
        fullName: 'Layalin User',
        phone: '01001234567',
        role: UserRole.staff,
        avatarUrl: dataUrl,
      );
      final adapter = authenticatedAdapter(user: userWithAvatar);
      final container = await createContainer(adapter);
      addTearDown(container.dispose);

      var selected = 'bookings';

      tester.view.physicalSize = const Size(1024, 768);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(
        wrapWithApp(
          container,
          StatefulBuilder(
            builder: (context, setState) {
              return AdaptiveShell(
                title: 'Portal',
                destinations: sampleDestinations,
                selectedId: selected,
                onSelect: (id) => setState(() => selected = id),
                body: Center(child: Text('Body:$selected')),
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      final topBarAvatarFinder = find.descendant(
        of: find.byKey(const ValueKey('shell_avatar_menu')),
        matching: find.byType(CircleAvatar),
      );
      expect(topBarAvatarFinder, findsOneWidget);

      final initialProvider = tester
          .widget<CircleAvatar>(topBarAvatarFinder)
          .backgroundImage;
      expect(initialProvider, isA<MemoryImage>());

      // Trigger rebuilds via destination change, rail toggle, theme, and locale.
      await tester.tap(find.text('QR Check-in'));
      await tester.pumpAndSettle();
      expect(
        identical(
          tester.widget<CircleAvatar>(topBarAvatarFinder).backgroundImage,
          initialProvider,
        ),
        isTrue,
      );

      await tester.tap(find.byKey(const ValueKey('shell_rail_toggle')));
      await tester.pumpAndSettle();
      expect(
        identical(
          tester.widget<CircleAvatar>(topBarAvatarFinder).backgroundImage,
          initialProvider,
        ),
        isTrue,
      );

      await tester.tap(find.byKey(const ValueKey('shell_theme_toggle')));
      await tester.pumpAndSettle();
      expect(
        identical(
          tester.widget<CircleAvatar>(topBarAvatarFinder).backgroundImage,
          initialProvider,
        ),
        isTrue,
      );

      await tester.tap(find.byKey(const ValueKey('shell_lang_toggle')));
      await tester.pumpAndSettle();
      expect(
        identical(
          tester.widget<CircleAvatar>(topBarAvatarFinder).backgroundImage,
          initialProvider,
        ),
        isTrue,
      );

      // Switch to mobile width and open Drawer; drawer avatar should reuse the cached MemoryImage.
      tester.view.physicalSize = const Size(375, 812);
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Open navigation menu'));
      await tester.pumpAndSettle();

      final drawerAvatarFinder = find.descendant(
        of: find.byType(Drawer),
        matching: find.byType(CircleAvatar),
      );
      expect(drawerAvatarFinder, findsOneWidget);
      expect(
        identical(
          tester.widget<CircleAvatar>(drawerAvatarFinder).backgroundImage,
          initialProvider,
        ),
        isTrue,
      );
    },
  );
}
