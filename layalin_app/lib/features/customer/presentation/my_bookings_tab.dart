import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/layalin_theme.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/pdf_download_button.dart';
import '../../../core/widgets/status_badge.dart';
import '../data/customer_repository.dart';
import '../models/customer_models.dart';

/// Customer My Bookings tab: lists bookings with summary PDF, cancellation,
/// guest QR passes (in-app QR + PDF), and notifications feed.
class MyBookingsTab extends ConsumerStatefulWidget {
  const MyBookingsTab({super.key});

  @override
  ConsumerState<MyBookingsTab> createState() => _MyBookingsTabState();
}

class _MyBookingsTabState extends ConsumerState<MyBookingsTab> {
  bool _loading = true;
  String? _error;

  List<CustomerBookingSummary> _bookings = const [];
  List<AppNotification> _notifications = const [];
  int _unreadCount = 0;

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
    final repo = ref.read(customerRepositoryProvider);
    try {
      final results = await Future.wait([
        repo.getMyBookings(),
        repo.getNotifications(),
      ]);
      if (!mounted) return;
      final bookingsPage = results[0] as ({
        List<CustomerBookingSummary> bookings,
        CursorPagination pagination
      });
      final notifPage = results[1] as ({
        List<AppNotification> notifications,
        int unreadCount,
        CursorPagination pagination
      });
      setState(() {
        _bookings = bookingsPage.bookings;
        _notifications = notifPage.notifications;
        _unreadCount = notifPage.unreadCount;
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

  Future<void> _cancelBooking(CustomerBookingSummary booking) async {
    final strings = AppStrings.of(context);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(strings.t('confirm_cancel_title')),
        content: Text(strings.t('confirm_cancel_body')),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(strings.t('cancel')),
          ),
          FilledButton(
            key: const ValueKey('confirm_cancel_booking_button'),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(strings.t('confirm')),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await ref.read(customerRepositoryProvider).cancelBooking(booking.id);
      if (mounted) await _loadAll();
    } on ApiException catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err.message)),
        );
      }
    }
  }

  Future<void> _markAllRead() async {
    await ref.read(customerRepositoryProvider).markAllNotificationsRead();
    if (mounted) await _loadAll();
  }

  Future<void> _markRead(AppNotification notif) async {
    if (notif.isRead) return;
    await ref.read(customerRepositoryProvider).markNotificationRead(notif.id);
    if (mounted) await _loadAll();
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;

    if (_loading) {
      return const AsyncStateView<void>.loading();
    }
    if (_error != null) {
      return AsyncStateView<void>.error(
        message: _error!,
        onRetry: _loadAll,
      );
    }

    return RefreshIndicator(
      onRefresh: _loadAll,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_notifications.isNotEmpty) ...[
            Row(
              children: [
                Icon(Icons.notifications_outlined, color: colors.accentBright),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    '${strings.t('notifications')}${_unreadCount > 0 ? ' ($_unreadCount)' : ''}',
                    style: Theme.of(context)
                        .textTheme
                        .titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                ),
                if (_unreadCount > 0)
                  TextButton(
                    onPressed: _markAllRead,
                    child: Text(strings.t('mark_all_read')),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            for (final n in _notifications)
              Card(
                color: n.isRead ? null : colors.accentSoft.withValues(alpha: 0.35),
                child: ListTile(
                  onTap: () => _markRead(n),
                  title: Text(
                    n.title,
                    style: TextStyle(
                      fontWeight: n.isRead ? FontWeight.w500 : FontWeight.w700,
                    ),
                  ),
                  subtitle: Text(n.message),
                ),
              ),
            const SizedBox(height: 16),
          ],
          Text(
            strings.t('my_bookings_tab'),
            style: Theme.of(context)
                .textTheme
                .titleMedium
                ?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 10),
          if (_bookings.isEmpty)
            AsyncStateView<void>.empty(
              emptyTitle: strings.t('empty_title'),
              onRetry: _loadAll,
            ),
          for (final booking in _bookings) ...[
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
                            booking.partyTitle,
                            style: Theme.of(context)
                                .textTheme
                                .titleSmall
                                ?.copyWith(fontWeight: FontWeight.w700),
                          ),
                        ),
                        StatusBadge(status: booking.status, compact: true),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      '${booking.bookingCode} • ${booking.venueName} • ${booking.requestedDate}',
                      style: TextStyle(color: colors.inkMuted, fontSize: 12),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      '${booking.totalPrice.toStringAsFixed(0)} ${strings.t('egp')}',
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
                        PdfDownloadButton(
                          path: '/api/bookings/${booking.id}/summary-pdf',
                          fileName: 'booking-${booking.bookingCode}.pdf',
                          label: strings.t('booking_summary_pdf'),
                          compact: true,
                        ),
                        if (booking.canCancel)
                          OutlinedButton.icon(
                            key: ValueKey('cancel_booking_${booking.id}'),
                            onPressed: () => _cancelBooking(booking),
                            icon: Icon(
                              Icons.cancel_outlined,
                              size: 18,
                              color: colors.statusRejected,
                            ),
                            label: Text(
                              strings.t('cancel_booking'),
                              style: TextStyle(color: colors.statusRejected),
                            ),
                          ),
                      ],
                    ),
                    for (final pass in booking.passes) ...[
                      const Divider(height: 18),
                      Row(
                        children: [
                          if (pass.qrToken.isNotEmpty)
                            Container(
                              padding: const EdgeInsets.all(6),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: QrImageView(
                                data: pass.qrToken,
                                size: 78,
                              ),
                            ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  pass.guestName,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                PdfDownloadButton(
                                  path: pass.pdfUrl,
                                  fileName: 'pass-${pass.id}.pdf',
                                  label: strings.t('pass_pdf'),
                                  compact: true,
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
          ],
        ],
      ),
    );
  }
}
