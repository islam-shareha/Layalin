import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/auth/login_screen.dart';
import '../auth/auth_provider.dart';
import '../auth/models.dart';
import '../auth/visibility_provider.dart';
import '../l10n/app_strings.dart';
import '../theme/layalin_theme.dart';

/// Builder signature for the customer portal shell.
typedef CustomerScreenBuilder = Widget Function(
  BuildContext context,
  String? panel,
);

/// Builder signature for the staff portal shell.
typedef StaffScreenBuilder = Widget Function(
  BuildContext context,
  String? panel,
);

/// Builder signature for the manager portal shell.
typedef ManagerScreenBuilder = Widget Function(BuildContext context);

/// Overridable customer portal screen builder (plugged in by Task 5/6).
final customerScreenBuilderProvider = Provider<CustomerScreenBuilder>(
  (ref) => (context, panel) => _RolePlaceholderScreen(
        role: UserRole.customer,
        panel: panel,
      ),
);

/// Overridable staff portal screen builder (plugged in by Task 7/8).
final staffScreenBuilderProvider = Provider<StaffScreenBuilder>(
  (ref) => (context, panel) => _RolePlaceholderScreen(
        role: UserRole.staff,
        panel: panel,
      ),
);

/// Overridable manager portal screen builder (plugged in by Task 9).
final managerScreenBuilderProvider = Provider<ManagerScreenBuilder>(
  (ref) => (context) => const _RolePlaceholderScreen(role: UserRole.manager),
);

class _RouterRefreshNotifier extends ChangeNotifier {
  void refresh() => notifyListeners();
}

/// Application [GoRouter] enforcing auth and portal-visibility role guards.
final routerProvider = Provider<GoRouter>((ref) {
  final refreshNotifier = _RouterRefreshNotifier();

  ref.listen<AsyncValue<AppUser?>>(
    authProvider,
    (_, _) => refreshNotifier.refresh(),
  );
  ref.listen<AsyncValue<PortalVisibility>>(
    visibilityProvider,
    (_, _) => refreshNotifier.refresh(),
  );

  final router = GoRouter(
    initialLocation: '/login',
    refreshListenable: refreshNotifier,
    redirect: (context, state) {
      final authState = ref.read(authProvider);
      final visibilityState = ref.read(visibilityProvider);

      if (authState.isLoading && !authState.hasValue) {
        return null;
      }

      final location = state.uri.path;
      final user = authState.value;

      if (user == null) {
        return location == '/login' ? null : '/login';
      }

      if (location == '/login' || location == '/' || location.isEmpty) {
        return user.role.homeRoute;
      }

      final visibility = visibilityState.value ?? PortalVisibility.defaults();
      final segments = state.uri.pathSegments;
      final panel = segments.length >= 2 ? segments[1] : null;

      switch (user.role) {
        case UserRole.customer:
          if (!location.startsWith('/customer')) {
            return '/customer';
          }
          if (panel != null &&
              panel.isNotEmpty &&
              !visibility.clientEnabled(panel)) {
            return '/customer';
          }
          return null;

        case UserRole.staff:
          if (!location.startsWith('/staff')) {
            return '/staff';
          }
          if (panel != null &&
              panel.isNotEmpty &&
              !visibility.staffEnabled(panel)) {
            final fallback = visibility.firstEnabledStaffPanel();
            if (fallback != null && fallback != panel) {
              return '/staff/$fallback';
            }
            return '/staff';
          }
          return null;

        case UserRole.manager:
          if (!location.startsWith('/manager')) {
            return '/manager';
          }
          return null;
      }
    },
    routes: [
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginScreen(),
      ),
      GoRoute(
        path: '/customer',
        builder: (context, state) =>
            ref.read(customerScreenBuilderProvider)(context, null),
        routes: [
          GoRoute(
            path: ':panel',
            builder: (context, state) => ref.read(customerScreenBuilderProvider)(
              context,
              state.pathParameters['panel'],
            ),
          ),
        ],
      ),
      GoRoute(
        path: '/staff',
        builder: (context, state) =>
            ref.read(staffScreenBuilderProvider)(context, null),
        routes: [
          GoRoute(
            path: ':panel',
            builder: (context, state) => ref.read(staffScreenBuilderProvider)(
              context,
              state.pathParameters['panel'],
            ),
          ),
        ],
      ),
      GoRoute(
        path: '/manager',
        builder: (context, state) =>
            ref.read(managerScreenBuilderProvider)(context),
      ),
    ],
  );

  ref.onDispose(() {
    router.dispose();
    refreshNotifier.dispose();
  });

  return router;
});

class _RolePlaceholderScreen extends ConsumerWidget {
  final UserRole role;
  final String? panel;

  const _RolePlaceholderScreen({
    required this.role,
    this.panel,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;
    final user = ref.watch(authProvider).value;
    final visibility =
        ref.watch(visibilityProvider).value ?? PortalVisibility.defaults();

    final portalTitle = switch (role) {
      UserRole.customer => strings.t('customer_portal'),
      UserRole.staff => strings.t('staff_portal'),
      UserRole.manager => strings.t('manager_portal'),
    };

    final staffAllDisabled =
        role == UserRole.staff && visibility.firstEnabledStaffPanel() == null;

    return Scaffold(
      appBar: AppBar(
        title: Text(portalTitle),
        actions: [
          IconButton(
            onPressed: () => ref.read(authProvider.notifier).logout(),
            tooltip: strings.t('logout'),
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: staffAllDisabled
                    ? Column(
                        key: const ValueKey('staff_all_disabled_empty'),
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.visibility_off_outlined,
                            size: 48,
                            color: colors.statusStaff,
                          ),
                          const SizedBox(height: 12),
                          Text(
                            strings.t('no_enabled_staff_panels'),
                            textAlign: TextAlign.center,
                            style: Theme.of(context)
                                .textTheme
                                .titleMedium
                                ?.copyWith(fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            strings.t('no_enabled_staff_panels_hint'),
                            textAlign: TextAlign.center,
                            style: TextStyle(color: colors.inkMuted),
                          ),
                          const SizedBox(height: 16),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              OutlinedButton.icon(
                                onPressed: () => ref
                                    .read(visibilityProvider.notifier)
                                    .refresh(silent: true),
                                icon: const Icon(Icons.refresh),
                                label: Text(strings.t('refresh')),
                              ),
                              const SizedBox(width: 12),
                              FilledButton.icon(
                                onPressed: () =>
                                    ref.read(authProvider.notifier).logout(),
                                icon: const Icon(Icons.logout),
                                label: Text(strings.t('logout')),
                              ),
                            ],
                          ),
                        ],
                      )
                    : Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.verified_user_outlined,
                            size: 44,
                            color: colors.accentBright,
                          ),
                          const SizedBox(height: 12),
                          Text(
                            portalTitle,
                            style: Theme.of(context)
                                .textTheme
                                .titleLarge
                                ?.copyWith(fontWeight: FontWeight.w700),
                          ),
                          if (user != null) ...[
                            const SizedBox(height: 6),
                            Text(
                              user.fullName.isNotEmpty
                                  ? user.fullName
                                  : user.email,
                              style: TextStyle(color: colors.inkMuted),
                            ),
                          ],
                          if (panel != null && panel!.isNotEmpty) ...[
                            const SizedBox(height: 8),
                            Chip(
                              label: Text(
                                strings.t(
                                  'active_panel',
                                  args: {'panel': panel!},
                                ),
                              ),
                            ),
                          ],
                          const SizedBox(height: 16),
                          OutlinedButton.icon(
                            onPressed: () =>
                                ref.read(authProvider.notifier).logout(),
                            icon: const Icon(Icons.logout),
                            label: Text(strings.t('logout')),
                          ),
                        ],
                      ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
