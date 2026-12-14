import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/auth/models.dart';
import '../../../core/auth/visibility_provider.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/async_state_view.dart';
import '../data/manager_repository.dart';
import '../models/manager_models.dart';

/// Manager account management, audit logs stream, and live Portal Visibility editor.
class AccountAuditVisibilityPanel extends ConsumerStatefulWidget {
  const AccountAuditVisibilityPanel({super.key});

  @override
  ConsumerState<AccountAuditVisibilityPanel> createState() =>
      _AccountAuditVisibilityPanelState();
}

class _AccountAuditVisibilityPanelState
    extends ConsumerState<AccountAuditVisibilityPanel> {
  bool _loading = true;
  bool _savingVis = false;
  String? _error;

  late Map<String, bool> _staffVis;
  late Map<String, bool> _clientVis;
  List<AuditLogItem> _logs = const [];

  final TextEditingController _usernameCtrl = TextEditingController();
  final TextEditingController _emailCtrl = TextEditingController();
  final TextEditingController _phoneCtrl = TextEditingController();
  final TextEditingController _currentPassCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _staffVis = Map<String, bool>.from(PortalVisibility.defaultStaff);
    _clientVis = Map<String, bool>.from(PortalVisibility.defaultClient);
    Future.microtask(_loadAll);
  }

  @override
  void dispose() {
    _usernameCtrl.dispose();
    _emailCtrl.dispose();
    _phoneCtrl.dispose();
    _currentPassCtrl.dispose();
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
        repo.getPortalVisibility(),
        repo.getManagerAccount(),
        repo.getAuditLogs(),
      ]);
      if (!mounted) return;
      final vis = results[0] as PortalVisibility;
      final account = results[1] as ManagerAccountInfo;
      _usernameCtrl.text = account.username;
      _emailCtrl.text = account.email;
      _phoneCtrl.text = account.phone;
      setState(() {
        _staffVis = {
          for (final k in PortalVisibility.staffKeys) k: vis.staffEnabled(k),
        };
        _clientVis = {
          for (final k in PortalVisibility.clientKeys) k: vis.clientEnabled(k),
        };
        _logs = results[2] as List<AuditLogItem>;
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

  Future<void> _saveVisibility() async {
    final strings = AppStrings.of(context);
    setState(() => _savingVis = true);
    try {
      await ref
          .read(managerRepositoryProvider)
          .updatePortalVisibility(
            PortalVisibility(staff: _staffVis, client: _clientVis),
          );
      await ref.read(visibilityProvider.notifier).refresh(silent: true);
      if (!mounted) return;
      setState(() => _savingVis = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(strings.t('save'))));
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() => _savingVis = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  Future<void> _saveAccount() async {
    final strings = AppStrings.of(context);
    final curr = _currentPassCtrl.text;
    if (curr.isEmpty) return;
    try {
      await ref
          .read(managerRepositoryProvider)
          .updateManagerAccount(
            currentPassword: curr,
            username: _usernameCtrl.text.trim(),
            email: _emailCtrl.text.trim(),
            phone: _phoneCtrl.text.trim(),
          );
      _currentPassCtrl.clear();
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(strings.t('save'))));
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

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            strings.t('portal_visibility'),
            style: Theme.of(context).textTheme.headlineSmall,
          ),
          const SizedBox(height: 8),
          Text(
            strings.t('staff_visibility'),
            style: Theme.of(context).textTheme.titleMedium,
          ),
          ...PortalVisibility.staffKeys.map(
            (k) => SwitchListTile(
              dense: true,
              title: Text('staff.$k'),
              value: _staffVis[k] ?? true,
              onChanged: (v) => setState(() => _staffVis[k] = v),
            ),
          ),
          const Divider(),
          Text(
            strings.t('client_visibility'),
            style: Theme.of(context).textTheme.titleMedium,
          ),
          ...PortalVisibility.clientKeys.map(
            (k) => SwitchListTile(
              dense: true,
              title: Text('client.$k'),
              value: _clientVis[k] ?? true,
              onChanged: (v) => setState(() => _clientVis[k] = v),
            ),
          ),
          const SizedBox(height: 8),
          ElevatedButton.icon(
            key: const ValueKey('save_visibility_button'),
            onPressed: _savingVis ? null : _saveVisibility,
            icon: const Icon(Icons.visibility_outlined),
            label: Text(strings.t('save_visibility')),
          ),
          const SizedBox(height: 24),
          Text(
            strings.t('manager_account'),
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _usernameCtrl,
            decoration: const InputDecoration(labelText: 'Username'),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _emailCtrl,
            decoration: InputDecoration(labelText: strings.t('email')),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _phoneCtrl,
            decoration: InputDecoration(labelText: strings.t('phone')),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _currentPassCtrl,
            obscureText: true,
            decoration: InputDecoration(labelText: strings.t('password')),
          ),
          const SizedBox(height: 8),
          ElevatedButton(
            onPressed: _saveAccount,
            child: Text(strings.t('save')),
          ),
          const SizedBox(height: 24),
          Text(
            strings.t('audit_logs'),
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 8),
          if (_logs.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text(strings.t('empty_title')),
              ),
            )
          else
            ..._logs.map(
              (l) => Card(
                child: ListTile(
                  title: Text(l.action),
                  subtitle: Text(
                    [
                      l.actorName,
                      l.targetType,
                      l.createdAt,
                    ].where((e) => e.isNotEmpty).join(' · '),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
