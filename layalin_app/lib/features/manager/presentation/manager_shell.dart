import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/widgets/adaptive_shell.dart';
import '../../staff/presentation/crm_panel.dart';
import '../../staff/presentation/notifications_email_panel.dart';
import '../../staff/presentation/party_offers_panel.dart';
import '../../staff/presentation/qr_scanner_panel.dart';
import '../../staff/presentation/quote_orders_panel.dart';
import '../../staff/presentation/royal_gate_panel.dart';
import '../../staff/presentation/tickets_desk_panel.dart';
import 'account_audit_visibility_panel.dart';
import 'gallery_promos_reviews_panel.dart';
import 'manager_bookings_panel.dart';
import 'prices_and_venues_panel.dart';
import 'staff_and_customers_panel.dart';
import 'tickets_admin_and_reports_panel.dart';

/// Unrestricted Manager Portal shell surfacing all Manager modules and staff-reused tools.
class ManagerShell extends ConsumerStatefulWidget {
  final String? initialPanel;

  const ManagerShell({super.key, this.initialPanel});

  @override
  ConsumerState<ManagerShell> createState() => _ManagerShellState();
}

class _ManagerShellState extends ConsumerState<ManagerShell> {
  String _selectedPanel = 'bookings';

  @override
  void initState() {
    super.initState();
    if (widget.initialPanel != null && widget.initialPanel!.trim().isNotEmpty) {
      _selectedPanel = widget.initialPanel!.trim();
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);

    final destinations = <NavDestinationItem>[
      NavDestinationItem(
        id: 'bookings',
        label: strings.t('manager_bookings'),
        icon: Icons.event_note_outlined,
      ),
      NavDestinationItem(
        id: 'prices_venues',
        label: strings.t('manager_prices_venues'),
        icon: Icons.attach_money_outlined,
      ),
      NavDestinationItem(
        id: 'staff_customers',
        label: strings.t('manager_staff_customers'),
        icon: Icons.groups_outlined,
      ),
      NavDestinationItem(
        id: 'content',
        label: strings.t('manager_content'),
        icon: Icons.collections_outlined,
      ),
      NavDestinationItem(
        id: 'reports',
        label: strings.t('manager_reports'),
        icon: Icons.analytics_outlined,
      ),
      NavDestinationItem(
        id: 'crm',
        label: strings.t('staff_crm'),
        icon: Icons.people_outline,
      ),
      NavDestinationItem(
        id: 'quotes',
        label: strings.t('staff_quotes'),
        icon: Icons.request_quote_outlined,
      ),
      NavDestinationItem(
        id: 'quote_orders',
        label: strings.t('staff_quote_orders'),
        icon: Icons.receipt_long_outlined,
      ),
      NavDestinationItem(
        id: 'tickets',
        label: strings.t('staff_tickets'),
        icon: Icons.confirmation_number_outlined,
      ),
      NavDestinationItem(
        id: 'offers',
        label: strings.t('staff_offers'),
        icon: Icons.local_offer_outlined,
      ),
      NavDestinationItem(
        id: 'qr',
        label: strings.t('staff_qr'),
        icon: Icons.qr_code_scanner,
      ),
      NavDestinationItem(
        id: 'notifications_email',
        label: strings.t('staff_notifications'),
        icon: Icons.notifications_outlined,
      ),
      NavDestinationItem(
        id: 'account_visibility',
        label: strings.t('manager_account_visibility'),
        icon: Icons.admin_panel_settings_outlined,
      ),
    ];

    final activeId = destinations.any((d) => d.id == _selectedPanel)
        ? _selectedPanel
        : destinations.first.id;

    Widget body;
    switch (activeId) {
      case 'prices_venues':
        body = const PricesAndVenuesPanel();
      case 'staff_customers':
        body = const StaffAndCustomersPanel();
      case 'content':
        body = const GalleryPromosReviewsPanel();
      case 'reports':
        body = const TicketsAdminAndReportsPanel();
      case 'crm':
        body = const CrmPanel(isManager: true);
      case 'quotes':
        body = const RoyalGatePanel(isManager: true);
      case 'quote_orders':
        body = const QuoteOrdersPanel(isManager: true);
      case 'tickets':
        body = const TicketsDeskPanel(isManager: true);
      case 'offers':
        body = const PartyOffersPanel(isManager: true);
      case 'qr':
        body = const QrScannerPanel();
      case 'notifications_email':
        body = const NotificationsEmailPanel(
          showNotifications: true,
          showEmail: true,
        );
      case 'account_visibility':
        body = const AccountAuditVisibilityPanel();
      case 'bookings':
      default:
        body = const ManagerBookingsPanel();
    }

    return AdaptiveShell(
      title: strings.t('manager_portal'),
      destinations: destinations,
      selectedId: activeId,
      onSelect: (id) => setState(() => _selectedPanel = id),
      body: body,
    );
  }
}
