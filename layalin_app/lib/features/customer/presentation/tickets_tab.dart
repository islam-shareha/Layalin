import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../../core/auth/models.dart';
import '../../../core/auth/visibility_provider.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/layalin_theme.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/image_picker_field.dart';
import '../../../core/widgets/pdf_download_button.dart';
import '../../../core/widgets/status_badge.dart';
import '../data/customer_repository.dart';
import '../models/customer_models.dart';
import 'paymob_checkout_screen.dart';

/// Customer Tickets tab: Loyalty & Referral card, upcoming ticketed events,
/// party offers checkout, waitlist join/leave, and My Tickets with QR/PDF passes.
class TicketsTab extends ConsumerStatefulWidget {
  final PartyOffer? initialOffer;

  const TicketsTab({super.key, this.initialOffer});

  @override
  ConsumerState<TicketsTab> createState() => _TicketsTabState();
}

class _TicketsTabState extends ConsumerState<TicketsTab> {
  bool _loading = true;
  String? _error;

  UpcomingTicketsCatalog _catalog = const UpcomingTicketsCatalog(
    events: [],
    settings: TicketSettings(),
  );
  List<PartyOffer> _offers = const [];
  List<TicketOrder> _myTickets = const [];
  List<WaitlistEntry> _waitlist = const [];
  LoyaltyProfile? _loyalty;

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
    final repo = ref.read(customerRepositoryProvider);
    final visState = ref.read(visibilityProvider);
    final vis = visState.hasValue
        ? visState.requireValue
        : await ref.read(visibilityProvider.future);
    if (!mounted) return;

    try {
      final catalogFuture = repo.getUpcomingTickets();
      final offersFuture = vis.clientEnabled('party_offers')
          ? repo.getPartyOffers()
          : Future.value(const <PartyOffer>[]);
      final myTicketsFuture = vis.clientEnabled('my_bookings')
          ? repo.getMyTickets()
          : Future.value(const <TicketOrder>[]);
      final waitlistFuture = repo.getMyWaitlist();
      final loyaltyFuture = repo.getLoyaltyProfile();

      final results = await Future.wait([
        catalogFuture,
        offersFuture,
        myTicketsFuture,
        waitlistFuture,
        loyaltyFuture,
      ]);

      if (!mounted) return;
      setState(() {
        _catalog = results[0] as UpcomingTicketsCatalog;
        _offers = results[1] as List<PartyOffer>;
        _myTickets = results[2] as List<TicketOrder>;
        _waitlist = results[3] as List<WaitlistEntry>;
        _loyalty = results[4] as LoyaltyProfile;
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

  Future<void> _joinWaitlist({int? eventId, int? offerId}) async {
    final strings = AppStrings.of(context);
    try {
      await ref.read(customerRepositoryProvider).joinWaitlist(
            eventId: eventId,
            offerId: offerId,
            ticketsWanted: 1,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(strings.t('waitlist_joined'))),
      );
      await _loadAll();
    } on ApiException catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(err.message)),
      );
    }
  }

  Future<void> _leaveWaitlist(int id) async {
    try {
      await ref.read(customerRepositoryProvider).leaveWaitlist(id);
      if (mounted) await _loadAll();
    } on ApiException catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err.message)),
        );
      }
    }
  }

  Future<void> _openCheckout({
    required String title,
    required double unitPrice,
    int? eventId,
    int? offerId,
  }) async {
    final completed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _TicketCheckoutSheet(
        title: title,
        unitPrice: unitPrice,
        eventId: eventId,
        offerId: offerId,
        settings: _catalog.settings,
        loyalty: _loyalty,
      ),
    );
    if (completed == true && mounted) {
      await _loadAll();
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
        onRetry: _loadAll,
      );
    }

    return RefreshIndicator(
      onRefresh: _loadAll,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_loyalty != null) ...[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(
                          Icons.stars_rounded,
                          color: colors.accentBright,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            strings.t('loyalty_card_title'),
                            style: Theme.of(context)
                                .textTheme
                                .titleMedium
                                ?.copyWith(fontWeight: FontWeight.w700),
                          ),
                        ),
                        StatusBadge(
                          status: 'active',
                          label: strings.t(
                            'loyalty_points_balance',
                            args: {'points': '${_loyalty!.loyaltyPoints}'},
                          ),
                          tone: StatusBadgeTone.approved,
                        ),
                      ],
                    ),
                    if (_loyalty!.referralCode.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      SelectableText(
                        '${strings.t('your_referral_code')} ${_loyalty!.referralCode}',
                        style: TextStyle(
                          color: colors.inkMuted,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
          ],
          Text(
            strings.t('upcoming_ticket_events'),
            style: Theme.of(context)
                .textTheme
                .titleMedium
                ?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 10),
          if (_catalog.events.isEmpty && _offers.isEmpty)
            AsyncStateView<void>.empty(
              emptyTitle: strings.t('empty_title'),
              onRetry: _loadAll,
            ),
          for (final ev in _catalog.events) ...[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            ev.title,
                            style: Theme.of(context)
                                .textTheme
                                .titleSmall
                                ?.copyWith(fontWeight: FontWeight.w700),
                          ),
                        ),
                        if (ev.isSoldOut)
                          StatusBadge(
                            status: 'rejected',
                            label: strings.t('sold_out'),
                            compact: true,
                          )
                        else if (ev.remaining != null)
                          StatusBadge(
                            status: 'approved',
                            label: strings.t(
                              'remaining_tickets',
                              args: {'count': '${ev.remaining}'},
                            ),
                            compact: true,
                          ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      '${ev.venueName} • ${ev.eventDate} ${ev.timeSlot}',
                      style: TextStyle(color: colors.inkMuted, fontSize: 12),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Text(
                          '${ev.ticketPrice.toStringAsFixed(0)} ${strings.t('egp')}',
                          style: TextStyle(
                            color: colors.accentBright,
                            fontWeight: FontWeight.w800,
                            fontSize: 16,
                          ),
                        ),
                        const Spacer(),
                        if (ev.isSoldOut)
                          OutlinedButton.icon(
                            key: ValueKey('waitlist_join_event_${ev.id}'),
                            onPressed: () => _joinWaitlist(eventId: ev.id),
                            icon: const Icon(Icons.notifications_active_outlined, size: 18),
                            label: Text(strings.t('join_waitlist')),
                          )
                        else
                          FilledButton(
                            key: ValueKey('buy_ticket_event_${ev.id}'),
                            onPressed: () => _openCheckout(
                              title: ev.title,
                              unitPrice: ev.ticketPrice,
                              eventId: ev.id,
                            ),
                            child: Text(strings.t('buy_tickets')),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
          for (final offer in _offers) ...[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            offer.venueName,
                            style: Theme.of(context)
                                .textTheme
                                .titleSmall
                                ?.copyWith(fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${offer.eventDate} • ${offer.eventTime}',
                            style: TextStyle(color: colors.inkMuted, fontSize: 12),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${offer.ticketPrice.toStringAsFixed(0)} ${strings.t('egp')}',
                            style: TextStyle(
                              color: colors.accentBright,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (offer.remaining != null && offer.remaining! <= 0)
                      OutlinedButton(
                        key: ValueKey('waitlist_join_offer_${offer.id}'),
                        onPressed: () => _joinWaitlist(offerId: offer.id),
                        child: Text(strings.t('join_waitlist')),
                      )
                    else
                      FilledButton(
                        key: ValueKey('buy_ticket_offer_${offer.id}'),
                        onPressed: () => _openCheckout(
                          title: offer.venueName,
                          unitPrice: offer.ticketPrice,
                          offerId: offer.id,
                        ),
                        child: Text(strings.t('buy_tickets')),
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
          if (_waitlist.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(
              strings.t('my_waitlist'),
              style: Theme.of(context)
                  .textTheme
                  .titleMedium
                  ?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            for (final entry in _waitlist)
              Card(
                child: ListTile(
                  title: Text(entry.partyTitle),
                  subtitle: Text('${entry.eventDate} • ${entry.status}'),
                  trailing: TextButton(
                    onPressed: () => _leaveWaitlist(entry.id),
                    child: Text(strings.t('leave_waitlist')),
                  ),
                ),
              ),
          ],
          if (_myTickets.isNotEmpty) ...[
            const SizedBox(height: 16),
            Text(
              strings.t('my_tickets'),
              style: Theme.of(context)
                  .textTheme
                  .titleMedium
                  ?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            for (final ticket in _myTickets) ...[
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${ticket.partyTitle} (${ticket.bookingCode})',
                              style: Theme.of(context)
                                  .textTheme
                                  .titleSmall
                                  ?.copyWith(fontWeight: FontWeight.w700),
                            ),
                          ),
                          StatusBadge(status: ticket.paymentStatus, compact: true),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        '${ticket.requestedDate} • ${ticket.ticketCount} ${strings.t('tickets_count')} • ${ticket.totalPrice.toStringAsFixed(0)} ${strings.t('egp')}',
                        style: TextStyle(color: colors.inkMuted, fontSize: 12),
                      ),
                      for (final pass in ticket.passes) ...[
                        const Divider(height: 18),
                        Row(
                          children: [
                            if (pass.qrToken.isNotEmpty)
                              Container(
                                padding: const EdgeInsets.all(6),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: QrImageView(
                                  data: pass.qrToken,
                                  size: 84,
                                ),
                              ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    pass.guestName,
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(height: 6),
                                  PdfDownloadButton(
                                    path: pass.pdfUrl,
                                    fileName: 'pass-${pass.id}.pdf',
                                    label: strings.t('pass_pdf'),
                                    compact: true,
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 10),
            ],
          ],
        ],
      ),
    );
  }
}

class _TicketCheckoutSheet extends ConsumerStatefulWidget {
  final String title;
  final double unitPrice;
  final int? eventId;
  final int? offerId;
  final TicketSettings settings;
  final LoyaltyProfile? loyalty;

  const _TicketCheckoutSheet({
    required this.title,
    required this.unitPrice,
    this.eventId,
    this.offerId,
    required this.settings,
    this.loyalty,
  });

  @override
  ConsumerState<_TicketCheckoutSheet> createState() =>
      _TicketCheckoutSheetState();
}

class _TicketCheckoutSheetState extends ConsumerState<_TicketCheckoutSheet> {
  final _promoController = TextEditingController();
  final _referralController = TextEditingController();
  final _pointsController = TextEditingController(text: '0');

  int _tickets = 1;
  String _method = 'instapay';
  String? _transferImage;
  bool _submitting = false;
  String? _error;
  double _promoDiscount = 0;
  double _referralDiscount = 0;

  @override
  void dispose() {
    _promoController.dispose();
    _referralController.dispose();
    _pointsController.dispose();
    super.dispose();
  }

  double get _baseTotal => widget.unitPrice * _tickets;

  int get _redeemPoints {
    final maxPts = widget.loyalty?.loyaltyPoints ?? 0;
    final entered = int.tryParse(_pointsController.text.trim()) ?? 0;
    return entered.clamp(0, maxPts);
  }

  double get _estimatedFinal {
    final after = _baseTotal - _promoDiscount - _referralDiscount - _redeemPoints;
    return after < 0 ? 0 : after;
  }

  Future<void> _applyPromo() async {
    final code = _promoController.text.trim();
    if (code.isEmpty) return;
    setState(() => _error = null);
    try {
      final res = await ref
          .read(customerRepositoryProvider)
          .validatePromo(code: code, amount: _baseTotal);
      if (mounted) {
        setState(() => _promoDiscount = res.valid ? res.discountAmount : 0);
      }
    } on ApiException catch (err) {
      if (mounted) setState(() => _error = err.message);
    }
  }

  Future<void> _applyReferral() async {
    final code = _referralController.text.trim();
    if (code.isEmpty) return;
    setState(() => _error = null);
    try {
      final res = await ref
          .read(customerRepositoryProvider)
          .validateReferral(code: code, orderAmount: _baseTotal);
      if (mounted) {
        setState(() => _referralDiscount = res.valid ? res.discountAmount : 0);
      }
    } on ApiException catch (err) {
      if (mounted) setState(() => _error = err.message);
    }
  }

  Future<void> _submit() async {
    final strings = AppStrings.of(context);
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final result = await ref.read(customerRepositoryProvider).purchaseTickets(
            TicketPurchasePayload(
              eventId: widget.eventId,
              offerId: widget.offerId,
              tickets: _tickets,
              method: _method,
              transferImage: _transferImage,
              promoCode: _promoController.text,
              referralCode: _referralController.text,
              redeemPoints: _redeemPoints,
            ),
          );
      if (!mounted) return;
      if (_method == 'paymob' &&
          result.payment.redirectUrl != null &&
          result.payment.redirectUrl!.isNotEmpty) {
        await PaymobCheckoutScreen.open(
          context,
          bookingCode: result.booking.bookingCode,
          redirectUrl: result.payment.redirectUrl!,
        );
      }
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } on FormatException {
      if (mounted) {
        setState(() {
          _error = strings.t('transfer_screenshot_required');
          _submitting = false;
        });
      }
    } on ApiException catch (err) {
      if (mounted) {
        setState(() {
          _error = err.message;
          _submitting = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;
    final vis =
        ref.watch(visibilityProvider).value ?? PortalVisibility.defaults();
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;

    return Padding(
      padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + bottomInset),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              widget.title,
              style: Theme.of(context)
                  .textTheme
                  .titleLarge
                  ?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 12),
            if (_error != null) ...[
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: colors.statusRejectedBg,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  _error!,
                  style: TextStyle(color: colors.statusRejected),
                ),
              ),
              const SizedBox(height: 10),
            ],
            Row(
              children: [
                Text(strings.t('tickets_count')),
                const Spacer(),
                IconButton(
                  onPressed: _tickets > 1
                      ? () => setState(() => _tickets--)
                      : null,
                  icon: const Icon(Icons.remove_circle_outline),
                ),
                Text(
                  '$_tickets',
                  style: const TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 16,
                  ),
                ),
                IconButton(
                  onPressed: _tickets < 20
                      ? () => setState(() => _tickets++)
                      : null,
                  icon: const Icon(Icons.add_circle_outline),
                ),
              ],
            ),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: _method,
              decoration: InputDecoration(
                labelText: strings.t('payment_method'),
              ),
              items: [
                DropdownMenuItem(
                  value: 'instapay',
                  child: Text(strings.t('method_instapay')),
                ),
                if (widget.settings.fawryEnabled)
                  DropdownMenuItem(
                    value: 'fawry',
                    child: Text(strings.t('method_fawry')),
                  ),
                if (widget.settings.paymobEnabled)
                  DropdownMenuItem(
                    value: 'paymob',
                    child: Text(strings.t('method_paymob')),
                  ),
              ],
              onChanged: (val) {
                if (val != null) setState(() => _method = val);
              },
            ),
            if (_method == 'instapay') ...[
              const SizedBox(height: 10),
              if (widget.settings.instapayNumber.isNotEmpty)
                Text(
                  'InstaPay: ${widget.settings.instapayNumber}',
                  style: TextStyle(
                    color: colors.accentBright,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              const SizedBox(height: 8),
              ImagePickerField(
                label: strings.t('method_instapay'),
                initialValue: _transferImage,
                onChanged: (val) => setState(() => _transferImage = val),
              ),
            ],
            if (vis.clientEnabled('promo_code')) ...[
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _promoController,
                      decoration: InputDecoration(
                        labelText: strings.t('promo_code'),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton(
                    onPressed: _applyPromo,
                    child: Text(strings.t('apply_promo')),
                  ),
                ],
              ),
            ],
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _referralController,
                    decoration: InputDecoration(
                      labelText: strings.t('referral_code_input'),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  onPressed: _applyReferral,
                  child: Text(strings.t('apply_promo')),
                ),
              ],
            ),
            if ((widget.loyalty?.loyaltyPoints ?? 0) > 0) ...[
              const SizedBox(height: 10),
              TextField(
                controller: _pointsController,
                keyboardType: TextInputType.number,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  labelText:
                      '${strings.t('redeem_points')} (max ${widget.loyalty!.loyaltyPoints})',
                ),
              ),
            ],
            const SizedBox(height: 14),
            Row(
              children: [
                Text(strings.t('estimated_total')),
                const Spacer(),
                Text(
                  '${_estimatedFinal.toStringAsFixed(0)} ${strings.t('egp')}',
                  style: TextStyle(
                    color: colors.accentBright,
                    fontWeight: FontWeight.w800,
                    fontSize: 18,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            FilledButton(
              onPressed: _submitting ? null : _submit,
              child: _submitting
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  : Text(strings.t('buy_tickets')),
            ),
          ],
        ),
      ),
    );
  }
}
