import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/providers.dart';
import '../../customer/models/customer_models.dart';
import '../models/staff_models.dart';

/// Repository encapsulating Staff Operations Core endpoints (Task 7).
class StaffRepository {
  final ApiClient _api;

  const StaffRepository(this._api);

  Future<({List<StaffBooking> bookings, CursorPagination pagination})>
  getStaffBookings({
    String status = 'all',
    String? cursor,
    int limit = 12,
  }) async {
    final res = await _api.getJson(
      '/api/staff/bookings',
      query: <String, dynamic>{
        'limit': limit,
        if (status != 'all') 'status': status,
        if (cursor != null && cursor.isNotEmpty) 'cursor': cursor,
      },
    );
    final raw = res['bookings'];
    final bookings = raw is List
        ? raw
              .whereType<Map>()
              .map((e) => StaffBooking.fromJson(Map<String, dynamic>.from(e)))
              .toList(growable: false)
        : const <StaffBooking>[];
    return (
      bookings: bookings,
      pagination: CursorPagination.fromJson(res['pagination']),
    );
  }

  Future<StaffBooking> createStaffBooking(BookingRequestPayload payload) async {
    final res = await _api.postJson(
      '/api/staff/bookings',
      data: payload.toBookingJson(),
    );
    final raw = res['booking'];
    if (raw is Map) {
      return StaffBooking.fromJson(Map<String, dynamic>.from(raw));
    }
    return const StaffBooking(
      id: 0,
      bookingCode: '',
      partyTitle: '',
      requestedDate: '',
      guestCount: 0,
      totalPrice: 0,
      status: 'pending_manager',
    );
  }

  Future<void> decideBooking({
    required int bookingId,
    required String decision,
    String note = '',
    bool allowConflict = false,
  }) async {
    await _api.postJson(
      '/api/staff/bookings/$bookingId/decision',
      data: <String, dynamic>{
        'decision': decision,
        'note': note.trim(),
        if (allowConflict) 'allowConflict': true,
      },
    );
  }

  Future<List<GuestPassItem>> issuePasses({
    required int bookingId,
    required List<String> guestNames,
  }) async {
    final res = await _api.postJson(
      '/api/staff/bookings/$bookingId/passes',
      data: <String, dynamic>{'guestNames': guestNames},
    );
    final raw = res['passes'];
    if (raw is! List) return const <GuestPassItem>[];
    return raw
        .whereType<Map>()
        .map((e) => GuestPassItem.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<QrVerifyResult> verifyQrToken(String qrToken) async {
    final res = await _api.postJson(
      '/api/passes/verify',
      data: <String, dynamic>{'qrToken': qrToken.trim()},
    );
    return QrVerifyResult.fromJson(res);
  }

  Future<List<CustomerEvent>> getEvents({int limit = 50}) async {
    final res = await _api.getJson('/api/events', query: {'limit': limit});
    final raw = res['events'];
    if (raw is! List) return const <CustomerEvent>[];
    return raw
        .whereType<Map>()
        .map((e) => CustomerEvent.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<CustomerEvent> createEvent(Map<String, dynamic> payload) async {
    final res = await _api.postJson('/api/events', data: payload);
    final raw = res['event'] is Map
        ? Map<String, dynamic>.from(res['event'] as Map)
        : const <String, dynamic>{};
    return CustomerEvent.fromJson(raw);
  }

  Future<CustomerEvent> updateEvent(
    int id,
    Map<String, dynamic> payload,
  ) async {
    final res = await _api.putJson('/api/events/$id', data: payload);
    final raw = res['event'] is Map
        ? Map<String, dynamic>.from(res['event'] as Map)
        : const <String, dynamic>{};
    return CustomerEvent.fromJson(raw);
  }

  Future<void> deleteEvent(int id) async {
    await _api.deleteJson('/api/events/$id');
  }

  Future<Uint8List> fetchOfferDraftPdf(Map<String, dynamic> payload) {
    return _api.postBytes('/api/pdf/offer-draft', data: payload);
  }

  Future<List<EquipmentItem>> getEquipment() async {
    final res = await _api.getJson('/api/event-equipment');
    final raw = res['items'];
    if (raw is! List) return const <EquipmentItem>[];
    return raw
        .whereType<Map>()
        .map((e) => EquipmentItem.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<EquipmentItem> addEquipment({
    required String name,
    required double price,
  }) async {
    final res = await _api.postJson(
      '/api/event-equipment',
      data: <String, dynamic>{'name': name.trim(), 'price': price},
    );
    return EquipmentItem.fromJson(
      Map<String, dynamic>.from((res['item'] ?? {}) as Map),
    );
  }

  Future<EquipmentItem> updateEquipment({
    required String slug,
    String? name,
    double? price,
  }) async {
    final res = await _api.patchJson(
      '/api/event-equipment/${Uri.encodeComponent(slug)}',
      data: <String, dynamic>{
        if (name != null) 'name': name.trim(),
        'price': ?price,
      },
    );
    return EquipmentItem.fromJson(
      Map<String, dynamic>.from((res['item'] ?? {}) as Map),
    );
  }

  Future<void> deleteEquipment(String slug) async {
    await _api.deleteJson('/api/event-equipment/${Uri.encodeComponent(slug)}');
  }

  Future<List<PartyOffer>> getPartyOffers() async {
    final res = await _api.getJson('/api/party-offers');
    final raw = res['offers'];
    if (raw is! List) return const <PartyOffer>[];
    return raw
        .whereType<Map>()
        .map((e) => PartyOffer.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<PartyOffer> createPartyOffer(Map<String, dynamic> payload) async {
    final res = await _api.postJson('/api/party-offers', data: payload);
    return PartyOffer.fromJson(
      Map<String, dynamic>.from((res['offer'] ?? {}) as Map),
    );
  }

  Future<PartyOffer> updatePartyOffer(
    int id,
    Map<String, dynamic> payload,
  ) async {
    final res = await _api.patchJson('/api/party-offers/$id', data: payload);
    return PartyOffer.fromJson(
      Map<String, dynamic>.from((res['offer'] ?? {}) as Map),
    );
  }

  Future<void> deletePartyOffer(int id) async {
    await _api.deleteJson('/api/party-offers/$id');
  }

  Future<({List<AppNotification> notifications, int unreadCount})>
  getNotifications() async {
    final res = await _api.getJson('/api/notifications');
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
    return (notifications: list, unreadCount: unread);
  }

  Future<void> markNotificationRead(int id) async {
    await _api.postJson('/api/notifications/$id/read');
  }

  Future<void> markAllNotificationsRead() async {
    await _api.postJson('/api/notifications/read-all');
  }

  Future<({List<EmailRecipient> recipients, List<SentEmailLog> history})>
  getEmailRecipientsAndHistory() async {
    final res = await _api.getJson('/api/emails/recipients');
    final rawRecipients = res['recipients'];
    final rawHistory = res['history'];
    final recipients = rawRecipients is List
        ? rawRecipients
              .whereType<Map>()
              .map((e) => EmailRecipient.fromJson(Map<String, dynamic>.from(e)))
              .toList(growable: false)
        : const <EmailRecipient>[];
    final history = rawHistory is List
        ? rawHistory
              .whereType<Map>()
              .map((e) => SentEmailLog.fromJson(Map<String, dynamic>.from(e)))
              .toList(growable: false)
        : const <SentEmailLog>[];
    return (recipients: recipients, history: history);
  }

  Future<void> sendEmail({
    required String recipientEmail,
    String recipientName = '',
    required String subject,
    required String message,
  }) async {
    await _api.postJson(
      '/api/emails/send',
      data: <String, dynamic>{
        'recipientEmail': recipientEmail.trim(),
        if (recipientName.trim().isNotEmpty)
          'recipientName': recipientName.trim(),
        'subject': subject.trim(),
        'message': message.trim(),
      },
    );
  }

  // ---- Task 8: CRM, Royal Gate, Tickets Desk & Staff Reports ----

  Future<List<CrmTask>> getCrmTasks({String? status}) async {
    final res = await _api.getJson(
      '/api/crm/tasks',
      query: <String, dynamic>{
        if (status != null && status != 'all') 'status': status,
      },
    );
    final raw = res['tasks'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => CrmTask.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<CrmTask> updateCrmTaskAsStaff({
    required int taskId,
    required String status,
    String? lastComment,
    int? meetingsCount,
  }) async {
    final cleanStatus = status.trim().toLowerCase();
    if (!kValidCrmStatuses.contains(cleanStatus)) {
      throw FormatException('Invalid CRM status: $status');
    }
    final res = await _api.patchJson(
      '/api/crm/tasks/$taskId/staff-update',
      data: <String, dynamic>{
        'status': cleanStatus,
        if (lastComment != null) 'lastComment': lastComment.trim(),
        'meetingsCount': ?meetingsCount,
      },
    );
    return CrmTask.fromJson(
      Map<String, dynamic>.from((res['task'] ?? {}) as Map),
    );
  }

  Future<List<CrmCustomer>> getCrmCustomers({String query = ''}) async {
    final res = await _api.getJson(
      '/api/crm/customers',
      query: <String, dynamic>{if (query.trim().isNotEmpty) 'q': query.trim()},
    );
    final raw = res['customers'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => CrmCustomer.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<void> logCrmInteraction({
    required int customerId,
    required String summary,
    String kind = 'call',
  }) async {
    await _api.postJson(
      '/api/crm/customers/$customerId/interactions',
      data: <String, dynamic>{'kind': kind, 'summary': summary.trim()},
    );
  }

  Future<({List<CrmReminder> due, List<CrmReminder> upcoming})>
  getCrmReminders() async {
    final res = await _api.getJson('/api/crm/reminders');
    final rawDue = res['due'];
    final rawUp = res['upcoming'];
    return (
      due: rawDue is List
          ? rawDue
                .whereType<Map>()
                .map((e) => CrmReminder.fromJson(Map<String, dynamic>.from(e)))
                .toList(growable: false)
          : const <CrmReminder>[],
      upcoming: rawUp is List
          ? rawUp
                .whereType<Map>()
                .map((e) => CrmReminder.fromJson(Map<String, dynamic>.from(e)))
                .toList(growable: false)
          : const <CrmReminder>[],
    );
  }

  Future<void> markReminderStatus(int id, String status) async {
    await _api.patchJson(
      '/api/crm/reminders/$id',
      data: <String, dynamic>{'status': status},
    );
  }

  Future<RgCatalog> getRgCatalog() async {
    final res = await _api.getJson('/api/rg/catalog');
    return RgCatalog.fromJson(res);
  }

  Future<RgQuoteResult> calculateRgQuote(Map<String, dynamic> payload) async {
    final res = await _api.postJson('/api/rg/quote', data: payload);
    return RgQuoteResult.fromJson(res);
  }

  Future<RgQuoteOrder> confirmRgQuoteOrder(Map<String, dynamic> payload) async {
    final res = await _api.postJson('/api/rg/quote-orders', data: payload);
    return RgQuoteOrder.fromJson(
      Map<String, dynamic>.from((res['order'] ?? {}) as Map),
    );
  }

  Future<List<RgQuoteOrder>> getRgQuoteOrders() async {
    final res = await _api.getJson('/api/rg/quote-orders');
    final raw = res['orders'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => RgQuoteOrder.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<List<RgSiteBooking>> getRgSiteBookings({String type = 'all'}) async {
    final res = await _api.getJson(
      '/api/rg/site-bookings',
      query: {'type': type},
    );
    final raw = res['bookings'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => RgSiteBooking.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<UpcomingTicketsCatalog> getUpcomingTicketEvents() async {
    final res = await _api.getJson('/api/tickets/upcoming');
    final raw = res['events'];
    return UpcomingTicketsCatalog(
      events: raw is List
          ? raw
                .whereType<Map>()
                .map(
                  (e) =>
                      TicketEventOption.fromJson(Map<String, dynamic>.from(e)),
                )
                .toList(growable: false)
          : const [],
      settings: TicketSettings.fromJson(res),
    );
  }

  Future<List<CrmCustomer>> getTicketCustomers({String query = ''}) async {
    final res = await _api.getJson(
      '/api/tickets/customers',
      query: <String, dynamic>{if (query.trim().isNotEmpty) 'q': query.trim()},
    );
    final raw = res['customers'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => CrmCustomer.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<List<GuestPassItem>> collectDeskTickets(
    DeskTicketCollectPayload payload,
  ) async {
    final method = payload.method.trim().toLowerCase();
    if (method == 'paymob' ||
        (method != 'fawry' && method != 'instapay' && method != 'cash')) {
      throw FormatException(
        'Unsupported desk ticket method: ${payload.method}',
      );
    }
    final res = await _api.postJson(
      '/api/tickets/collect',
      data: payload.toJson(),
    );
    final raw = res['passes'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => GuestPassItem.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<List<PendingDeskTicket>> getPendingDeskTickets() async {
    final res = await _api.getJson('/api/tickets/pending');
    final raw = res['tickets'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => PendingDeskTicket.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<void> confirmPendingTicket({
    required int bookingId,
    required String reference,
  }) async {
    await _api.postJson(
      '/api/tickets/$bookingId/confirm',
      data: <String, dynamic>{'reference': reference.trim()},
    );
  }

  Future<StaffDashboardMe> getMyDashboard({String? month}) async {
    final res = await _api.getJson(
      '/api/dashboard/me',
      query: <String, dynamic>{'month': ?month},
    );
    return StaffDashboardMe.fromJson(res);
  }
}

/// Global Riverpod provider for [StaffRepository].
final staffRepositoryProvider = Provider<StaffRepository>(
  (ref) => StaffRepository(ref.watch(apiClientProvider)),
);
