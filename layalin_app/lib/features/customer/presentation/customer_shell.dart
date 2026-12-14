import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/auth/models.dart';
import '../../../core/auth/visibility_provider.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/widgets/adaptive_shell.dart';
import '../../../core/widgets/async_state_view.dart';
import '../models/customer_models.dart';
import 'events_home_tab.dart';
import 'party_booking_tab.dart';

/// Main customer portal shell adapting between `< 720dp` and `>= 720dp`
/// and gating tabs dynamically against `PortalVisibility.client`.
class CustomerShell extends ConsumerStatefulWidget {
  final String? initialPanel;

  const CustomerShell({super.key, this.initialPanel});

  @override
  ConsumerState<CustomerShell> createState() => _CustomerShellState();
}

class _CustomerShellState extends ConsumerState<CustomerShell> {
  String _selectedTab = 'events';
  CustomerEvent? _preselectedEvent;

  @override
  void initState() {
    super.initState();
    if (widget.initialPanel != null && widget.initialPanel!.trim().isNotEmpty) {
      _selectedTab = widget.initialPanel!.trim();
    }
  }

  @override
  void didUpdateWidget(covariant CustomerShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialPanel != oldWidget.initialPanel &&
        widget.initialPanel != null &&
        widget.initialPanel!.trim().isNotEmpty) {
      _selectedTab = widget.initialPanel!.trim();
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final visAsync = ref.watch(visibilityProvider);
    if (visAsync.isLoading && !visAsync.hasValue) {
      return Scaffold(
        appBar: AppBar(title: Text(strings.t('customer_portal'))),
        body: const AsyncStateView<void>.loading(),
      );
    }
    final vis = visAsync.value ?? PortalVisibility.defaults();

    final destinations = <NavDestinationItem>[
      if (vis.clientEnabled('booking') ||
          vis.clientEnabled('gallery') ||
          vis.clientEnabled('party_offers'))
        NavDestinationItem(
          id: 'events',
          label: strings.t('discover'),
          icon: Icons.explore_outlined,
        ),
      if (vis.clientEnabled('booking'))
        NavDestinationItem(
          id: 'book',
          label: strings.t('book_party'),
          icon: Icons.celebration_outlined,
        ),
    ];

    final activeId = destinations.any((d) => d.id == _selectedTab)
        ? _selectedTab
        : (destinations.isNotEmpty ? destinations.first.id : null);

    Widget body;
    switch (activeId) {
      case 'book':
        body = PartyBookingTab(
          initialEvent: _preselectedEvent,
          onBooked: () => setState(() => _selectedTab = 'events'),
        );
      case 'events':
      default:
        body = EventsHomeTab(
          onBookEvent: vis.clientEnabled('booking')
              ? (event) => setState(() {
                    _preselectedEvent = event;
                    _selectedTab = 'book';
                  })
              : null,
        );
    }

    return AdaptiveShell(
      title: strings.t('customer_portal'),
      destinations: destinations,
      selectedId: activeId,
      onSelect: (id) => setState(() => _selectedTab = id),
      onRefresh: () => ref.read(visibilityProvider.notifier).refresh(silent: true),
      body: body,
    );
  }
}
