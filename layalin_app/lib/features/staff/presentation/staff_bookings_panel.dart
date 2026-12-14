import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/layalin_theme.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/pdf_download_button.dart';
import '../../../core/widgets/status_badge.dart';
import '../../customer/models/customer_models.dart';
import '../data/staff_repository.dart';
import '../models/staff_models.dart';

/// Reusable bookings, packages, and equipment management panel for Staff & Manager.
class StaffBookingsPanel extends ConsumerStatefulWidget {
  final bool isManager;

  const StaffBookingsPanel({super.key, this.isManager = false});

  @override
  ConsumerState<StaffBookingsPanel> createState() => _StaffBookingsPanelState();
}

class _StaffBookingsPanelState extends ConsumerState<StaffBookingsPanel> {
  String _statusFilter = 'all';
  bool _loading = true;
  String? _error;

  List<StaffBooking> _bookings = const [];
  List<CustomerEvent> _events = const [];
  List<EquipmentItem> _equipment = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadAll);
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final repo = ref.read(staffRepositoryProvider);
    try {
      final results = await Future.wait([
        repo.getStaffBookings(status: _statusFilter),
        repo.getEvents(),
        repo.getEquipment(),
      ]);
      if (!mounted) return;
      final page = results[0] as ({
        List<StaffBooking> bookings,
        CursorPagination pagination
      });
      setState(() {
        _bookings = page.bookings;
        _events = results[1] as List<CustomerEvent>;
        _equipment = results[2] as List<EquipmentItem>;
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

  Future<void> _decide(StaffBooking booking, String decision) async {
    final strings = AppStrings.of(context);
    final noteController = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          decision == 'approved' ? strings.t('approve') : strings.t('reject'),
        ),
        content: TextField(
          controller: noteController,
          decoration: InputDecoration(
            labelText: strings.t('rejection_reason'),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(strings.t('cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(strings.t('confirm')),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await ref.read(staffRepositoryProvider).decideBooking(
            bookingId: booking.id,
            decision: decision,
            note: noteController.text,
          );
      if (mounted) await _loadAll();
    } on ApiException catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err.message)),
        );
      }
    }
  }

  Future<void> _issuePasses(StaffBooking booking) async {
    final strings = AppStrings.of(context);
    final namesController = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(strings.t('issue_passes')),
        content: TextField(
          controller: namesController,
          maxLines: 4,
          decoration: InputDecoration(
            hintText: strings.t('guest_names_hint'),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(strings.t('cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(strings.t('confirm')),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final names = namesController.text
        .split('\n')
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList();
    if (names.isEmpty) return;
    try {
      await ref
          .read(staffRepositoryProvider)
          .issuePasses(bookingId: booking.id, guestNames: names);
      if (mounted) await _loadAll();
    } on ApiException catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err.message)),
        );
      }
    }
  }

  Future<void> _deleteEquipment(EquipmentItem item) async {
    try {
      await ref.read(staffRepositoryProvider).deleteEquipment(item.slug);
      if (mounted) await _loadAll();
    } on ApiException catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err.message)),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;

    if (_loading) return const AsyncStateView<void>.loading();
    if (_error != null) {
      return AsyncStateView<void>.error(message: _error!, onRetry: _loadAll);
    }

    return RefreshIndicator(
      onRefresh: _loadAll,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final status in const [
                'all',
                'pending_manager',
                'approved',
                'rejected',
                'completed',
                'cancelled',
              ])
                ChoiceChip(
                  label: Text(status == 'all'
                      ? strings.t('category_all')
                      : StatusBadge.resolveLabel(context, status)),
                  selected: _statusFilter == status,
                  onSelected: (selected) {
                    if (!selected) return;
                    setState(() => _statusFilter = status);
                    _loadAll();
                  },
                ),
            ],
          ),
          const SizedBox(height: 14),
          if (_bookings.isEmpty)
            AsyncStateView<void>.empty(
              emptyTitle: strings.t('empty_title'),
              onRetry: _loadAll,
            ),
          for (final b in _bookings) ...[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            '${b.partyTitle} (${b.bookingCode})',
                            style: Theme.of(context)
                                .textTheme
                                .titleSmall
                                ?.copyWith(fontWeight: FontWeight.w700),
                          ),
                        ),
                        StatusBadge(status: b.status, compact: true),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      '${b.customerName} • ${b.venueName} • ${b.requestedDate}',
                      style: TextStyle(color: colors.inkMuted, fontSize: 12),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      '${b.totalPrice.toStringAsFixed(0)} ${strings.t('egp')}',
                      style: TextStyle(
                        color: colors.accentBright,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        if (b.status == 'pending_manager') ...[
                          FilledButton(
                            onPressed: () => _decide(b, 'approved'),
                            child: Text(strings.t('approve')),
                          ),
                          OutlinedButton(
                            onPressed: () => _decide(b, 'rejected'),
                            child: Text(strings.t('reject')),
                          ),
                        ],
                        if (b.status == 'approved')
                          OutlinedButton.icon(
                            onPressed: () => _issuePasses(b),
                            icon: const Icon(Icons.qr_code_2, size: 18),
                            label: Text(strings.t('issue_passes')),
                          ),
                        PdfDownloadButton(
                          path: '/api/bookings/${b.id}/summary-pdf',
                          fileName: 'booking-${b.bookingCode}.pdf',
                          label: strings.t('booking_summary_pdf'),
                          compact: true,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
          if (_events.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(
              strings.t('events_packages'),
              style: Theme.of(context)
                  .textTheme
                  .titleMedium
                  ?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            for (final ev in _events)
              Card(
                child: ListTile(
                  title: Text(ev.title),
                  subtitle: Text('${ev.venueName} • ${ev.price.toStringAsFixed(0)} ${strings.t('egp')}'),
                  trailing: PdfDownloadButton(
                    path: '/api/events/${ev.id}/summary-pdf',
                    fileName: 'event-${ev.id}.pdf',
                    compact: true,
                  ),
                ),
              ),
          ],
          if (_equipment.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(
              strings.t('extra_equipment'),
              style: Theme.of(context)
                  .textTheme
                  .titleMedium
                  ?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            for (final item in _equipment)
              Card(
                child: ListTile(
                  title: Text(item.name),
                  subtitle: Text('${item.price.toStringAsFixed(0)} ${strings.t('egp')}'),
                  trailing: widget.isManager
                      ? IconButton(
                          onPressed: () => _deleteEquipment(item),
                          icon: Icon(
                            Icons.delete_outline,
                            color: colors.statusRejected,
                          ),
                        )
                      : null,
                ),
              ),
          ],
        ],
      ),
    );
  }
}
