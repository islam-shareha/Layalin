import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/status_badge.dart';
import '../../staff/models/staff_models.dart';
import '../data/manager_repository.dart';
import '../models/manager_models.dart';

/// Manager full booking lifecycle panel: decisions (with allowConflict),
/// staff assignment, payment ledger recording, and manual booking creation.
class ManagerBookingsPanel extends ConsumerStatefulWidget {
  const ManagerBookingsPanel({super.key});

  @override
  ConsumerState<ManagerBookingsPanel> createState() =>
      _ManagerBookingsPanelState();
}

class _ManagerBookingsPanelState extends ConsumerState<ManagerBookingsPanel> {
  String _statusFilter = 'all';
  bool _loading = true;
  String? _error;

  List<StaffBooking> _bookings = const [];
  List<StaffAccountSummary> _staff = const [];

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
    final repo = ref.read(managerRepositoryProvider);
    try {
      final results = await Future.wait([
        repo.getManagerBookings(status: _statusFilter),
        repo.getStaffList(),
      ]);
      if (!mounted) return;
      setState(() {
        _bookings = results[0] as List<StaffBooking>;
        _staff = results[1] as List<StaffAccountSummary>;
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

  Future<void> _decide(StaffBooking b, String decision) async {
    final strings = AppStrings.of(context);
    final noteCtrl = TextEditingController();
    var allowConflict = false;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(
            decision == 'approved' ? strings.t('approve') : strings.t('reject'),
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: noteCtrl,
                decoration: InputDecoration(
                  labelText: strings.t('rejection_reason'),
                ),
              ),
              if (decision == 'approved')
                CheckboxListTile(
                  value: allowConflict,
                  contentPadding: EdgeInsets.zero,
                  title: Text(strings.t('allow_conflict')),
                  onChanged: (v) => setLocal(() => allowConflict = v ?? false),
                ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: Text(strings.t('cancel')),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: Text(strings.t('confirm')),
            ),
          ],
        ),
      ),
    );
    final note = noteCtrl.text.trim();
    noteCtrl.dispose();
    if (confirmed != true || !mounted) return;

    try {
      await ref
          .read(managerRepositoryProvider)
          .decideBooking(
            bookingId: b.id,
            decision: decision,
            note: note,
            allowConflict: allowConflict,
          );
      if (!mounted) return;
      await _loadAll();
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  Future<void> _assignStaffDialog(StaffBooking b) async {
    final strings = AppStrings.of(context);
    if (_staff.isEmpty) return;
    int selectedId = b.assignedStaffId ?? _staff.first.id;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(strings.t('assign_staff')),
          content: DropdownButtonFormField<int>(
            initialValue: _staff.any((s) => s.id == selectedId)
                ? selectedId
                : _staff.first.id,
            items: _staff
                .map(
                  (s) => DropdownMenuItem<int>(
                    value: s.id,
                    child: Text(
                      s.fullName.isNotEmpty ? s.fullName : s.username,
                    ),
                  ),
                )
                .toList(),
            onChanged: (v) {
              if (v != null) setLocal(() => selectedId = v);
            },
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: Text(strings.t('cancel')),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: Text(strings.t('save')),
            ),
          ],
        ),
      ),
    );

    if (ok != true || !mounted) return;
    try {
      await ref
          .read(managerRepositoryProvider)
          .assignStaffToBooking(bookingId: b.id, staffUserId: selectedId);
      if (!mounted) return;
      await _loadAll();
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  Future<void> _recordPaymentDialog(StaffBooking b) async {
    final strings = AppStrings.of(context);
    final amountCtrl = TextEditingController();
    var kind = 'deposit';
    var method = 'cash';

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(strings.t('record_payment')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: amountCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Amount (EGP)'),
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: kind,
                items: const [
                  DropdownMenuItem(value: 'deposit', child: Text('Deposit')),
                  DropdownMenuItem(
                    value: 'installment',
                    child: Text('Installment'),
                  ),
                  DropdownMenuItem(value: 'final', child: Text('Final')),
                  DropdownMenuItem(value: 'refund', child: Text('Refund')),
                ],
                onChanged: (v) {
                  if (v != null) setLocal(() => kind = v);
                },
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: method,
                items: const [
                  DropdownMenuItem(value: 'cash', child: Text('Cash')),
                  DropdownMenuItem(value: 'instapay', child: Text('InstaPay')),
                  DropdownMenuItem(value: 'fawry', child: Text('Fawry')),
                ],
                onChanged: (v) {
                  if (v != null) setLocal(() => method = v);
                },
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: Text(strings.t('cancel')),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: Text(strings.t('save')),
            ),
          ],
        ),
      ),
    );

    final amount = double.tryParse(amountCtrl.text.trim()) ?? 0;
    amountCtrl.dispose();
    if (ok != true || amount <= 0 || !mounted) return;

    try {
      await ref
          .read(managerRepositoryProvider)
          .recordBookingPayment(
            bookingId: b.id,
            amount: amount,
            kind: kind,
            method: method,
          );
      if (!mounted) return;
      await _loadAll();
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);

    if (_loading) return const AsyncStateView<Object?>.loading();
    if (_error != null) {
      return AsyncStateView<Object?>.error(message: _error!, onRetry: _loadAll);
    }

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
          child: Row(
            children: [
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children:
                        const [
                          'all',
                          'pending_manager',
                          'approved',
                          'rejected',
                          'completed',
                        ].map((s) {
                          return Padding(
                            padding: const EdgeInsetsDirectional.only(end: 8),
                            child: ChoiceChip(
                              label: Text(
                                s == 'all'
                                    ? strings.t('category_all')
                                    : StatusBadge.resolveLabel(context, s),
                              ),
                              selected: _statusFilter == s,
                              onSelected: (_) {
                                setState(() => _statusFilter = s);
                                _loadAll();
                              },
                            ),
                          );
                        }).toList(),
                  ),
                ),
              ),
              IconButton(onPressed: _loadAll, icon: const Icon(Icons.refresh)),
            ],
          ),
        ),
        Expanded(
          child: _bookings.isEmpty
              ? Center(child: Text(strings.t('empty_title')))
              : ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: _bookings.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (_, i) {
                    final b = _bookings[i];
                    return Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    '${b.bookingCode} · ${b.partyTitle}',
                                    style: Theme.of(context)
                                        .textTheme
                                        .titleMedium,
                                  ),
                                ),
                                StatusBadge(status: b.status),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(
                              '${b.customerName} · ${b.totalPrice.toStringAsFixed(0)} EGP · Paid: ${b.paidAmount.toStringAsFixed(0)} · Remaining: ${b.remainingAmount.toStringAsFixed(0)}',
                            ),
                            if (b.assignedStaffName.isNotEmpty)
                              Text('Staff: ${b.assignedStaffName}'),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                FilledButton.tonal(
                                  onPressed: () => _decide(b, 'approved'),
                                  child: Text(strings.t('approve')),
                                ),
                                OutlinedButton(
                                  onPressed: () => _decide(b, 'rejected'),
                                  child: Text(strings.t('reject')),
                                ),
                                OutlinedButton(
                                  onPressed: () => _assignStaffDialog(b),
                                  child: Text(strings.t('assign_staff')),
                                ),
                                OutlinedButton(
                                  onPressed: () => _recordPaymentDialog(b),
                                  child: Text(strings.t('record_payment')),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}
