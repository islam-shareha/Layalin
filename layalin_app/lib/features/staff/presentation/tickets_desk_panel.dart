import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/image_picker_field.dart';
import '../../customer/models/customer_models.dart';
import '../data/staff_repository.dart';
import '../models/staff_models.dart';

/// Staff Tickets Desk panel: upcoming events, desk collection (Cash/Fawry/InstaPay ONLY),
/// and pending transfer confirmation. Never exposes Paymob.
class TicketsDeskPanel extends ConsumerStatefulWidget {
  final bool isManager;

  const TicketsDeskPanel({super.key, this.isManager = false});

  @override
  ConsumerState<TicketsDeskPanel> createState() => _TicketsDeskPanelState();
}

class _TicketsDeskPanelState extends ConsumerState<TicketsDeskPanel> {
  static const List<String> _deskMethods = <String>[
    'cash',
    'fawry',
    'instapay',
  ];

  bool _loading = true;
  bool _submitting = false;
  String? _error;

  List<TicketEventOption> _events = const [];
  List<CrmCustomer> _customers = const [];
  List<PendingDeskTicket> _pending = const [];
  List<GuestPassItem> _issuedPasses = const [];

  int? _selectedEventId;
  int? _selectedCustomerId;
  String _method = 'cash';
  String? _transferImageBase64;
  final TextEditingController _ticketsCtrl = TextEditingController(text: '1');
  final TextEditingController _promoCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadAll);
  }

  @override
  void dispose() {
    _ticketsCtrl.dispose();
    _promoCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final repo = ref.read(staffRepositoryProvider);
    try {
      final results = await Future.wait([
        repo.getUpcomingTicketEvents(),
        repo.getTicketCustomers(),
        repo.getPendingDeskTickets(),
      ]);
      if (!mounted) return;
      final catalog = results[0] as UpcomingTicketsCatalog;
      final customers = results[1] as List<CrmCustomer>;
      final pending = results[2] as List<PendingDeskTicket>;
      setState(() {
        _events = catalog.events;
        _customers = customers;
        _pending = pending;
        _selectedEventId ??= _events.isNotEmpty ? _events.first.id : null;
        _selectedCustomerId ??= _customers.isNotEmpty
            ? _customers.first.id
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

  Future<void> _collect() async {
    final strings = AppStrings.of(context);
    final eventId = _selectedEventId;
    final customerId = _selectedCustomerId;
    final count = int.tryParse(_ticketsCtrl.text.trim()) ?? 1;
    if (eventId == null || customerId == null || count < 1) return;

    setState(() => _submitting = true);
    try {
      final passes = await ref
          .read(staffRepositoryProvider)
          .collectDeskTickets(
            DeskTicketCollectPayload(
              customerId: customerId,
              eventId: eventId,
              tickets: count,
              method: _method,
              transferImage: _method == 'instapay'
                  ? _transferImageBase64
                  : null,
              promoCode: _promoCtrl.text,
            ),
          );
      if (!mounted) return;
      setState(() {
        _issuedPasses = passes;
        _submitting = false;
      });
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(strings.t('confirm'))));
      await _loadAll();
    } on FormatException catch (err) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  Future<void> _confirmPending(PendingDeskTicket ticket) async {
    final strings = AppStrings.of(context);
    final refCtrl = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(strings.t('confirm_payment')),
        content: TextField(
          controller: refCtrl,
          decoration: InputDecoration(
            labelText: strings.t('payment_reference'),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(strings.t('cancel')),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(strings.t('confirm_payment')),
          ),
        ],
      ),
    );
    final reference = refCtrl.text.trim();
    refCtrl.dispose();
    if (confirmed != true || reference.isEmpty || !mounted) return;

    try {
      await ref
          .read(staffRepositoryProvider)
          .confirmPendingTicket(bookingId: ticket.id, reference: reference);
      if (!mounted) return;
      await _loadAll();
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(err.message)));
    }
  }

  String _methodLabel(AppStrings strings, String method) {
    switch (method) {
      case 'fawry':
        return strings.t('method_fawry');
      case 'instapay':
        return strings.t('method_instapay');
      case 'cash':
      default:
        return strings.t('method_cash');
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

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          strings.t('collect_ticket_payment'),
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        const SizedBox(height: 8),
        if (_events.isNotEmpty)
          ..._events.map(
            (e) => Card(
              child: ListTile(
                title: Text(e.title),
                subtitle: Text(
                  '${e.venueName} · ${e.eventDate} · ${e.ticketPrice.toStringAsFixed(0)} EGP · ${strings.t('tickets_left', args: {'count': '${e.remaining}'})}',
                ),
                selected: _selectedEventId == e.id,
                onTap: () => setState(() => _selectedEventId = e.id),
              ),
            ),
          ),
        const SizedBox(height: 16),
        if (_customers.isNotEmpty)
          DropdownButtonFormField<int>(
            initialValue: _selectedCustomerId,
            decoration: InputDecoration(labelText: strings.t('crm_customers')),
            items: _customers
                .map(
                  (c) => DropdownMenuItem<int>(
                    value: c.id,
                    child: Text('${c.fullName} (${c.phone})'),
                  ),
                )
                .toList(),
            onChanged: (v) => setState(() => _selectedCustomerId = v),
          ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _ticketsCtrl,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  labelText: strings.t('tickets_count'),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: DropdownButtonFormField<String>(
                initialValue: _method,
                decoration: const InputDecoration(labelText: 'Method'),
                items: _deskMethods
                    .map(
                      (m) => DropdownMenuItem<String>(
                        value: m,
                        child: Text(_methodLabel(strings, m)),
                      ),
                    )
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _method = v);
                },
              ),
            ),
          ],
        ),
        if (_method == 'instapay') ...[
          const SizedBox(height: 8),
          ImagePickerField(
            label: strings.t('method_instapay'),
            initialValue: _transferImageBase64,
            onChanged: (v) => setState(() => _transferImageBase64 = v),
          ),
        ],
        const SizedBox(height: 8),
        TextField(
          controller: _promoCtrl,
          decoration: InputDecoration(labelText: strings.t('promo_code')),
        ),
        const SizedBox(height: 16),
        ElevatedButton.icon(
          onPressed: _submitting ? null : _collect,
          icon: const Icon(Icons.confirmation_number_outlined),
          label: Text(strings.t('collect_ticket_payment')),
        ),
        if (_issuedPasses.isNotEmpty) ...[
          const SizedBox(height: 16),
          ..._issuedPasses.map(
            (p) => Card(
              child: ListTile(
                leading: const Icon(Icons.qr_code_2),
                title: Text(p.guestName),
                subtitle: Text(p.qrToken),
              ),
            ),
          ),
        ],
        const SizedBox(height: 24),
        Text(
          strings.t('pending_ticket_confirmations'),
          style: Theme.of(context).textTheme.titleLarge,
        ),
        const SizedBox(height: 8),
        if (_pending.isEmpty)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Text(strings.t('empty_title')),
            ),
          )
        else
          ..._pending.map(
            (t) => Card(
              child: ListTile(
                title: Text('${t.bookingCode} · ${t.partyTitle}'),
                subtitle: Text(
                  '${t.clientName} · ${t.ticketCount}x · ${t.totalPrice.toStringAsFixed(0)} EGP (${t.paymentMethod})',
                ),
                trailing: ElevatedButton(
                  onPressed: () => _confirmPending(t),
                  child: Text(strings.t('confirm_payment')),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
