import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/l10n/app_strings.dart';
import 'core/l10n/locale_provider.dart';
import 'core/router/app_router.dart';
import 'core/theme/layalin_theme.dart';
import 'features/customer/presentation/customer_shell.dart';
import 'features/manager/presentation/manager_shell.dart';
import 'features/staff/presentation/staff_shell.dart';

/// Root MaterialApp widget wired with GoRouter, bilingual localization, and Layalin theme.
class LayalinApp extends ConsumerWidget {
  const LayalinApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(routerProvider);
    final themeMode = ref.watch(themeModeProvider);
    final locale = ref.watch(localeProvider);

    return MaterialApp.router(
      title: AppStrings(locale).t('app_name'),
      debugShowCheckedModeBanner: false,
      theme: buildLayalinTheme(Brightness.light, fontFamily: 'Cairo'),
      darkTheme: buildLayalinTheme(Brightness.dark, fontFamily: 'Cairo'),
      themeMode: themeMode,
      locale: locale,
      supportedLocales: AppStrings.supportedLocales,
      localizationsDelegates: AppStrings.localizationsDelegates,
      routerConfig: router,
    );
  }
}

/// Shared ProviderScope overrides connecting the real role portals to GoRouter.
List<dynamic> buildLayalinShellOverrides() {
  return [
    customerScreenBuilderProvider.overrideWith(
      (ref) =>
          (context, panel) => CustomerShell(initialPanel: panel),
    ),
    staffScreenBuilderProvider.overrideWith(
      (ref) =>
          (context, panel) => StaffShell(initialPanel: panel),
    ),
    managerScreenBuilderProvider.overrideWith(
      (ref) =>
          (context) => const ManagerShell(),
    ),
  ];
}
