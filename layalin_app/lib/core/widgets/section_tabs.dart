import 'package:flutter/material.dart';

/// Single-line, horizontally scrollable pill tabs.
///
/// Replaces `SegmentedButton` (which wraps its labels one character per line
/// on narrow phones, especially with long Arabic labels).
class SectionTabs extends StatelessWidget {
  /// Tab labels, in order.
  final List<String> labels;

  /// Currently selected index.
  final int selectedIndex;

  /// Called with the tapped index.
  final ValueChanged<int> onChanged;

  const SectionTabs({
    super.key,
    required this.labels,
    required this.selectedIndex,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < labels.length; i++)
            Padding(
              padding: const EdgeInsetsDirectional.only(end: 8),
              child: ChoiceChip(
                showCheckmark: false,
                selected: i == selectedIndex,
                selectedColor: scheme.primary.withValues(alpha: 0.18),
                side: BorderSide(
                  color: i == selectedIndex
                      ? scheme.primary
                      : scheme.outlineVariant,
                ),
                label: Text(
                  labels[i],
                  maxLines: 1,
                  softWrap: false,
                  overflow: TextOverflow.visible,
                ),
                onSelected: (_) => onChanged(i),
              ),
            ),
        ],
      ),
    );
  }
}
