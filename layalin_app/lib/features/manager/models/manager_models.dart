import 'package:flutter/foundation.dart';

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

@immutable
class StaffAccountSummary {
  final int id;
  final String username;
  final String fullName;
  final String phone;

  const StaffAccountSummary({
    required this.id,
    required this.username,
    required this.fullName,
    this.phone = '',
  });

  factory StaffAccountSummary.fromJson(Map<String, dynamic> json) {
    return StaffAccountSummary(
      id: _toInt(json['id']),
      username: (json['username'] ?? '').toString(),
      fullName: (json['full_name'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
    );
  }
}

@immutable
class BookingPaymentEntry {
  final int id;
  final double amount;
  final String kind;
  final String method;
  final String reference;
  final String createdAt;

  const BookingPaymentEntry({
    required this.id,
    required this.amount,
    required this.kind,
    this.method = '',
    this.reference = '',
    this.createdAt = '',
  });

  factory BookingPaymentEntry.fromJson(Map<String, dynamic> json) {
    return BookingPaymentEntry(
      id: _toInt(json['id']),
      amount: _toDouble(json['amount']),
      kind: (json['kind'] ?? 'deposit').toString(),
      method: (json['method'] ?? '').toString(),
      reference: (json['reference'] ?? '').toString(),
      createdAt: (json['created_at'] ?? '').toString(),
    );
  }
}

@immutable
class ChairPriceSettings {
  final double chairBase;
  final double vipChairPrice;
  final String chairStyleLabel1;
  final String chairStyleLabel2;

  const ChairPriceSettings({
    this.chairBase = 0,
    this.vipChairPrice = 0,
    this.chairStyleLabel1 = 'Style 1',
    this.chairStyleLabel2 = 'Style 2',
  });

  factory ChairPriceSettings.fromJson(Map<String, dynamic> json) {
    final s = json['settings'] is Map
        ? Map<String, dynamic>.from(json['settings'] as Map)
        : json;
    return ChairPriceSettings(
      chairBase: _toDouble(s['chairBase'] ?? s['chair_base']),
      vipChairPrice: _toDouble(s['vipChairPrice'] ?? s['vip_chair_price']),
      chairStyleLabel1:
          (s['chairStyleLabel1'] ?? s['chair_style_label_1'] ?? 'Style 1')
              .toString(),
      chairStyleLabel2:
          (s['chairStyleLabel2'] ?? s['chair_style_label_2'] ?? 'Style 2')
              .toString(),
    );
  }
}

@immutable
class ManagerVenue {
  final int id;
  final String name;
  final int capacity;
  final double basePrice;
  final bool active;

  const ManagerVenue({
    required this.id,
    required this.name,
    this.capacity = 0,
    this.basePrice = 0,
    this.active = true,
  });

  factory ManagerVenue.fromJson(Map<String, dynamic> json) {
    return ManagerVenue(
      id: _toInt(json['id']),
      name: (json['name'] ?? json['title'] ?? '').toString(),
      capacity: _toInt(json['capacity']),
      basePrice: _toDouble(json['base_price'] ?? json['basePrice']),
      active: json['is_active'] != false && json['active'] != false,
    );
  }
}

@immutable
class ManagedCustomerAccount {
  final int id;
  final String fullName;
  final String email;
  final String phone;
  final bool isActive;
  final int bookingsCount;

  const ManagedCustomerAccount({
    required this.id,
    required this.fullName,
    this.email = '',
    this.phone = '',
    this.isActive = true,
    this.bookingsCount = 0,
  });

  factory ManagedCustomerAccount.fromJson(Map<String, dynamic> json) {
    return ManagedCustomerAccount(
      id: _toInt(json['id']),
      fullName: (json['full_name'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      isActive: json['is_active'] != false,
      bookingsCount: _toInt(json['bookings_count']),
    );
  }
}

@immutable
class CustomerDeleteOutcome {
  final bool deleted;
  final bool needsForceConfirmation;
  final int bookingsCount;
  final String errorMessage;

  const CustomerDeleteOutcome({
    this.deleted = false,
    this.needsForceConfirmation = false,
    this.bookingsCount = 0,
    this.errorMessage = '',
  });
}

@immutable
class CancellationPolicyConfig {
  final int deadlineHours;
  final double refundPercent;
  final double lateRefundPercent;

  const CancellationPolicyConfig({
    this.deadlineHours = 48,
    this.refundPercent = 70,
    this.lateRefundPercent = 20,
  });

  factory CancellationPolicyConfig.fromJson(Map<String, dynamic> json) {
    final p = json['policy'] is Map
        ? Map<String, dynamic>.from(json['policy'] as Map)
        : json;
    return CancellationPolicyConfig(
      deadlineHours: _toInt(p['deadlineHours'], 48),
      refundPercent: _toDouble(p['refundPercent'], 70),
      lateRefundPercent: _toDouble(p['lateRefundPercent'], 20),
    );
  }
}

@immutable
class PromoCodeAdminItem {
  final int id;
  final String code;
  final String discountType;
  final double discountValue;
  final bool active;
  final int usedCount;

  const PromoCodeAdminItem({
    required this.id,
    required this.code,
    this.discountType = 'percent',
    this.discountValue = 0,
    this.active = true,
    this.usedCount = 0,
  });

  factory PromoCodeAdminItem.fromJson(Map<String, dynamic> json) {
    return PromoCodeAdminItem(
      id: _toInt(json['id']),
      code: (json['code'] ?? '').toString(),
      discountType: (json['discount_type'] ?? 'percent').toString(),
      discountValue: _toDouble(json['discount_value']),
      active: json['is_active'] != false,
      usedCount: _toInt(json['used_count']),
    );
  }
}

@immutable
class ReviewModerationItem {
  final int id;
  final String authorName;
  final int rating;
  final String comment;
  final String partyType;
  final bool approved;

  const ReviewModerationItem({
    required this.id,
    required this.authorName,
    required this.rating,
    required this.comment,
    this.partyType = '',
    this.approved = false,
  });

  factory ReviewModerationItem.fromJson(Map<String, dynamic> json) {
    return ReviewModerationItem(
      id: _toInt(json['id']),
      authorName: (json['author_name'] ?? '').toString(),
      rating: _toInt(json['rating'], 5),
      comment: (json['comment'] ?? '').toString(),
      partyType: (json['party_type'] ?? '').toString(),
      approved: json['is_approved'] == true,
    );
  }
}

@immutable
class ManagerWaitlistEntry {
  final int id;
  final String partyTitle;
  final String userName;
  final String phone;
  final int requestedTickets;
  final String status;

  const ManagerWaitlistEntry({
    required this.id,
    required this.partyTitle,
    this.userName = '',
    this.phone = '',
    this.requestedTickets = 1,
    this.status = 'waiting',
  });

  factory ManagerWaitlistEntry.fromJson(Map<String, dynamic> json) {
    return ManagerWaitlistEntry(
      id: _toInt(json['id']),
      partyTitle: (json['party_title'] ?? '').toString(),
      userName: (json['full_name'] ?? json['user_name'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      requestedTickets: _toInt(json['tickets'], 1),
      status: (json['status'] ?? 'waiting').toString(),
    );
  }
}

@immutable
class StaffSalesBreakdownRow {
  final int userId;
  final String name;
  final double sales;
  final double collected;
  final int bookings;
  final double target;
  final double percent;

  const StaffSalesBreakdownRow({
    required this.userId,
    required this.name,
    this.sales = 0,
    this.collected = 0,
    this.bookings = 0,
    this.target = 0,
    this.percent = 0,
  });

  factory StaffSalesBreakdownRow.fromJson(Map<String, dynamic> json) {
    return StaffSalesBreakdownRow(
      userId: _toInt(json['userId']),
      name: (json['name'] ?? '').toString(),
      sales: _toDouble(json['sales']),
      collected: _toDouble(json['collected']),
      bookings: _toInt(json['bookings']),
      target: _toDouble(json['target']),
      percent: _toDouble(json['percent']),
    );
  }
}

@immutable
class ManagerSalesDashboard {
  final String month;
  final double totalSales;
  final double totalCollected;
  final double totalOutstanding;
  final double netSales;
  final int bookingsCount;
  final List<StaffSalesBreakdownRow> staffRows;

  const ManagerSalesDashboard({
    this.month = '',
    this.totalSales = 0,
    this.totalCollected = 0,
    this.totalOutstanding = 0,
    this.netSales = 0,
    this.bookingsCount = 0,
    this.staffRows = const [],
  });

  factory ManagerSalesDashboard.fromJson(Map<String, dynamic> json) {
    final s = json['summary'] is Map
        ? Map<String, dynamic>.from(json['summary'] as Map)
        : const <String, dynamic>{};
    final rawStaff = json['staff'];
    return ManagerSalesDashboard(
      month: (json['month'] ?? '').toString(),
      totalSales: _toDouble(s['totalSales']),
      totalCollected: _toDouble(s['totalCollected']),
      totalOutstanding: _toDouble(s['totalOutstanding']),
      netSales: _toDouble(s['netSales']),
      bookingsCount: _toInt(s['bookingsCount']),
      staffRows: rawStaff is List
          ? rawStaff
                .whereType<Map>()
                .map(
                  (e) => StaffSalesBreakdownRow.fromJson(
                    Map<String, dynamic>.from(e),
                  ),
                )
                .toList(growable: false)
          : const [],
    );
  }
}

@immutable
class ManagerAccountInfo {
  final int id;
  final String username;
  final String email;
  final String phone;
  final String fullName;

  const ManagerAccountInfo({
    required this.id,
    required this.username,
    this.email = '',
    this.phone = '',
    this.fullName = '',
  });

  factory ManagerAccountInfo.fromJson(Map<String, dynamic> json) {
    final a = json['account'] is Map
        ? Map<String, dynamic>.from(json['account'] as Map)
        : json;
    return ManagerAccountInfo(
      id: _toInt(a['id']),
      username: (a['username'] ?? '').toString(),
      email: (a['email'] ?? '').toString(),
      phone: (a['phone'] ?? '').toString(),
      fullName: (a['full_name'] ?? '').toString(),
    );
  }
}

@immutable
class AuditLogItem {
  final int id;
  final String action;
  final String actorName;
  final String targetType;
  final String createdAt;

  const AuditLogItem({
    required this.id,
    required this.action,
    this.actorName = '',
    this.targetType = '',
    this.createdAt = '',
  });

  factory AuditLogItem.fromJson(Map<String, dynamic> json) {
    return AuditLogItem(
      id: _toInt(json['id']),
      action: (json['action'] ?? '').toString(),
      actorName: (json['actor_name'] ?? json['actorName'] ?? '').toString(),
      targetType: (json['target_type'] ?? '').toString(),
      createdAt: (json['created_at'] ?? '').toString(),
    );
  }
}
