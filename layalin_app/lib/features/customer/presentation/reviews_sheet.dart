import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/layalin_theme.dart';
import '../../../core/widgets/async_state_view.dart';
import '../data/customer_repository.dart';
import '../models/customer_models.dart';

/// Customer reviews view & submission form (`GET/POST /api/reviews`).
class ReviewsSheet extends ConsumerStatefulWidget {
  const ReviewsSheet({super.key});

  @override
  ConsumerState<ReviewsSheet> createState() => _ReviewsSheetState();
}

class _ReviewsSheetState extends ConsumerState<ReviewsSheet> {
  final _commentController = TextEditingController();
  final _partyTypeController = TextEditingController();

  int _rating = 5;
  bool _loading = true;
  bool _submitting = false;
  String? _error;
  ReviewsPage _page = const ReviewsPage(
    reviews: [],
    averageRating: 0,
    count: 0,
    pagination: CursorPagination(),
  );

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadReviews);
  }

  @override
  void dispose() {
    _commentController.dispose();
    _partyTypeController.dispose();
    super.dispose();
  }

  Future<void> _loadReviews() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await ref.read(customerRepositoryProvider).getReviews();
      if (!mounted) return;
      setState(() {
        _page = page;
        _loading = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.message;
        _loading = false;
      });
    }
  }

  Future<void> _submit() async {
    final comment = _commentController.text.trim();
    if (comment.length < 4) return;
    setState(() => _submitting = true);
    try {
      final msg = await ref
          .read(customerRepositoryProvider)
          .submitReview(
            rating: _rating,
            comment: comment,
            partyType: _partyTypeController.text,
          );
      if (!mounted) return;
      _commentController.clear();
      _partyTypeController.clear();
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(msg.isNotEmpty ? msg : 'OK')));
      await _loadReviews();
    } on ApiException catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(err.message)));
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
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
        onRetry: _loadReviews,
      );
    }

    return RefreshIndicator(
      onRefresh: _loadReviews,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    strings.t('write_review'),
                    style: Theme.of(context).textTheme.titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      for (var star = 1; star <= 5; star++)
                        IconButton(
                          onPressed: () => setState(() => _rating = star),
                          icon: Icon(
                            star <= _rating
                                ? Icons.star_rounded
                                : Icons.star_border_rounded,
                            color: colors.accentBright,
                          ),
                        ),
                    ],
                  ),
                  TextField(
                    key: const ValueKey('review_party_type_input'),
                    controller: _partyTypeController,
                    decoration: InputDecoration(
                      labelText: strings.t('review_party_type'),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    key: const ValueKey('review_comment_input'),
                    controller: _commentController,
                    maxLines: 3,
                    decoration: InputDecoration(
                      labelText: strings.t('review_comment'),
                    ),
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    key: const ValueKey('review_submit_button'),
                    onPressed: _submitting ? null : _submit,
                    child: Text(strings.t('submit_review')),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Text(
            strings.t(
              'average_rating',
              args: {
                'rating': _page.averageRating.toStringAsFixed(1),
                'count': '${_page.count}',
              },
            ),
            style: Theme.of(context).textTheme.titleMedium
                ?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 10),
          if (_page.reviews.isEmpty)
            AsyncStateView<void>.empty(emptyTitle: strings.t('empty_title'))
          else
            for (final r in _page.reviews) ...[
              Card(
                child: ListTile(
                  title: Row(
                    children: [
                      Expanded(
                        child: Text(
                          r.customerName,
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
                      Text(
                        '${r.rating} ★',
                        style: TextStyle(
                          color: colors.accentBright,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  subtitle: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const SizedBox(height: 4),
                      Text(r.comment),
                      if (r.partyType.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(
                          r.partyType,
                          style: TextStyle(
                            color: colors.inkMuted,
                            fontSize: 12,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 8),
            ],
        ],
      ),
    );
  }
}
