import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/auth/models.dart';
import '../../../core/auth/visibility_provider.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/network/providers.dart';
import '../../../core/theme/layalin_theme.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/status_badge.dart';
import '../data/customer_repository.dart';
import '../models/customer_models.dart';

/// Customer discovery tab showing Events/Packages, Gallery, and Party Offers,
/// strictly gated by `PortalVisibility.client.*`.
class EventsHomeTab extends ConsumerStatefulWidget {
  final ValueChanged<CustomerEvent>? onBookEvent;
  final ValueChanged<PartyOffer>? onSelectOffer;

  const EventsHomeTab({
    super.key,
    this.onBookEvent,
    this.onSelectOffer,
  });

  @override
  ConsumerState<EventsHomeTab> createState() => _EventsHomeTabState();
}

class _EventsHomeTabState extends ConsumerState<EventsHomeTab> {
  final _searchController = TextEditingController();
  Timer? _searchDebounce;

  String _selectedCategory = 'all';
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;

  List<CustomerEvent> _events = const [];
  CursorPagination _pagination = const CursorPagination();
  List<GalleryPhoto> _gallery = const [];
  List<PartyOffer> _offers = const [];

  bool _loadedGallery = false;
  bool _loadedOffers = false;
  bool _loadedEvents = false;

  static const List<({String id, String labelKey})> _categories = [
    (id: 'all', labelKey: 'category_all'),
    (id: 'زفاف', labelKey: 'category_wedding'),
    (id: 'تخرج', labelKey: 'category_graduation'),
    (id: 'مؤتمرات', labelKey: 'category_conferences'),
    (id: 'كافيه', labelKey: 'category_cafe'),
    (id: 'vip', labelKey: 'category_vip'),
  ];

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadInitial);
  }

  @override
  void dispose() {
    _searchDebounce?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadInitial({bool force = false}) async {
    if (!mounted) return;
    final visState = ref.read(visibilityProvider);
    final PortalVisibility vis = visState.hasValue
        ? visState.requireValue
        : await ref.read(visibilityProvider.future);
    if (!mounted) return;
    final repo = ref.read(customerRepositoryProvider);

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final futures = <Future<void>>[];

      if (vis.clientEnabled('booking') && (force || !_loadedEvents)) {
        futures.add(
          repo
              .getEvents(
                query: _searchController.text,
                category: _selectedCategory,
              )
              .then((page) {
            _events = page.events;
            _pagination = page.pagination;
            _loadedEvents = true;
          }),
        );
      }

      if (vis.clientEnabled('gallery') && (force || !_loadedGallery)) {
        futures.add(
          repo.getGallery().then((photos) {
            _gallery = photos;
            _loadedGallery = true;
          }),
        );
      }

      if (vis.clientEnabled('party_offers') && (force || !_loadedOffers)) {
        futures.add(
          repo.getPartyOffers().then((offers) {
            _offers = offers;
            _loadedOffers = true;
          }),
        );
      }

      await Future.wait(futures);
      if (!mounted) return;
      setState(() => _loading = false);
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = err.message;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _reloadEventsOnly() async {
    final vis =
        ref.read(visibilityProvider).value ?? PortalVisibility.defaults();
    if (!vis.clientEnabled('booking')) return;
    final repo = ref.read(customerRepositoryProvider);
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await repo.getEvents(
        query: _searchController.text,
        category: _selectedCategory,
      );
      if (!mounted) return;
      setState(() {
        _events = page.events;
        _pagination = page.pagination;
        _loadedEvents = true;
        _loading = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = err.message;
      });
    }
  }

  Future<void> _loadMoreEvents() async {
    if (_loadingMore || !_pagination.hasMore || _pagination.nextCursor == null) {
      return;
    }
    setState(() => _loadingMore = true);
    try {
      final page = await ref.read(customerRepositoryProvider).getEvents(
            query: _searchController.text,
            category: _selectedCategory,
            cursor: _pagination.nextCursor,
          );
      if (!mounted) return;
      setState(() {
        _events = [..._events, ...page.events];
        _pagination = page.pagination;
        _loadingMore = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  String _resolveMediaUrl(String rawUrl) {
    final trimmed = rawUrl.trim();
    if (trimmed.isEmpty) return '';
    if (trimmed.startsWith('http://') ||
        trimmed.startsWith('https://') ||
        trimmed.startsWith('data:image/')) {
      return trimmed;
    }
    final baseUrl = ref.read(serverConfigProvider).baseUrl;
    final cleanBase = baseUrl.endsWith('/')
        ? baseUrl.substring(0, baseUrl.length - 1)
        : baseUrl;
    return trimmed.startsWith('/') ? '$cleanBase$trimmed' : '$cleanBase/$trimmed';
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<AsyncValue<PortalVisibility>>(
      visibilityProvider,
      (prev, next) {
        final nextVis = next.value;
        if (nextVis == null) return;
        final needsFetch =
            (nextVis.clientEnabled('gallery') && !_loadedGallery) ||
                (nextVis.clientEnabled('party_offers') && !_loadedOffers) ||
                (nextVis.clientEnabled('booking') && !_loadedEvents);
        if (needsFetch) {
          unawaited(_loadInitial());
        }
      },
    );

    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;
    final visibility =
        ref.watch(visibilityProvider).value ?? PortalVisibility.defaults();
    final showBooking = visibility.clientEnabled('booking');
    final showGallery = visibility.clientEnabled('gallery');
    final showOffers = visibility.clientEnabled('party_offers');

    if (_loading &&
        _events.isEmpty &&
        _gallery.isEmpty &&
        _offers.isEmpty) {
      return const AsyncStateView<void>.loading();
    }

    if (_error != null &&
        _events.isEmpty &&
        _gallery.isEmpty &&
        _offers.isEmpty) {
      return AsyncStateView<void>.error(
        message: _error!,
        onRetry: () => _loadInitial(force: true),
      );
    }

    return RefreshIndicator(
      onRefresh: () => _loadInitial(force: true),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final isWide = constraints.maxWidth >= 720;
          final gridCount = constraints.maxWidth >= 1080 ? 3 : 2;

          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              if (showOffers) ...[
                _SectionHeader(
                  key: const ValueKey('customer_offers_section'),
                  title: strings.t('party_offers_section'),
                  icon: Icons.confirmation_num_outlined,
                ),
                const SizedBox(height: 10),
                if (_offers.isEmpty)
                  Text(
                    strings.t('empty_title'),
                    style: TextStyle(color: colors.inkMuted),
                  )
                else
                  SizedBox(
                    height: 176,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: _offers.length,
                      separatorBuilder: (_, _) => const SizedBox(width: 12),
                      itemBuilder: (context, index) {
                        final offer = _offers[index];
                        return _OfferCard(
                          offer: offer,
                          isArabic: strings.isArabic,
                          onTap: widget.onSelectOffer == null
                              ? null
                              : () => widget.onSelectOffer!(offer),
                        );
                      },
                    ),
                  ),
                const SizedBox(height: 20),
              ],
              if (showGallery) ...[
                _SectionHeader(
                  key: const ValueKey('customer_gallery_section'),
                  title: strings.t('gallery_section'),
                  icon: Icons.photo_library_outlined,
                ),
                const SizedBox(height: 10),
                if (_gallery.isEmpty)
                  Text(
                    strings.t('empty_title'),
                    style: TextStyle(color: colors.inkMuted),
                  )
                else
                  SizedBox(
                    height: 140,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: _gallery.length,
                      separatorBuilder: (_, _) => const SizedBox(width: 10),
                      itemBuilder: (context, index) {
                        final photo = _gallery[index];
                        final resolved = _resolveMediaUrl(photo.imageUrl);
                        return _GalleryTile(
                          caption: photo.captionAr,
                          imageUrl: resolved,
                        );
                      },
                    ),
                  ),
                const SizedBox(height: 20),
              ],
              if (showBooking) ...[
                _SectionHeader(
                  title: strings.t('events_packages'),
                  icon: Icons.celebration_outlined,
                ),
                const SizedBox(height: 10),
                TextField(
                  key: const ValueKey('events_search_input'),
                  controller: _searchController,
                  onChanged: (_) {
                    _searchDebounce?.cancel();
                    _searchDebounce = Timer(
                      const Duration(milliseconds: 300),
                      _reloadEventsOnly,
                    );
                  },
                  decoration: InputDecoration(
                    hintText: strings.t('search_events'),
                    prefixIcon: const Icon(Icons.search),
                    suffixIcon: _searchController.text.isNotEmpty
                        ? IconButton(
                            onPressed: () {
                              _searchController.clear();
                              _reloadEventsOnly();
                            },
                            icon: const Icon(Icons.clear),
                          )
                        : null,
                  ),
                ),
                const SizedBox(height: 10),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      for (final cat in _categories)
                        Padding(
                          padding: const EdgeInsetsDirectional.only(end: 8),
                          child: ChoiceChip(
                            label: Text(strings.t(cat.labelKey)),
                            selected: _selectedCategory == cat.id,
                            onSelected: (selected) {
                              if (!selected) return;
                              setState(() => _selectedCategory = cat.id);
                              _reloadEventsOnly();
                            },
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                if (_events.isEmpty)
                  AsyncStateView<void>.empty(
                    emptyTitle: strings.t('empty_title'),
                    onRetry: _reloadEventsOnly,
                  )
                else if (isWide)
                  GridView.builder(
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                      crossAxisCount: gridCount,
                      crossAxisSpacing: 12,
                      mainAxisSpacing: 12,
                      childAspectRatio: 1.32,
                    ),
                    itemCount: _events.length,
                    itemBuilder: (context, index) => _EventCard(
                      event: _events[index],
                      onBook: widget.onBookEvent == null
                          ? null
                          : () => widget.onBookEvent!(_events[index]),
                    ),
                  )
                else
                  Column(
                    children: [
                      for (final event in _events) ...[
                        _EventCard(
                          event: event,
                          onBook: widget.onBookEvent == null
                              ? null
                              : () => widget.onBookEvent!(event),
                        ),
                        const SizedBox(height: 12),
                      ],
                    ],
                  ),
                if (_pagination.hasMore) ...[
                  const SizedBox(height: 12),
                  Center(
                    child: OutlinedButton(
                      onPressed: _loadingMore ? null : _loadMoreEvents,
                      child: _loadingMore
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : Text(strings.t('load_more')),
                    ),
                  ),
                ],
              ],
            ],
          );
        },
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  final String title;
  final IconData icon;

  const _SectionHeader({
    super.key,
    required this.title,
    required this.icon,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).extension<LayalinColors>()!;
    return Row(
      children: [
        Icon(icon, color: colors.accentBright, size: 22),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            title,
            style: Theme.of(context)
                .textTheme
                .titleMedium
                ?.copyWith(fontWeight: FontWeight.w700),
          ),
        ),
      ],
    );
  }
}

class _OfferCard extends StatelessWidget {
  final PartyOffer offer;
  final bool isArabic;
  final VoidCallback? onTap;

  const _OfferCard({
    required this.offer,
    required this.isArabic,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;
    final audienceText = isArabic ? offer.audienceAr : offer.audienceEn;

    return SizedBox(
      width: 248,
      child: Card(
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(16),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        offer.venueName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context)
                            .textTheme
                            .titleSmall
                            ?.copyWith(fontWeight: FontWeight.w700),
                      ),
                    ),
                    StatusBadge(
                      status: offer.audience,
                      label: audienceText,
                      tone: StatusBadgeTone.review,
                      compact: true,
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  '${offer.eventDate} • ${offer.eventTime}',
                  style: TextStyle(color: colors.inkMuted, fontSize: 12),
                ),
                const Spacer(),
                Row(
                  children: [
                    Text(
                      '${offer.ticketPrice.toStringAsFixed(0)} ${strings.t('egp')}',
                      style: TextStyle(
                        color: colors.accentBright,
                        fontWeight: FontWeight.w800,
                        fontSize: 16,
                      ),
                    ),
                    const Spacer(),
                    if (offer.remaining != null)
                      Text(
                        strings.t(
                          'remaining_tickets',
                          args: {'count': '${offer.remaining}'},
                        ),
                        style: TextStyle(
                          color: colors.statusApproved,
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _GalleryTile extends StatelessWidget {
  final String caption;
  final String imageUrl;

  const _GalleryTile({
    required this.caption,
    required this.imageUrl,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).extension<LayalinColors>()!;
    return SizedBox(
      width: 210,
      child: Card(
        clipBehavior: Clip.antiAlias,
        child: Stack(
          fit: StackFit.expand,
          children: [
            if (imageUrl.isNotEmpty)
              Image.network(
                imageUrl,
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => Container(
                  color: colors.subtle,
                  child: Icon(Icons.photo_outlined, color: colors.inkMuted),
                ),
              )
            else
              Container(
                color: colors.subtle,
                child: Icon(Icons.photo_outlined, color: colors.inkMuted),
              ),
            if (caption.trim().isNotEmpty)
              Align(
                alignment: Alignment.bottomCenter,
                child: Container(
                  width: double.infinity,
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  color: Colors.black.withValues(alpha: 0.62),
                  child: Text(
                    caption,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _EventCard extends StatelessWidget {
  final CustomerEvent event;
  final VoidCallback? onBook;

  const _EventCard({
    required this.event,
    this.onBook,
  });

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    event.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context)
                        .textTheme
                        .titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                ),
                const SizedBox(width: 8),
                StatusBadge(
                  status: event.category,
                  label: event.category,
                  tone: StatusBadgeTone.review,
                  compact: true,
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              '${event.venueName} • ${event.timeSlot}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: colors.inkMuted, fontSize: 13),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 12,
              children: [
                Text(
                  strings.t(
                    'capacity_guests',
                    args: {'count': '${event.capacity}'},
                  ),
                  style: TextStyle(color: colors.inkMuted, fontSize: 12),
                ),
                Text(
                  strings.t(
                    'chairs_included',
                    args: {'count': '${event.chairsCount}'},
                  ),
                  style: TextStyle(color: colors.inkMuted, fontSize: 12),
                ),
              ],
            ),
            if (event.description.trim().isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                event.description,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(color: colors.inkMuted, fontSize: 12),
              ),
            ],
            const SizedBox(height: 10),
            Row(
              children: [
                Text(
                  '${event.price.toStringAsFixed(0)} ${strings.t('egp')}',
                  style: TextStyle(
                    color: colors.accentBright,
                    fontWeight: FontWeight.w800,
                    fontSize: 17,
                  ),
                ),
                const Spacer(),
                FilledButton(
                  onPressed: onBook,
                  child: Text(strings.t('book_this_package')),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
