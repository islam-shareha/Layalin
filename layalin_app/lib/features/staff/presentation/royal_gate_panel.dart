import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/pdf_download_button.dart';
import '../data/staff_repository.dart';
import '../models/staff_models.dart';

/// Royal Gate custom quote builder and catalog calculator for Staff & Manager.
class RoyalGatePanel extends ConsumerStatefulWidget {
  final bool isManager;

  const RoyalGatePanel({super.key, this.isManager = false});

  @override
  ConsumerState<RoyalGatePanel> createState() => _RoyalGatePanelState();
}

class _RoyalGatePanelState extends ConsumerState<RoyalGatePanel> {
  bool _loading = true;
  bool _submitting = false;
  String? _error;

  RgCatalog _catalog = const RgCatalog();
  int? _selectedVenueId;
  String _dayType = 'full';
  String _packageTier = 'standard';
  final Set<int> _selectedItemIds = <int>{};
  RgQuoteResult? _quote;

  final TextEditingController _paxCtrl = TextEditingController(text: '100');
  final TextEditingController _clientNameCtrl = TextEditingController();
  final TextEditingController _clientPhoneCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadCatalog);
  }

  @override
  void dispose() {
    _paxCtrl.dispose();
    _clientNameCtrl.dispose();
    _clientPhoneCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadCatalog() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final catalog = await ref.read(staffRepositoryProvider).getRgCatalog();
      if (!mounted) return;
      setState(() {
        _catalog = catalog;
        _selectedVenueId = catalog.venues.isNotEmpty
            ? catalog.venues.first.id
            : null;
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

  Map<String, dynamic> _buildQuotePayload() {
    return <String, dynamic>{
      'venueId': ?_selectedVenueId,
      'dayType': _dayType,
      'packageTier': _packageTier,
      'pax': int.tryParse(_paxCtrl.text.trim()) ?? 50,
      'itemIds': _selectedItemIds.toList(growable: false),
      if (_clientNameCtrl.text.trim().isNotEmpty)
        'customerName': _clientNameCtrl.text.trim(),
      if (_clientPhoneCtrl.text.trim().isNotEmpty)
        'customerPhone': _clientPhoneCtrl.text.trim(),
    };
  }

  Future<void> _calculateQuote() async {
    setState(() => _submitting = true);
    try {
      final quote = await ref
          .read(staffRepositoryProvider)
          .calculateRgQuote(_buildQuotePayload());
      if (!mounted) return;
      setState(() {
        _quote = quote;
        _submitting = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    } catch (err) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.toString())));
    }
  }

  Future<void> _confirmOrder() async {
    final strings = AppStrings.of(context);
    setState(() => _submitting = true);
    try {
      final order = await ref
          .read(staffRepositoryProvider)
          .confirmRgQuoteOrder(_buildQuotePayload());
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('${strings.t('confirm')}: RG-${order.id}')),
      );
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final isAr = Localizations.localeOf(context).languageCode == 'ar';

    if (_loading) {
      return const AsyncStateView<Object?>.loading();
    }
    if (_error != null) {
      return AsyncStateView<Object?>.error(
        message: _error!,
        onRetry: _loadCatalog,
      );
    }

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          strings.t('staff_quotes'),
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        const SizedBox(height: 16),
        if (_catalog.venues.isNotEmpty)
          DropdownButtonFormField<int>(
            initialValue: _selectedVenueId,
            decoration: InputDecoration(labelText: strings.t('select_venue')),
            items: _catalog.venues
                .map(
                  (v) => DropdownMenuItem<int>(
                    value: v.id,
                    child: Text(isAr || v.nameEn.isEmpty ? v.nameAr : v.nameEn),
                  ),
                )
                .toList(),
            onChanged: (v) => setState(() => _selectedVenueId = v),
          ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: DropdownButtonFormField<String>(
                initialValue: _dayType,
                decoration: const InputDecoration(labelText: 'Day Type'),
                items: const [
                  DropdownMenuItem(value: 'full', child: Text('Full Day')),
                  DropdownMenuItem(value: 'half', child: Text('Half Day')),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _dayType = v);
                },
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: DropdownButtonFormField<String>(
                initialValue: _packageTier,
                decoration: const InputDecoration(labelText: 'Package Tier'),
                items: const [
                  DropdownMenuItem(value: 'standard', child: Text('Standard')),
                  DropdownMenuItem(value: 'pkg450', child: Text('Pkg 450')),
                  DropdownMenuItem(value: 'pkg650', child: Text('Pkg 650')),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _packageTier = v);
                },
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _paxCtrl,
          keyboardType: TextInputType.number,
          decoration: const InputDecoration(labelText: 'Guests (PAX)'),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _clientNameCtrl,
                decoration: InputDecoration(labelText: strings.t('full_name')),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: TextField(
                controller: _clientPhoneCtrl,
                keyboardType: TextInputType.phone,
                decoration: InputDecoration(labelText: strings.t('phone')),
              ),
            ),
          ],
        ),
        if (_catalog.items.isNotEmpty) ...[
          const SizedBox(height: 16),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: _catalog.items.map((item) {
              final selected = _selectedItemIds.contains(item.id);
              final title = isAr || item.nameEn.isEmpty
                  ? item.nameAr
                  : item.nameEn;
              return FilterChip(
                label: Text('$title (${item.price.toStringAsFixed(0)})'),
                selected: selected,
                onSelected: (v) {
                  setState(() {
                    if (v) {
                      _selectedItemIds.add(item.id);
                    } else {
                      _selectedItemIds.remove(item.id);
                    }
                  });
                },
              );
            }).toList(),
          ),
        ],
        const SizedBox(height: 16),
        ElevatedButton.icon(
          key: const ValueKey('rg_calculate_quote_button'),
          onPressed: _submitting ? null : _calculateQuote,
          icon: const Icon(Icons.calculate_outlined),
          label: Text(strings.t('calculate_quote')),
        ),
        if (_quote != null) ...[
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ..._quote!.lines.map(
                    (line) => Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              isAr || line.labelEn.isEmpty
                                  ? line.labelAr
                                  : line.labelEn,
                            ),
                          ),
                          Text('${line.total.toStringAsFixed(0)} EGP'),
                        ],
                      ),
                    ),
                  ),
                  const Divider(),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        strings.t('total'),
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      Text(
                        '${_quote!.total.toStringAsFixed(0)} EGP',
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      ElevatedButton.icon(
                        onPressed: _submitting ? null : _confirmOrder,
                        icon: const Icon(Icons.check),
                        label: Text(strings.t('confirm_quote_order')),
                      ),
                      PdfDownloadButton(
                        path: '/api/rg/quote/pdf',
                        usePost: true,
                        postBody: _buildQuotePayload(),
                        fileName: 'royal-gate-quote.pdf',
                        label: strings.t('quote_pdf'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}
