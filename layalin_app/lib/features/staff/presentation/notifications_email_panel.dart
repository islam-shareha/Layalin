import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/layalin_theme.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/status_badge.dart';
import '../../customer/models/customer_models.dart';
import '../data/staff_repository.dart';
import '../models/staff_models.dart';

/// Reusable Notifications & Email Center panel for Staff and Manager.
class NotificationsEmailPanel extends ConsumerStatefulWidget {
  final bool showNotifications;
  final bool showEmail;

  const NotificationsEmailPanel({
    super.key,
    this.showNotifications = true,
    this.showEmail = true,
  });

  @override
  ConsumerState<NotificationsEmailPanel> createState() =>
      _NotificationsEmailPanelState();
}

class _NotificationsEmailPanelState
    extends ConsumerState<NotificationsEmailPanel> {
  final _recipientController = TextEditingController();
  final _subjectController = TextEditingController();
  final _bodyController = TextEditingController();

  bool _loading = true;
  bool _sending = false;
  String? _error;

  List<AppNotification> _notifications = const [];
  List<EmailRecipient> _recipients = const [];
  List<SentEmailLog> _history = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  @override
  void dispose() {
    _recipientController.dispose();
    _subjectController.dispose();
    _bodyController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final repo = ref.read(staffRepositoryProvider);
    try {
      if (widget.showNotifications) {
        final notifRes = await repo.getNotifications();
        _notifications = notifRes.notifications;
      }
      if (widget.showEmail) {
        final emailRes = await repo.getEmailRecipientsAndHistory();
        _recipients = emailRes.recipients;
        _history = emailRes.history;
      }
      if (!mounted) return;
      setState(() => _loading = false);
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.message;
        _loading = false;
      });
    }
  }

  Future<void> _sendEmail() async {
    final strings = AppStrings.of(context);
    setState(() => _sending = true);
    try {
      await ref
          .read(staffRepositoryProvider)
          .sendEmail(
            recipientEmail: _recipientController.text,
            subject: _subjectController.text,
            message: _bodyController.text,
          );
      if (!mounted) return;
      _subjectController.clear();
      _bodyController.clear();
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(strings.t('email_sent_ok'))));
      await _load();
    } on ApiException catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(err.message)));
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;

    if (_loading) return const AsyncStateView<void>.loading();
    if (_error != null) {
      return AsyncStateView<void>.error(message: _error!, onRetry: _load);
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (widget.showNotifications) ...[
            Row(
              children: [
                Expanded(
                  child: Text(
                    strings.t('staff_notifications'),
                    style: Theme.of(context).textTheme.titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                ),
                TextButton(
                  onPressed: () async {
                    await ref
                        .read(staffRepositoryProvider)
                        .markAllNotificationsRead();
                    await _load();
                  },
                  child: Text(strings.t('mark_all_read')),
                ),
              ],
            ),
            const SizedBox(height: 8),
            if (_notifications.isEmpty)
              Text(
                strings.t('empty_title'),
                style: TextStyle(color: colors.inkMuted),
              )
            else
              for (final n in _notifications)
                Card(
                  child: ListTile(
                    onTap: n.isRead
                        ? null
                        : () async {
                            await ref
                                .read(staffRepositoryProvider)
                                .markNotificationRead(n.id);
                            await _load();
                          },
                    title: Text(n.title),
                    subtitle: Text(n.message),
                    trailing: n.isRead
                        ? null
                        : const StatusBadge(status: 'open', compact: true),
                  ),
                ),
            const SizedBox(height: 18),
          ],
          if (widget.showEmail) ...[
            Text(
              strings.t('staff_email'),
              style: Theme.of(context).textTheme.titleMedium
                  ?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 10),
            if (_recipients.isNotEmpty) ...[
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: [
                  for (final r in _recipients.take(8))
                    ActionChip(
                      label: Text('${r.fullName} (${r.email})'),
                      onPressed: () => _recipientController.text = r.email,
                    ),
                ],
              ),
              const SizedBox(height: 10),
            ],
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    TextField(
                      key: const ValueKey('email_recipient_input'),
                      controller: _recipientController,
                      textDirection: TextDirection.ltr,
                      decoration: InputDecoration(
                        labelText: strings.t('email_recipient'),
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      key: const ValueKey('email_subject_input'),
                      controller: _subjectController,
                      decoration: InputDecoration(
                        labelText: strings.t('email_subject'),
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      key: const ValueKey('email_body_input'),
                      controller: _bodyController,
                      maxLines: 4,
                      decoration: InputDecoration(
                        labelText: strings.t('email_body'),
                      ),
                    ),
                    const SizedBox(height: 12),
                    FilledButton.icon(
                      key: const ValueKey('email_send_button'),
                      onPressed: _sending ? null : _sendEmail,
                      icon: const Icon(Icons.send_outlined),
                      label: Text(strings.t('send_email')),
                    ),
                  ],
                ),
              ),
            ),
            if (_history.isNotEmpty) ...[
              const SizedBox(height: 14),
              Text(
                strings.t('sent_history'),
                style: Theme.of(context).textTheme.titleSmall
                    ?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 6),
              for (final log in _history)
                Card(
                  child: ListTile(
                    title: Text('${log.subject} → ${log.recipientEmail}'),
                    subtitle: Text(
                      log.body,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    trailing: StatusBadge(
                      status: log.deliveryStatus,
                      compact: true,
                    ),
                  ),
                ),
            ],
          ],
        ],
      ),
    );
  }
}
