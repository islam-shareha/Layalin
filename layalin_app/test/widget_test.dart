import 'dart:convert';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:layalin_app/app.dart';
import 'package:layalin_app/core/network/api_client.dart';
import 'package:layalin_app/core/network/providers.dart';
import 'package:layalin_app/features/auth/presentation/login_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _SmokeAdapter implements HttpClientAdapter {
  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    return ResponseBody.fromString(
      jsonEncode({'error': 'Unauthorized'}),
      401,
      headers: const {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  testWidgets('LayalinApp renders LoginScreen when unauthenticated', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          sharedPreferencesProvider.overrideWithValue(prefs),
          cookieJarProvider.overrideWithValue(CookieJar()),
          apiClientProvider.overrideWith(
            (ref) => ApiClient(
              serverConfig: ref.watch(serverConfigProvider),
              cookieJar: ref.watch(cookieJarProvider),
              httpClientAdapter: _SmokeAdapter(),
            ),
          ),
          ...buildLayalinShellOverrides().cast(),
        ],
        child: const LayalinApp(),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byType(LoginScreen), findsOneWidget);
  });
}
