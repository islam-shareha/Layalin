import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/auth/models.dart';
import '../../../core/auth/visibility_provider.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/layalin_theme.dart';
import '../../../core/widgets/async_state_view.dart';
import '../../../core/widgets/pdf_download_button.dart';
import '../data/customer_repository.dart';
import '../models/customer_models.dart';

/// Party booking form supporting both Ready Packages and Custom Venue requests,
/// live venue availability, extras, promo codes, cancellation policy, and draft PDF.
class PartyBookingTab extends ConsumerStatefulWidget {
  final CustomerEvent? initialEvent;
  final VoidCallback? onBooked;

  const PartyBookingTab({super.key, this.initialEvent, this.onBooked});

  @override
  ConsumerState<PartyBookingTab> createState() => _PartyBookingTabState();
}

class _PartyBookingTabState extends ConsumerState<PartyBookingTab> {
  final _formKey = GlobalKey<FormState>();
  final _titleController = TextEditingController();
  final _dateController = TextEditingController();
  final _guestsController = TextEditingController(text: '50');
  final _chairsCountController = TextEditingController(text: '50');
  final _soundCountController = TextEditingController(text: '1');
  final _promoController = TextEditingController();
  final _notesController = TextEditingController();

  bool _loading = true;
  bool _submitting = false;
  bool _checkingAvailability = false;
  bool _validatingPromo = false;
  String? _loadError;
  String? _submitError;
  String? _promoError;

  List<CustomerEvent> _events = const [];
  List<VenueOption> _venues = const [];
  PriceSettings _priceSettings = PriceSettings.defaults();
  List<String> _timeSlots = const [];
  List<EquipmentItem> _equipment = const [];
  CancellationPolicy _policy = CancellationPolicy.defaults();

  String _bookingType = 'package';
  int? _selectedEventId;
  String? _selectedVenueName;
  String _selectedDuration = 'half_none';
  String _selectedCoffeeBreak = 'none';
  String _selectedMeal = 'none';
  String _selectedTimeSlot = '';
  final Set<String> _selectedEquipmentSlugs = <String>{};

  bool _wantsChairs = false;
  String _selectedChairStyle = '';
  bool _wantsSound = false;
  bool _wantsPhotography = false;
  String _paymentMode = 'full';

  VenueAvailability? _availability;
  PromoValidationResult? _appliedPromo;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now().add(const Duration(days: 7));
    _dateController.text =
        '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    if (widget.initialEvent != null) {
      _selectedEventId = widget.initialEvent!.id;
      _titleController.text = widget.initialEvent!.title;
      if (widget.initialEvent!.timeSlot.isNotEmpty) {
        _selectedTimeSlot = widget.initialEvent!.timeSlot;
      }
    }
    Future.microtask(_loadFormData);
  }

  @override
  void didUpdateWidget(covariant PartyBookingTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialEvent != null &&
        widget.initialEvent!.id != oldWidget.initialEvent?.id) {
      setState(() {
        _bookingType = 'package';
        _selectedEventId = widget.initialEvent!.id;
        _titleController.text = widget.initialEvent!.title;
        if (widget.initialEvent!.timeSlot.isNotEmpty) {
          _selectedTimeSlot = widget.initialEvent!.timeSlot;
        }
        _appliedPromo = null;
      });
    }
  }

  @override
  void dispose() {
    _titleController.dispose();
    _dateController.dispose();
    _guestsController.dispose();
    _chairsCountController.dispose();
    _soundCountController.dispose();
    _promoController.dispose();
    _notesController.dispose();
    super.dispose();
  }

  Future<void> _loadFormData() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    final repo = ref.read(customerRepositoryProvider);
    try {
      final results = await Future.wait([
        repo.getEvents(limit: 50),
        repo.getVenues(),
        repo.getPriceSettings(),
        repo.getTimeSlots(),
        repo.getEventEquipment(),
        repo.getCancellationPolicy(),
      ]);

      if (!mounted) return;
      final eventsPage =
          results[0]
              as ({List<CustomerEvent> events, CursorPagination pagination});
      final venues = results[1] as List<VenueOption>;
      final settings = results[2] as PriceSettings;
      final slots = results[3] as List<String>;
      final equipment = results[4] as List<EquipmentItem>;
      final policy = results[5] as CancellationPolicy;

      setState(() {
        _events = eventsPage.events;
        _venues = venues;
        _priceSettings = settings;
        _timeSlots = slots;
        _equipment = equipment;
        _policy = policy;
        _selectedEventId ??= _events.isNotEmpty ? _events.first.id : null;
        _selectedVenueName ??= _venues.isNotEmpty ? _venues.first.name : null;
        if (_selectedChairStyle.isEmpty && settings.chairs.isNotEmpty) {
          _selectedChairStyle = settings.chairs.first.style;
        }
        if (_selectedTimeSlot.isEmpty && slots.isNotEmpty) {
          _selectedTimeSlot = slots.first;
        }
        _loading = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _loadError = err.message;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _loadError = err.toString();
      });
    }
  }

  CustomerEvent? get _currentEvent {
    for (final ev in _events) {
      if (ev.id == _selectedEventId) return ev;
    }
    return null;
  }

  VenueOption? get _currentVenue {
    for (final venue in _venues) {
      if (venue.name == _selectedVenueName) return venue;
    }
    return null;
  }

  double get _estimatedTotal {
    final guests = int.tryParse(_guestsController.text.trim()) ?? 0;
    if (_bookingType == 'custom') {
      final selectedEquip = _equipment
          .where((item) => _selectedEquipmentSlugs.contains(item.slug))
          .toList(growable: false);
      return CustomerPricingCalculator.estimateCustomTotal(
        venue: _currentVenue,
        durationPackage: _selectedDuration,
        guestCount: guests,
        coffeeBreakId: _selectedCoffeeBreak,
        mealId: _selectedMeal,
        selectedEquipment: selectedEquip,
        wantsChairs: _wantsChairs,
        chairStyle: _selectedChairStyle,
        chairsCount: int.tryParse(_chairsCountController.text.trim()) ?? 0,
        wantsSoundSystem: _wantsSound,
        soundSystemCount: int.tryParse(_soundCountController.text.trim()) ?? 0,
        wantsPhotography: _wantsPhotography,
        priceSettings: _priceSettings,
      );
    }
    return CustomerPricingCalculator.estimatePackageTotal(
      event: _currentEvent,
      wantsPhotography: _wantsPhotography,
      priceSettings: _priceSettings,
    );
  }

  BookingRequestPayload _buildPayload({required bool includePromo}) {
    final guests = int.tryParse(_guestsController.text.trim()) ?? 1;
    final promo = includePromo ? _promoController.text.trim() : '';

    if (_bookingType == 'custom') {
      return BookingRequestPayload.custom(
        customVenue: _selectedVenueName ?? '',
        customDurationPackage: _selectedDuration,
        customCoffeeBreakId: _selectedCoffeeBreak,
        customMealId: _selectedMeal,
        customEquipmentIds: _selectedEquipmentSlugs.toList(growable: false),
        wantsChairs: _wantsChairs,
        chairStyle: _selectedChairStyle,
        chairsCount: int.tryParse(_chairsCountController.text.trim()) ?? 0,
        wantsSoundSystem: _wantsSound,
        soundSystemCount: int.tryParse(_soundCountController.text.trim()) ?? 0,
        wantsPhotography: _wantsPhotography,
        partyTitle: _titleController.text,
        requestedDate: _dateController.text,
        timeSlot: _selectedTimeSlot,
        guestCount: guests,
        promoCode: promo,
        paymentMode: _paymentMode,
        customerNotes: _notesController.text,
      );
    }

    return BookingRequestPayload.package(
      eventId: _selectedEventId ?? 0,
      partyTitle: _titleController.text,
      requestedDate: _dateController.text,
      timeSlot: _selectedTimeSlot,
      guestCount: guests,
      wantsPhotography: _wantsPhotography,
      promoCode: promo,
      paymentMode: _paymentMode,
      customerNotes: _notesController.text,
    );
  }

  Future<void> _checkAvailability() async {
    final venue = _bookingType == 'custom'
        ? (_selectedVenueName ?? '')
        : (_currentEvent?.venueName ?? '');
    final date = _dateController.text.trim();
    final month = date.length >= 7 ? date.substring(0, 7) : '';
    if (venue.isEmpty || month.isEmpty) return;

    setState(() => _checkingAvailability = true);
    try {
      final result = await ref
          .read(customerRepositoryProvider)
          .getVenueAvailability(venue: venue, month: month);
      if (mounted) {
        setState(() {
          _availability = result;
          _checkingAvailability = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _checkingAvailability = false);
    }
  }

  Future<void> _validatePromo() async {
    final code = _promoController.text.trim();
    if (code.isEmpty) return;
    setState(() {
      _validatingPromo = true;
      _promoError = null;
      _appliedPromo = null;
    });
    try {
      final result = await ref
          .read(customerRepositoryProvider)
          .validatePromo(code: code, amount: _estimatedTotal);
      if (!mounted) return;
      setState(() {
        _appliedPromo = result.valid ? result : null;
        _promoError = result.valid ? null : result.error;
        _validatingPromo = false;
      });
    } on ApiException catch (err) {
      if (!mounted) return;
      setState(() {
        _promoError = err.message;
        _appliedPromo = null;
        _validatingPromo = false;
      });
    }
  }

  Future<void> _submitBooking(bool promoEnabled) async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _submitting = true;
      _submitError = null;
    });
    try {
      final record = await ref
          .read(customerRepositoryProvider)
          .createBooking(_buildPayload(includePromo: promoEnabled));
      if (!mounted) return;
      final strings = AppStrings.of(context);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            strings.t('booking_submitted', args: {'code': record.bookingCode}),
          ),
        ),
      );
      widget.onBooked?.call();
    } on ApiException catch (err) {
      if (mounted) setState(() => _submitError = err.message);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;
    final vis =
        ref.watch(visibilityProvider).value ?? PortalVisibility.defaults();
    final customEnabled = vis.clientEnabled('custom_booking');
    final promoEnabled = vis.clientEnabled('promo_code');

    if (!customEnabled && _bookingType == 'custom') {
      _bookingType = 'package';
    }

    if (_loading) {
      return const AsyncStateView<void>.loading();
    }
    if (_loadError != null) {
      return AsyncStateView<void>.error(
        message: _loadError!,
        onRetry: _loadFormData,
      );
    }

    final total = _estimatedTotal;
    final finalTotal = _appliedPromo != null
        ? _appliedPromo!.finalAmount
        : total;
    final dateConflict =
        _availability?.isDateBooked(_dateController.text.trim()) == true;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (customEnabled)
                  Wrap(
                    spacing: 10,
                    children: [
                      ChoiceChip(
                        key: const ValueKey('booking_mode_package_chip'),
                        label: Text(strings.t('package_booking')),
                        selected: _bookingType == 'package',
                        onSelected: (selected) {
                          if (!selected) return;
                          setState(() {
                            _bookingType = 'package';
                            _appliedPromo = null;
                          });
                        },
                      ),
                      ChoiceChip(
                        key: const ValueKey('booking_mode_custom_chip'),
                        label: Text(strings.t('custom_booking')),
                        selected: _bookingType == 'custom',
                        onSelected: (selected) {
                          if (!selected) return;
                          setState(() {
                            _bookingType = 'custom';
                            _appliedPromo = null;
                          });
                        },
                      ),
                    ],
                  ),
                const SizedBox(height: 14),
                if (_submitError != null) ...[
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: colors.statusRejectedBg,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      _submitError!,
                      style: TextStyle(color: colors.statusRejected),
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
                if (_bookingType == 'package')
                  DropdownButtonFormField<int>(
                    initialValue: _selectedEventId,
                    decoration: InputDecoration(
                      labelText: strings.t('select_package'),
                    ),
                    items: [
                      for (final ev in _events)
                        DropdownMenuItem<int>(
                          value: ev.id,
                          child: Text(
                            '${ev.title} — ${ev.price.toStringAsFixed(0)} ${strings.t('egp')}',
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: (value) {
                      setState(() {
                        _selectedEventId = value;
                        _appliedPromo = null;
                      });
                    },
                  )
                else ...[
                  DropdownButtonFormField<String>(
                    initialValue: _selectedVenueName,
                    decoration: InputDecoration(
                      labelText: strings.t('select_venue'),
                    ),
                    items: [
                      for (final v in _venues)
                        DropdownMenuItem<String>(
                          value: v.name,
                          child: Text(v.name),
                        ),
                    ],
                    onChanged: (value) {
                      setState(() {
                        _selectedVenueName = value;
                        _availability = null;
                        _appliedPromo = null;
                      });
                    },
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: _selectedDuration,
                    decoration: InputDecoration(
                      labelText: strings.t('duration_package'),
                    ),
                    items: [
                      for (final opt in kDurationPackages)
                        DropdownMenuItem<String>(
                          value: opt.id,
                          child: Text(
                            strings.isArabic ? opt.labelAr : opt.labelEn,
                          ),
                        ),
                    ],
                    onChanged: (value) {
                      if (value == null) return;
                      setState(() {
                        _selectedDuration = value;
                        _appliedPromo = null;
                      });
                    },
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: _selectedCoffeeBreak,
                    decoration: InputDecoration(
                      labelText: strings.t('coffee_break'),
                    ),
                    items: [
                      for (final opt in kCoffeeBreakOptions)
                        DropdownMenuItem<String>(
                          value: opt.id,
                          child: Text(
                            '${strings.isArabic ? opt.labelAr : opt.labelEn} (${opt.price.toStringAsFixed(0)})',
                          ),
                        ),
                    ],
                    onChanged: (value) {
                      if (value == null) return;
                      setState(() {
                        _selectedCoffeeBreak = value;
                        _appliedPromo = null;
                      });
                    },
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: _selectedMeal,
                    decoration: InputDecoration(
                      labelText: strings.t('meal_option'),
                    ),
                    items: [
                      for (final opt in kMealOptions)
                        DropdownMenuItem<String>(
                          value: opt.id,
                          child: Text(
                            '${strings.isArabic ? opt.labelAr : opt.labelEn} (${opt.price.toStringAsFixed(0)})',
                          ),
                        ),
                    ],
                    onChanged: (value) {
                      if (value == null) return;
                      setState(() {
                        _selectedMeal = value;
                        _appliedPromo = null;
                      });
                    },
                  ),
                  if (_equipment.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Text(
                      strings.t('extra_equipment'),
                      style: Theme.of(context).textTheme.labelLarge,
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        for (final item in _equipment)
                          FilterChip(
                            label: Text(
                              '${item.name} (+${item.price.toStringAsFixed(0)})',
                            ),
                            selected: _selectedEquipmentSlugs.contains(
                              item.slug,
                            ),
                            onSelected: (checked) {
                              setState(() {
                                if (checked) {
                                  _selectedEquipmentSlugs.add(item.slug);
                                } else {
                                  _selectedEquipmentSlugs.remove(item.slug);
                                }
                                _appliedPromo = null;
                              });
                            },
                          ),
                      ],
                    ),
                  ],
                ],
                const SizedBox(height: 12),
                TextFormField(
                  key: const ValueKey('booking_title_input'),
                  controller: _titleController,
                  decoration: InputDecoration(
                    labelText: strings.t('party_title'),
                  ),
                  validator: (val) => (val ?? '').trim().isEmpty
                      ? strings.t('party_title_required')
                      : null,
                ),
                const SizedBox(height: 12),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: TextFormField(
                        key: const ValueKey('booking_date_input'),
                        controller: _dateController,
                        textDirection: TextDirection.ltr,
                        decoration: InputDecoration(
                          labelText: strings.t('requested_date'),
                        ),
                        validator: (val) => (val ?? '').trim().isEmpty
                            ? strings.t('date_required')
                            : null,
                      ),
                    ),
                    const SizedBox(width: 10),
                    OutlinedButton.icon(
                      key: const ValueKey('booking_check_availability_button'),
                      onPressed: _checkingAvailability
                          ? null
                          : _checkAvailability,
                      icon: const Icon(
                        Icons.event_available_outlined,
                        size: 18,
                      ),
                      label: Text(strings.t('check_availability')),
                    ),
                  ],
                ),
                if (_availability != null) ...[
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: dateConflict
                          ? colors.statusRejectedBg
                          : colors.statusApprovedBg,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      dateConflict
                          ? strings.t('venue_conflict_warning')
                          : _availability!.bookedDates.isEmpty
                          ? strings.t('venue_available')
                          : '${strings.t('venue_busy_dates')} ${_availability!.bookedDates.map((d) => d.date).join(', ')}',
                      style: TextStyle(
                        color: dateConflict
                            ? colors.statusRejected
                            : colors.statusApproved,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                if (_timeSlots.isNotEmpty) ...[
                  DropdownButtonFormField<String>(
                    initialValue: _timeSlots.contains(_selectedTimeSlot)
                        ? _selectedTimeSlot
                        : null,
                    decoration: InputDecoration(
                      labelText: strings.t('time_slot'),
                    ),
                    items: [
                      for (final slot in _timeSlots)
                        DropdownMenuItem<String>(
                          value: slot,
                          child: Text(slot),
                        ),
                    ],
                    onChanged: (value) {
                      if (value != null) {
                        setState(() => _selectedTimeSlot = value);
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                ],
                TextFormField(
                  key: const ValueKey('booking_guests_input'),
                  controller: _guestsController,
                  keyboardType: TextInputType.number,
                  textDirection: TextDirection.ltr,
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(
                    labelText: strings.t('guest_count'),
                  ),
                  validator: (val) {
                    final parsed = int.tryParse((val ?? '').trim());
                    if (parsed == null || parsed <= 0) {
                      return strings.t('invalid_guest_count');
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 12),
                if (_bookingType == 'custom') ...[
                  SwitchListTile(
                    value: _wantsChairs,
                    title: Text(strings.t('wants_chairs')),
                    onChanged: (val) => setState(() {
                      _wantsChairs = val;
                      _appliedPromo = null;
                    }),
                  ),
                  if (_wantsChairs) ...[
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue:
                                _priceSettings.chairs.any(
                                  (c) => c.style == _selectedChairStyle,
                                )
                                ? _selectedChairStyle
                                : null,
                            decoration: InputDecoration(
                              labelText: strings.t('chair_style'),
                            ),
                            items: [
                              for (final chair in _priceSettings.chairs)
                                DropdownMenuItem<String>(
                                  value: chair.style,
                                  child: Text(
                                    '${chair.style} (${chair.price.toStringAsFixed(0)})',
                                  ),
                                ),
                            ],
                            onChanged: (value) {
                              if (value != null) {
                                setState(() => _selectedChairStyle = value);
                              }
                            },
                          ),
                        ),
                        const SizedBox(width: 10),
                        SizedBox(
                          width: 110,
                          child: TextFormField(
                            controller: _chairsCountController,
                            keyboardType: TextInputType.number,
                            onChanged: (_) => setState(() {}),
                            decoration: InputDecoration(
                              labelText: strings.t('chairs_count'),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                  ],
                  SwitchListTile(
                    value: _wantsSound,
                    title: Text(
                      '${strings.t('wants_sound')} (${_priceSettings.soundSystem.toStringAsFixed(0)})',
                    ),
                    onChanged: (val) => setState(() {
                      _wantsSound = val;
                      _appliedPromo = null;
                    }),
                  ),
                  if (_wantsSound)
                    TextFormField(
                      controller: _soundCountController,
                      keyboardType: TextInputType.number,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                        labelText: strings.t('sound_count'),
                      ),
                    ),
                ],
                SwitchListTile(
                  value: _wantsPhotography,
                  title: Text(
                    '${strings.t('wants_photography')} (+${_priceSettings.photography.toStringAsFixed(0)} ${strings.t('egp')})',
                  ),
                  onChanged: (val) => setState(() {
                    _wantsPhotography = val;
                    _appliedPromo = null;
                  }),
                ),
                const SizedBox(height: 10),
                if (promoEnabled) ...[
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: TextFormField(
                          key: const ValueKey('booking_promo_input'),
                          controller: _promoController,
                          textDirection: TextDirection.ltr,
                          decoration: InputDecoration(
                            labelText: strings.t('promo_code'),
                            errorText: _promoError,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      OutlinedButton(
                        key: const ValueKey('booking_apply_promo_button'),
                        onPressed: _validatingPromo ? null : _validatePromo,
                        child: _validatingPromo
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                ),
                              )
                            : Text(strings.t('apply_promo')),
                      ),
                    ],
                  ),
                  if (_appliedPromo != null) ...[
                    const SizedBox(height: 6),
                    Text(
                      strings.t(
                        'promo_applied',
                        args: {
                          'amount': _appliedPromo!.discountAmount
                              .toStringAsFixed(0),
                        },
                      ),
                      style: TextStyle(
                        color: colors.statusApproved,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                ],
                DropdownButtonFormField<String>(
                  initialValue: _paymentMode,
                  decoration: InputDecoration(
                    labelText: strings.t('payment_mode'),
                  ),
                  items: [
                    DropdownMenuItem(
                      value: 'full',
                      child: Text(strings.t('payment_full')),
                    ),
                    DropdownMenuItem(
                      value: 'deposit',
                      child: Text(strings.t('payment_deposit')),
                    ),
                  ],
                  onChanged: (val) {
                    if (val != null) setState(() => _paymentMode = val);
                  },
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _notesController,
                  maxLines: 3,
                  decoration: InputDecoration(
                    labelText: strings.t('customer_notes'),
                  ),
                ),
                const SizedBox(height: 14),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              Icons.policy_outlined,
                              size: 18,
                              color: colors.statusReview,
                            ),
                            const SizedBox(width: 8),
                            Text(
                              strings.t('cancellation_policy'),
                              style: Theme.of(context).textTheme.titleSmall
                                  ?.copyWith(fontWeight: FontWeight.w700),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Text(
                          strings.t(
                            'cancellation_policy_summary',
                            args: {
                              'hours': '${_policy.deadlineHours}',
                              'refund': _policy.refundPercent.toStringAsFixed(
                                0,
                              ),
                              'late': _policy.lateRefundPercent.toStringAsFixed(
                                0,
                              ),
                            },
                          ),
                          style: TextStyle(color: colors.inkMuted),
                        ),
                        const Divider(height: 20),
                        Row(
                          children: [
                            Text(
                              strings.t('estimated_total'),
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                            const Spacer(),
                            Text(
                              '${finalTotal.toStringAsFixed(0)} ${strings.t('egp')}',
                              style: Theme.of(context).textTheme.titleLarge
                                  ?.copyWith(
                                    color: colors.accentBright,
                                    fontWeight: FontWeight.w800,
                                  ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                Wrap(
                  spacing: 12,
                  runSpacing: 10,
                  children: [
                    PdfDownloadButton(
                      path: '/api/pdf/booking-draft',
                      fileName: 'layalin-request-draft.pdf',
                      label: strings.t('download_draft_pdf'),
                      usePost: true,
                      postBody: _buildPayload(includePromo: promoEnabled)
                          .toBookingJson(),
                      compact: true,
                    ),
                    FilledButton.icon(
                      key: const ValueKey('booking_submit_button'),
                      onPressed: _submitting
                          ? null
                          : () => _submitBooking(promoEnabled),
                      icon: _submitting
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Icon(Icons.send_outlined),
                      label: Text(strings.t('submit_booking')),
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
