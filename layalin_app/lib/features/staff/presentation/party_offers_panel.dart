import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/layalin_theme.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/image_picker_field.dart';
import '../../../core/widgets/status_badge.dart';
import '../../customer/models/customer_models.dart';
import '../data/staff_repository.dart';

/// Reusable Party Offers panel for Staff (list/create) and Manager (+ delete).
class PartyOffersPanel extends ConsumerStatefulWidget {
  final bool isManager;

  const PartyOffersPanel({super.key, this.isManager = false});

  @override
  ConsumerState<PartyOffersPanel> createState() => _PartyOffersPanelState();
}

class _PartyOffersPanelState extends ConsumerState<PartyOffersPanel> {
  bool _loading = true;
  String? _error;
  List<PartyOffer> _offers = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await ref.read(staffRepositoryProvider).getPartyOffers();
      if (!mounted) return;
      setState(() {
        _offers = list;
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

  Future<void> _deleteOffer(int id) async {
    try {
      await ref.read(staffRepositoryProvider).deletePartyOffer(id);
      if (mounted) await _load();
    } on ApiException catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(err.message)));
      }
    }
  }

  Future<void> _openCreateDialog() async {
    final strings = AppStrings.of(context);
    final venueCtrl = TextEditingController();
    final dateCtrl = TextEditingController(text: '2026-12-30');
    final timeCtrl = TextEditingController(text: '20:00');
    final priceCtrl = TextEditingController(text: '300');
    final limitCtrl = TextEditingController(text: '100');
    String? imageData;

    final created = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(strings.t('new_party_offer')),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: venueCtrl,
                  decoration: InputDecoration(
                    labelText: strings.t('venue_name'),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: dateCtrl,
                  decoration: InputDecoration(
                    labelText: strings.t('requested_date'),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: timeCtrl,
                  decoration: InputDecoration(
                    labelText: strings.t('time_slot'),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: priceCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: strings.t('ticket_price'),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: limitCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: strings.t('ticket_limit'),
                  ),
                ),
                const SizedBox(height: 10),
                ImagePickerField(
                  initialValue: imageData,
                  onChanged: (val) => setDialogState(() => imageData = val),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: Text(strings.t('cancel')),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: Text(strings.t('save')),
            ),
          ],
        ),
      ),
    );
    if (created != true || !mounted) return;
    try {
      await ref.read(staffRepositoryProvider).createPartyOffer({
        'venueName': venueCtrl.text.trim(),
        'eventDate': dateCtrl.text.trim(),
        'eventTime': timeCtrl.text.trim(),
        'audience': 'mixed',
        'ticketPrice': double.tryParse(priceCtrl.text.trim()) ?? 0,
        'ticketLimit': int.tryParse(limitCtrl.text.trim()) ?? 0,
        'imageData': ?imageData,
      });
      if (mounted) await _load();
    } on ApiException catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(err.message)));
      }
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
          Align(
            alignment: AlignmentDirectional.centerEnd,
            child: FilledButton.icon(
              onPressed: _openCreateDialog,
              icon: const Icon(Icons.add),
              label: Text(strings.t('new_party_offer')),
            ),
          ),
          const SizedBox(height: 12),
          if (_offers.isEmpty)
            AsyncStateView<void>.empty(
              emptyTitle: strings.t('empty_title'),
              onRetry: _load,
            ),
          for (final offer in _offers) ...[
            Card(
              child: ListTile(
                title: Text(
                  offer.venueName,
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                subtitle: Text(
                  '${offer.eventDate} • ${offer.eventTime} • ${offer.ticketPrice.toStringAsFixed(0)} ${strings.t('egp')}',
                ),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    StatusBadge(
                      status: offer.isActive ? 'active' : 'inactive',
                      compact: true,
                    ),
                    if (widget.isManager)
                      IconButton(
                        key: ValueKey('delete_offer_${offer.id}'),
                        onPressed: () => _deleteOffer(offer.id),
                        icon: Icon(
                          Icons.delete_outline,
                          color: colors.statusRejected,
                        ),
                      ),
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
