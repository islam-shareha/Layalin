import 'package:flutter/foundation.dart';

/// Active event / ready party package from `GET /api/events`.
@immutable
class CustomerEvent {
  final int id;
  final String title;
  final String category;
  final String venueName;
  final int capacity;
  final int chairsCount;
  final double photographyPrice;
  final String eventDate;
  final String timeSlot;
  final double price;
  final String description;
  final String imageUrl;
  final String audience;

  const CustomerEvent({
    required this.id,
    required this.title,
    required this.category,
    required this.venueName,
    required this.capacity,
    required this.chairsCount,
    required this.photographyPrice,
    required this.eventDate,
    required this.timeSlot,
    required this.price,
    required this.description,
    required this.imageUrl,
    this.audience = 'mixed',
  });

  factory CustomerEvent.fromJson(Map<String, dynamic> json) {
    return CustomerEvent(
      id: _toInt(json['id']),
      title: (json['title'] ?? '').toString(),
      category: (json['category'] ?? '').toString(),
      venueName: (json['venue_name'] ?? json['venueName'] ?? '').toString(),
      capacity: _toInt(json['capacity']),
      chairsCount: _toInt(json['chairs_count'] ?? json['chairsCount']),
      photographyPrice: _toDouble(
        json['photography_price'] ?? json['photographyPrice'],
        2000,
      ),
      eventDate: (json['event_date'] ?? json['eventDate'] ?? '').toString(),
      timeSlot: (json['time_slot'] ?? json['timeSlot'] ?? '').toString(),
      price: _toDouble(json['price']),
      description: (json['description'] ?? '').toString(),
      imageUrl: (json['image_url'] ?? json['imageUrl'] ?? '').toString(),
      audience: (json['audience'] ?? 'mixed').toString(),
    );
  }
}

/// Cursor pagination metadata returned by `/api/events`, `/api/reviews`, etc.
@immutable
class CursorPagination {
  final String? nextCursor;
  final bool hasMore;

  const CursorPagination({this.nextCursor, this.hasMore = false});

  factory CursorPagination.fromJson(dynamic json) {
    if (json is! Map) return const CursorPagination();
    return CursorPagination(
      nextCursor: json['nextCursor']?.toString(),
      hasMore: json['hasMore'] == true,
    );
  }
}

/// Photo item from `GET /api/gallery`.
@immutable
class GalleryPhoto {
  final int id;
  final String imageUrl;
  final String captionAr;
  final int sortOrder;

  const GalleryPhoto({
    required this.id,
    required this.imageUrl,
    required this.captionAr,
    this.sortOrder = 0,
  });

  factory GalleryPhoto.fromJson(Map<String, dynamic> json) {
    return GalleryPhoto(
      id: _toInt(json['id']),
      imageUrl: (json['imageUrl'] ?? json['image_url'] ?? '').toString(),
      captionAr: (json['captionAr'] ?? json['caption_ar'] ?? '').toString(),
      sortOrder: _toInt(json['sortOrder'] ?? json['sort_order']),
    );
  }
}

/// Ticketed party offer from `GET /api/party-offers`.
@immutable
class PartyOffer {
  final int id;
  final String venueName;
  final String eventDate;
  final String eventTime;
  final String audience;
  final String audienceAr;
  final String audienceEn;
  final double ticketPrice;
  final int ticketLimit;
  final int? sold;
  final int? remaining;
  final String imageUrl;
  final bool isActive;

  const PartyOffer({
    required this.id,
    required this.venueName,
    required this.eventDate,
    required this.eventTime,
    required this.audience,
    required this.audienceAr,
    required this.audienceEn,
    required this.ticketPrice,
    required this.ticketLimit,
    this.sold,
    this.remaining,
    required this.imageUrl,
    this.isActive = true,
  });

  factory PartyOffer.fromJson(Map<String, dynamic> json) {
    return PartyOffer(
      id: _toInt(json['id']),
      venueName: (json['venueName'] ?? json['venue_name'] ?? '').toString(),
      eventDate: (json['eventDate'] ?? json['event_date'] ?? '').toString(),
      eventTime: (json['eventTime'] ?? json['event_time'] ?? '').toString(),
      audience: (json['audience'] ?? 'mixed').toString(),
      audienceAr: (json['audienceAr'] ?? json['audience'] ?? '').toString(),
      audienceEn: (json['audienceEn'] ?? json['audience'] ?? '').toString(),
      ticketPrice: _toDouble(json['ticketPrice'] ?? json['ticket_price']),
      ticketLimit: _toInt(json['ticketLimit'] ?? json['ticket_limit']),
      sold: json['sold'] == null ? null : _toInt(json['sold']),
      remaining: json['remaining'] == null ? null : _toInt(json['remaining']),
      imageUrl: (json['imageUrl'] ?? json['image_url'] ?? '').toString(),
      isActive: json['isActive'] != false && json['is_active'] != false,
    );
  }
}

/// Venue/hall option from `GET /api/venues`.
@immutable
class VenueOption {
  final int id;
  final String name;
  final int? capacity;
  final double priceHalf;
  final double priceFull;
  final double pkg450Half;
  final double pkg450Full;
  final double pkg650Half;
  final double pkg650Full;
  final bool isActive;

  const VenueOption({
    required this.id,
    required this.name,
    this.capacity,
    required this.priceHalf,
    required this.priceFull,
    required this.pkg450Half,
    required this.pkg450Full,
    required this.pkg650Half,
    required this.pkg650Full,
    this.isActive = true,
  });

  factory VenueOption.fromJson(Map<String, dynamic> json) {
    final half = _toDouble(json['price_half'] ?? json['priceHalf']);
    final full = _toDouble(json['price_full'] ?? json['priceFull']);
    return VenueOption(
      id: _toInt(json['id']),
      name: (json['name'] ?? '').toString(),
      capacity: json['capacity'] == null ? null : _toInt(json['capacity']),
      priceHalf: half,
      priceFull: full,
      pkg450Half: _toDouble(json['pkg450_half'], half),
      pkg450Full: _toDouble(json['pkg450_full'], full),
      pkg650Half: _toDouble(json['pkg650_half'], half),
      pkg650Full: _toDouble(json['pkg650_full'], full),
      isActive: json['is_active'] != false,
    );
  }

  /// Resolves the base venue price matching `CUSTOM_VENUE_PRICES` in `routes/api.js`.
  double priceForDuration(String durationPackage) {
    return switch (durationPackage) {
      'full_none' => priceFull,
      'half_450' => pkg450Half,
      'full_450' => pkg450Full,
      'half_650' => pkg650Half,
      'full_650' => pkg650Full,
      _ => priceHalf,
    };
  }
}

/// Single busy date returned by `GET /api/venues/availability`.
@immutable
class BookedDateSlot {
  final String date;
  final String venueName;
  final int bookingsCount;

  const BookedDateSlot({
    required this.date,
    required this.venueName,
    required this.bookingsCount,
  });

  factory BookedDateSlot.fromJson(Map<String, dynamic> json) {
    return BookedDateSlot(
      date: (json['date'] ?? '').toString(),
      venueName: (json['venue_name'] ?? json['venueName'] ?? '').toString(),
      bookingsCount: _toInt(json['bookings_count'] ?? json['bookingsCount'], 1),
    );
  }
}

/// Venue availability calendar payload from `GET /api/venues/availability`.
@immutable
class VenueAvailability {
  final String? venue;
  final String month;
  final List<BookedDateSlot> bookedDates;

  const VenueAvailability({
    required this.venue,
    required this.month,
    required this.bookedDates,
  });

  factory VenueAvailability.fromJson(Map<String, dynamic> json) {
    final rawList = json['bookedDates'];
    final dates = rawList is List
        ? rawList
              .whereType<Map>()
              .map((e) => BookedDateSlot.fromJson(Map<String, dynamic>.from(e)))
              .toList(growable: false)
        : const <BookedDateSlot>[];
    return VenueAvailability(
      venue: json['venue']?.toString(),
      month: (json['month'] ?? '').toString(),
      bookedDates: dates,
    );
  }

  bool isDateBooked(String isoDate) =>
      bookedDates.any((slot) => slot.date == isoDate.trim());
}

/// Chair style & unit price from `GET /api/price-settings`.
@immutable
class ChairPriceOption {
  final String style;
  final double price;

  const ChairPriceOption({required this.style, required this.price});

  factory ChairPriceOption.fromJson(Map<String, dynamic> json) {
    return ChairPriceOption(
      style: (json['style'] ?? '').toString(),
      price: _toDouble(json['price']),
    );
  }
}

/// Manager-configured pricing settings from `GET /api/price-settings`.
@immutable
class PriceSettings {
  final double photography;
  final double soundSystem;
  final List<ChairPriceOption> chairs;

  const PriceSettings({
    required this.photography,
    required this.soundSystem,
    required this.chairs,
  });

  factory PriceSettings.defaults() => const PriceSettings(
    photography: 2000,
    soundSystem: 2500,
    chairs: [
      ChairPriceOption(style: 'كراسي شيفاري ذهبي', price: 60),
      ChairPriceOption(style: 'كراسي أبيض مبطن', price: 50),
    ],
  );

  factory PriceSettings.fromJson(Map<String, dynamic> json) {
    final root = json['settings'] is Map
        ? Map<String, dynamic>.from(json['settings'] as Map)
        : json;
    final rawChairs = root['chairs'];
    final chairs = rawChairs is List
        ? rawChairs
              .whereType<Map>()
              .map(
                (e) => ChairPriceOption.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList(growable: false)
        : const <ChairPriceOption>[];
    return PriceSettings(
      photography: _toDouble(root['photography'], 2000),
      soundSystem: _toDouble(root['soundSystem'], 2500),
      chairs: chairs,
    );
  }

  double chairPrice(String style) {
    for (final option in chairs) {
      if (option.style == style.trim()) return option.price;
    }
    return 50;
  }
}

/// Extra conference/event equipment item from `GET /api/event-equipment`.
@immutable
class EquipmentItem {
  final String id;
  final String slug;
  final String name;
  final double price;

  const EquipmentItem({
    required this.id,
    required this.slug,
    required this.name,
    required this.price,
  });

  factory EquipmentItem.fromJson(Map<String, dynamic> json) {
    final slug = (json['slug'] ?? json['id'] ?? '').toString();
    return EquipmentItem(
      id: (json['id'] ?? slug).toString(),
      slug: slug,
      name: (json['name'] ?? '').toString(),
      price: _toDouble(json['price']),
    );
  }
}

/// Cancellation policy from `GET /api/cancellation-policy`.
@immutable
class CancellationPolicy {
  final int deadlineHours;
  final double refundPercent;
  final double lateRefundPercent;

  const CancellationPolicy({
    required this.deadlineHours,
    required this.refundPercent,
    required this.lateRefundPercent,
  });

  factory CancellationPolicy.defaults() => const CancellationPolicy(
    deadlineHours: 48,
    refundPercent: 100,
    lateRefundPercent: 50,
  );

  factory CancellationPolicy.fromJson(Map<String, dynamic> json) {
    final root = json['policy'] is Map
        ? Map<String, dynamic>.from(json['policy'] as Map)
        : json;
    return CancellationPolicy(
      deadlineHours: _toInt(root['deadlineHours'], 48),
      refundPercent: _toDouble(root['refundPercent'], 100),
      lateRefundPercent: _toDouble(root['lateRefundPercent'], 50),
    );
  }
}

/// Promo code validation response from `GET /api/promos/validate`.
@immutable
class PromoValidationResult {
  final bool valid;
  final String code;
  final String discountType;
  final double discountValue;
  final double discountAmount;
  final double finalAmount;
  final String? error;

  const PromoValidationResult({
    required this.valid,
    required this.code,
    this.discountType = 'percent',
    this.discountValue = 0,
    this.discountAmount = 0,
    this.finalAmount = 0,
    this.error,
  });

  factory PromoValidationResult.fromJson(Map<String, dynamic> json) {
    return PromoValidationResult(
      valid: json['valid'] == true,
      code: (json['code'] ?? '').toString(),
      discountType: (json['discountType'] ?? 'percent').toString(),
      discountValue: _toDouble(json['discountValue']),
      discountAmount: _toDouble(json['discountAmount']),
      finalAmount: _toDouble(json['finalAmount']),
      error: json['error']?.toString(),
    );
  }
}

/// Created or listed booking record returned by `/api/bookings*`.
@immutable
class BookingRecord {
  final int id;
  final String bookingCode;
  final String partyTitle;
  final String requestedDate;
  final int guestCount;
  final double totalPrice;
  final String promoCode;
  final double discountAmount;
  final String paymentMode;
  final double depositPercent;
  final String status;

  const BookingRecord({
    required this.id,
    required this.bookingCode,
    required this.partyTitle,
    required this.requestedDate,
    required this.guestCount,
    required this.totalPrice,
    this.promoCode = '',
    this.discountAmount = 0,
    this.paymentMode = 'full',
    this.depositPercent = 0,
    required this.status,
  });

  factory BookingRecord.fromJson(Map<String, dynamic> json) {
    return BookingRecord(
      id: _toInt(json['id']),
      bookingCode: (json['booking_code'] ?? json['bookingCode'] ?? '')
          .toString(),
      partyTitle: (json['party_title'] ?? json['partyTitle'] ?? '').toString(),
      requestedDate: (json['requested_date'] ?? json['requestedDate'] ?? '')
          .toString(),
      guestCount: _toInt(json['guest_count'] ?? json['guestCount']),
      totalPrice: _toDouble(json['total_price'] ?? json['totalPrice']),
      promoCode: (json['promo_code'] ?? json['promoCode'] ?? '').toString(),
      discountAmount: _toDouble(
        json['discount_amount'] ?? json['discountAmount'],
      ),
      paymentMode: (json['payment_mode'] ?? json['paymentMode'] ?? 'full')
          .toString(),
      depositPercent: _toDouble(
        json['deposit_percent'] ?? json['depositPercent'],
      ),
      status: (json['status'] ?? 'pending_manager').toString(),
    );
  }
}

/// Static catalog item used for custom duration, coffee break, and meal options
/// matching `routes/api.js` (`PDF_COFFEE_BREAK_PRICES`, `PDF_MEAL_PRICES`).
@immutable
class CustomPricedOption {
  final String id;
  final String labelAr;
  final String labelEn;
  final double price;

  const CustomPricedOption({
    required this.id,
    required this.labelAr,
    required this.labelEn,
    required this.price,
  });
}

const List<CustomPricedOption> kDurationPackages = [
  CustomPricedOption(
    id: 'half_none',
    labelAr: 'نصف يوم (بدون باقة مؤتمر)',
    labelEn: 'Half Day (Venue Only)',
    price: 0,
  ),
  CustomPricedOption(
    id: 'full_none',
    labelAr: 'يوم كامل (بدون باقة مؤتمر)',
    labelEn: 'Full Day (Venue Only)',
    price: 0,
  ),
  CustomPricedOption(
    id: 'half_450',
    labelAr: 'نصف يوم + باقة 450 ج.م/فرد',
    labelEn: 'Half Day + 450 EGP/guest pkg',
    price: 450,
  ),
  CustomPricedOption(
    id: 'full_450',
    labelAr: 'يوم كامل + باقة 450 ج.م/فرد',
    labelEn: 'Full Day + 450 EGP/guest pkg',
    price: 450,
  ),
  CustomPricedOption(
    id: 'half_650',
    labelAr: 'نصف يوم + باقة 650 ج.م/فرد',
    labelEn: 'Half Day + 650 EGP/guest pkg',
    price: 650,
  ),
  CustomPricedOption(
    id: 'full_650',
    labelAr: 'يوم كامل + باقة 650 ج.م/فرد',
    labelEn: 'Full Day + 650 EGP/guest pkg',
    price: 650,
  ),
];

const List<CustomPricedOption> kCoffeeBreakOptions = [
  CustomPricedOption(
    id: 'none',
    labelAr: 'بدون Coffee Break',
    labelEn: 'None',
    price: 0,
  ),
  CustomPricedOption(
    id: 'water',
    labelAr: 'Small Mineral Water 600ML',
    labelEn: 'Mineral Water 600ML',
    price: 12,
  ),
  CustomPricedOption(
    id: 'cb1',
    labelAr: 'Coffee Break 1',
    labelEn: 'Coffee Break 1',
    price: 155,
  ),
  CustomPricedOption(
    id: 'ongoing',
    labelAr: 'Ongoing Beverages',
    labelEn: 'Ongoing Beverages',
    price: 180,
  ),
  CustomPricedOption(
    id: 'cb3',
    labelAr: 'Coffee Break 3',
    labelEn: 'Coffee Break 3',
    price: 185,
  ),
  CustomPricedOption(
    id: 'cb2',
    labelAr: 'Coffee Break 2',
    labelEn: 'Coffee Break 2',
    price: 280,
  ),
];

const List<CustomPricedOption> kMealOptions = [
  CustomPricedOption(
    id: 'none',
    labelAr: 'بدون وجبات',
    labelEn: 'No Meals',
    price: 0,
  ),
  CustomPricedOption(
    id: 'quarter-chicken',
    labelAr: '¼ Grilled Chicken',
    labelEn: '¼ Grilled Chicken',
    price: 247,
  ),
  CustomPricedOption(
    id: 'fillet',
    labelAr: 'Fillet Meal',
    labelEn: 'Fillet Meal',
    price: 300,
  ),
  CustomPricedOption(
    id: 'kofta',
    labelAr: 'Kofta Meal',
    labelEn: 'Kofta Meal',
    price: 315,
  ),
  CustomPricedOption(
    id: 'shish',
    labelAr: 'Shish Tawouk Meal',
    labelEn: 'Shish Tawouk Meal',
    price: 325,
  ),
  CustomPricedOption(
    id: 'veg1',
    labelAr: 'Vegetarian Meal 1',
    labelEn: 'Vegetarian Meal 1',
    price: 330,
  ),
  CustomPricedOption(
    id: 'quarter-kofta',
    labelAr: '¼ Chicken & Kofta',
    labelEn: '¼ Chicken & Kofta',
    price: 330,
  ),
  CustomPricedOption(
    id: 'veg2',
    labelAr: 'Vegetarian Meal 2',
    labelEn: 'Vegetarian Meal 2',
    price: 399,
  ),
  CustomPricedOption(
    id: 'mix2',
    labelAr: 'Mix Grill 2',
    labelEn: 'Mix Grill 2',
    price: 405,
  ),
  CustomPricedOption(
    id: 'half-kofta',
    labelAr: '½ Chicken & Kofta',
    labelEn: '½ Chicken & Kofta',
    price: 460,
  ),
  CustomPricedOption(
    id: 'pigeon',
    labelAr: 'Stuffed Pigeon Meal',
    labelEn: 'Stuffed Pigeon Meal',
    price: 485,
  ),
  CustomPricedOption(
    id: 'mix1',
    labelAr: 'Mix Grill 1',
    labelEn: 'Mix Grill 1',
    price: 520,
  ),
  CustomPricedOption(
    id: 'mix3',
    labelAr: 'Mix Grill 3',
    labelEn: 'Mix Grill 3',
    price: 640,
  ),
  CustomPricedOption(
    id: 'mix4',
    labelAr: 'Mix Grill 4',
    labelEn: 'Mix Grill 4',
    price: 800,
  ),
  CustomPricedOption(
    id: 'mix5',
    labelAr: 'Mix Grill 5',
    labelEn: 'Mix Grill 5',
    price: 835,
  ),
  CustomPricedOption(
    id: 'mix6',
    labelAr: 'Mix Grill 6',
    labelEn: 'Mix Grill 6',
    price: 860,
  ),
  CustomPricedOption(
    id: 'mix7',
    labelAr: 'Mix Grill 7',
    labelEn: 'Mix Grill 7',
    price: 899,
  ),
  CustomPricedOption(
    id: 'seafood',
    labelAr: 'Mix Seafood',
    labelEn: 'Mix Seafood',
    price: 915,
  ),
  CustomPricedOption(
    id: 'royal-guest',
    labelAr: 'Royal Guest Meal',
    labelEn: 'Royal Guest Meal',
    price: 1800,
  ),
];

/// Pricing calculator matching `computeCustomBookingTotals` in `routes/api.js`.
abstract final class CustomerPricingCalculator {
  static double estimatePackageTotal({
    required CustomerEvent? event,
    required bool wantsPhotography,
    required PriceSettings priceSettings,
  }) {
    if (event == null) return 0;
    final isRgPackage = event.category == 'باقات رويال جيت';
    final photoPrice = (!isRgPackage && wantsPhotography)
        ? (event.photographyPrice > 0
              ? event.photographyPrice
              : priceSettings.photography)
        : 0.0;
    return event.price + photoPrice;
  }

  static double estimateCustomTotal({
    required VenueOption? venue,
    required String durationPackage,
    required int guestCount,
    required String coffeeBreakId,
    required String mealId,
    required List<EquipmentItem> selectedEquipment,
    required bool wantsChairs,
    required String chairStyle,
    required int chairsCount,
    required bool wantsSoundSystem,
    required int soundSystemCount,
    required bool wantsPhotography,
    required PriceSettings priceSettings,
  }) {
    final guests = guestCount > 0 ? guestCount : 0;
    final baseVenue = venue?.priceForDuration(durationPackage) ?? 0;
    final pkgRate = durationPackage.endsWith('_450')
        ? 450.0
        : durationPackage.endsWith('_650')
        ? 650.0
        : 0.0;
    final cbPrice = kCoffeeBreakOptions
        .firstWhere(
          (o) => o.id == coffeeBreakId,
          orElse: () => kCoffeeBreakOptions.first,
        )
        .price;
    final mealPrice = kMealOptions
        .firstWhere((o) => o.id == mealId, orElse: () => kMealOptions.first)
        .price;
    final equipTotal = selectedEquipment.fold<double>(
      0,
      (sum, item) => sum + item.price,
    );
    final chairsTotal = wantsChairs && chairsCount > 0
        ? chairsCount * priceSettings.chairPrice(chairStyle)
        : 0.0;
    final soundTotal = wantsSoundSystem && soundSystemCount > 0
        ? soundSystemCount * priceSettings.soundSystem
        : 0.0;
    final photoTotal = wantsPhotography ? priceSettings.photography : 0.0;

    return baseVenue +
        (pkgRate * guests) +
        (cbPrice * guests) +
        (mealPrice * guests) +
        equipTotal +
        chairsTotal +
        soundTotal +
        photoTotal;
  }
}

/// Request payload serialized for `POST /api/bookings` and `POST /api/pdf/booking-draft`.
@immutable
class BookingRequestPayload {
  final String bookingType;
  final int? eventId;
  final String? customVenue;
  final String customDurationPackage;
  final String customCoffeeBreakId;
  final String customMealId;
  final List<String> customEquipmentIds;
  final bool wantsChairs;
  final String chairStyle;
  final int chairsCount;
  final bool wantsSoundSystem;
  final int soundSystemCount;
  final bool wantsPhotography;
  final String partyTitle;
  final String requestedDate;
  final String timeSlot;
  final int guestCount;
  final String promoCode;
  final String paymentMode;
  final String customerNotes;

  const BookingRequestPayload.package({
    required int this.eventId,
    required this.partyTitle,
    required this.requestedDate,
    required this.guestCount,
    this.wantsPhotography = false,
    this.timeSlot = '',
    this.promoCode = '',
    this.paymentMode = 'full',
    this.customerNotes = '',
  }) : bookingType = 'package',
       customVenue = null,
       customDurationPackage = 'half_none',
       customCoffeeBreakId = 'none',
       customMealId = 'none',
       customEquipmentIds = const [],
       wantsChairs = false,
       chairStyle = '',
       chairsCount = 0,
       wantsSoundSystem = false,
       soundSystemCount = 0;

  const BookingRequestPayload.custom({
    required String this.customVenue,
    this.customDurationPackage = 'half_none',
    this.customCoffeeBreakId = 'none',
    this.customMealId = 'none',
    this.customEquipmentIds = const [],
    this.wantsChairs = false,
    this.chairStyle = '',
    this.chairsCount = 0,
    this.wantsSoundSystem = false,
    this.soundSystemCount = 0,
    this.wantsPhotography = false,
    required this.partyTitle,
    required this.requestedDate,
    this.timeSlot = '',
    required this.guestCount,
    this.promoCode = '',
    this.paymentMode = 'full',
    this.customerNotes = '',
  }) : bookingType = 'custom',
       eventId = null;

  Map<String, dynamic> toBookingJson() {
    final cleanPromo = promoCode.trim();
    final cleanNotes = customerNotes.trim();
    final cleanSlot = timeSlot.trim();

    if (bookingType == 'custom') {
      return <String, dynamic>{
        'bookingType': 'custom',
        'customVenue': customVenue ?? '',
        'customDurationPackage': customDurationPackage,
        'customCoffeeBreakId': customCoffeeBreakId,
        'customMealId': customMealId,
        'customEquipmentIds': customEquipmentIds,
        'wantsChairs': wantsChairs,
        if (wantsChairs) 'chairStyle': chairStyle,
        if (wantsChairs) 'chairsCount': chairsCount,
        'wantsSoundSystem': wantsSoundSystem,
        if (wantsSoundSystem) 'soundSystemCount': soundSystemCount,
        'wantsPhotography': wantsPhotography,
        'partyTitle': partyTitle.trim(),
        'requestedDate': requestedDate.trim(),
        if (cleanSlot.isNotEmpty) 'timeSlot': cleanSlot,
        'guestCount': guestCount,
        'paymentMode': paymentMode == 'deposit' ? 'deposit' : 'full',
        if (cleanPromo.isNotEmpty) 'promoCode': cleanPromo,
        if (cleanNotes.isNotEmpty) 'customerNotes': cleanNotes,
      };
    }

    return <String, dynamic>{
      'bookingType': 'package',
      'eventId': eventId,
      'wantsPhotography': wantsPhotography,
      'partyTitle': partyTitle.trim(),
      'requestedDate': requestedDate.trim(),
      if (cleanSlot.isNotEmpty) 'timeSlot': cleanSlot,
      'guestCount': guestCount,
      'paymentMode': paymentMode == 'deposit' ? 'deposit' : 'full',
      if (cleanPromo.isNotEmpty) 'promoCode': cleanPromo,
      if (cleanNotes.isNotEmpty) 'customerNotes': cleanNotes,
    };
  }
}

int _toInt(dynamic value, [int fallback = 0]) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  return int.tryParse(value?.toString() ?? '') ?? fallback;
}

double _toDouble(dynamic value, [double fallback = 0]) {
  if (value is double) return value;
  if (value is num) return value.toDouble();
  return double.tryParse(value?.toString() ?? '') ?? fallback;
}

/// Ticketed upcoming event item from `GET /api/tickets/upcoming`.
@immutable
class TicketEventOption {
  final int id;
  final String title;
  final String category;
  final String venueName;
  final String eventDate;
  final String timeSlot;
  final int? capacity;
  final String imageUrl;
  final double ticketPrice;
  final int ticketLimit;
  final int sold;
  final int? remaining;

  const TicketEventOption({
    required this.id,
    required this.title,
    this.category = '',
    required this.venueName,
    required this.eventDate,
    this.timeSlot = '',
    this.capacity,
    this.imageUrl = '',
    required this.ticketPrice,
    this.ticketLimit = 0,
    this.sold = 0,
    this.remaining,
  });

  bool get isSoldOut => remaining != null && remaining! <= 0;

  factory TicketEventOption.fromJson(Map<String, dynamic> json) {
    return TicketEventOption(
      id: _toInt(json['id']),
      title: (json['title'] ?? '').toString(),
      category: (json['category'] ?? '').toString(),
      venueName: (json['venueName'] ?? json['venue_name'] ?? '').toString(),
      eventDate: (json['eventDate'] ?? json['event_date'] ?? '').toString(),
      timeSlot: (json['timeSlot'] ?? json['time_slot'] ?? '').toString(),
      capacity: json['capacity'] == null ? null : _toInt(json['capacity']),
      imageUrl: (json['imageUrl'] ?? json['image_url'] ?? '').toString(),
      ticketPrice: _toDouble(json['ticketPrice'] ?? json['ticket_price']),
      ticketLimit: _toInt(json['ticketLimit'] ?? json['ticket_limit']),
      sold: _toInt(json['sold']),
      remaining: json['remaining'] == null ? null : _toInt(json['remaining']),
    );
  }
}

/// Ticket payment instructions/availability returned by `GET /api/tickets/upcoming`.
@immutable
class TicketSettings {
  final String instapayNumber;
  final String fawryCode;
  final bool instapayEnabled;
  final bool fawryEnabled;
  final bool paymobEnabled;

  const TicketSettings({
    this.instapayNumber = '',
    this.fawryCode = '',
    this.instapayEnabled = true,
    this.fawryEnabled = false,
    this.paymobEnabled = false,
  });

  factory TicketSettings.fromJson(Map<String, dynamic> json) {
    final settings = json['settings'] is Map
        ? Map<String, dynamic>.from(json['settings'] as Map)
        : json;
    final payable = json['payableMethods'] is Map
        ? Map<String, dynamic>.from(json['payableMethods'] as Map)
        : const <String, dynamic>{};
    return TicketSettings(
      instapayNumber: (settings['instapayNumber'] ?? '').toString(),
      fawryCode: (settings['fawryCode'] ?? '').toString(),
      instapayEnabled: payable['instapay'] != false,
      fawryEnabled: payable['fawry'] == true,
      paymobEnabled: payable['paymob'] == true,
    );
  }
}

/// Combined response from `GET /api/tickets/upcoming`.
@immutable
class UpcomingTicketsCatalog {
  final List<TicketEventOption> events;
  final TicketSettings settings;

  const UpcomingTicketsCatalog({required this.events, required this.settings});
}

/// Payment metadata returned by `POST /api/tickets`.
@immutable
class TicketPaymentInfo {
  final String mode;
  final String status;
  final String providerRef;
  final String? redirectUrl;
  final String instructions;

  const TicketPaymentInfo({
    required this.mode,
    required this.status,
    this.providerRef = '',
    this.redirectUrl,
    this.instructions = '',
  });

  factory TicketPaymentInfo.fromJson(Map<String, dynamic> json) {
    final rawRedirect = json['redirectUrl']?.toString().trim();
    return TicketPaymentInfo(
      mode: (json['mode'] ?? 'manual').toString(),
      status: (json['status'] ?? 'pending').toString(),
      providerRef: (json['providerRef'] ?? '').toString(),
      redirectUrl: (rawRedirect != null && rawRedirect.isNotEmpty)
          ? rawRedirect
          : null,
      instructions: (json['instructions'] ?? '').toString(),
    );
  }
}

/// Guest QR pass attached to a booking or ticket order.
@immutable
class GuestPassItem {
  final int id;
  final int bookingId;
  final String guestName;
  final String qrToken;
  final int scanCount;
  final String pdfUrl;

  const GuestPassItem({
    required this.id,
    required this.bookingId,
    required this.guestName,
    required this.qrToken,
    this.scanCount = 0,
    this.pdfUrl = '',
  });

  factory GuestPassItem.fromJson(Map<String, dynamic> json) {
    final id = _toInt(json['id']);
    return GuestPassItem(
      id: id,
      bookingId: _toInt(json['booking_id'] ?? json['bookingId']),
      guestName: (json['guest_name'] ?? json['guestName'] ?? '').toString(),
      qrToken: (json['qr_token'] ?? json['qrToken'] ?? '').toString(),
      scanCount: _toInt(json['scan_count'] ?? json['scanCount']),
      pdfUrl: (json['pdfUrl'] ?? '/api/passes/$id/pdf').toString(),
    );
  }
}

/// Customer ticket order returned by `POST /api/tickets` and `GET /api/tickets/mine`.
@immutable
class TicketOrder {
  final int id;
  final String bookingCode;
  final String partyTitle;
  final String requestedDate;
  final String timeSlot;
  final String venueName;
  final int ticketCount;
  final double totalPrice;
  final String paymentMethod;
  final String paymentStatus;
  final String paymentReference;
  final String status;
  final List<GuestPassItem> passes;

  const TicketOrder({
    required this.id,
    required this.bookingCode,
    required this.partyTitle,
    this.requestedDate = '',
    this.timeSlot = '',
    this.venueName = '',
    required this.ticketCount,
    required this.totalPrice,
    required this.paymentMethod,
    required this.paymentStatus,
    this.paymentReference = '',
    required this.status,
    this.passes = const [],
  });

  factory TicketOrder.fromJson(Map<String, dynamic> json) {
    final rawPasses = json['passes'];
    final passes = rawPasses is List
        ? rawPasses
              .whereType<Map>()
              .map((e) => GuestPassItem.fromJson(Map<String, dynamic>.from(e)))
              .toList(growable: false)
        : const <GuestPassItem>[];
    return TicketOrder(
      id: _toInt(json['id']),
      bookingCode: (json['booking_code'] ?? json['bookingCode'] ?? '')
          .toString(),
      partyTitle: (json['party_title'] ?? json['partyTitle'] ?? '').toString(),
      requestedDate: (json['requested_date'] ?? json['requestedDate'] ?? '')
          .toString(),
      timeSlot: (json['time_slot'] ?? json['timeSlot'] ?? '').toString(),
      venueName: (json['venue_name'] ?? json['venueName'] ?? '').toString(),
      ticketCount: _toInt(json['ticket_count'] ?? json['ticketCount'], 1),
      totalPrice: _toDouble(json['total_price'] ?? json['totalPrice']),
      paymentMethod: (json['payment_method'] ?? json['paymentMethod'] ?? '')
          .toString(),
      paymentStatus:
          (json['payment_status'] ?? json['paymentStatus'] ?? 'pending')
              .toString(),
      paymentReference:
          (json['payment_reference'] ?? json['paymentReference'] ?? '')
              .toString(),
      status: (json['status'] ?? 'pending_manager').toString(),
      passes: passes,
    );
  }
}

/// Request payload for `POST /api/tickets` (supports `promoCode`, `referralCode`, `redeemPoints`).
@immutable
class TicketPurchasePayload {
  final int? eventId;
  final int? offerId;
  final int tickets;
  final String method;
  final String? transferImage;
  final String promoCode;
  final String referralCode;
  final int redeemPoints;
  final String notes;

  const TicketPurchasePayload({
    this.eventId,
    this.offerId,
    required this.tickets,
    required this.method,
    this.transferImage,
    this.promoCode = '',
    this.referralCode = '',
    this.redeemPoints = 0,
    this.notes = '',
  });

  Map<String, dynamic> toJson() {
    final cleanPromo = promoCode.trim();
    final cleanReferral = referralCode.trim();
    final cleanNotes = notes.trim();
    final cleanImage = transferImage?.trim() ?? '';

    return <String, dynamic>{
      if (eventId != null) 'eventId': eventId,
      if (offerId != null) 'offerId': offerId,
      'tickets': tickets,
      'method': method.trim().toLowerCase(),
      if (cleanImage.isNotEmpty) 'transferImage': cleanImage,
      if (cleanPromo.isNotEmpty) 'promoCode': cleanPromo,
      if (cleanReferral.isNotEmpty) 'referralCode': cleanReferral,
      if (redeemPoints > 0) 'redeemPoints': redeemPoints,
      if (cleanNotes.isNotEmpty) 'notes': cleanNotes,
    };
  }
}

/// Response from `POST /api/tickets`.
@immutable
class TicketPurchaseResult {
  final TicketOrder booking;
  final TicketPaymentInfo payment;
  final TicketSettings settings;

  const TicketPurchaseResult({
    required this.booking,
    required this.payment,
    required this.settings,
  });
}

/// Waitlist entry from `/api/tickets/waitlist*`.
@immutable
class WaitlistEntry {
  final int id;
  final int? eventId;
  final int? offerId;
  final int ticketsWanted;
  final String status;
  final String partyTitle;
  final String eventDate;

  const WaitlistEntry({
    required this.id,
    this.eventId,
    this.offerId,
    required this.ticketsWanted,
    required this.status,
    this.partyTitle = '',
    this.eventDate = '',
  });

  factory WaitlistEntry.fromJson(Map<String, dynamic> json) {
    return WaitlistEntry(
      id: _toInt(json['id']),
      eventId: json['event_id'] == null ? null : _toInt(json['event_id']),
      offerId: json['offer_id'] == null ? null : _toInt(json['offer_id']),
      ticketsWanted: _toInt(json['tickets_wanted'] ?? json['ticketsWanted'], 1),
      status: (json['status'] ?? 'waiting').toString(),
      partyTitle: (json['party_title'] ?? json['partyTitle'] ?? '').toString(),
      eventDate: (json['event_date'] ?? json['eventDate'] ?? '').toString(),
    );
  }
}

/// Loyalty transaction from `GET /api/loyalty/me`.
@immutable
class LoyaltyTransaction {
  final int id;
  final int points;
  final String reason;
  final String createdAt;

  const LoyaltyTransaction({
    required this.id,
    required this.points,
    required this.reason,
    this.createdAt = '',
  });

  factory LoyaltyTransaction.fromJson(Map<String, dynamic> json) {
    return LoyaltyTransaction(
      id: _toInt(json['id']),
      points: _toInt(json['points']),
      reason: (json['reason'] ?? '').toString(),
      createdAt: (json['created_at'] ?? json['createdAt'] ?? '').toString(),
    );
  }
}

/// Loyalty profile & referral code from `GET /api/loyalty/me`.
@immutable
class LoyaltyProfile {
  final String referralCode;
  final int loyaltyPoints;
  final double pointValueEgp;
  final List<LoyaltyTransaction> transactions;

  const LoyaltyProfile({
    required this.referralCode,
    required this.loyaltyPoints,
    this.pointValueEgp = 1,
    this.transactions = const [],
  });

  factory LoyaltyProfile.fromJson(Map<String, dynamic> json) {
    final rawTx = json['transactions'];
    final tx = rawTx is List
        ? rawTx
              .whereType<Map>()
              .map(
                (e) =>
                    LoyaltyTransaction.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList(growable: false)
        : const <LoyaltyTransaction>[];
    return LoyaltyProfile(
      referralCode: (json['referralCode'] ?? '').toString(),
      loyaltyPoints: _toInt(json['loyaltyPoints']),
      pointValueEgp: _toDouble(json['pointValueEgp'], 1),
      transactions: tx,
    );
  }
}

/// Referral validation response from `POST /api/loyalty/validate-referral`.
@immutable
class ReferralValidationResult {
  final bool valid;
  final String code;
  final String referrerName;
  final double discountAmount;

  const ReferralValidationResult({
    required this.valid,
    required this.code,
    this.referrerName = '',
    this.discountAmount = 0,
  });

  factory ReferralValidationResult.fromJson(Map<String, dynamic> json) {
    return ReferralValidationResult(
      valid: json['valid'] == true,
      code: (json['code'] ?? '').toString(),
      referrerName: (json['referrerName'] ?? '').toString(),
      discountAmount: _toDouble(json['discountAmount']),
    );
  }
}

/// Detailed customer booking item from `GET /api/bookings/mine`.
@immutable
class CustomerBookingSummary {
  final int id;
  final String bookingCode;
  final String partyTitle;
  final String requestedDate;
  final int guestCount;
  final double totalPrice;
  final String status;
  final String managerNote;
  final String venueName;
  final String timeSlot;
  final String bookingType;
  final List<GuestPassItem> passes;

  const CustomerBookingSummary({
    required this.id,
    required this.bookingCode,
    required this.partyTitle,
    required this.requestedDate,
    required this.guestCount,
    required this.totalPrice,
    required this.status,
    this.managerNote = '',
    this.venueName = '',
    this.timeSlot = '',
    this.bookingType = 'package',
    this.passes = const [],
  });

  bool get canCancel =>
      status != 'cancelled' && status != 'rejected' && status != 'completed';

  factory CustomerBookingSummary.fromJson(Map<String, dynamic> json) {
    final rawPasses = json['passes'];
    final passes = rawPasses is List
        ? rawPasses
              .whereType<Map>()
              .map((e) => GuestPassItem.fromJson(Map<String, dynamic>.from(e)))
              .toList(growable: false)
        : const <GuestPassItem>[];
    return CustomerBookingSummary(
      id: _toInt(json['id']),
      bookingCode: (json['booking_code'] ?? json['bookingCode'] ?? '')
          .toString(),
      partyTitle: (json['party_title'] ?? json['partyTitle'] ?? '').toString(),
      requestedDate: (json['requested_date'] ?? json['requestedDate'] ?? '')
          .toString(),
      guestCount: _toInt(json['guest_count'] ?? json['guestCount']),
      totalPrice: _toDouble(json['total_price'] ?? json['totalPrice']),
      status: (json['status'] ?? 'pending_manager').toString(),
      managerNote: (json['manager_note'] ?? json['managerNote'] ?? '')
          .toString(),
      venueName: (json['venue_name'] ?? json['venueName'] ?? '').toString(),
      timeSlot: (json['time_slot'] ?? json['timeSlot'] ?? '').toString(),
      bookingType: (json['booking_type'] ?? json['bookingType'] ?? 'package')
          .toString(),
      passes: passes,
    );
  }
}

/// Notification item from `GET /api/notifications`.
@immutable
class AppNotification {
  final int id;
  final int? bookingId;
  final String title;
  final String message;
  final bool isRead;
  final String createdAt;

  const AppNotification({
    required this.id,
    this.bookingId,
    required this.title,
    required this.message,
    required this.isRead,
    this.createdAt = '',
  });

  factory AppNotification.fromJson(Map<String, dynamic> json) {
    return AppNotification(
      id: _toInt(json['id']),
      bookingId: json['booking_id'] == null ? null : _toInt(json['booking_id']),
      title: (json['title'] ?? '').toString(),
      message: (json['message'] ?? '').toString(),
      isRead: json['is_read'] == true || json['isRead'] == true,
      createdAt: (json['created_at'] ?? json['createdAt'] ?? '').toString(),
    );
  }
}

/// Customer review item from `GET /api/reviews` and `POST /api/reviews`.
@immutable
class CustomerReview {
  final int id;
  final String customerName;
  final int rating;
  final String comment;
  final String partyType;
  final String createdAt;

  const CustomerReview({
    required this.id,
    required this.customerName,
    required this.rating,
    required this.comment,
    this.partyType = '',
    this.createdAt = '',
  });

  factory CustomerReview.fromJson(Map<String, dynamic> json) {
    return CustomerReview(
      id: _toInt(json['id']),
      customerName: (json['customer_name'] ?? json['customerName'] ?? '')
          .toString(),
      rating: _toInt(json['rating'], 5),
      comment: (json['comment'] ?? '').toString(),
      partyType: (json['party_type'] ?? json['partyType'] ?? '').toString(),
      createdAt: (json['created_at'] ?? json['createdAt'] ?? '').toString(),
    );
  }
}

/// Paginated customer reviews summary from `GET /api/reviews`.
@immutable
class ReviewsPage {
  final List<CustomerReview> reviews;
  final double averageRating;
  final int count;
  final CursorPagination pagination;

  const ReviewsPage({
    required this.reviews,
    required this.averageRating,
    required this.count,
    required this.pagination,
  });
}
