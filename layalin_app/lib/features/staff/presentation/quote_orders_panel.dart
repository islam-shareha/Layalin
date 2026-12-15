import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/status_badge.dart';
import '../data/staff_repository.dart';
import '../models/staff_models.dart';

/// Combined view of Royal Gate saved quote orders and unified site bookings.
class QuoteOrdersPanel extends ConsumerStatefulWidget {
  final bool isManager;

  const QuoteOrdersPanel({super.key, this.isManager = false});

  @override
  ConsumerState<QuoteOrdersPanel> createState() => _QuoteOrdersPanelState();
}

class _QuoteOrdersPanelState extends ConsumerState<QuoteOrdersPanel> {
  String _siteType = 'all';
  bool _loading = true;
  String? _error;

  List<RgQuoteOrder> _orders = const [];
  List<RgSiteBooking> _siteBookings = const [];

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
    final repo = ref.read(staffRepositoryProvider);
    try {
      final results = await Future.wait([
        repo.getRgQuoteOrders(),
        repo.getRgSiteBookings(type: _siteType),
      ]);
      if (!mounted) return;
      setState(() {
        _orders = results[0] as List<RgQuoteOrder>;
        _siteBookings = results[1] as List<RgSiteBooking>;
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

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);

    if (_loading) {
      return const AsyncStateView<Object?>.loading();
    }
    if (_error != null) {
      return AsyncStateView<Object?>.error(message: _error!, onRetry: _loadAll);
    }

    return RefreshIndicator(
      onRefresh: _loadAll,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                strings.t('rg_quote_orders_title'),
                style: Theme.of(context).textTheme.titleLarge,
              ),
              IconButton(onPressed: _loadAll, icon: const Icon(Icons.refresh)),
            ],
          ),
          const SizedBox(height: 8),
          if (_orders.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text(strings.t('empty_title')),
              ),
            )
          else
            ..._orders.map(
              (o) => Card(
                child: ListTile(
                  title: Text('RG-${o.id} · ${o.total.toStringAsFixed(0)} EGP'),
                  subtitle: Text(
                    [
                      o.createdByName,
                      o.createdAt,
                    ].where((e) => e.isNotEmpty).join(' · '),
                  ),
                ),
              ),
            ),
          const SizedBox(height: 24),
          Text(
            strings.t('rg_site_bookings'),
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 8),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: ['all', 'event', 'ticket', 'quote'].map((t) {
                return Padding(
                  padding: const EdgeInsetsDirectional.only(end: 8),
                  child: ChoiceChip(
                    label: Text(_siteTypeLabel(strings, t)),
                    selected: _siteType == t,
                    onSelected: (_) {
                      setState(() => _siteType = t);
                      _loadAll();
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          const SizedBox(height: 8),
          if (_siteBookings.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text(strings.t('empty_title')),
              ),
            )
          else
            ..._siteBookings.map(
              (b) => Card(
                child: ListTile(
                  title: Text('${b.reference} · ${b.title}'),
                  subtitle: Text(
                    [
                      b.typeLabel,
                      b.customerName,
                      '${b.total.toStringAsFixed(0)} EGP',
                    ].where((e) => e.isNotEmpty).join(' · '),
                  ),
                  trailing: StatusBadge(status: b.status),
                ),
              ),
            ),
        ],
      ),
    );
  }

  String _siteTypeLabel(AppStrings strings, String type) {
    if (!strings.isArabic) {
      return switch (type) {
        'all' => 'All',
        'event' => 'Events',
        'ticket' => 'Tickets',
        'quote' => 'Quotes',
        _ => type.toUpperCase(),
      };
    }
    return switch (type) {
      'all' => 'الكل',
      'event' => 'فعاليات',
      'ticket' => 'تذاكر',
      'quote' => 'عروض أسعار',
      _ => type,
    };
  }
}
