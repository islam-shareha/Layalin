import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../network/providers.dart';

/// Manages and persists the active AR/EN [Locale] (Arabic RTL default).
class LocaleNotifier extends Notifier<Locale> {
  /// SharedPreferences key matching `public/js/i18n.js` (`layali_lang`).
  static const String storageKey = 'layali_lang';

  @override
  Locale build() {
    final prefs = ref.watch(sharedPreferencesProvider);
    final stored = prefs.getString(storageKey);
    return stored == 'en' ? const Locale('en') : const Locale('ar');
  }

  /// Updates and persists the active [Locale] (`ar` or `en`).
  Future<void> setLocale(Locale locale) async {
    final normalized = locale.languageCode == 'en'
        ? const Locale('en')
        : const Locale('ar');
    state = normalized;
    final prefs = ref.read(sharedPreferencesProvider);
    await prefs.setString(storageKey, normalized.languageCode);
  }

  /// Toggles between Arabic (`ar`) and English (`en`).
  Future<void> toggleLocale() => setLocale(
    state.languageCode == 'ar' ? const Locale('en') : const Locale('ar'),
  );
}

/// Riverpod provider exposing the persisted [Locale].
final localeProvider = NotifierProvider<LocaleNotifier, Locale>(
  LocaleNotifier.new,
);
