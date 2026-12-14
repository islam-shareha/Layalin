import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/providers.dart';
import '../models/customer_models.dart';

/// Repository encapsulating Customer Discovery & Party Booking REST calls.
class CustomerRepository {
  final ApiClient _api;

  const CustomerRepository(this._api);

  Future<({List<CustomerEvent> events, CursorPagination pagination})> getEvents({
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
    return raw.map((e) => e.toString()).where((s) => s.trim().isNotEmpty).toList();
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
      query: <String, dynamic>{
        'code': code.trim(),
        'amount': amount,
      },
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
}

/// Global Riverpod provider for [CustomerRepository].
final customerRepositoryProvider = Provider<CustomerRepository>(
  (ref) => CustomerRepository(ref.watch(apiClientProvider)),
);
