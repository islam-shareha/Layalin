import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/async_state_view.dart';
import '../data/manager_repository.dart';
import '../models/manager_models.dart';

/// Manager panel for Staff accounts + targets, Customer account moderation,
/// and global Cancellation & Refund policy settings.
class StaffAndCustomersPanel extends ConsumerStatefulWidget {
  const StaffAndCustomersPanel({super.key});

  @override
  ConsumerState<StaffAndCustomersPanel> createState() =>
      _StaffAndCustomersPanelState();
}

class _StaffAndCustomersPanelState
    extends ConsumerState<StaffAndCustomersPanel> {
  int _tabIndex = 0;
  bool _loading = true;
  String? _error;

  List<StaffAccountSummary> _staff = const [];
  List<ManagedCustomerAccount> _customers = const [];

  final TextEditingController _deadlineCtrl = TextEditingController();
  final TextEditingController _refundCtrl = TextEditingController();
  final TextEditingController _lateRefundCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadAll);
  }

  @override
  void dispose() {
    _deadlineCtrl.dispose();
    _refundCtrl.dispose();
    _lateRefundCtrl.dispose();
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
        repo.getStaffList(),
        repo.getCustomers(),
        repo.getCancellationPolicy(),
      ]);
      if (!mounted) return;
      final policy = results[2] as CancellationPolicyConfig;
      _deadlineCtrl.text = policy.deadlineHours.toString();
      _refundCtrl.text = policy.refundPercent.toStringAsFixed(0);
      _lateRefundCtrl.text = policy.lateRefundPercent.toStringAsFixed(0);
      setState(() {
        _staff = results[0] as List<StaffAccountSummary>;
        _customers = results[1] as List<ManagedCustomerAccount>;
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

  Future<void> _addStaffDialog() async {
    final strings = AppStrings.of(context);
    final userCtrl = TextEditingController();
    final passCtrl = TextEditingController();
    final nameCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(strings.t('add_staff')),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: userCtrl,
              decoration: const InputDecoration(labelText: 'Username'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: nameCtrl,
              decoration: InputDecoration(labelText: strings.t('full_name')),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: passCtrl,
              obscureText: true,
              decoration: InputDecoration(labelText: strings.t('password')),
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
    );
    final u = userCtrl.text.trim();
    final p = passCtrl.text;
    final n = nameCtrl.text.trim();
    userCtrl.dispose();
    passCtrl.dispose();
    nameCtrl.dispose();
    if (ok != true || u.isEmpty || p.isEmpty || !mounted) return;

    try {
      await ref.read(managerRepositoryProvider).createStaffAccount(
            username: u,
            password: p,
            fullName: n.isEmpty ? u : n,
          );
      if (!mounted) return;
      await _loadAll();
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  Future<void> _setTargetDialog(StaffAccountSummary s) async {
    final strings = AppStrings.of(context);
    final monthCtrl = TextEditingController(
      text: DateTime.now().toIso8601String().substring(0, 7),
    );
    final amountCtrl = TextEditingController(text: '50000');

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('${strings.t('set_target')} · ${s.fullName}'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: monthCtrl,
              decoration: const InputDecoration(labelText: 'Month (YYYY-MM)'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: amountCtrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Target (EGP)'),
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
    );
    final month = monthCtrl.text.trim();
    final target = double.tryParse(amountCtrl.text.trim()) ?? 0;
    monthCtrl.dispose();
    amountCtrl.dispose();
    if (ok != true || !mounted) return;

    try {
      await ref.read(managerRepositoryProvider).setStaffTarget(
            userId: s.id,
            month: month,
            targetAmount: target,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(strings.t('save'))));
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  Future<void> _deleteCustomer(ManagedCustomerAccount c) async {
    final strings = AppStrings.of(context);
    final repo = ref.read(managerRepositoryProvider);
    try {
      final outcome = await repo.deleteCustomerAccount(c.id);
      if (!mounted) return;
      if (outcome.needsForceConfirmation) {
        final forceConfirm = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text(strings.t('delete')),
            content: Text(outcome.errorMessage),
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
        );
        if (forceConfirm == true && mounted) {
          await repo.deleteCustomerAccount(c.id, force: true);
        }
      }
      if (mounted) await _loadAll();
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  Future<void> _saveCancellationPolicy() async {
    final strings = AppStrings.of(context);
    try {
      await ref.read(managerRepositoryProvider).updateCancellationPolicy(
            CancellationPolicyConfig(
              deadlineHours: int.tryParse(_deadlineCtrl.text.trim()) ?? 48,
              refundPercent: double.tryParse(_refundCtrl.text.trim()) ?? 70,
              lateRefundPercent:
                  double.tryParse(_lateRefundCtrl.text.trim()) ?? 20,
            ),
          );
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(strings.t('save'))));
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(err.message)));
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
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              Expanded(
                child: SegmentedButton<int>(
                  segments: [
                    ButtonSegment(
                      value: 0,
                      label: Text(strings.t('role_staff')),
                    ),
                    ButtonSegment(
                      value: 1,
                      label: Text(strings.t('crm_customers')),
                    ),
                    ButtonSegment(
                      value: 2,
                      label: Text(strings.t('cancellation_policy')),
                    ),
                  ],
                  selected: {_tabIndex},
                  onSelectionChanged: (s) =>
                      setState(() => _tabIndex = s.first),
                ),
              ),
              const SizedBox(width: 8),
              if (_tabIndex == 0)
                ElevatedButton.icon(
                  onPressed: _addStaffDialog,
                  icon: const Icon(Icons.person_add_outlined),
                  label: Text(strings.t('add_staff')),
                ),
            ],
          ),
        ),
        Expanded(
          child: _tabIndex == 0
              ? ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: _staff.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (_, i) {
                    final s = _staff[i];
                    return Card(
                      child: ListTile(
                        title: Text(
                          s.fullName.isNotEmpty ? s.fullName : s.username,
                        ),
                        subtitle: Text('${s.username} · ${s.phone}'),
                        trailing: OutlinedButton(
                          onPressed: () => _setTargetDialog(s),
                          child: Text(strings.t('set_target')),
                        ),
                      ),
                    );
                  },
                )
              : _tabIndex == 1
                  ? ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: _customers.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 8),
                      itemBuilder: (_, i) {
                        final c = _customers[i];
                        return Card(
                          child: ListTile(
                            title: Text(c.fullName),
                            subtitle: Text('${c.phone} · ${c.email}'),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Switch(
                                  value: c.isActive,
                                  onChanged: (v) async {
                                    await ref
                                        .read(managerRepositoryProvider)
                                        .toggleCustomerStatus(
                                          customerId: c.id,
                                          active: v,
                                        );
                                    if (mounted) await _loadAll();
                                  },
                                ),
                                IconButton(
                                  icon: const Icon(Icons.delete_outline),
                                  onPressed: () => _deleteCustomer(c),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    )
                  : ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        TextField(
                          controller: _deadlineCtrl,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                            labelText: 'Deadline Hours',
                          ),
                        ),
                        const SizedBox(height: 8),
                        TextField(
                          controller: _refundCtrl,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                            labelText: 'Refund % (Before Deadline)',
                          ),
                        ),
                        const SizedBox(height: 8),
                        TextField(
                          controller: _lateRefundCtrl,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                            labelText: 'Late Refund %',
                          ),
                        ),
                        const SizedBox(height: 16),
                        ElevatedButton(
                          onPressed: _saveCancellationPolicy,
                          child: Text(strings.t('save')),
                        ),
                      ],
                    ),
        ),
      ],
    );
  }
}
