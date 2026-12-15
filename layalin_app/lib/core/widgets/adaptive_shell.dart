import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/auth/presentation/server_url_dialog.dart';
import '../auth/auth_provider.dart';
import '../auth/models.dart';
import '../auth/visibility_provider.dart';
import '../l10n/app_strings.dart';
import '../l10n/locale_provider.dart';
import '../network/api_exception.dart';
import '../network/providers.dart';
import '../theme/layalin_theme.dart';
import 'async_state_view.dart';
import 'image_picker_field.dart';
import 'status_badge.dart';

/// Navigation item rendered in [AdaptiveShell]'s mobile `NavigationBar`/`Drawer`
/// and desktop `NavigationRail`.
@immutable
class NavDestinationItem {
  /// Stable route or panel identifier (e.g. `bookings`, `qr`, `crm`).
  final String id;

  /// Localized display label for the destination.
  final String label;

  /// Leading icon representing this section.
  final IconData icon;

  /// Optional badge count shown when `badgeCount > 0`.
  final int badgeCount;

  const NavDestinationItem({
    required this.id,
    required this.label,
    required this.icon,
    this.badgeCount = 0,
  });

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is NavDestinationItem &&
          runtimeType == other.runtimeType &&
          id == other.id &&
          label == other.label &&
          icon == other.icon &&
          badgeCount == other.badgeCount;

  @override
  int get hashCode => Object.hash(id, label, icon, badgeCount);
}

class _RailExtendedNotifier extends Notifier<bool> {
  @override
  bool build() => false;

  void toggle() => state = !state;
}

final _railExtendedProvider = NotifierProvider<_RailExtendedNotifier, bool>(
  _RailExtendedNotifier.new,
);

enum _AvatarMenuAction { uploadAvatar, removeAvatar, serverSettings, logout }

/// Adaptive mobile (`< 720dp`) and tablet/desktop (`>= 720dp`) portal shell.
///
/// - `< 720dp`: Top `AppBar`, `Drawer` listing all destinations, and Material 3
///   `NavigationBar` (rendered ONLY when `destinations.length >= 2`, capped at
///   4 primary destinations).
/// - `>= 720dp`: Top `AppBar` + persistent collapsible `NavigationRail` listing
///   all destinations with badge counts.
class AdaptiveShell extends ConsumerWidget {
  /// Width breakpoint separating mobile layout from tablet/desktop layout.
  static const double desktopBreakpoint = 720.0;

  /// Ordered navigation destinations permitted for the current user/visibility.
  final List<NavDestinationItem> destinations;

  /// Currently selected destination `id` (matched against [destinations]).
  final String? selectedId;

  /// Invoked when the user selects a destination.
  final ValueChanged<String> onSelect;

  /// Active workspace content.
  final Widget body;

  /// Optional page/portal title shown in the top `AppBar`.
  final String? title;

  /// Optional extra trailing actions placed before shell utility buttons.
  final List<Widget>? actions;

  /// Optional floating action button forwarded to [Scaffold].
  final Widget? floatingActionButton;

  /// Optional injectable image picker callback used for avatar upload.
  final ImageFilePicker? avatarPicker;

  /// Optional refresh callback shown in the empty state when [destinations] is empty.
  final VoidCallback? onRefresh;

  const AdaptiveShell({
    super.key,
    required this.destinations,
    required this.selectedId,
    required this.onSelect,
    required this.body,
    this.title,
    this.actions,
    this.floatingActionButton,
    this.avatarPicker,
    this.onRefresh,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;
    final themeMode = ref.watch(themeModeProvider);
    final user = ref.watch(authProvider).value;
    final baseUrl = ref.watch(serverConfigProvider).baseUrl;
    final isRailExtended = ref.watch(_railExtendedProvider);

    final selectedIndex = selectedId == null
        ? -1
        : destinations.indexWhere((item) => item.id == selectedId);

    return LayoutBuilder(
      builder: (context, constraints) {
        final isDesktop = constraints.maxWidth >= desktopBreakpoint;
        final hasDestinations = destinations.isNotEmpty;

        final Widget contentBody = hasDestinations
            ? body
            : AsyncStateView<void>.empty(
                key: const ValueKey('shell_empty_state'),
                emptyIcon: Icons.visibility_off_outlined,
                emptyTitle: strings.t('no_destinations_title'),
                emptySubtitle: strings.t('no_destinations_subtitle'),
                onRetry: onRefresh,
              );

        // Material 3 NavigationBar asserts destinations.length >= 2.
        final showBottomNav = !isDesktop && destinations.length >= 2;
        final primaryDestinations = showBottomNav
            ? destinations.take(4).toList(growable: false)
            : const <NavDestinationItem>[];
        final rawPrimaryIndex = showBottomNav
            ? primaryDestinations.indexWhere((item) => item.id == selectedId)
            : 0;
        // Clamp to 0 when the active destination lives only in the Drawer (>4th).
        final primarySelectedIndex = rawPrimaryIndex >= 0 ? rawPrimaryIndex : 0;

        return Scaffold(
          appBar: AppBar(
            titleSpacing: isDesktop ? 16 : 0,
            actionsPadding: isDesktop ? null : EdgeInsets.zero,
            title: Row(
              children: [
                if (isDesktop) ...[
                  Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: colors.accentPrimary,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: const Icon(
                      Icons.celebration_outlined,
                      size: 18,
                      color: LayalinColors.heroStageInk,
                    ),
                  ),
                  const SizedBox(width: 10),
                ],
                Expanded(
                  child: Text(
                    title ?? strings.t('app_name'),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: isDesktop
                        ? null
                        : Theme.of(context).textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                  ),
                ),
              ],
            ),
            actions: [
              ...?actions,
              _ShellIconButton(
                key: const ValueKey('shell_lang_toggle'),
                compact: !isDesktop,
                tooltip: strings.isArabic
                    ? strings.t('switch_to_en')
                    : strings.t('switch_to_ar'),
                onPressed: () =>
                    ref.read(localeProvider.notifier).toggleLocale(),
                child: Text(
                  strings.t('lang_toggle_label'),
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    color: colors.inkPrimary,
                  ),
                ),
              ),
              _ShellIconButton(
                key: const ValueKey('shell_theme_toggle'),
                compact: !isDesktop,
                tooltip: strings.t('theme_toggle'),
                onPressed: () =>
                    ref.read(themeModeProvider.notifier).toggleTheme(),
                child: Icon(
                  themeMode == ThemeMode.dark
                      ? Icons.light_mode_outlined
                      : Icons.dark_mode_outlined,
                ),
              ),
              if (isDesktop)
              _ShellIconButton(
                key: const ValueKey('shell_server_settings'),
                compact: !isDesktop,
                tooltip: strings.t('server_settings'),
                onPressed: () => _openServerSettings(context, ref),
                child: const Icon(Icons.dns_outlined),
              ),
              _AvatarMenuButton(
                user: user,
                baseUrl: baseUrl,
                onSelected: (action) => _handleMenuAction(context, ref, action),
              ),
              if (isDesktop)
                _ShellIconButton(
                  key: const ValueKey('shell_logout_button'),
                  tooltip: strings.t('logout'),
                  onPressed: () => ref.read(authProvider.notifier).logout(),
                  child: const Icon(Icons.logout),
                ),
              const SizedBox(width: 4),
            ],
          ),
          drawer: !isDesktop && hasDestinations
              ? _ShellDrawer(
                  destinations: destinations,
                  selectedId: selectedId,
                  user: user,
                  baseUrl: baseUrl,
                  onSelect: (id) {
                    Navigator.of(context).pop();
                    onSelect(id);
                  },
                  onServerSettings: () {
                    Navigator.of(context).pop();
                    _openServerSettings(context, ref);
                  },
                  onLogout: () {
                    Navigator.of(context).pop();
                    ref.read(authProvider.notifier).logout();
                  },
                )
              : null,
          bottomNavigationBar: showBottomNav
              ? _CompactBottomNav(
                  items: primaryDestinations,
                  selectedIndex: primarySelectedIndex,
                  onSelect: (idx) => onSelect(primaryDestinations[idx].id),
                )
              : null,
          floatingActionButton: floatingActionButton,
          body: isDesktop && hasDestinations
              ? Row(
                  children: [
                    NavigationRail(
                      extended: isRailExtended,
                      scrollable: true,
                      backgroundColor: colors.surfaceSolid,
                      indicatorColor: colors.accentSoft,
                      labelType: isRailExtended
                          ? NavigationRailLabelType.none
                          : NavigationRailLabelType.all,
                      selectedIndex: selectedIndex >= 0 ? selectedIndex : 0,
                      onDestinationSelected: (idx) =>
                          onSelect(destinations[idx].id),
                      leading: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: _ShellIconButton(
                          key: const ValueKey('shell_rail_toggle'),
                          tooltip: strings.t('toggle_sidebar'),
                          onPressed: () =>
                              ref.read(_railExtendedProvider.notifier).toggle(),
                          child: Icon(
                            isRailExtended ? Icons.menu_open : Icons.menu,
                          ),
                        ),
                      ),
                      destinations: [
                        for (final item in destinations)
                          NavigationRailDestination(
                            icon: _BadgedNavIcon(
                              icon: item.icon,
                              badgeCount: item.badgeCount,
                            ),
                            selectedIcon: _BadgedNavIcon(
                              icon: item.icon,
                              badgeCount: item.badgeCount,
                              color: colors.accentBright,
                            ),
                            label: Text(item.label),
                          ),
                      ],
                    ),
                    VerticalDivider(
                      width: 1,
                      thickness: 1,
                      color: colors.borderHairline,
                    ),
                    Expanded(child: contentBody),
                  ],
                )
              : contentBody,
        );
      },
    );
  }

  Future<void> _openServerSettings(BuildContext context, WidgetRef ref) async {
    final saved = await ServerUrlDialog.show(context);
    if (saved == true && context.mounted) {
      unawaited(ref.read(authProvider.notifier).refresh());
      unawaited(ref.read(visibilityProvider.notifier).refresh(silent: true));
    }
  }

  Future<void> _handleMenuAction(
    BuildContext context,
    WidgetRef ref,
    _AvatarMenuAction action,
  ) async {
    switch (action) {
      case _AvatarMenuAction.uploadAvatar:
        await _uploadAvatar(context, ref);
      case _AvatarMenuAction.removeAvatar:
        await _removeAvatar(context, ref);
      case _AvatarMenuAction.serverSettings:
        await _openServerSettings(context, ref);
      case _AvatarMenuAction.logout:
        await ref.read(authProvider.notifier).logout();
    }
  }

  Future<void> _uploadAvatar(BuildContext context, WidgetRef ref) async {
    final strings = AppStrings.of(context);
    try {
      final dataUrl = await ImagePickerField.pickAndEncode(
        picker: avatarPicker,
      );
      if (dataUrl == null || !context.mounted) return;
      await ref.read(authProvider.notifier).updateAvatar(dataUrl);
      if (!context.mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(strings.t('avatar_updated'))));
    } on FormatException catch (err) {
      if (!context.mounted) return;
      final isSize = err.message.contains('6 MB');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isSize
                ? strings.t('avatar_too_large')
                : strings.t('invalid_image_format'),
          ),
        ),
      );
    } on ApiException catch (err) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    } catch (_) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(strings.t('avatar_update_failed'))),
      );
    }
  }

  Future<void> _removeAvatar(BuildContext context, WidgetRef ref) async {
    final strings = AppStrings.of(context);
    try {
      await ref.read(authProvider.notifier).clearAvatar();
      if (!context.mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(strings.t('avatar_removed'))));
    } on ApiException catch (err) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    } catch (_) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(strings.t('avatar_update_failed'))),
      );
    }
  }
}

class _ShellIconButton extends StatelessWidget {
  final String tooltip;
  final VoidCallback onPressed;
  final Widget child;
  final bool compact;

  const _ShellIconButton({
    super.key,
    required this.tooltip,
    required this.onPressed,
    required this.child,
    this.compact = false,
  });

  @override
  Widget build(BuildContext context) {
    return IconButton(
      tooltip: tooltip,
      onPressed: onPressed,
      padding: compact ? const EdgeInsets.all(6) : null,
      visualDensity: compact ? VisualDensity.compact : null,
      constraints: BoxConstraints(
        minWidth: compact ? 36 : 44,
        minHeight: compact ? 36 : 44,
      ),
      icon: child,
    );
  }
}

class _BadgedNavIcon extends StatelessWidget {
  final IconData icon;
  final int badgeCount;
  final Color? color;

  const _BadgedNavIcon({
    required this.icon,
    required this.badgeCount,
    this.color,
  });

  @override
  Widget build(BuildContext context) {
    final iconWidget = Icon(icon, color: color);
    if (badgeCount <= 0) {
      return iconWidget;
    }
    return Badge.count(count: badgeCount, child: iconWidget);
  }
}

class _AvatarMenuButton extends StatelessWidget {
  final AppUser? user;
  final String baseUrl;
  final ValueChanged<_AvatarMenuAction> onSelected;

  const _AvatarMenuButton({
    required this.user,
    required this.baseUrl,
    required this.onSelected,
  });

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;
    final hasAvatar = user != null && user!.avatarUrl.trim().isNotEmpty;
    final avatarImage = _resolveAvatarImage(user?.avatarUrl, baseUrl);
    final roleLabel = switch (user?.role) {
      UserRole.staff => strings.t('role_staff'),
      UserRole.manager => strings.t('role_manager'),
      UserRole.customer || null => strings.t('role_customer'),
    };

    return PopupMenuButton<_AvatarMenuAction>(
      key: const ValueKey('shell_avatar_menu'),
      tooltip: strings.t('avatar_menu'),
      onSelected: onSelected,
      itemBuilder: (context) => [
        if (user != null)
          PopupMenuItem<_AvatarMenuAction>(
            enabled: false,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  user!.fullName.isNotEmpty ? user!.fullName : user!.username,
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    color: colors.inkPrimary,
                  ),
                ),
                const SizedBox(height: 4),
                StatusBadge(
                  status: user!.role.apiValue,
                  label: roleLabel,
                  tone: StatusBadgeTone.review,
                  compact: true,
                ),
              ],
            ),
          ),
        if (user != null) const PopupMenuDivider(),
        PopupMenuItem<_AvatarMenuAction>(
          key: const ValueKey('shell_upload_avatar'),
          value: _AvatarMenuAction.uploadAvatar,
          child: Row(
            children: [
              const Icon(Icons.add_a_photo_outlined, size: 18),
              const SizedBox(width: 10),
              Text(strings.t('pick_photo')),
            ],
          ),
        ),
        if (hasAvatar)
          PopupMenuItem<_AvatarMenuAction>(
            key: const ValueKey('shell_remove_avatar'),
            value: _AvatarMenuAction.removeAvatar,
            child: Row(
              children: [
                Icon(
                  Icons.delete_outline,
                  size: 18,
                  color: colors.statusRejected,
                ),
                const SizedBox(width: 10),
                Text(strings.t('remove_photo')),
              ],
            ),
          ),
        PopupMenuItem<_AvatarMenuAction>(
          key: const ValueKey('shell_menu_server_settings'),
          value: _AvatarMenuAction.serverSettings,
          child: Row(
            children: [
              const Icon(Icons.dns_outlined, size: 18),
              const SizedBox(width: 10),
              Text(strings.t('server_settings')),
            ],
          ),
        ),
        PopupMenuItem<_AvatarMenuAction>(
          key: const ValueKey('shell_menu_logout'),
          value: _AvatarMenuAction.logout,
          child: Row(
            children: [
              Icon(Icons.logout, size: 18, color: colors.statusRejected),
              const SizedBox(width: 10),
              Text(strings.t('logout')),
            ],
          ),
        ),
      ],
      child: ConstrainedBox(
        constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
        child: Center(
          child: CircleAvatar(
            radius: 16,
            backgroundColor: colors.accentSoft,
            backgroundImage: avatarImage,
            onBackgroundImageError: avatarImage != null ? (_, _) {} : null,
            child: avatarImage == null
                ? Text(
                    _userInitials(user),
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: colors.accentBright,
                    ),
                  )
                : null,
          ),
        ),
      ),
    );
  }
}

class _ShellDrawer extends StatelessWidget {
  final List<NavDestinationItem> destinations;
  final String? selectedId;
  final AppUser? user;
  final String baseUrl;
  final ValueChanged<String> onSelect;
  final VoidCallback onServerSettings;
  final VoidCallback onLogout;

  const _ShellDrawer({
    required this.destinations,
    required this.selectedId,
    required this.user,
    required this.baseUrl,
    required this.onSelect,
    required this.onServerSettings,
    required this.onLogout,
  });

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;
    final avatarImage = _resolveAvatarImage(user?.avatarUrl, baseUrl);

    return Drawer(
      backgroundColor: colors.surfaceSolid,
      child: SafeArea(
        child: Column(
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: colors.subtle,
                border: Border(
                  bottom: BorderSide(color: colors.borderHairline),
                ),
              ),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 22,
                    backgroundColor: colors.accentSoft,
                    backgroundImage: avatarImage,
                    onBackgroundImageError: avatarImage != null
                        ? (_, _) {}
                        : null,
                    child: avatarImage == null
                        ? Text(
                            _userInitials(user),
                            style: TextStyle(
                              fontWeight: FontWeight.w700,
                              color: colors.accentBright,
                            ),
                          )
                        : null,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          user != null && user!.fullName.isNotEmpty
                              ? user!.fullName
                              : strings.t('app_name'),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleSmall
                              ?.copyWith(fontWeight: FontWeight.w700),
                        ),
                        if (user != null && user!.email.isNotEmpty)
                          Text(
                            user!.email,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: colors.inkMuted),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView.builder(
                padding: const EdgeInsets.symmetric(vertical: 8),
                itemCount: destinations.length,
                itemBuilder: (context, index) {
                  final item = destinations[index];
                  final selected = item.id == selectedId;
                  return ListTile(
                    minTileHeight: 48,
                    selected: selected,
                    selectedTileColor: colors.accentSoft,
                    leading: Icon(
                      item.icon,
                      color: selected ? colors.accentBright : colors.inkMuted,
                    ),
                    title: Text(
                      item.label,
                      style: TextStyle(
                        fontWeight: selected
                            ? FontWeight.w700
                            : FontWeight.w500,
                        color: selected
                            ? colors.accentBright
                            : colors.inkPrimary,
                      ),
                    ),
                    trailing: item.badgeCount > 0
                        ? Badge.count(count: item.badgeCount)
                        : null,
                    onTap: () => onSelect(item.id),
                  );
                },
              ),
            ),
            Divider(height: 1, color: colors.borderHairline),
            ListTile(
              minTileHeight: 48,
              leading: const Icon(Icons.dns_outlined),
              title: Text(strings.t('server_settings')),
              onTap: onServerSettings,
            ),
            ListTile(
              minTileHeight: 48,
              leading: Icon(Icons.logout, color: colors.statusRejected),
              title: Text(
                strings.t('logout'),
                style: TextStyle(color: colors.statusRejected),
              ),
              onTap: onLogout,
            ),
          ],
        ),
      ),
    );
  }
}

final Map<(String, String), ImageProvider> _avatarImageCache =
    <(String, String), ImageProvider>{};

ImageProvider? _resolveAvatarImage(String? rawUrl, String baseUrl) {
  if (rawUrl == null) return null;
  final trimmed = rawUrl.trim();
  if (trimmed.isEmpty) return null;

  final cacheKey = (trimmed, baseUrl);
  final cached = _avatarImageCache.remove(cacheKey);
  if (cached != null) {
    _avatarImageCache[cacheKey] = cached;
    return cached;
  }

  ImageProvider? resolved;
  if (trimmed.startsWith('data:image/')) {
    final comma = trimmed.indexOf(',');
    if (comma < 0 || comma == trimmed.length - 1) return null;
    try {
      final Uint8List bytes = base64Decode(trimmed.substring(comma + 1));
      resolved = MemoryImage(bytes);
    } catch (_) {
      return null;
    }
  } else if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    resolved = NetworkImage(trimmed);
  } else {
    final normalizedBase = baseUrl.endsWith('/')
        ? baseUrl.substring(0, baseUrl.length - 1)
        : baseUrl;
    final normalizedPath = trimmed.startsWith('/') ? trimmed : '/$trimmed';
    resolved = NetworkImage('$normalizedBase$normalizedPath');
  }

  if (_avatarImageCache.length >= 16) {
    _avatarImageCache.remove(_avatarImageCache.keys.first);
  }
  _avatarImageCache[cacheKey] = resolved;
  return resolved;
}

String _userInitials(AppUser? user) {
  if (user == null) return 'L';
  final name = user.fullName.trim().isNotEmpty
      ? user.fullName.trim()
      : user.username.trim();
  if (name.isEmpty) return 'L';
  return name.substring(0, 1).toUpperCase();
}


/// Bottom navigation whose labels always stay on one line (scaled down if
/// needed) so long Arabic labels never wrap or get clipped.
class _CompactBottomNav extends StatelessWidget {
  final List<NavDestinationItem> items;
  final int selectedIndex;
  final ValueChanged<int> onSelect;

  const _CompactBottomNav({
    required this.items,
    required this.selectedIndex,
    required this.onSelect,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).extension<LayalinColors>()!;
    return Material(
      color: colors.surfaceSolid,
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: 64,
          child: Row(
            children: [
              for (var i = 0; i < items.length; i++)
                Expanded(
                  child: InkWell(
                    onTap: () => onSelect(i),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 16,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: i == selectedIndex
                                ? colors.accentSoft
                                : Colors.transparent,
                            borderRadius: BorderRadius.circular(16),
                          ),
                          child: _BadgedNavIcon(
                            icon: items[i].icon,
                            badgeCount: items[i].badgeCount,
                            color: i == selectedIndex
                                ? colors.accentBright
                                : colors.inkMuted,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 4),
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(
                              items[i].label,
                              maxLines: 1,
                              softWrap: false,
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: i == selectedIndex
                                    ? FontWeight.w700
                                    : FontWeight.w500,
                                color: i == selectedIndex
                                    ? colors.accentBright
                                    : colors.inkMuted,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
