import 'package:cookie_jar/cookie_jar.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../config/server_config.dart';
import 'api_client.dart';

/// Must be overridden at app startup with the initialized [SharedPreferences] instance.
final sharedPreferencesProvider = Provider<SharedPreferences>(
  (ref) => throw UnimplementedError(
    'sharedPreferencesProvider must be overridden before reading.',
  ),
);

/// Optional override for cookie storage (useful for tests or pre-initialized jars).
final cookieJarProvider = Provider<CookieJar?>((ref) => null);

/// Provides the persistent [ServerConfig].
final serverConfigProvider = Provider<ServerConfig>(
  (ref) => ServerConfig(ref.watch(sharedPreferencesProvider)),
);

/// Provides the singleton cookie-backed [ApiClient].
final apiClientProvider = Provider<ApiClient>(
  (ref) => ApiClient(
    serverConfig: ref.watch(serverConfigProvider),
    cookieJar: ref.watch(cookieJarProvider),
  ),
);
