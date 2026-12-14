import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:dio_cookie_manager/dio_cookie_manager.dart';
import 'package:path_provider/path_provider.dart';

import '../config/server_config.dart';
import 'api_exception.dart';

/// Lazily initializes a persistent file-backed [CookieJar] on first use.
class _LazyPersistCookieJar implements CookieJar {
  CookieJar? _delegate;
  Future<CookieJar>? _initializing;

  @override
  bool get ignoreExpires => false;

  Future<CookieJar> _resolve() {
    if (_delegate != null) {
      return Future.value(_delegate);
    }
    return _initializing ??= _init();
  }

  Future<CookieJar> _init() async {
    try {
      final supportDir = await getApplicationSupportDirectory();
      final cookieDir = Directory('${supportDir.path}/layalin_cookies');
      if (!cookieDir.existsSync()) {
        await cookieDir.create(recursive: true);
      }
      _delegate = PersistCookieJar(storage: FileStorage(cookieDir.path));
    } catch (_) {
      // Fallback to in-memory storage if platform channels are unavailable.
      _delegate = CookieJar();
    }
    return _delegate!;
  }

  @override
  Future<List<Cookie>> loadForRequest(Uri uri) async =>
      (await _resolve()).loadForRequest(uri);

  @override
  Future<void> saveFromResponse(Uri uri, List<Cookie> cookies) async =>
      (await _resolve()).saveFromResponse(uri, cookies);

  @override
  Future<void> delete(Uri uri, [bool withDomainSharedCookie = false]) async =>
      (await _resolve()).delete(uri, withDomainSharedCookie);

  @override
  Future<void> deleteAll() async => (await _resolve()).deleteAll();
}

/// Cookie-backed HTTP client communicating with the Layalin `/api/*` backend.
class ApiClient {
  /// Dynamic server URL configuration.
  final ServerConfig serverConfig;

  final CookieJar _cookieJar;
  final Dio _dio;

  /// Callback invoked whenever a request receives HTTP 401.
  void Function()? onUnauthorized;

  /// Callback invoked whenever a request receives a 403 portal-visibility block.
  void Function(String message)? onVisibilityBlocked;

  /// Creates an [ApiClient] with persistent cookie handling and safe error mapping.
  ApiClient({
    required this.serverConfig,
    CookieJar? cookieJar,
    HttpClientAdapter? httpClientAdapter,
    this.onUnauthorized,
    this.onVisibilityBlocked,
  })  : _cookieJar = cookieJar ?? _LazyPersistCookieJar(),
        _dio = Dio(
          BaseOptions(
            baseUrl: serverConfig.baseUrl,
            connectTimeout: const Duration(seconds: 15),
            receiveTimeout: const Duration(seconds: 30),
            sendTimeout: const Duration(seconds: 30),
            headers: const {'Accept': 'application/json'},
            validateStatus: (_) => true,
          ),
        ) {
    if (httpClientAdapter != null) {
      _dio.httpClientAdapter = httpClientAdapter;
    }

    // Keep baseUrl synced before CookieManager resolves request cookies, and
    // never emit browser Origin/Referer headers that trigger server CSRF checks.
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          options.baseUrl = serverConfig.baseUrl;
          options.headers.remove('origin');
          options.headers.remove('Origin');
          options.headers.remove('referer');
          options.headers.remove('Referer');
          handler.next(options);
        },
      ),
    );
    _dio.interceptors.add(CookieManager(_cookieJar));
  }

  /// Sends a `GET` request and decodes the JSON object response.
  Future<Map<String, dynamic>> getJson(
    String path, {
    Map<String, dynamic>? query,
  }) =>
      _requestJson('GET', path, query: query);

  /// Sends a `POST` request with optional [data] and decodes the JSON object response.
  Future<Map<String, dynamic>> postJson(String path, {Object? data}) =>
      _requestJson('POST', path, data: data);

  /// Sends a `PUT` request with optional [data] and decodes the JSON object response.
  Future<Map<String, dynamic>> putJson(String path, {Object? data}) =>
      _requestJson('PUT', path, data: data);

  /// Sends a `PATCH` request with optional [data] and decodes the JSON object response.
  Future<Map<String, dynamic>> patchJson(String path, {Object? data}) =>
      _requestJson('PATCH', path, data: data);

  /// Sends a `DELETE` request and decodes the JSON object response.
  Future<Map<String, dynamic>> deleteJson(String path) =>
      _requestJson('DELETE', path);

  /// Sends a `GET` request and returns raw response bytes (e.g. PNG QR or PDF).
  Future<Uint8List> getBytes(
    String path, {
    Map<String, dynamic>? query,
  }) =>
      _requestBytes('GET', path, query: query);

  /// Sends a `POST` request with optional [data] and returns raw response bytes.
  Future<Uint8List> postBytes(String path, {Object? data}) =>
      _requestBytes('POST', path, data: data);

  /// Clears all persisted session cookies (e.g. on logout).
  Future<void> clearCookies() => _cookieJar.deleteAll();

  Future<Map<String, dynamic>> _requestJson(
    String method,
    String path, {
    Map<String, dynamic>? query,
    Object? data,
  }) async {
    final response = await _send<dynamic>(
      method,
      path,
      query: query,
      data: data,
      responseType: ResponseType.json,
    );

    final body = response.data;
    if (body == null || (body is String && body.trim().isEmpty)) {
      return <String, dynamic>{};
    }
    if (body is Map<String, dynamic>) {
      return body;
    }
    if (body is Map) {
      return Map<String, dynamic>.from(body);
    }
    if (body is String) {
      try {
        final decoded = jsonDecode(body);
        if (decoded is Map) {
          return Map<String, dynamic>.from(decoded);
        }
      } on FormatException {
        // Handled uniformly below.
      }
    }

    throw ApiException(
      statusCode: response.statusCode,
      message: 'Unexpected non-JSON response from server.',
    );
  }

  Future<Uint8List> _requestBytes(
    String method,
    String path, {
    Map<String, dynamic>? query,
    Object? data,
  }) async {
    final response = await _send<List<int>>(
      method,
      path,
      query: query,
      data: data,
      responseType: ResponseType.bytes,
    );

    final body = response.data;
    if (body == null) {
      return Uint8List(0);
    }
    if (body is Uint8List) {
      return body;
    }
    return Uint8List.fromList(body);
  }

  Future<Response<T>> _send<T>(
    String method,
    String path, {
    Map<String, dynamic>? query,
    Object? data,
    required ResponseType responseType,
  }) async {
    final Response<T> response;
    try {
      response = await _dio.request<T>(
        path,
        data: data,
        queryParameters: query,
        options: Options(
          method: method,
          responseType: responseType,
        ),
      );
    } on DioException catch (err) {
      throw _mapDioException(err);
    }

    final statusCode = response.statusCode ?? 0;
    if (statusCode < 200 || statusCode >= 300) {
      final message = _extractErrorMessage(response.data, statusCode);
      throw _buildAndNotifyHttpError(statusCode, message);
    }
    return response;
  }

  ApiException _mapDioException(DioException err) {
    final response = err.response;
    if (response != null) {
      final statusCode = response.statusCode ?? 0;
      return _buildAndNotifyHttpError(
        statusCode,
        _extractErrorMessage(response.data, statusCode),
      );
    }

    final message = switch (err.type) {
      DioExceptionType.connectionTimeout ||
      DioExceptionType.sendTimeout ||
      DioExceptionType.receiveTimeout =>
        'Request timed out. Check your server connection.',
      DioExceptionType.connectionError =>
        'Unable to reach server. Check the server URL and network.',
      DioExceptionType.cancel => 'Request was cancelled.',
      _ =>
        (err.message != null && err.message!.trim().isNotEmpty)
            ? err.message!.trim()
            : 'Network error occurred.',
    };
    return ApiException(message: message);
  }

  ApiException _buildAndNotifyHttpError(int statusCode, String message) {
    final isUnauthorized = statusCode == 401;
    final isVisibilityBlocked =
        statusCode == 403 && message.contains('هذا القسم غير متاح');

    if (isUnauthorized) {
      onUnauthorized?.call();
    } else if (isVisibilityBlocked) {
      onVisibilityBlocked?.call(message);
    }

    return ApiException(
      statusCode: statusCode,
      message: message,
      isUnauthorized: isUnauthorized,
      isVisibilityBlocked: isVisibilityBlocked,
    );
  }

  String _extractErrorMessage(dynamic data, int statusCode) {
    if (data is Map) {
      final raw = data['error'] ?? data['message'];
      if (raw != null && raw.toString().trim().isNotEmpty) {
        return raw.toString().trim();
      }
    }

    String? text;
    if (data is List<int>) {
      text = utf8.decode(data, allowMalformed: true);
    } else if (data is String) {
      text = data;
    }

    if (text != null && text.trim().isNotEmpty) {
      final trimmed = text.trim();
      try {
        final decoded = jsonDecode(trimmed);
        if (decoded is Map) {
          final raw = decoded['error'] ?? decoded['message'];
          if (raw != null && raw.toString().trim().isNotEmpty) {
            return raw.toString().trim();
          }
        }
      } on FormatException {
        // Non-JSON body (e.g. HTML 502 Bad Gateway page).
      }

      final stripped = trimmed
          .replaceAll(RegExp(r'<[^>]*>'), ' ')
          .replaceAll(RegExp(r'\s+'), ' ')
          .trim();
      if (stripped.isNotEmpty) {
        return stripped.length > 180
            ? '${stripped.substring(0, 180)}...'
            : stripped;
      }
    }

    return 'Server returned HTTP $statusCode';
  }
}
