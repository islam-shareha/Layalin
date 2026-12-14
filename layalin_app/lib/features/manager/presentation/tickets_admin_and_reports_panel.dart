import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/kpi_card.dart';
import '../../../core/widgets/pdf_download_button.dart';
import '../../../core/widgets/status_badge.dart';
import '../data/manager_repository.dart';
import '../models/manager_models.dart';

/// Manager sales analytics, exports (PDF/CSV/Excel), waitlist, and ticket lookup panel.
class TicketsAdminAndReportsPanel extends ConsumerStatefulWidget {
  const TicketsAdminAndReportsPanel({super.key});

  @override
  ConsumerState<TicketsAdminAndReportsPanel> createState() =>
      _TicketsAdminAndReportsPanelState();
}

class _TicketsAdminAndReportsPanelState
    extends ConsumerState<TicketsAdminAndReportsPanel> {
  bool _loading = true;
  String? _error;

  ManagerSalesDashboard _sales = const ManagerSalesDashboard();
  List<ManagerWaitlistEntry> _waitlist = const [];
  String? _lookupResult;

  final TextEditingController _lookupCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadAll);
  }

  @override
  void dispose() {
    _lookupCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final repo = ref.read(managerRepositoryProvider);
    try {
      final results = await Future.wait([
        repo.getSalesDashboard(),
        repo.getTicketWaitlist(),
      ]);
      if (!mounted) return;
      setState(() {
        _sales = results[0] as ManagerSalesDashboard;
        _waitlist = results[1] as List<ManagerWaitlistEntry>;
        _loading = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.message;
        _loading = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  Future<void> _lookupTicket() async {
    final code = _lookupCtrl.text.trim();
    if (code.isEmpty) return;
    try {
      final data = await ref
          .read(managerRepositoryProvider)
          .lookupTicketStatus(code);
      if (!mounted) return;
      setState(() => _lookupResult = data.toString());
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() => _lookupResult = err.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    if (_loading) return const AsyncStateView<Object?>.loading();
    if (_error != null) {
      return AsyncStateView<Object?>.error(message: _error!, onRetry: _loadAll);
    }

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Expanded(
              child: Text(
                '${strings.t('manager_reports')} (${_sales.month})',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
            ),
            IconButton(onPressed: _loadAll, icon: const Icon(Icons.refresh)),
          ],
        ),
        const SizedBox(height: 16),
        Wrap(
          spacing: 12,
          runSpacing: 12,
          children: [
            KpiCard(
              title: strings.t('total_sales'),
              value: '${_sales.totalSales.toStringAsFixed(0)} EGP',
              icon: Icons.trending_up,
            ),
            KpiCard(
              title: strings.t('collected_amount'),
              value: '${_sales.totalCollected.toStringAsFixed(0)} EGP',
              icon: Icons.payments_outlined,
            ),
            KpiCard(
              title: strings.t('outstanding_amount'),
              value: '${_sales.totalOutstanding.toStringAsFixed(0)} EGP',
              icon: Icons.account_balance_wallet_outlined,
            ),
            KpiCard(
              title: strings.t('net_sales'),
              value: '${_sales.netSales.toStringAsFixed(0)} EGP',
              subtitle: 'Bookings: ${_sales.bookingsCount}',
              icon: Icons.analytics_outlined,
            ),
          ],
        ),
        const SizedBox(height: 16),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            PdfDownloadButton(
              path: '/api/dashboard/export/sales?format=pdf',
              fileName: 'sales-report.pdf',
              label: strings.t('export_sales_pdf'),
            ),
            PdfDownloadButton(
              path: '/api/dashboard/export/sales?format=csv',
              fileName: 'sales-report.csv',
              label: strings.t('export_sales_csv'),
              icon: Icons.table_view_outlined,
            ),
            PdfDownloadButton(
              path: '/api/dashboard/export/sales?format=excel',
              fileName: 'sales-report.xlsx',
              label: strings.t('export_sales_excel'),
              icon: Icons.grid_on_outlined,
            ),
            PdfDownloadButton(
              path: '/api/dashboard/export/attendance?format=pdf',
              fileName: 'attendance-report.pdf',
              label: strings.t('export_attendance_pdf'),
            ),
          ],
        ),
        if (_sales.staffRows.isNotEmpty) ...[
          const SizedBox(height: 24),
          Text(
            strings.t('role_staff'),
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 8),
          ..._sales.staffRows.map(
            (r) => Card(
              child: ListTile(
                title: Text(r.name),
                subtitle: Text(
                  'Sales: ${r.sales.toStringAsFixed(0)} EGP · Collected: ${r.collected.toStringAsFixed(0)} EGP · Target: ${r.percent.toStringAsFixed(1)}%',
                ),
              ),
            ),
          ),
        ],
        const SizedBox(height: 24),
        Text(
          strings.t('ticket_lookup'),
          style: Theme.of(context).textTheme.titleLarge,
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _lookupCtrl,
                decoration: const InputDecoration(
                  labelText: 'Booking Code (e.g. TKT-...)',
                ),
              ),
            ),
            const SizedBox(width: 8),
            ElevatedButton(
              onPressed: _lookupTicket,
              child: Text(strings.t('search')),
            ),
          ],
        ),
        if (_lookupResult != null) ...[
          const SizedBox(height: 8),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: SelectableText(_lookupResult!),
            ),
          ),
        ],
        const SizedBox(height: 24),
        Text(
          strings.t('waitlist_queue'),
          style: Theme.of(context).textTheme.titleLarge,
        ),
        const SizedBox(height: 8),
        if (_waitlist.isEmpty)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Text(strings.t('empty_title')),
            ),
          )
        else
          ..._waitlist.map(
            (w) => Card(
              child: ListTile(
                title: Text('${w.partyTitle} · ${w.userName}'),
                subtitle: Text('${w.phone} · ${w.requestedTickets} tickets'),
                trailing: StatusBadge(status: w.status),
              ),
            ),
          ),
      ],
    );
  }
}
