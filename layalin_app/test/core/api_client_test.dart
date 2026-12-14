import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:layalin_app/core/config/server_config.dart';
import 'package:layalin_app/core/network/api_client.dart';
import 'package:layalin_app/core/network/api_exception.dart';
import 'package:layalin_app/core/network/providers.dart';
import 'package:shared_preferences/shared_preferences.dart';

typedef _AdapterHandler = Future<ResponseBody> Function(
  RequestOptions options,
  Stream<Uint8List>? requestStream,
  Future<void>? cancelFuture,
);

class _FakeHttpClientAdapter implements HttpClientAdapter {
  _FakeHttpClientAdapter(this.handler);

  final _AdapterHandler handler;
  final List<RequestOptions> capturedRequests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    capturedRequests.add(options);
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

void main() {
  late Directory tempCookieDir;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    tempCookieDir = await Directory.systemTemp.createTemp(
      'layalin_cookie_test_',
    );
  });

  tearDown(() async {
    if (tempCookieDir.existsSync()) {
      await tempCookieDir.delete(recursive: true);
    }
  });

  Future<({ServerConfig config, PersistCookieJar jar})> createDeps() async {
    final prefs = await SharedPreferences.getInstance();
    final config = ServerConfig(prefs, isAndroid: false);
    final jar = PersistCookieJar(storage: FileStorage(tempCookieDir.path));
    return (config: config, jar: jar);
  }

  group('ApiClient', () {
    test('ApiClient maps 401, 403 visibility, and non-JSON HTML error bodies cleanly', () async {
      final deps = await createDeps();
      var unauthorizedCalls = 0;
      String? visibilityMessage;

      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        switch (options.path) {
          case '/api/unauth':
            return _jsonResponse(401, {'error': 'يجب تسجيل الدخول أولاً.'});
          case '/api/hidden':
            return _jsonResponse(403, {'error': 'هذا القسم غير متاح'});
          case '/api/gateway':
            return ResponseBody.fromString(
              '<html>Bad Gateway</html>',
              502,
              headers: {
                Headers.contentTypeHeader: ['text/html'],
              },
            );
          default:
            return _jsonResponse(404, {'error': 'Not found'});
        }
      });

      final client = ApiClient(
        serverConfig: deps.config,
        cookieJar: deps.jar,
        httpClientAdapter: adapter,
        onUnauthorized: () => unauthorizedCalls++,
        onVisibilityBlocked: (msg) => visibilityMessage = msg,
      );

      await expectLater(
        () => client.getJson('/api/unauth'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.statusCode, 'statusCode', 401)
              .having((e) => e.isUnauthorized, 'isUnauthorized', isTrue)
              .having(
                (e) => e.isVisibilityBlocked,
                'isVisibilityBlocked',
                isFalse,
              )
              .having((e) => e.message, 'message', 'يجب تسجيل الدخول أولاً.'),
        ),
      );
      expect(unauthorizedCalls, equals(1));

      await expectLater(
        () => client.getJson('/api/hidden'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.statusCode, 'statusCode', 403)
              .having((e) => e.isUnauthorized, 'isUnauthorized', isFalse)
              .having(
                (e) => e.isVisibilityBlocked,
                'isVisibilityBlocked',
                isTrue,
              )
              .having((e) => e.message, 'message', 'هذا القسم غير متاح'),
        ),
      );
      expect(visibilityMessage, equals('هذا القسم غير متاح'));

      await expectLater(
        () => client.getJson('/api/gateway'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.statusCode, 'statusCode', 502)
              .having((e) => e.isUnauthorized, 'isUnauthorized', isFalse)
              .having(
                (e) => e.isVisibilityBlocked,
                'isVisibilityBlocked',
                isFalse,
              )
              .having((e) => e.message, 'message', isNotEmpty),
        ),
      );
    });

    test(
      'non-visibility 403 error does not flag isVisibilityBlocked',
      () async {
        final deps = await createDeps();
        String? visibilityMessage;
        final adapter = _FakeHttpClientAdapter((_, _, _) async {
          return _jsonResponse(403, {
            'error': 'غير مصرح لك بالوصول لهذه العملية.',
          });
        });

        final client = ApiClient(
          serverConfig: deps.config,
          cookieJar: deps.jar,
          httpClientAdapter: adapter,
          onVisibilityBlocked: (msg) => visibilityMessage = msg,
        );

        await expectLater(
          () => client.postJson('/api/staff/action', data: {'ok': true}),
          throwsA(
            isA<ApiException>()
                .having((e) => e.statusCode, 'statusCode', 403)
                .having(
                  (e) => e.isVisibilityBlocked,
                  'isVisibilityBlocked',
                  isFalse,
                )
                .having(
                  (e) => e.message,
                  'message',
                  'غير مصرح لك بالوصول لهذه العملية.',
                ),
          ),
        );
        expect(visibilityMessage, isNull);
      },
    );

    test('persists layali_sid cookie across requests and omits Origin/Referer', () async {
      final deps = await createDeps();
      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        if (options.path == '/api/auth/login') {
          return _jsonResponse(
            200,
            {
              'user': {'id': '1', 'role': 'customer'},
            },
            headers: {
              'set-cookie': [
                'layali_sid=secret_session_123; Path=/; HttpOnly; SameSite=Lax',
              ],
            },
          );
        }
        return _jsonResponse(200, {'seenCookie': options.headers['cookie']});
      });

      final client = ApiClient(
        serverConfig: deps.config,
        cookieJar: deps.jar,
        httpClientAdapter: adapter,
      );

      await client.postJson(
        '/api/auth/login',
        data: {'email': 'a@b.com', 'password': 'x'},
      );
      final me = await client.getJson('/api/auth/me');

      expect(me['seenCookie'], contains('layali_sid=secret_session_123'));
      for (final req in adapter.capturedRequests) {
        expect(req.headers.containsKey('origin'), isFalse);
        expect(req.headers.containsKey('Origin'), isFalse);
        expect(req.headers.containsKey('referer'), isFalse);
        expect(req.headers.containsKey('Referer'), isFalse);
      }

      await client.clearCookies();
      final afterClear = await client.getJson('/api/auth/me');
      expect(
        afterClear['seenCookie']?.toString() ?? '',
        isNot(contains('layali_sid')),
      );
    });

    test('supports all JSON verbs, query params, and dynamic ServerConfig baseUrl updates', () async {
      final deps = await createDeps();
      final adapter = _FakeHttpClientAdapter((options, _, _) async {
        return _jsonResponse(200, {
          'method': options.method,
          'baseUrl': options.baseUrl,
          'query': options.queryParameters,
        });
      });

      final client = ApiClient(
        serverConfig: deps.config,
        cookieJar: deps.jar,
        httpClientAdapter: adapter,
      );

      final getRes = await client.getJson('/api/events', query: {'limit': 10});
      expect(getRes['method'], equals('GET'));
      expect(getRes['query'], equals({'limit': 10}));
      expect(getRes['baseUrl'], equals('http://localhost:3000'));

      await deps.config.setBaseUrl('http://192.168.1.50:4000/');
      final putRes = await client.putJson('/api/item', data: {'name': 'A'});
      final patchRes = await client.patchJson('/api/item', data: {'name': 'B'});
      final delRes = await client.deleteJson('/api/item');

      expect(putRes['method'], equals('PUT'));
      expect(putRes['baseUrl'], equals('http://192.168.1.50:4000'));
      expect(patchRes['method'], equals('PATCH'));
      expect(delRes['method'], equals('DELETE'));
    });

    test(
      'getBytes and postBytes return bytes and map non-2xx JSON errors',
      () async {
        final deps = await createDeps();
        final pngStub = Uint8List.fromList([137, 80, 78, 71]);
        final pdfStub = Uint8List.fromList(utf8.encode('%PDF-1.4'));

        final adapter = _FakeHttpClientAdapter((options, _, _) async {
          if (options.path == '/api/passes/1/qr.png') {
            return ResponseBody.fromBytes(
              pngStub,
              200,
              headers: {
                Headers.contentTypeHeader: ['image/png'],
              },
            );
          }
          if (options.path == '/api/pdf/offer-draft') {
            return ResponseBody.fromBytes(
              pdfStub,
              200,
              headers: {
                Headers.contentTypeHeader: ['application/pdf'],
              },
            );
          }
          return _jsonResponse(403, {
            'error': 'هذا القسم غير متاح حالياً بقرار الإدارة.',
          });
        });

        final client = ApiClient(
          serverConfig: deps.config,
          cookieJar: deps.jar,
          httpClientAdapter: adapter,
        );

        final qrBytes = await client.getBytes(
          '/api/passes/1/qr.png',
          query: {'dl': 1},
        );
        expect(qrBytes, equals(pngStub));

        final pdfBytes = await client.postBytes(
          '/api/pdf/offer-draft',
          data: {'id': 5},
        );
        expect(pdfBytes, equals(pdfStub));

        await expectLater(
          () => client.getBytes('/api/passes/99/pdf'),
          throwsA(
            isA<ApiException>()
                .having((e) => e.statusCode, 'statusCode', 403)
                .having(
                  (e) => e.isVisibilityBlocked,
                  'isVisibilityBlocked',
                  isTrue,
                )
                .having(
                  (e) => e.message,
                  'message',
                  'هذا القسم غير متاح حالياً بقرار الإدارة.',
                ),
          ),
        );
      },
    );

    test(
      'maps Dio connection timeouts and network errors to ApiException',
      () async {
        final deps = await createDeps();
        final adapter = _FakeHttpClientAdapter((options, _, _) async {
          throw DioException(
            requestOptions: options,
            type: DioExceptionType.connectionTimeout,
            message: 'Connection timed out',
          );
        });

        final client = ApiClient(
          serverConfig: deps.config,
          cookieJar: deps.jar,
          httpClientAdapter: adapter,
        );

        await expectLater(
          () => client.getJson('/api/health'),
          throwsA(
            isA<ApiException>()
                .having((e) => e.statusCode, 'statusCode', isNull)
                .having((e) => e.message, 'message', isNotEmpty),
          ),
        );
      },
    );

    test('Riverpod providers expose ServerConfig and ApiClient', () async {
      final prefs = await SharedPreferences.getInstance();
      final jar = PersistCookieJar(storage: FileStorage(tempCookieDir.path));
      final container = ProviderContainer(
        overrides: [
          sharedPreferencesProvider.overrideWithValue(prefs),
          cookieJarProvider.overrideWithValue(jar),
        ],
      );
      addTearDown(container.dispose);

      final config = container.read(serverConfigProvider);
      final client = container.read(apiClientProvider);

      expect(config.baseUrl, equals(ServerConfig.defaultBaseUrl()));
      expect(client, isA<ApiClient>());
    });
  });
}
