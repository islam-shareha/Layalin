import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/image_picker_field.dart';
import '../../customer/models/customer_models.dart';
import '../data/manager_repository.dart';
import '../models/manager_models.dart';

/// Manager content moderation panel: Gallery items, Promo codes, and Reviews.
class GalleryPromosReviewsPanel extends ConsumerStatefulWidget {
  const GalleryPromosReviewsPanel({super.key});

  @override
  ConsumerState<GalleryPromosReviewsPanel> createState() =>
      _GalleryPromosReviewsPanelState();
}

class _GalleryPromosReviewsPanelState
    extends ConsumerState<GalleryPromosReviewsPanel> {
  int _tabIndex = 0;
  bool _loading = true;
  String? _error;

  List<GalleryPhoto> _gallery = const [];
  List<PromoCodeAdminItem> _promos = const [];
  List<ReviewModerationItem> _reviews = const [];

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
        repo.getGallery(),
        repo.getPromos(),
        repo.getReviews(),
      ]);
      if (!mounted) return;
      setState(() {
        _gallery = results[0] as List<GalleryPhoto>;
        _promos = results[1] as List<PromoCodeAdminItem>;
        _reviews = results[2] as List<ReviewModerationItem>;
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

  Future<void> _addGalleryDialog() async {
    final strings = AppStrings.of(context);
    final titleCtrl = TextEditingController();
    String? imageUrl;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(strings.t('add_gallery_item')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: titleCtrl,
                decoration: InputDecoration(labelText: strings.t('email_subject')),
              ),
              const SizedBox(height: 8),
              ImagePickerField(
                onChanged: (v) => setLocal(() => imageUrl = v),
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
    final title = titleCtrl.text.trim();
    titleCtrl.dispose();
    if (ok != true || imageUrl == null || !mounted) return;
    await ref.read(managerRepositoryProvider).addGalleryItem(
          captionAr: title.isEmpty ? 'Layalin' : title,
          imageUrl: imageUrl!,
        );
    if (mounted) await _loadAll();
  }

  Future<void> _addPromoDialog() async {
    final strings = AppStrings.of(context);
    final codeCtrl = TextEditingController();
    final valCtrl = TextEditingController(text: '10');
    var type = 'percent';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: Text(strings.t('add_promo')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: codeCtrl,
                decoration: InputDecoration(labelText: strings.t('promo_code')),
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: type,
                items: const [
                  DropdownMenuItem(value: 'percent', child: Text('Percent %')),
                  DropdownMenuItem(value: 'fixed', child: Text('Fixed EGP')),
                ],
                onChanged: (v) {
                  if (v != null) setLocal(() => type = v);
                },
              ),
              const SizedBox(height: 8),
              TextField(
                controller: valCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Value'),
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
    final code = codeCtrl.text.trim();
    final val = double.tryParse(valCtrl.text.trim()) ?? 0;
    codeCtrl.dispose();
    valCtrl.dispose();
    if (ok != true || code.isEmpty || val <= 0 || !mounted) return;
    await ref.read(managerRepositoryProvider).createPromo(
          code: code,
          discountType: type,
          discountValue: val,
        );
    if (mounted) await _loadAll();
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
                      label: Text(strings.t('gallery_section')),
                    ),
                    ButtonSegment(
                      value: 1,
                      label: Text(strings.t('promo_code')),
                    ),
                    ButtonSegment(
                      value: 2,
                      label: Text(strings.t('reviews')),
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
                  onPressed: _addGalleryDialog,
                  icon: const Icon(Icons.add_photo_alternate_outlined),
                  label: Text(strings.t('add_gallery_item')),
                )
              else if (_tabIndex == 1)
                ElevatedButton.icon(
                  onPressed: _addPromoDialog,
                  icon: const Icon(Icons.add),
                  label: Text(strings.t('add_promo')),
                ),
            ],
          ),
        ),
        Expanded(
          child: _tabIndex == 0
              ? ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: _gallery.length,
                  itemBuilder: (_, i) {
                    final g = _gallery[i];
                    return Card(
                      child: ListTile(
                        title: Text(
                          g.captionAr.isNotEmpty ? g.captionAr : 'Photo #${g.id}',
                        ),
                        subtitle: Text('Order: ${g.sortOrder}'),
                        trailing: IconButton(
                          icon: const Icon(Icons.delete_outline),
                          onPressed: () async {
                            await ref
                                .read(managerRepositoryProvider)
                                .deleteGalleryItem(g.id);
                            if (mounted) await _loadAll();
                          },
                        ),
                      ),
                    );
                  },
                )
              : _tabIndex == 1
                  ? ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: _promos.length,
                      itemBuilder: (_, i) {
                        final p = _promos[i];
                        return Card(
                          child: ListTile(
                            title: Text(p.code),
                            subtitle: Text(
                              '${p.discountType}: ${p.discountValue} · Uses: ${p.usedCount}',
                            ),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Switch(
                                  value: p.active,
                                  onChanged: (v) async {
                                    await ref
                                        .read(managerRepositoryProvider)
                                        .togglePromo(p.id, v);
                                    if (mounted) await _loadAll();
                                  },
                                ),
                                IconButton(
                                  icon: const Icon(Icons.delete_outline),
                                  onPressed: () async {
                                    await ref
                                        .read(managerRepositoryProvider)
                                        .deletePromo(p.id);
                                    if (mounted) await _loadAll();
                                  },
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: _reviews.length,
                      itemBuilder: (_, i) {
                        final r = _reviews[i];
                        return Card(
                          child: ListTile(
                            title: Text('${r.authorName} · ★${r.rating}'),
                            subtitle: Text(r.comment),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Switch(
                                  value: r.approved,
                                  onChanged: (v) async {
                                    await ref
                                        .read(managerRepositoryProvider)
                                        .moderateReview(r.id, v);
                                    if (mounted) await _loadAll();
                                  },
                                ),
                                IconButton(
                                  icon: const Icon(Icons.delete_outline),
                                  onPressed: () async {
                                    await ref
                                        .read(managerRepositoryProvider)
                                        .deleteReview(r.id);
                                    if (mounted) await _loadAll();
                                  },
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
