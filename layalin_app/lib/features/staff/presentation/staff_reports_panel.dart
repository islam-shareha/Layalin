import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/kpi_card.dart';
import '../../../core/widgets/pdf_download_button.dart';
import '../data/staff_repository.dart';
import '../models/staff_models.dart';

/// Personal staff performance KPIs and attendance export panel (`/api/dashboard/me`).
class StaffReportsPanel extends ConsumerStatefulWidget {
  const StaffReportsPanel({super.key});

  @override
  ConsumerState<StaffReportsPanel> createState() => _StaffReportsPanelState();
}

class _StaffReportsPanelState extends ConsumerState<StaffReportsPanel> {
  bool _loading = true;
  String? _error;
  StaffDashboardMe? _dashboard;

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final me = await ref.read(staffRepositoryProvider).getMyDashboard();
      if (!mounted) return;
      setState(() {
        _dashboard = me;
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

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final d = _dashboard;

    if (_loading) {
      return const AsyncStateView<Object?>.loading();
    }
    if (_error != null) {
      return AsyncStateView<Object?>.error(message: _error!, onRetry: _load);
    }
    if (d == null) {
      return AsyncStateView<Object?>.empty(
        emptyTitle: strings.t('empty_title'),
        onRetry: _load,
      );
    }

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Expanded(
              child: Text(
                '${strings.t('staff_reports')} (${d.month})',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
            ),
            IconButton(
              onPressed: _load,
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        const SizedBox(height: 16),
        Wrap(
          spacing: 12,
          runSpacing: 12,
          children: [
            KpiCard(
              title: strings.t('my_sales'),
              value: '${d.sales.toStringAsFixed(0)} EGP',
              icon: Icons.trending_up,
            ),
            KpiCard(
              title: strings.t('collected_amount'),
              value: '${d.collected.toStringAsFixed(0)} EGP',
              icon: Icons.payments_outlined,
            ),
            KpiCard(
              title: strings.t('outstanding_amount'),
              value: '${d.outstanding.toStringAsFixed(0)} EGP',
              icon: Icons.account_balance_wallet_outlined,
            ),
            KpiCard(
              title: strings.t('monthly_target'),
              value: '${d.target.toStringAsFixed(0)} EGP',
              subtitle: d.percent != null
                  ? '${d.percent!.toStringAsFixed(1)}%${d.rank != null ? ' · #${d.rank}/${d.staffCount}' : ''}'
                  : null,
              icon: Icons.flag_outlined,
            ),
          ],
        ),
        const SizedBox(height: 24),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            PdfDownloadButton(
              path: '/api/dashboard/export/attendance?format=pdf',
              fileName: 'attendance-report.pdf',
              label: strings.t('export_attendance_pdf'),
            ),
            PdfDownloadButton(
              path: '/api/dashboard/export/attendance?format=csv',
              fileName: 'attendance-report.csv',
              label: strings.t('export_attendance_csv'),
              icon: Icons.table_view_outlined,
            ),
          ],
        ),
      ],
    );
  }
}
