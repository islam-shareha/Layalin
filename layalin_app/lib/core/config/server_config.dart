import 'dart:io';

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:shared_preferences/shared_preferences.dart';

/// Persists and normalizes the Layalin backend base URL across sessions.
class ServerConfig {
  /// SharedPreferences key used to store the normalized server base URL.
  static const String storageKey = 'layalin_server_base_url';

  final SharedPreferences _prefs;
  final bool _isAndroid;

  /// Creates a [ServerConfig] backed by [SharedPreferences].
  ServerConfig(this._prefs, {bool? isAndroid})
    : _isAndroid = isAndroid ?? (!kIsWeb && Platform.isAndroid);

  /// Returns the default backend URL for this [ServerConfig]'s platform.
  String get platformDefaultBaseUrl => defaultBaseUrl(isAndroid: _isAndroid);

  /// Returns the currently configured base URL, or the platform default.
  String get baseUrl {
    final stored = _prefs.getString(storageKey);
    if (stored != null && stored.trim().isNotEmpty) {
      try {
        return normalizeUrl(stored);
      } on FormatException {
        // Fall back to default if persisted data is malformed.
      }
    }
    return defaultBaseUrl(isAndroid: _isAndroid);
  }

  /// Validates, normalizes, and persists [rawUrl] to local storage.
  Future<void> setBaseUrl(String rawUrl) async {
    final normalized = normalizeUrl(rawUrl);
    await _prefs.setString(storageKey, normalized);
  }

  /// Validates and normalizes a user-provided HTTP/HTTPS server URL.
  static String normalizeUrl(String rawUrl) {
    final trimmed = rawUrl.trim();
    if (trimmed.isEmpty || RegExp(r'\s').hasMatch(trimmed)) {
      throw const FormatException('Invalid server URL');
    }

    final uri = Uri.tryParse(trimmed);
    if (uri == null ||
        (uri.scheme != 'http' && uri.scheme != 'https') ||
        uri.host.isEmpty ||
        uri.hasQuery ||
        uri.hasFragment ||
        uri.userInfo.isNotEmpty) {
      throw const FormatException(
        'Server URL must be a valid http or https address',
      );
    }

    final cleanPath = uri.path.replaceFirst(RegExp(r'/+$'), '');
    return uri.replace(path: cleanPath).toString();
  }

  /// Optional compile-time override via `--dart-define=LAYALIN_BASE_URL=...`.
  static const String _envBaseUrl = String.fromEnvironment('LAYALIN_BASE_URL');

  /// Returns the default backend URL for the current platform.
  static String defaultBaseUrl({bool isAndroid = false}) {
    if (_envBaseUrl.trim().isNotEmpty) {
      try {
        return normalizeUrl(_envBaseUrl);
      } on FormatException {
        // Ignore invalid compile-time override and fall back to platform default.
      }
    }
    return isAndroid ? 'http://192.168.1.7:3000' : 'http://localhost:3000';
  }
}
