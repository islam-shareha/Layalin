import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/section_tabs.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/status_badge.dart';
import '../data/staff_repository.dart';
import '../models/staff_models.dart';

/// CRM tasks, customer follow-ups, and reminders panel for Staff & Manager.
class CrmPanel extends ConsumerStatefulWidget {
  final bool isManager;

  const CrmPanel({super.key, this.isManager = false});

  @override
  ConsumerState<CrmPanel> createState() => _CrmPanelState();
}

class _CrmPanelState extends ConsumerState<CrmPanel> {
  int _sectionIndex = 0;
  String _statusFilter = 'all';
  bool _loading = true;
  String? _error;

  List<CrmTask> _tasks = const [];
  List<CrmCustomer> _customers = const [];
  List<CrmReminder> _dueReminders = const [];
  List<CrmReminder> _upcomingReminders = const [];

  final TextEditingController _customerSearchCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadAll);
  }

  @override
  void dispose() {
    _customerSearchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final repo = ref.read(staffRepositoryProvider);
    try {
      final results = await Future.wait([
        repo.getCrmTasks(status: _statusFilter),
        repo.getCrmCustomers(query: _customerSearchCtrl.text),
        repo.getCrmReminders(),
      ]);
      if (!mounted) return;
      final reminders =
          results[2] as ({List<CrmReminder> due, List<CrmReminder> upcoming});
      setState(() {
        _tasks = results[0] as List<CrmTask>;
        _customers = results[1] as List<CrmCustomer>;
        _dueReminders = reminders.due;
        _upcomingReminders = reminders.upcoming;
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

  Future<void> _openTaskUpdateDialog(CrmTask task) async {
    final strings = AppStrings.of(context);
    var status = kValidCrmStatuses.contains(task.status)
        ? task.status
        : 'pending';
    final commentCtrl = TextEditingController(text: task.lastComment);
    final meetingsCtrl = TextEditingController(
      text: task.meetingsCount.toString(),
    );

    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(strings.t('update_task')),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  task.customerName,
                  style: Theme.of(ctx).textTheme.titleMedium,
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: status,
                  decoration: const InputDecoration(labelText: 'Status'),
                  items: kValidCrmStatuses
                      .map((s) => DropdownMenuItem(value: s, child: Text(s)))
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setLocal(() => status = v);
                  },
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: commentCtrl,
                  maxLines: 3,
                  decoration: InputDecoration(
                    labelText: strings.t('email_body'),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: meetingsCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: strings.isArabic
                        ? 'عدد الاجتماعات'
                        : 'Meetings Count',
                  ),
                ),
              ],
            ),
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

    final comment = commentCtrl.text;
    final meetings = int.tryParse(meetingsCtrl.text.trim());
    commentCtrl.dispose();
    meetingsCtrl.dispose();

    if (saved != true || !mounted) return;
    try {
      await ref
          .read(staffRepositoryProvider)
          .updateCrmTaskAsStaff(
            taskId: task.id,
            status: status,
            lastComment: comment,
            meetingsCount: meetings,
          );
      if (!mounted) return;
      await _loadAll();
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  Future<void> _openLogInteractionDialog(CrmCustomer customer) async {
    final strings = AppStrings.of(context);
    final summaryCtrl = TextEditingController();
    var kind = 'call';

    final submit = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(strings.t('log_interaction')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(customer.fullName),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: kind,
                items: const [
                  DropdownMenuItem(value: 'call', child: Text('Call')),
                  DropdownMenuItem(value: 'meeting', child: Text('Meeting')),
                  DropdownMenuItem(value: 'whatsapp', child: Text('WhatsApp')),
                ],
                onChanged: (v) {
                  if (v != null) setLocal(() => kind = v);
                },
              ),
              const SizedBox(height: 8),
              TextField(
                controller: summaryCtrl,
                maxLines: 3,
                decoration: InputDecoration(labelText: strings.t('email_body')),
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

    final summary = summaryCtrl.text.trim();
    summaryCtrl.dispose();
    if (submit != true || summary.isEmpty || !mounted) return;

    try {
      await ref
          .read(staffRepositoryProvider)
          .logCrmInteraction(
            customerId: customer.id,
            summary: summary,
            kind: kind,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(strings.t('save'))));
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  Future<void> _markReminder(int id, String status) async {
    try {
      await ref.read(staffRepositoryProvider).markReminderStatus(id, status);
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

    Widget content;
    if (_loading) {
      content = const AsyncStateView<Object?>.loading();
    } else if (_error != null) {
      content = AsyncStateView<Object?>.error(
        message: _error!,
        onRetry: _loadAll,
      );
    } else {
      content = _buildActiveSection(strings);
    }

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              Expanded(
                child: SectionTabs(
 labels: [strings.t('crm_tasks'), strings.t('crm_customers'), '${strings.t('crm_reminders')} (${_dueReminders.length})'],
 selectedIndex: _sectionIndex,
 onChanged: (i) => setState(() => _sectionIndex = i),
 ),
              ),
              const SizedBox(width: 8),
              IconButton(
                onPressed: _loadAll,
                icon: const Icon(Icons.refresh),
                tooltip: strings.t('refresh'),
              ),
            ],
          ),
        ),
        Expanded(child: content),
      ],
    );
  }

  Widget _buildActiveSection(AppStrings strings) {
    if (_sectionIndex == 1) {
      return Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: TextField(
              controller: _customerSearchCtrl,
              decoration: InputDecoration(
                prefixIcon: const Icon(Icons.search),
                hintText: strings.t('search'),
                suffixIcon: IconButton(
                  onPressed: _loadAll,
                  icon: const Icon(Icons.arrow_forward),
                ),
              ),
              onSubmitted: (_) => _loadAll(),
            ),
          ),
          const SizedBox(height: 8),
          Expanded(
            child: _customers.isEmpty
                ? Center(child: Text(strings.t('empty_title')))
                : ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: _customers.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 8),
                    itemBuilder: (_, i) {
                      final c = _customers[i];
                      return Card(
                        child: ListTile(
                          title: Text(c.fullName),
                          subtitle: Text(
                            [
                              c.phone,
                              c.email,
                              c.area,
                            ].where((e) => e.isNotEmpty).join(' · '),
                          ),
                          trailing: TextButton.icon(
                            onPressed: () => _openLogInteractionDialog(c),
                            icon: const Icon(Icons.add_comment_outlined),
                            label: Text(strings.t('log_interaction')),
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      );
    }

    if (_sectionIndex == 2) {
      final allReminders = [..._dueReminders, ..._upcomingReminders];
      if (allReminders.isEmpty) {
        return Center(child: Text(strings.t('empty_title')));
      }
      return ListView.separated(
        padding: const EdgeInsets.all(16),
        itemCount: allReminders.length,
        separatorBuilder: (_, _) => const SizedBox(height: 8),
        itemBuilder: (_, i) {
          final r = allReminders[i];
          return Card(
            child: ListTile(
              title: Text(r.title),
              subtitle: Text(
                [
                  r.customerName,
                  r.dueAt,
                  r.body,
                ].where((e) => e.isNotEmpty).join(' · '),
              ),
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    icon: const Icon(Icons.check_circle_outline),
                    onPressed: () => _markReminder(r.id, 'done'),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => _markReminder(r.id, 'dismissed'),
                  ),
                ],
              ),
            ),
          );
        },
      );
    }

    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(
            children: ['all', ...kValidCrmStatuses].map((s) {
              return Padding(
                padding: const EdgeInsetsDirectional.only(end: 8),
                child: ChoiceChip(
                  label: Text(_crmStatusLabel(strings, s)),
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
        const SizedBox(height: 8),
        Expanded(
          child: _tasks.isEmpty
              ? Center(child: Text(strings.t('empty_title')))
              : ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: _tasks.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (_, i) {
                    final task = _tasks[i];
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
                                    '${task.customerCode.isNotEmpty ? '[${task.customerCode}] ' : ''}${task.customerName}',
                                    style: Theme.of(context)
                                        .textTheme
                                        .titleMedium,
                                  ),
                                ),
                                StatusBadge(status: task.status),
                              ],
                            ),
                            if (task.contactNumber.isNotEmpty ||
                                task.lastComment.isNotEmpty) ...[
                              const SizedBox(height: 6),
                              Text(
                                [
                                  task.contactNumber,
                                  task.lastComment,
                                  '${strings.isArabic ? 'الاجتماعات' : 'Meetings'}: ${task.meetingsCount}',
                                ].where((e) => e.isNotEmpty).join(' · '),
                              ),
                            ],
                            const SizedBox(height: 8),
                            Align(
                              alignment: AlignmentDirectional.centerEnd,
                              child: OutlinedButton.icon(
                                onPressed: () => _openTaskUpdateDialog(task),
                                icon: const Icon(Icons.edit_outlined),
                                label: Text(strings.t('update_task')),
                              ),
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

  String _crmStatusLabel(AppStrings strings, String status) {
    if (!strings.isArabic) {
      return switch (status) {
        'all' => 'All',
        'pending' => 'Pending',
        'in_progress' => 'In Progress',
        'completed' => 'Completed',
        'cancelled' => 'Cancelled',
        _ => status,
      };
    }
    return switch (status) {
      'all' => 'الكل',
      'pending' => 'قيد الانتظار',
      'in_progress' => 'قيد التنفيذ',
      'completed' => 'مكتمل',
      'cancelled' => 'ملغي',
      _ => status,
    };
  }
}
