import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/providers.dart';
import '../models/customer_models.dart';

/// Repository encapsulating Customer Discovery & Party Booking REST calls.
class CustomerRepository {
  final ApiClient _api;

  const CustomerRepository(this._api);

  Future<({List<CustomerEvent> events, CursorPagination pagination})>
  getEvents({
    String query = '',
    String category = 'all',
    String? cursor,
    int limit = 12,
  }) async {
    final res = await _api.getJson(
      '/api/events',
      query: <String, dynamic>{
        'limit': limit,
        if (query.trim().isNotEmpty) 'q': query.trim(),
        if (category.trim().isNotEmpty && category != 'all')
          'category': category.trim(),
        if (cursor != null && cursor.isNotEmpty) 'cursor': cursor,
      },
    );
    final raw = res['events'];
    final events = raw is List
        ? raw
              .whereType<Map>()
              .map((e) => CustomerEvent.fromJson(Map<String, dynamic>.from(e)))
              .toList(growable: false)
        : const <CustomerEvent>[];
    return (
      events: events,
      pagination: CursorPagination.fromJson(res['pagination']),
    );
  }

  Future<List<GalleryPhoto>> getGallery() async {
    final res = await _api.getJson('/api/gallery');
    final raw = res['photos'];
    if (raw is! List) return const <GalleryPhoto>[];
    return raw
        .whereType<Map>()
        .map((e) => GalleryPhoto.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<List<PartyOffer>> getPartyOffers({int limit = 50}) async {
    final res = await _api.getJson(
      '/api/party-offers',
      query: <String, dynamic>{'limit': limit},
    );
    final raw = res['offers'];
    if (raw is! List) return const <PartyOffer>[];
    return raw
        .whereType<Map>()
        .map((e) => PartyOffer.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<List<VenueOption>> getVenues() async {
    final res = await _api.getJson('/api/venues');
    final raw = res['venues'];
    if (raw is! List) return const <VenueOption>[];
    return raw
        .whereType<Map>()
        .map((e) => VenueOption.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<VenueAvailability> getVenueAvailability({
    required String venue,
    required String month,
  }) async {
    final res = await _api.getJson(
      '/api/venues/availability',
      query: <String, dynamic>{
        if (venue.trim().isNotEmpty) 'venue': venue.trim(),
        if (month.trim().isNotEmpty) 'month': month.trim(),
      },
    );
    return VenueAvailability.fromJson(res);
  }

  Future<PriceSettings> getPriceSettings() async {
    final res = await _api.getJson('/api/price-settings');
    return PriceSettings.fromJson(res);
  }

  Future<List<String>> getTimeSlots() async {
    final res = await _api.getJson('/api/time-slots');
    final raw = res['slots'];
    if (raw is! List) return const <String>[];
    return raw
        .map((e) => e.toString())
        .where((s) => s.trim().isNotEmpty)
        .toList();
  }

  Future<List<EquipmentItem>> getEventEquipment() async {
    final res = await _api.getJson('/api/event-equipment');
    final raw = res['items'];
    if (raw is! List) return const <EquipmentItem>[];
    return raw
        .whereType<Map>()
        .map((e) => EquipmentItem.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<CancellationPolicy> getCancellationPolicy() async {
    final res = await _api.getJson('/api/cancellation-policy');
    return CancellationPolicy.fromJson(res);
  }

  Future<PromoValidationResult> validatePromo({
    required String code,
    required double amount,
  }) async {
    final res = await _api.getJson(
      '/api/promos/validate',
      query: <String, dynamic>{'code': code.trim(), 'amount': amount},
    );
    return PromoValidationResult.fromJson(res);
  }

  Future<BookingRecord> createBooking(BookingRequestPayload payload) async {
    final res = await _api.postJson(
      '/api/bookings',
      data: payload.toBookingJson(),
    );
    final raw = res['booking'];
    if (raw is Map) {
      return BookingRecord.fromJson(Map<String, dynamic>.from(raw));
    }
    return const BookingRecord(
      id: 0,
      bookingCode: '',
      partyTitle: '',
      requestedDate: '',
      guestCount: 0,
      totalPrice: 0,
      status: 'pending_manager',
    );
  }

  Future<Uint8List> fetchBookingDraftPdf(BookingRequestPayload payload) {
    return _api.postBytes(
      '/api/pdf/booking-draft',
      data: payload.toBookingJson(),
    );
  }

  Future<UpcomingTicketsCatalog> getUpcomingTickets() async {
    final res = await _api.getJson('/api/tickets/upcoming');
    final rawEvents = res['events'];
    final events = rawEvents is List
        ? rawEvents
              .whereType<Map>()
              .map(
                (e) => TicketEventOption.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList(growable: false)
        : const <TicketEventOption>[];
    return UpcomingTicketsCatalog(
      events: events,
      settings: TicketSettings.fromJson(res),
    );
  }

  Future<TicketSettings> getTicketSettings() async {
    final res = await _api.getJson('/api/tickets/settings');
    return TicketSettings.fromJson(res);
  }

  Future<TicketPurchaseResult> purchaseTickets(
    TicketPurchasePayload payload, {
    bool requireInstaPayProof = true,
  }) async {
    final cleanMethod = payload.method.trim().toLowerCase();
    if (cleanMethod == 'instapay' &&
        requireInstaPayProof &&
        (payload.transferImage == null ||
            payload.transferImage!.trim().isEmpty)) {
      throw const FormatException('InstaPay transfer screenshot is required.');
    }

    final res = await _api.postJson('/api/tickets', data: payload.toJson());
    final rawBooking = res['booking'] is Map
        ? Map<String, dynamic>.from(res['booking'] as Map)
        : const <String, dynamic>{};
    final rawPayment = res['payment'] is Map
        ? Map<String, dynamic>.from(res['payment'] as Map)
        : const <String, dynamic>{};
    return TicketPurchaseResult(
      booking: TicketOrder.fromJson(rawBooking),
      payment: TicketPaymentInfo.fromJson(rawPayment),
      settings: TicketSettings.fromJson(res),
    );
  }

  Future<List<TicketOrder>> getMyTickets() async {
    final res = await _api.getJson('/api/tickets/mine');
    final raw = res['tickets'];
    if (raw is! List) return const <TicketOrder>[];
    return raw
        .whereType<Map>()
        .map((e) => TicketOrder.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<({TicketOrder booking, String status})> getTicketStatus(
    String bookingCode,
  ) async {
    final res = await _api.getJson(
      '/api/tickets/status/${Uri.encodeComponent(bookingCode.trim())}',
    );
    final rawBooking = res['booking'] is Map
        ? Map<String, dynamic>.from(res['booking'] as Map)
        : const <String, dynamic>{};
    return (
      booking: TicketOrder.fromJson(rawBooking),
      status: (res['status'] ?? '').toString(),
    );
  }

  Future<WaitlistEntry?> joinWaitlist({
    int? eventId,
    int? offerId,
    int ticketsWanted = 1,
  }) async {
    final res = await _api.postJson(
      '/api/tickets/waitlist',
      data: <String, dynamic>{
        'eventId': ?eventId,
        'offerId': ?offerId,
        'ticketsWanted': ticketsWanted,
      },
    );
    final raw = res['entry'];
    if (raw is Map) {
      return WaitlistEntry.fromJson(Map<String, dynamic>.from(raw));
    }
    return null;
  }

  Future<void> leaveWaitlist(int waitlistId) async {
    await _api.deleteJson('/api/tickets/waitlist/$waitlistId');
  }

  Future<List<WaitlistEntry>> getMyWaitlist() async {
    final res = await _api.getJson('/api/tickets/waitlist/mine');
    final raw = res['waitlist'];
    if (raw is! List) return const <WaitlistEntry>[];
    return raw
        .whereType<Map>()
        .map((e) => WaitlistEntry.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<LoyaltyProfile> getLoyaltyProfile() async {
    final res = await _api.getJson('/api/loyalty/me');
    return LoyaltyProfile.fromJson(res);
  }

  Future<ReferralValidationResult> validateReferral({
    required String code,
    required double orderAmount,
  }) async {
    final res = await _api.postJson(
      '/api/loyalty/validate-referral',
      data: <String, dynamic>{'code': code.trim(), 'orderAmount': orderAmount},
    );
    return ReferralValidationResult.fromJson(res);
  }

  Future<({List<CustomerBookingSummary> bookings, CursorPagination pagination})>
  getMyBookings({String? cursor, int limit = 10}) async {
    final res = await _api.getJson(
      '/api/bookings/mine',
      query: <String, dynamic>{
        'limit': limit,
        if (cursor != null && cursor.isNotEmpty) 'cursor': cursor,
      },
    );
    final raw = res['bookings'];
    final bookings = raw is List
        ? raw
              .whereType<Map>()
              .map(
                (e) => CustomerBookingSummary.fromJson(
                  Map<String, dynamic>.from(e),
                ),
              )
              .toList(growable: false)
        : const <CustomerBookingSummary>[];
    return (
      bookings: bookings,
      pagination: CursorPagination.fromJson(res['pagination']),
    );
  }

  Future<Map<String, dynamic>> cancelBooking(
    int bookingId, {
    String reason = '',
  }) {
    return _api.postJson(
      '/api/bookings/$bookingId/cancel',
      data: <String, dynamic>{
        if (reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
  }

  Future<
    ({
      List<AppNotification> notifications,
      int unreadCount,
      CursorPagination pagination,
    })
  >
  getNotifications({String? cursor, int limit = 15}) async {
    final res = await _api.getJson(
      '/api/notifications',
      query: <String, dynamic>{
        'limit': limit,
        if (cursor != null && cursor.isNotEmpty) 'cursor': cursor,
      },
    );
    final raw = res['notifications'];
    final list = raw is List
        ? raw
              .whereType<Map>()
              .map(
                (e) => AppNotification.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList(growable: false)
        : const <AppNotification>[];
    final unread = res['unreadCount'] is int
        ? res['unreadCount'] as int
        : int.tryParse((res['unreadCount'] ?? '0').toString()) ?? 0;
    return (
      notifications: list,
      unreadCount: unread,
      pagination: CursorPagination.fromJson(res['pagination']),
    );
  }

  Future<void> markNotificationRead(int notificationId) async {
    await _api.postJson('/api/notifications/$notificationId/read');
  }

  Future<void> markAllNotificationsRead() async {
    await _api.postJson('/api/notifications/read-all');
  }

  Future<ReviewsPage> getReviews({String? cursor, int limit = 20}) async {
    final res = await _api.getJson(
      '/api/reviews',
      query: <String, dynamic>{
        'limit': limit,
        if (cursor != null && cursor.isNotEmpty) 'cursor': cursor,
      },
    );
    final raw = res['reviews'];
    final reviews = raw is List
        ? raw
              .whereType<Map>()
              .map((e) => CustomerReview.fromJson(Map<String, dynamic>.from(e)))
              .toList(growable: false)
        : const <CustomerReview>[];
    final avg = res['averageRating'] is num
        ? (res['averageRating'] as num).toDouble()
        : double.tryParse((res['averageRating'] ?? '0').toString()) ?? 0;
    final count = res['count'] is int
        ? res['count'] as int
        : int.tryParse((res['count'] ?? '0').toString()) ?? 0;
    return ReviewsPage(
      reviews: reviews,
      averageRating: avg,
      count: count,
      pagination: CursorPagination.fromJson(res['pagination']),
    );
  }

  Future<String> submitReview({
    required int rating,
    required String comment,
    String partyType = '',
  }) async {
    final res = await _api.postJson(
      '/api/reviews',
      data: <String, dynamic>{
        'rating': rating,
        'comment': comment.trim(),
        if (partyType.trim().isNotEmpty) 'partyType': partyType.trim(),
      },
    );
    return (res['message'] ?? '').toString();
  }
}

/// Global Riverpod provider for [CustomerRepository].
final customerRepositoryProvider = Provider<CustomerRepository>(
  (ref) => CustomerRepository(ref.watch(apiClientProvider)),
);
