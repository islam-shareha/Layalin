import 'dart:io';

import 'package:flutter/foundation.dart' show kIsWeb, visibleForTesting;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';

import '../network/providers.dart';

/// Semantic color tokens calibrated to `design-system/layalin/MASTER.md`.
@immutable
class LayalinColors extends ThemeExtension<LayalinColors> {
  /// High-contrast dark obsidian showcase tokens (preserved across both themes).
  static const Color heroStageBlack = Color(0xFF000000);
  static const Color heroStageBackground = Color(0xFF0D091A);
  static const Color heroStageInk = Color(0xFFFFFFFF);

  final Color canvas;
  final Color surface;
  final Color surfaceSolid;
  final Color subtle;
  final Color inkPrimary;
  final Color inkMuted;
  final Color borderHairline;
  final Color borderStrong;
  final Color accentPrimary;
  final Color accentPrimaryHover;
  final Color accentBright;
  final Color accentSoft;
  final Color statusApproved;
  final Color statusApprovedBg;
  final Color statusReview;
  final Color statusReviewBg;
  final Color statusStaff;
  final Color statusStaffBg;
  final Color statusRejected;
  final Color statusRejectedBg;

  const LayalinColors({
    required this.canvas,
    required this.surface,
    required this.surfaceSolid,
    required this.subtle,
    required this.inkPrimary,
    required this.inkMuted,
    required this.borderHairline,
    required this.borderStrong,
    required this.accentPrimary,
    required this.accentPrimaryHover,
    required this.accentBright,
    required this.accentSoft,
    required this.statusApproved,
    required this.statusApprovedBg,
    required this.statusReview,
    required this.statusReviewBg,
    required this.statusStaff,
    required this.statusStaffBg,
    required this.statusRejected,
    required this.statusRejectedBg,
  });

  /// Dark-stage semantic tokens (default theme).
  static const LayalinColors dark = LayalinColors(
    canvas: Color(0xFF090812),
    surface: Color.fromRGBO(18, 16, 32, 0.92),
    surfaceSolid: Color(0xFF14121E),
    subtle: Color.fromRGBO(255, 255, 255, 0.05),
    inkPrimary: Color(0xFFF8FAFC),
    inkMuted: Color(0xFFCBD5E1),
    borderHairline: Color.fromRGBO(255, 255, 255, 0.12),
    borderStrong: Color.fromRGBO(255, 255, 255, 0.24),
    accentPrimary: Color(0xFFEA580C),
    accentPrimaryHover: Color(0xFFC2410C),
    accentBright: Color(0xFFFB923C),
    accentSoft: Color.fromRGBO(249, 115, 22, 0.14),
    statusApproved: Color(0xFF6EE7B7),
    statusApprovedBg: Color.fromRGBO(16, 185, 129, 0.16),
    statusReview: Color(0xFF7DD3FC),
    statusReviewBg: Color.fromRGBO(56, 189, 248, 0.16),
    statusStaff: Color(0xFFFDE68A),
    statusStaffBg: Color.fromRGBO(245, 158, 11, 0.16),
    statusRejected: Color(0xFFFCA5A5),
    statusRejectedBg: Color.fromRGBO(239, 68, 68, 0.16),
  );

  /// Light mode semantic token overrides.
  static const LayalinColors light = LayalinColors(
    canvas: Color(0xFFF8FAFC),
    surface: Color(0xFFFFFFFF),
    surfaceSolid: Color(0xFFFFFFFF),
    subtle: Color(0xFFF1F5F9),
    inkPrimary: Color(0xFF0F172A),
    inkMuted: Color(0xFF475569),
    borderHairline: Color(0xFFE2E8F0),
    borderStrong: Color(0xFFCBD5E1),
    accentPrimary: Color(0xFFC2410C),
    accentPrimaryHover: Color(0xFF9A3412),
    accentBright: Color(0xFFEA580C),
    accentSoft: Color(0xFFFFF7ED),
    statusApproved: Color(0xFF065F46),
    statusApprovedBg: Color(0xFFD1FAE5),
    statusReview: Color(0xFF075985),
    statusReviewBg: Color(0xFFE0F2FE),
    statusStaff: Color(0xFF92400E),
    statusStaffBg: Color(0xFFFEF3C7),
    statusRejected: Color(0xFF991B1B),
    statusRejectedBg: Color(0xFFFEE2E2),
  );

  @override
  LayalinColors copyWith({
    Color? canvas,
    Color? surface,
    Color? surfaceSolid,
    Color? subtle,
    Color? inkPrimary,
    Color? inkMuted,
    Color? borderHairline,
    Color? borderStrong,
    Color? accentPrimary,
    Color? accentPrimaryHover,
    Color? accentBright,
    Color? accentSoft,
    Color? statusApproved,
    Color? statusApprovedBg,
    Color? statusReview,
    Color? statusReviewBg,
    Color? statusStaff,
    Color? statusStaffBg,
    Color? statusRejected,
    Color? statusRejectedBg,
  }) {
    return LayalinColors(
      canvas: canvas ?? this.canvas,
      surface: surface ?? this.surface,
      surfaceSolid: surfaceSolid ?? this.surfaceSolid,
      subtle: subtle ?? this.subtle,
      inkPrimary: inkPrimary ?? this.inkPrimary,
      inkMuted: inkMuted ?? this.inkMuted,
      borderHairline: borderHairline ?? this.borderHairline,
      borderStrong: borderStrong ?? this.borderStrong,
      accentPrimary: accentPrimary ?? this.accentPrimary,
      accentPrimaryHover: accentPrimaryHover ?? this.accentPrimaryHover,
      accentBright: accentBright ?? this.accentBright,
      accentSoft: accentSoft ?? this.accentSoft,
      statusApproved: statusApproved ?? this.statusApproved,
      statusApprovedBg: statusApprovedBg ?? this.statusApprovedBg,
      statusReview: statusReview ?? this.statusReview,
      statusReviewBg: statusReviewBg ?? this.statusReviewBg,
      statusStaff: statusStaff ?? this.statusStaff,
      statusStaffBg: statusStaffBg ?? this.statusStaffBg,
      statusRejected: statusRejected ?? this.statusRejected,
      statusRejectedBg: statusRejectedBg ?? this.statusRejectedBg,
    );
  }

  @override
  LayalinColors lerp(ThemeExtension<LayalinColors>? other, double t) {
    if (other is! LayalinColors) return this;
    return LayalinColors(
      canvas: Color.lerp(canvas, other.canvas, t) ?? canvas,
      surface: Color.lerp(surface, other.surface, t) ?? surface,
      surfaceSolid:
          Color.lerp(surfaceSolid, other.surfaceSolid, t) ?? surfaceSolid,
      subtle: Color.lerp(subtle, other.subtle, t) ?? subtle,
      inkPrimary: Color.lerp(inkPrimary, other.inkPrimary, t) ?? inkPrimary,
      inkMuted: Color.lerp(inkMuted, other.inkMuted, t) ?? inkMuted,
      borderHairline:
          Color.lerp(borderHairline, other.borderHairline, t) ?? borderHairline,
      borderStrong:
          Color.lerp(borderStrong, other.borderStrong, t) ?? borderStrong,
      accentPrimary:
          Color.lerp(accentPrimary, other.accentPrimary, t) ?? accentPrimary,
      accentPrimaryHover:
          Color.lerp(accentPrimaryHover, other.accentPrimaryHover, t) ??
          accentPrimaryHover,
      accentBright:
          Color.lerp(accentBright, other.accentBright, t) ?? accentBright,
      accentSoft: Color.lerp(accentSoft, other.accentSoft, t) ?? accentSoft,
      statusApproved:
          Color.lerp(statusApproved, other.statusApproved, t) ?? statusApproved,
      statusApprovedBg:
          Color.lerp(statusApprovedBg, other.statusApprovedBg, t) ??
          statusApprovedBg,
      statusReview:
          Color.lerp(statusReview, other.statusReview, t) ?? statusReview,
      statusReviewBg:
          Color.lerp(statusReviewBg, other.statusReviewBg, t) ?? statusReviewBg,
      statusStaff: Color.lerp(statusStaff, other.statusStaff, t) ?? statusStaff,
      statusStaffBg:
          Color.lerp(statusStaffBg, other.statusStaffBg, t) ?? statusStaffBg,
      statusRejected:
          Color.lerp(statusRejected, other.statusRejected, t) ?? statusRejected,
      statusRejectedBg:
          Color.lerp(statusRejectedBg, other.statusRejectedBg, t) ??
          statusRejectedBg,
    );
  }
}

bool get _isRunningInTest =>
    !kIsWeb && Platform.environment.containsKey('FLUTTER_TEST');

const List<String> _fallbackFonts = <String>[
  'Tajawal',
  'Segoe UI',
  'Tahoma',
  'sans-serif',
];

/// Signature for resolving a font family for a given weight and style.
typedef CairoFontFamilyResolver = String? Function({
  FontWeight? fontWeight,
  FontStyle? fontStyle,
});

/// Builds Layalin's [ThemeData] for [brightness] using tokens from `MASTER.md`.
///
/// Pass [fontFamily] (e.g. `'Cairo'`) to skip runtime `google_fonts` fetching;
/// when running under `flutter test`, network font fetching is automatically
/// bypassed so widget tests stay reliable offline.
ThemeData buildLayalinTheme(
  Brightness brightness, {
  String? fontFamily,
  @visibleForTesting CairoFontFamilyResolver? fontFamilyResolver,
}) {
  final isDark = brightness == Brightness.dark;
  final colors = isDark ? LayalinColors.dark : LayalinColors.light;

  final typography = Typography.material2021();
  final baseTextTheme = typography.englishLike.merge(
    isDark ? typography.white : typography.black,
  );

  final useStaticFont =
      fontFamilyResolver == null &&
      (fontFamily != null ||
          _isRunningInTest ||
          !GoogleFonts.config.allowRuntimeFetching);

  final staticFontFamily = (fontFamily != null && fontFamily.trim().isNotEmpty)
      ? fontFamily
      : 'Cairo';

  final CairoFontFamilyResolver resolveFamily =
      fontFamilyResolver ??
      (useStaticFont
          ? ({FontWeight? fontWeight, FontStyle? fontStyle}) => staticFontFamily
          : ({FontWeight? fontWeight, FontStyle? fontStyle}) =>
                GoogleFonts.cairo(
                  fontWeight: fontWeight,
                  fontStyle: fontStyle,
                ).fontFamily);

  TextStyle? resolveStyle(
    TextStyle? style, {
    Color? color,
    FontWeight? fontWeight,
  }) {
    if (style == null && color == null && fontWeight == null) return null;
    final base = style ?? const TextStyle();
    final effectiveWeight = fontWeight ?? base.fontWeight;
    final resolvedFamily =
        resolveFamily(fontWeight: effectiveWeight, fontStyle: base.fontStyle) ??
        'Cairo';
    return base.copyWith(
      fontFamily: resolvedFamily,
      fontFamilyFallback: _fallbackFonts,
      color: color ?? base.color,
      fontWeight: effectiveWeight,
    );
  }

  final textTheme = TextTheme(
    displayLarge: resolveStyle(
      baseTextTheme.displayLarge,
      color: colors.inkPrimary,
    ),
    displayMedium: resolveStyle(
      baseTextTheme.displayMedium,
      color: colors.inkPrimary,
    ),
    displaySmall: resolveStyle(
      baseTextTheme.displaySmall,
      color: colors.inkPrimary,
    ),
    headlineLarge: resolveStyle(
      baseTextTheme.headlineLarge,
      color: colors.inkPrimary,
    ),
    headlineMedium: resolveStyle(
      baseTextTheme.headlineMedium,
      color: colors.inkPrimary,
    ),
    headlineSmall: resolveStyle(
      baseTextTheme.headlineSmall,
      color: colors.inkPrimary,
    ),
    titleLarge: resolveStyle(
      baseTextTheme.titleLarge,
      color: colors.inkPrimary,
    ),
    titleMedium: resolveStyle(
      baseTextTheme.titleMedium,
      color: colors.inkPrimary,
    ),
    titleSmall: resolveStyle(
      baseTextTheme.titleSmall,
      color: colors.inkPrimary,
    ),
    bodyLarge: resolveStyle(baseTextTheme.bodyLarge, color: colors.inkPrimary),
    bodyMedium: resolveStyle(
      baseTextTheme.bodyMedium,
      color: colors.inkPrimary,
    ),
    bodySmall: resolveStyle(baseTextTheme.bodySmall, color: colors.inkPrimary),
    labelLarge: resolveStyle(
      baseTextTheme.labelLarge,
      color: colors.inkPrimary,
    ),
    labelMedium: resolveStyle(
      baseTextTheme.labelMedium,
      color: colors.inkPrimary,
    ),
    labelSmall: resolveStyle(
      baseTextTheme.labelSmall,
      color: colors.inkPrimary,
    ),
  );

  final defaultFontFamily = resolveFamily() ?? 'Cairo';

  final colorScheme = ColorScheme(
    brightness: brightness,
    primary: colors.accentPrimary,
    onPrimary: Colors.white,
    primaryContainer: colors.accentSoft,
    onPrimaryContainer: colors.accentBright,
    secondary: colors.accentBright,
    onSecondary: isDark ? colors.canvas : Colors.white,
    secondaryContainer: colors.subtle,
    onSecondaryContainer: colors.inkPrimary,
    surface: colors.surfaceSolid,
    onSurface: colors.inkPrimary,
    surfaceContainerHighest: colors.subtle,
    onSurfaceVariant: colors.inkMuted,
    error: colors.statusRejected,
    onError: isDark ? colors.canvas : Colors.white,
    errorContainer: colors.statusRejectedBg,
    onErrorContainer: colors.statusRejected,
    outline: colors.borderStrong,
    outlineVariant: colors.borderHairline,
  );

  final borderRadius = BorderRadius.circular(12);

  return ThemeData(
    useMaterial3: true,
    brightness: brightness,
    colorScheme: colorScheme,
    fontFamily: defaultFontFamily,
    fontFamilyFallback: _fallbackFonts,
    textTheme: textTheme,
    scaffoldBackgroundColor: colors.canvas,
    canvasColor: colors.canvas,
    cardColor: colors.surfaceSolid,
    dividerColor: colors.borderHairline,
    appBarTheme: AppBarTheme(
      backgroundColor: colors.surfaceSolid,
      foregroundColor: colors.inkPrimary,
      elevation: 0,
      scrolledUnderElevation: 0,
      surfaceTintColor: Colors.transparent,
      titleTextStyle: resolveStyle(
        textTheme.titleLarge,
        color: colors.inkPrimary,
        fontWeight: FontWeight.w700,
      ),
    ),
    cardTheme: CardThemeData(
      color: colors.surfaceSolid,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: colors.borderHairline),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: colors.subtle,
      labelStyle: TextStyle(color: colors.inkMuted),
      hintStyle: TextStyle(color: colors.inkMuted),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      border: OutlineInputBorder(
        borderRadius: borderRadius,
        borderSide: BorderSide(color: colors.borderStrong),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: borderRadius,
        borderSide: BorderSide(color: colors.borderStrong),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: borderRadius,
        borderSide: BorderSide(color: colors.accentBright, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: borderRadius,
        borderSide: BorderSide(color: colors.statusRejected),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: colors.accentPrimary,
        foregroundColor: Colors.white,
        minimumSize: const Size(44, 44),
        shape: RoundedRectangleBorder(borderRadius: borderRadius),
        textStyle: resolveStyle(
          textTheme.labelLarge,
          fontWeight: FontWeight.w700,
        ),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: colors.accentPrimary,
        foregroundColor: Colors.white,
        minimumSize: const Size(44, 44),
        shape: RoundedRectangleBorder(borderRadius: borderRadius),
        textStyle: resolveStyle(
          textTheme.labelLarge,
          fontWeight: FontWeight.w700,
        ),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: colors.inkPrimary,
        minimumSize: const Size(44, 44),
        side: BorderSide(color: colors.borderStrong),
        shape: RoundedRectangleBorder(borderRadius: borderRadius),
        textStyle: resolveStyle(
          textTheme.labelLarge,
          fontWeight: FontWeight.w600,
        ),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: colors.accentBright,
        minimumSize: const Size(44, 44),
        textStyle: resolveStyle(
          textTheme.labelLarge,
          fontWeight: FontWeight.w600,
        ),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: colors.subtle,
      selectedColor: colors.accentSoft,
      labelStyle: TextStyle(color: colors.inkPrimary),
      side: BorderSide(color: colors.borderHairline),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: colors.surfaceSolid,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: colors.borderHairline),
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: colors.surfaceSolid,
      contentTextStyle: TextStyle(color: colors.inkPrimary),
      behavior: SnackBarBehavior.floating,
    ),
    extensions: <ThemeExtension<dynamic>>[colors],
  );
}

/// Manages and persists the active [ThemeMode] (dark-stage default).
class ThemeModeNotifier extends Notifier<ThemeMode> {
  /// SharedPreferences key matching the web client's theme preference.
  static const String storageKey = 'layali_theme';

  @override
  ThemeMode build() {
    final prefs = ref.watch(sharedPreferencesProvider);
    final stored = prefs.getString(storageKey);
    return switch (stored) {
      'light' => ThemeMode.light,
      'system' => ThemeMode.system,
      _ => ThemeMode.dark,
    };
  }

  /// Updates and persists the active [ThemeMode].
  Future<void> setThemeMode(ThemeMode mode) async {
    state = mode;
    final prefs = ref.read(sharedPreferencesProvider);
    final value = switch (mode) {
      ThemeMode.light => 'light',
      ThemeMode.system => 'system',
      ThemeMode.dark => 'dark',
    };
    await prefs.setString(storageKey, value);
  }

  /// Toggles between dark mode (default) and light mode.
  Future<void> toggleTheme() =>
      setThemeMode(state == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark);
}

/// Riverpod provider exposing the persisted [ThemeMode].
final themeModeProvider = NotifierProvider<ThemeModeNotifier, ThemeMode>(
  ThemeModeNotifier.new,
);
