import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/auth/models.dart';
import '../../../core/auth/visibility_provider.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/widgets/adaptive_shell.dart';
import '../../../core/widgets/async_state_view.dart';
import 'notifications_email_panel.dart';
import 'party_offers_panel.dart';
import 'qr_scanner_panel.dart';
import 'staff_bookings_panel.dart';

/// Staff Portal shell dynamically gating all 10 `staff.*` modules against `PortalVisibility.staff`.
class StaffShell extends ConsumerStatefulWidget {
  final String? initialPanel;

  const StaffShell({super.key, this.initialPanel});

  @override
  ConsumerState<StaffShell> createState() => _StaffShellState();
}

class _StaffShellState extends ConsumerState<StaffShell> {
  String _selectedPanel = 'bookings';

  @override
  void initState() {
    super.initState();
    if (widget.initialPanel != null && widget.initialPanel!.trim().isNotEmpty) {
      _selectedPanel = widget.initialPanel!.trim();
    }
  }

  @override
  void didUpdateWidget(covariant StaffShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialPanel != oldWidget.initialPanel &&
        widget.initialPanel != null &&
        widget.initialPanel!.trim().isNotEmpty) {
      _selectedPanel = widget.initialPanel!.trim();
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final visAsync = ref.watch(visibilityProvider);
    if (visAsync.isLoading && !visAsync.hasValue) {
      return Scaffold(
        appBar: AppBar(title: Text(strings.t('staff_portal'))),
        body: const AsyncStateView<void>.loading(),
      );
    }

    final vis = visAsync.value ?? PortalVisibility.defaults();
    final destinations = <NavDestinationItem>[
      if (vis.staffEnabled('bookings'))
        NavDestinationItem(
          id: 'bookings',
          label: strings.t('staff_bookings'),
          icon: Icons.event_note_outlined,
        ),
      if (vis.staffEnabled('qr'))
        NavDestinationItem(
          id: 'qr',
          label: strings.t('staff_qr'),
          icon: Icons.qr_code_scanner,
        ),
      if (vis.staffEnabled('offers'))
        NavDestinationItem(
          id: 'offers',
          label: strings.t('staff_offers'),
          icon: Icons.local_offer_outlined,
        ),
      if (vis.staffEnabled('notifications'))
        NavDestinationItem(
          id: 'notifications',
          label: strings.t('staff_notifications'),
          icon: Icons.notifications_outlined,
        ),
      if (vis.staffEnabled('email'))
        NavDestinationItem(
          id: 'email',
          label: strings.t('staff_email'),
          icon: Icons.email_outlined,
        ),
    ];

    final activeId = destinations.any((d) => d.id == _selectedPanel)
        ? _selectedPanel
        : (destinations.isNotEmpty ? destinations.first.id : null);

    Widget body;
    if (activeId == null) {
      body = const SizedBox.shrink();
    } else {
      switch (activeId) {
        case 'qr':
          body = const QrScannerPanel();
        case 'offers':
          body = const PartyOffersPanel(isManager: false);
        case 'notifications':
          body = const NotificationsEmailPanel(
            showNotifications: true,
            showEmail: false,
          );
        case 'email':
          body = const NotificationsEmailPanel(
            showNotifications: false,
            showEmail: true,
          );
        case 'bookings':
        default:
          body = const StaffBookingsPanel(isManager: false);
      }
    }

    return AdaptiveShell(
      title: strings.t('staff_portal'),
      destinations: destinations,
      selectedId: activeId,
      onSelect: (id) => setState(() => _selectedPanel = id),
      onRefresh: () =>
          ref.read(visibilityProvider.notifier).refresh(silent: true),
      body: body,
    );
  }
}
