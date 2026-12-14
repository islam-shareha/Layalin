import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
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
          overrides: [sharedPreferencesProvider.overrideWithValue(prefs)],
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
      await container
          .read(localeProvider.notifier)
          .setLocale(const Locale('en'));
      await container
          .read(themeModeProvider.notifier)
          .setThemeMode(ThemeMode.light);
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
    final prevAllow = GoogleFonts.config.allowRuntimeFetching;
    GoogleFonts.config.allowRuntimeFetching = false;
    try {
      final theme = buildLayalinTheme(Brightness.dark);
      expect(theme.textTheme.bodyMedium?.fontFamily, equals('Cairo'));
      expect(
        theme.textTheme.bodyMedium?.fontFamilyFallback,
        contains('Tajawal'),
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: theme,
          home: const Scaffold(body: Text('Layalin')),
        ),
      );

      expect(find.text('Layalin'), findsOneWidget);
    } finally {
      GoogleFonts.config.allowRuntimeFetching = prevAllow;
    }
  });

  test('buildLayalinTheme binds per-weight Cairo fontFamily across text and buttons', () {
    String resolveMockCairo({FontWeight? fontWeight, FontStyle? fontStyle}) {
      return switch (fontWeight) {
        FontWeight.w600 => 'Cairo_600',
        FontWeight.w700 => 'Cairo_700',
        FontWeight.w500 => 'Cairo_500',
        _ => 'Cairo_regular',
      };
    }

    final theme = buildLayalinTheme(
      Brightness.dark,
      fontFamilyResolver: resolveMockCairo,
    );

    expect(theme.textTheme.bodyMedium?.fontFamily, equals('Cairo_regular'));
    expect(theme.textTheme.bodyMedium?.fontFamilyFallback, contains('Tajawal'));
    expect(theme.textTheme.titleMedium?.fontFamily, equals('Cairo_500'));
    expect(theme.appBarTheme.titleTextStyle?.fontFamily, equals('Cairo_700'));
    expect(
      theme.elevatedButtonTheme.style?.textStyle?.resolve({})?.fontFamily,
      equals('Cairo_700'),
    );
    expect(
      theme.filledButtonTheme.style?.textStyle?.resolve({})?.fontFamily,
      equals('Cairo_700'),
    );
    expect(
      theme.outlinedButtonTheme.style?.textStyle?.resolve({})?.fontFamily,
      equals('Cairo_600'),
    );
    expect(
      theme.textButtonTheme.style?.textStyle?.resolve({})?.fontFamily,
      equals('Cairo_600'),
    );
  });
}
