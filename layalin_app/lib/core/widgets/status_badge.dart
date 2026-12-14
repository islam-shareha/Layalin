import 'package:flutter/material.dart';

import '../l10n/app_strings.dart';
import '../theme/layalin_theme.dart';

/// Semantic tone used by [StatusBadge].
enum StatusBadgeTone { approved, review, staff, rejected, neutral }

/// Pill badge displaying localized Layalin status labels with semantic colors.
class StatusBadge extends StatelessWidget {
  /// Raw status string (e.g. `approved`, `pending_manager`, `rejected`).
  final String status;

  /// Optional custom display label overriding the localized lookup.
  final String? label;

  /// Optional explicit semantic tone overriding [resolveTone].
  final StatusBadgeTone? tone;

  /// Optional leading icon inside the badge.
  final IconData? icon;

  /// Whether to use tighter padding for dense tables and chips.
  final bool compact;

  const StatusBadge({
    super.key,
    required this.status,
    this.label,
    this.tone,
    this.icon,
    this.compact = false,
  });

  /// Maps a backend status string to one of Layalin's semantic tones.
  static StatusBadgeTone resolveTone(String rawStatus) {
    final normalized = rawStatus.trim().toLowerCase().replaceAll('-', '_');
    return switch (normalized) {
      'approved' ||
      'confirmed' ||
      'completed' ||
      'paid' ||
      'active' ||
      'verified' ||
      'done' ||
      'resolved' => StatusBadgeTone.approved,
      'pending_manager' ||
      'pending_review' ||
      'review' ||
      'in_review' ||
      'under_review' ||
      'in_progress' ||
      'open' => StatusBadgeTone.review,
      'pending_staff' ||
      'pending' ||
      'waiting' ||
      'waitlist' ||
      'deposit' ||
      'partial' ||
      'unpaid' => StatusBadgeTone.staff,
      'rejected' ||
      'cancelled' ||
      'canceled' ||
      'failed' ||
      'expired' ||
      'inactive' ||
      'blocked' ||
      'closed' => StatusBadgeTone.rejected,
      _ => StatusBadgeTone.neutral,
    };
  }

  /// Resolves a bilingual display label for [rawStatus] via [AppStrings].
  static String resolveLabel(BuildContext context, String rawStatus) {
    final strings = AppStrings.of(context);
    final normalized = rawStatus.trim().toLowerCase().replaceAll('-', '_');
    final key = switch (normalized) {
      'approved' || 'confirmed' => 'status_approved',
      'completed' || 'done' => 'status_completed',
      'pending_manager' ||
      'pending_review' ||
      'review' => 'status_pending_manager',
      'pending_staff' => 'status_pending_staff',
      'pending' || 'waiting' => 'status_pending',
      'in_progress' => 'status_in_progress',
      'paid' => 'status_paid',
      'unpaid' => 'status_unpaid',
      'open' => 'status_open',
      'closed' => 'status_closed',
      'active' => 'status_active',
      'inactive' => 'status_inactive',
      'verified' => 'status_verified',
      'rejected' => 'status_rejected',
      'cancelled' || 'canceled' => 'status_cancelled',
      _ => null,
    };
    if (key != null) {
      return strings.t(key);
    }
    if (rawStatus.trim().isEmpty) {
      return '-';
    }
    return rawStatus.replaceAll('_', ' ');
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).extension<LayalinColors>()!;
    final resolvedTone = tone ?? resolveTone(status);
    final (Color fg, Color bg) = switch (resolvedTone) {
      StatusBadgeTone.approved => (
        colors.statusApproved,
        colors.statusApprovedBg,
      ),
      StatusBadgeTone.review => (colors.statusReview, colors.statusReviewBg),
      StatusBadgeTone.staff => (colors.statusStaff, colors.statusStaffBg),
      StatusBadgeTone.rejected => (
        colors.statusRejected,
        colors.statusRejectedBg,
      ),
      StatusBadgeTone.neutral => (colors.inkMuted, colors.subtle),
    };

    final displayLabel = (label != null && label!.trim().isNotEmpty)
        ? label!
        : resolveLabel(context, status);

    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 8 : 10,
        vertical: compact ? 3 : 5,
      ),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: fg.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: compact ? 13 : 15, color: fg),
            const SizedBox(width: 4),
          ],
          Flexible(
            child: Text(
              displayLabel,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelMedium?.copyWith(
                color: fg,
                fontWeight: FontWeight.w700,
                fontSize: compact ? 11 : 12,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
