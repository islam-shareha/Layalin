import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/auth/models.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/network/providers.dart';
import '../../customer/models/customer_models.dart';
import '../../staff/models/staff_models.dart';
import '../models/manager_models.dart';

/// Repository backing all Manager Portal API endpoints.
class ManagerRepository {
  final ApiClient _api;

  const ManagerRepository(this._api);

  // ---- Bookings, Decisions, Assign Staff & Payments ----

  Future<List<StaffBooking>> getManagerBookings({String status = 'all'}) async {
    final res = await _api.getJson(
      '/api/manager/bookings',
      query: <String, dynamic>{if (status != 'all') 'status': status},
    );
    final raw = res['bookings'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => StaffBooking.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<void> decideBooking({
    required int bookingId,
    required String decision,
    String note = '',
    bool allowConflict = false,
  }) async {
    await _api.postJson(
      '/api/manager/bookings/$bookingId/decision',
      data: <String, dynamic>{
        'decision': decision,
        'note': note.trim(),
        if (allowConflict) 'allowConflict': true,
      },
    );
  }

  Future<void> assignStaffToBooking({
    required int bookingId,
    required int staffUserId,
  }) async {
    await _api.postJson(
      '/api/manager/bookings/$bookingId/assign-staff',
      data: <String, dynamic>{'staffUserId': staffUserId},
    );
  }

  Future<void> updateBookingStatus({
    required int bookingId,
    required String status,
  }) async {
    await _api.patchJson(
      '/api/manager/bookings/$bookingId/status',
      data: <String, dynamic>{'status': status},
    );
  }

  Future<List<BookingPaymentEntry>> getBookingPayments(int bookingId) async {
    final res = await _api.getJson('/api/bookings/$bookingId/payments');
    final raw = res['payments'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => BookingPaymentEntry.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<void> recordBookingPayment({
    required int bookingId,
    required double amount,
    required String kind,
    String method = 'cash',
    String note = '',
  }) async {
    await _api.postJson(
      '/api/bookings/$bookingId/payments',
      data: <String, dynamic>{
        'amount': amount,
        'kind': kind,
        'method': method,
        if (note.trim().isNotEmpty) 'note': note.trim(),
      },
    );
  }

  Future<void> createManualBooking(Map<String, dynamic> payload) async {
    await _api.postJson('/api/manager/bookings', data: payload);
  }

  // ---- Prices, Chair Styles, Venues & Royal Gate Admin ----

  Future<ChairPriceSettings> getPriceSettings() async {
    final res = await _api.getJson('/api/price-settings');
    return ChairPriceSettings.fromJson(res);
  }

  Future<void> updatePriceSettings(ChairPriceSettings settings) async {
    await _api.putJson(
      '/api/price-settings',
      data: <String, dynamic>{
        'chairBase': settings.chairBase,
        'vipChairPrice': settings.vipChairPrice,
      },
    );
  }

  Future<void> renameChairStyle({
    required String slot,
    required String label,
  }) async {
    await _api.postJson(
      '/api/chair-styles/rename',
      data: <String, dynamic>{'slot': slot, 'label': label.trim()},
    );
  }

  Future<List<ManagerVenue>> getVenues() async {
    final res = await _api.getJson('/api/manager/venues');
    final raw = res['venues'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => ManagerVenue.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<void> createVenue({
    required String name,
    int capacity = 100,
    double basePrice = 0,
  }) async {
    await _api.postJson(
      '/api/manager/venues',
      data: <String, dynamic>{
        'name': name.trim(),
        'capacity': capacity,
        'basePrice': basePrice,
      },
    );
  }

  Future<void> deleteVenue(int id) async {
    await _api.deleteJson('/api/manager/venues/$id');
  }

  Future<RgCatalog> getRgCatalog() async {
    final res = await _api.getJson('/api/rg/catalog');
    return RgCatalog.fromJson(res);
  }

  Future<void> createRgItem({
    required String nameAr,
    required String nameEn,
    required double price,
    String category = 'equipment',
  }) async {
    await _api.postJson(
      '/api/rg/items',
      data: <String, dynamic>{
        'nameAr': nameAr.trim(),
        'nameEn': nameEn.trim(),
        'price': price,
        'category': category,
      },
    );
  }

  Future<void> deleteRgItem(int id) async {
    await _api.deleteJson('/api/rg/items/$id');
  }

  // ---- Staff & Customers & Targets & Cancellation Policy ----

  Future<List<StaffAccountSummary>> getStaffList() async {
    final res = await _api.getJson('/api/manager/staff');
    final raw = res['staff'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => StaffAccountSummary.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<void> createStaffAccount({
    required String username,
    required String password,
    required String fullName,
    String phone = '',
  }) async {
    await _api.postJson(
      '/api/manager/staff',
      data: <String, dynamic>{
        'username': username.trim(),
        'password': password,
        'fullName': fullName.trim(),
        'phone': phone.trim(),
      },
    );
  }

  Future<void> resetStaffPassword({
    required int staffId,
    required String newPassword,
  }) async {
    await _api.postJson(
      '/api/manager/staff/$staffId/password',
      data: <String, dynamic>{'password': newPassword},
    );
  }

  Future<void> setStaffTarget({
    required int userId,
    required String month,
    required double targetAmount,
  }) async {
    await _api.putJson(
      '/api/staff-targets/$userId',
      data: <String, dynamic>{'month': month, 'targetAmount': targetAmount},
    );
  }

  Future<List<ManagedCustomerAccount>> getCustomers({String query = ''}) async {
    final res = await _api.getJson(
      '/api/manager/customers',
      query: <String, dynamic>{
        if (query.trim().isNotEmpty) 'q': query.trim(),
      },
    );
    final raw = res['customers'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map(
          (e) => ManagedCustomerAccount.fromJson(Map<String, dynamic>.from(e)),
        )
        .toList(growable: false);
  }

  Future<void> createCustomerAccount({
    required String fullName,
    required String phone,
    required String email,
    required String password,
  }) async {
    await _api.postJson(
      '/api/manager/customers',
      data: <String, dynamic>{
        'fullName': fullName.trim(),
        'phone': phone.trim(),
        'email': email.trim(),
        'password': password,
      },
    );
  }

  Future<void> toggleCustomerStatus({
    required int customerId,
    required bool active,
  }) async {
    await _api.patchJson(
      '/api/manager/customers/$customerId/status',
      data: <String, dynamic>{'active': active},
    );
  }

  Future<CustomerDeleteOutcome> deleteCustomerAccount(
    int id, {
    bool force = false,
  }) async {
    try {
      await _api.deleteJson(
        '/api/manager/customers/$id${force ? '?force=true' : ''}',
      );
      return const CustomerDeleteOutcome(deleted: true);
    } on ApiException catch (err) {
      if (err.statusCode == 409) {
        return CustomerDeleteOutcome(
          deleted: false,
          needsForceConfirmation: true,
          errorMessage: err.message,
        );
      }
      rethrow;
    }
  }

  Future<CancellationPolicyConfig> getCancellationPolicy() async {
    final res = await _api.getJson('/api/cancellation-policy');
    return CancellationPolicyConfig.fromJson(res);
  }

  Future<void> updateCancellationPolicy(CancellationPolicyConfig policy) async {
    await _api.putJson(
      '/api/manager/cancellation-policy',
      data: <String, dynamic>{
        'deadlineHours': policy.deadlineHours,
        'refundPercent': policy.refundPercent,
        'lateRefundPercent': policy.lateRefundPercent,
      },
    );
  }

  // ---- Gallery, Promos & Reviews ----

  Future<List<GalleryPhoto>> getGallery() async {
    final res = await _api.getJson('/api/gallery');
    final raw = res['items'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => GalleryPhoto.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<void> addGalleryItem({
    required String captionAr,
    required String imageUrl,
  }) async {
    await _api.postJson(
      '/api/gallery',
      data: <String, dynamic>{
        'captionAr': captionAr.trim(),
        'imageUrl': imageUrl,
      },
    );
  }

  Future<void> deleteGalleryItem(int id) async {
    await _api.deleteJson('/api/gallery/$id');
  }

  Future<List<PromoCodeAdminItem>> getPromos() async {
    final res = await _api.getJson('/api/manager/promos');
    final raw = res['promos'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => PromoCodeAdminItem.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<void> createPromo({
    required String code,
    required String discountType,
    required double discountValue,
  }) async {
    await _api.postJson(
      '/api/manager/promos',
      data: <String, dynamic>{
        'code': code.trim().toUpperCase(),
        'discountType': discountType,
        'discountValue': discountValue,
      },
    );
  }

  Future<void> togglePromo(int id, bool active) async {
    await _api.patchJson(
      '/api/manager/promos/$id',
      data: <String, dynamic>{'isActive': active},
    );
  }

  Future<void> deletePromo(int id) async {
    await _api.deleteJson('/api/manager/promos/$id');
  }

  Future<List<ReviewModerationItem>> getReviews() async {
    final res = await _api.getJson('/api/manager/reviews');
    final raw = res['reviews'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map(
          (e) => ReviewModerationItem.fromJson(Map<String, dynamic>.from(e)),
        )
        .toList(growable: false);
  }

  Future<void> moderateReview(int id, bool approved) async {
    await _api.patchJson(
      '/api/manager/reviews/$id',
      data: <String, dynamic>{'isApproved': approved},
    );
  }

  Future<void> deleteReview(int id) async {
    await _api.deleteJson('/api/manager/reviews/$id');
  }

  // ---- Tickets Admin & Sales Dashboard ----

  Future<List<ManagerWaitlistEntry>> getTicketWaitlist() async {
    final res = await _api.getJson('/api/manager/tickets/waitlist');
    final raw = res['waitlist'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map(
          (e) => ManagerWaitlistEntry.fromJson(Map<String, dynamic>.from(e)),
        )
        .toList(growable: false);
  }

  Future<Map<String, dynamic>> lookupTicketStatus(String code) async {
    return _api.getJson('/api/tickets/status/${code.trim()}');
  }

  Future<ManagerSalesDashboard> getSalesDashboard({String? month}) async {
    final res = await _api.getJson(
      '/api/dashboard/sales',
      query: <String, dynamic>{'month': ?month},
    );
    return ManagerSalesDashboard.fromJson(res);
  }

  // ---- Manager Account, Audit Logs & Portal Visibility ----

  Future<ManagerAccountInfo> getManagerAccount() async {
    final res = await _api.getJson('/api/manager/account');
    return ManagerAccountInfo.fromJson(res);
  }

  Future<ManagerAccountInfo> updateManagerAccount({
    required String currentPassword,
    String? username,
    String? email,
    String? phone,
    String? newPassword,
  }) async {
    final res = await _api.patchJson(
      '/api/manager/account',
      data: <String, dynamic>{
        'currentPassword': currentPassword,
        'username': ?username,
        'email': ?email,
        'phone': ?phone,
        if (newPassword != null && newPassword.isNotEmpty)
          'newPassword': newPassword,
      },
    );
    return ManagerAccountInfo.fromJson(res);
  }

  Future<List<AuditLogItem>> getAuditLogs({String? action}) async {
    final res = await _api.getJson(
      '/api/manager/audit-logs',
      query: <String, dynamic>{
        if (action != null && action.trim().isNotEmpty) 'action': action.trim(),
      },
    );
    final raw = res['logs'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => AuditLogItem.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
  }

  Future<PortalVisibility> getPortalVisibility() async {
    final res = await _api.getJson('/api/manager/portal-visibility');
    final raw = res['visibility'];
    if (raw is Map) {
      return PortalVisibility.fromJson(Map<String, dynamic>.from(raw));
    }
    return PortalVisibility.defaults();
  }

  Future<PortalVisibility> updatePortalVisibility(
    PortalVisibility visibility,
  ) async {
    final res = await _api.putJson(
      '/api/manager/portal-visibility',
      data: <String, dynamic>{
        'staff': visibility.staff,
        'client': visibility.client,
      },
    );
    final raw = res['visibility'];
    if (raw is Map) {
      return PortalVisibility.fromJson(Map<String, dynamic>.from(raw));
    }
    return visibility;
  }
}

/// Global Riverpod provider for [ManagerRepository].
final managerRepositoryProvider = Provider<ManagerRepository>(
  (ref) => ManagerRepository(ref.watch(apiClientProvider)),
);
