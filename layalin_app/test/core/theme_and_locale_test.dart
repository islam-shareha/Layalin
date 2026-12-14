import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:layalin_app/core/l10n/app_strings.dart';
import 'package:layalin_app/core/l10n/locale_provider.dart';
import 'package:layalin_app/core/network/providers.dart';
import 'package:layalin_app/core/theme/layalin_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets(
    'Dark default theme matches #090812 and Locale switches RTL/LTR',
    (tester) async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();

      late BuildContext capturedContext;

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            sharedPreferencesProvider.overrideWithValue(prefs),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              final themeMode = ref.watch(themeModeProvider);
              final locale = ref.watch(localeProvider);
              return MaterialApp(
                theme: buildLayalinTheme(Brightness.light, fontFamily: 'Cairo'),
                darkTheme: buildLayalinTheme(
                  Brightness.dark,
                  fontFamily: 'Cairo',
                ),
                themeMode: themeMode,
                locale: locale,
                supportedLocales: AppStrings.supportedLocales,
                localizationsDelegates: AppStrings.localizationsDelegates,
                home: Builder(
                  builder: (innerContext) {
                    capturedContext = innerContext;
                    final strings = AppStrings.of(innerContext);
                    return Scaffold(
                      body: Column(
                        children: [
                          Text(strings.t('sign_in')),
                          Text(
                            strings.t(
                              'tickets_left',
                              args: const {'count': '5'},
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
              );
            },
          ),
        ),
      );

      // Default is dark mode (#090812) and Arabic RTL.
      expect(
        Theme.of(capturedContext).scaffoldBackgroundColor,
        equals(const Color(0xFF090812)),
      );
      final darkColors = Theme.of(capturedContext).extension<LayalinColors>()!;
      expect(darkColors.canvas, equals(const Color(0xFF090812)));
      expect(darkColors.surfaceSolid, equals(const Color(0xFF14121E)));
      expect(darkColors.accentPrimary, equals(const Color(0xFFEA580C)));
      expect(darkColors.accentBright, equals(const Color(0xFFFB923C)));
      expect(darkColors.inkPrimary, equals(const Color(0xFFF8FAFC)));

      expect(Directionality.of(capturedContext), equals(TextDirection.rtl));
      expect(AppStrings.of(capturedContext).isArabic, isTrue);
      expect(find.text('تسجيل الدخول'), findsOneWidget);
      expect(find.text('فاضل 5 تذكرة للحفلة دي.'), findsOneWidget);

      // Switch locale to English LTR and theme mode to Light.
      final container = ProviderScope.containerOf(capturedContext);
      await container.read(localeProvider.notifier).setLocale(const Locale('en'));
      await container.read(themeModeProvider.notifier).setThemeMode(ThemeMode.light);
      await tester.pumpAndSettle();

      expect(Directionality.of(capturedContext), equals(TextDirection.ltr));
      expect(AppStrings.of(capturedContext).isArabic, isFalse);
      expect(find.text('Sign In'), findsOneWidget);
      expect(find.text('5 tickets left for this party.'), findsOneWidget);

      expect(
        Theme.of(capturedContext).scaffoldBackgroundColor,
        equals(const Color(0xFFF8FAFC)),
      );
      final lightColors = Theme.of(capturedContext).extension<LayalinColors>()!;
      expect(lightColors.surface, equals(const Color(0xFFFFFFFF)));
      expect(lightColors.accentPrimary, equals(const Color(0xFFC2410C)));

      expect(prefs.getString(LocaleNotifier.storageKey), equals('en'));
      expect(prefs.getString(ThemeModeNotifier.storageKey), equals('light'));
    },
  );

  testWidgets('buildLayalinTheme works offline without explicit fontFamily', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: buildLayalinTheme(Brightness.dark),
        home: const Scaffold(body: Text('Layalin')),
      ),
    );

    expect(find.text('Layalin'), findsOneWidget);
  });
}
