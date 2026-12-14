import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../staff/models/staff_models.dart';
import '../data/manager_repository.dart';
import '../models/manager_models.dart';

/// Manager panel for chair pricing settings, venue CRUD, and Royal Gate admin catalog.
class PricesAndVenuesPanel extends ConsumerStatefulWidget {
  const PricesAndVenuesPanel({super.key});

  @override
  ConsumerState<PricesAndVenuesPanel> createState() =>
      _PricesAndVenuesPanelState();
}

class _PricesAndVenuesPanelState extends ConsumerState<PricesAndVenuesPanel> {
  bool _loading = true;
  String? _error;

  List<ManagerVenue> _venues = const [];
  RgCatalog _rgCatalog = const RgCatalog();

  final TextEditingController _chairBaseCtrl = TextEditingController();
  final TextEditingController _vipChairCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadAll);
  }

  @override
  void dispose() {
    _chairBaseCtrl.dispose();
    _vipChairCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final repo = ref.read(managerRepositoryProvider);
    try {
      final results = await Future.wait([
        repo.getPriceSettings(),
        repo.getVenues(),
        repo.getRgCatalog(),
      ]);
      if (!mounted) return;
      final settings = results[0] as ChairPriceSettings;
      _chairBaseCtrl.text = settings.chairBase.toStringAsFixed(0);
      _vipChairCtrl.text = settings.vipChairPrice.toStringAsFixed(0);
      setState(() {
        _venues = results[1] as List<ManagerVenue>;
        _rgCatalog = results[2] as RgCatalog;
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

  Future<void> _savePrices() async {
    final strings = AppStrings.of(context);
    try {
      await ref
          .read(managerRepositoryProvider)
          .updatePriceSettings(
            ChairPriceSettings(
              chairBase: double.tryParse(_chairBaseCtrl.text.trim()) ?? 0,
              vipChairPrice: double.tryParse(_vipChairCtrl.text.trim()) ?? 0,
            ),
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

  Future<void> _addVenueDialog() async {
    final strings = AppStrings.of(context);
    final nameCtrl = TextEditingController();
    final capCtrl = TextEditingController(text: '200');
    final priceCtrl = TextEditingController(text: '5000');

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(strings.t('add_venue')),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: InputDecoration(labelText: strings.t('venue_name')),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: capCtrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Capacity'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: priceCtrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Base Price (EGP)'),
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
    );
    final name = nameCtrl.text.trim();
    final cap = int.tryParse(capCtrl.text.trim()) ?? 100;
    final price = double.tryParse(priceCtrl.text.trim()) ?? 0;
    nameCtrl.dispose();
    capCtrl.dispose();
    priceCtrl.dispose();
    if (ok != true || name.isEmpty || !mounted) return;

    try {
      await ref
          .read(managerRepositoryProvider)
          .createVenue(name: name, capacity: cap, basePrice: price);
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
    if (_loading) return const AsyncStateView<Object?>.loading();
    if (_error != null) {
      return AsyncStateView<Object?>.error(message: _error!, onRetry: _loadAll);
    }

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          strings.t('price_settings_title'),
          style: Theme.of(context).textTheme.titleLarge,
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _chairBaseCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Chair Base Price',
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: TextField(
                controller: _vipChairCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'VIP Chair Price'),
              ),
            ),
            const SizedBox(width: 8),
            ElevatedButton(
              onPressed: _savePrices,
              child: Text(strings.t('save')),
            ),
          ],
        ),
        const SizedBox(height: 24),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              strings.t('venues_halls'),
              style: Theme.of(context).textTheme.titleLarge,
            ),
            ElevatedButton.icon(
              onPressed: _addVenueDialog,
              icon: const Icon(Icons.add),
              label: Text(strings.t('add_venue')),
            ),
          ],
        ),
        const SizedBox(height: 8),
        if (_venues.isEmpty)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Text(strings.t('empty_title')),
            ),
          )
        else
          ..._venues.map(
            (v) => Card(
              child: ListTile(
                title: Text(v.name),
                subtitle: Text(
                  'Capacity: ${v.capacity} · ${v.basePrice.toStringAsFixed(0)} EGP',
                ),
                trailing: IconButton(
                  icon: const Icon(Icons.delete_outline),
                  onPressed: () async {
                    await ref.read(managerRepositoryProvider).deleteVenue(v.id);
                    if (mounted) await _loadAll();
                  },
                ),
              ),
            ),
          ),
        const SizedBox(height: 24),
        Text(
          'Royal Gate Catalog (${_rgCatalog.items.length} items)',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: 8),
        ..._rgCatalog.items.map(
          (item) => Card(
            child: ListTile(
              title: Text(item.nameEn.isNotEmpty ? item.nameEn : item.nameAr),
              subtitle: Text(
                '${item.category} · ${item.price.toStringAsFixed(0)} EGP',
              ),
              trailing: IconButton(
                icon: const Icon(Icons.delete_outline),
                onPressed: () async {
                  await ref
                      .read(managerRepositoryProvider)
                      .deleteRgItem(item.id);
                  if (mounted) await _loadAll();
                },
              ),
            ),
          ),
        ),
      ],
    );
  }
}
