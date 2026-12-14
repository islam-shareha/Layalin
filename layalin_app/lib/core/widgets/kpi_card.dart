import 'package:flutter/material.dart';

import '../theme/layalin_theme.dart';

/// Metric summary card calibrated to Layalin's dark/light semantic tokens.
class KpiCard extends StatelessWidget {
  /// Short label describing the KPI (e.g. "Total Revenue").
  final String title;

  /// Formatted primary metric value (e.g. "45,000 EGP" or "128").
  final String value;

  /// Optional supporting caption or delta text below [value].
  final String? subtitle;

  /// Optional leading/top-end icon representing this metric.
  final IconData? icon;

  /// Optional override accent color (defaults to [LayalinColors.accentBright]).
  final Color? accentColor;

  /// Optional tap callback (enforces >= 44dp touch target).
  final VoidCallback? onTap;

  /// Optional trailing widget (e.g. trend pill or [StatusBadge]).
  final Widget? trailing;

  const KpiCard({
    super.key,
    required this.title,
    required this.value,
    this.subtitle,
    this.icon,
    this.accentColor,
    this.onTap,
    this.trailing,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).extension<LayalinColors>()!;
    final textTheme = Theme.of(context).textTheme;
    final effectiveAccent = accentColor ?? colors.accentBright;

    final content = Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              if (icon != null) ...[
                Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: effectiveAccent.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Icon(icon, size: 20, color: effectiveAccent),
                ),
                const SizedBox(width: 10),
              ],
              Expanded(
                child: Text(
                  title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: textTheme.bodyMedium?.copyWith(
                    color: colors.inkMuted,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              if (trailing != null) ...[
                const SizedBox(width: 8),
                trailing!,
              ],
            ],
          ),
          const SizedBox(height: 12),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: textTheme.headlineSmall?.copyWith(
              color: colors.inkPrimary,
              fontWeight: FontWeight.w800,
            ),
          ),
          if (subtitle != null && subtitle!.trim().isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              subtitle!,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: textTheme.bodySmall?.copyWith(
                color: colors.inkMuted,
              ),
            ),
          ],
        ],
      ),
    );

    return Material(
      color: colors.surfaceSolid,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: colors.borderHairline),
      ),
      clipBehavior: Clip.antiAlias,
      child: onTap == null
          ? content
          : InkWell(
              onTap: onTap,
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 44),
                child: content,
              ),
            ),
    );
  }
}
