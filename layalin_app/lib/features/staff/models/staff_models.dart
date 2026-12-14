import 'package:flutter/foundation.dart';

import '../../customer/models/customer_models.dart';

/// Staff/Manager booking row returned by `/api/staff/bookings` and `/api/manager/bookings`.
@immutable
class StaffBooking {
  final int id;
  final String bookingCode;
  final String partyTitle;
  final String requestedDate;
  final int guestCount;
  final double totalPrice;
  final double paidAmount;
  final double remainingAmount;
  final double depositRequired;
  final String status;
  final String managerNote;
  final String customerName;
  final String customerPhone;
  final String venueName;
  final String timeSlot;
  final int? assignedStaffId;
  final String assignedStaffName;
  final List<GuestPassItem> passes;

  const StaffBooking({
    required this.id,
    required this.bookingCode,
    required this.partyTitle,
    required this.requestedDate,
    required this.guestCount,
    required this.totalPrice,
    this.paidAmount = 0,
    this.remainingAmount = 0,
    this.depositRequired = 0,
    required this.status,
    this.managerNote = '',
    this.customerName = '',
    this.customerPhone = '',
    this.venueName = '',
    this.timeSlot = '',
    this.assignedStaffId,
    this.assignedStaffName = '',
    this.passes = const [],
  });

  factory StaffBooking.fromJson(Map<String, dynamic> json) {
    final rawPasses = json['passes'];
    final passes = rawPasses is List
        ? rawPasses
            .whereType<Map>()
            .map((e) => GuestPassItem.fromJson(Map<String, dynamic>.from(e)))
            .toList(growable: false)
        : const <GuestPassItem>[];
    final total = _toDouble(json['total_price'] ?? json['totalPrice']);
    final paid = _toDouble(json['paid_amount'] ?? json['paidAmount']);
    final remaining = json['remaining_amount'] != null
        ? _toDouble(json['remaining_amount'])
        : (total - paid);

    return StaffBooking(
      id: _toInt(json['id']),
      bookingCode: (json['booking_code'] ?? json['bookingCode'] ?? '').toString(),
      partyTitle: (json['party_title'] ?? json['partyTitle'] ?? '').toString(),
      requestedDate:
          (json['requested_date'] ?? json['requestedDate'] ?? '').toString(),
      guestCount: _toInt(json['guest_count'] ?? json['guestCount']),
      totalPrice: total,
      paidAmount: paid,
      remainingAmount: remaining,
      depositRequired:
          _toDouble(json['deposit_required'] ?? json['depositRequired']),
      status: (json['status'] ?? 'pending_manager').toString(),
      managerNote: (json['manager_note'] ?? json['managerNote'] ?? '').toString(),
      customerName:
          (json['customer_name'] ?? json['customerName'] ?? '').toString(),
      customerPhone:
          (json['customer_phone'] ?? json['customerPhone'] ?? '').toString(),
      venueName: (json['venue_name'] ?? json['venueName'] ?? '').toString(),
      timeSlot: (json['time_slot'] ?? json['timeSlot'] ?? '').toString(),
      assignedStaffId: json['assigned_staff_id'] == null
          ? null
          : _toInt(json['assigned_staff_id']),
      assignedStaffName:
          (json['assigned_staff_name'] ?? json['assignedStaffName'] ?? '')
              .toString(),
      passes: passes,
    );
  }
}

/// QR pass verification verdict from `POST /api/passes/verify`.
@immutable
class QrVerifyResult {
  final String verdict;
  final String statusLabel;
  final String reason;
  final String guestName;
  final String partyTitle;
  final String venueName;
  final String bookingCode;
  final String requestedDate;
  final String qrToken;
  final int scanCount;

  const QrVerifyResult({
    required this.verdict,
    required this.statusLabel,
    this.reason = '',
    this.guestName = '',
    this.partyTitle = '',
    this.venueName = '',
    this.bookingCode = '',
    this.requestedDate = '',
    this.qrToken = '',
    this.scanCount = 0,
  });

  bool get isAccepted => verdict.toLowerCase() == 'accepted';

  factory QrVerifyResult.fromJson(Map<String, dynamic> json) {
    final verdict = (json['verdict'] ?? 'rejected').toString();
    return QrVerifyResult(
      verdict: verdict,
      statusLabel: (json['statusLabel'] ??
              (verdict == 'accepted' ? 'ACCEPTED' : 'REJECTED'))
          .toString(),
      reason: (json['reason'] ?? '').toString(),
      guestName: (json['guestName'] ?? '').toString(),
      partyTitle: (json['partyTitle'] ?? '').toString(),
      venueName: (json['venueName'] ?? '').toString(),
      bookingCode: (json['bookingCode'] ?? '').toString(),
      requestedDate: (json['requestedDate'] ?? '').toString(),
      qrToken: (json['qrToken'] ?? '').toString(),
      scanCount: _toInt(json['scanCount']),
    );
  }
}

/// Email recipient entry from `GET /api/emails/recipients`.
@immutable
class EmailRecipient {
  final String id;
  final String fullName;
  final String email;
  final String role;

  const EmailRecipient({
    required this.id,
    required this.fullName,
    required this.email,
    this.role = '',
  });

  factory EmailRecipient.fromJson(Map<String, dynamic> json) {
    return EmailRecipient(
      id: (json['id'] ?? '').toString(),
      fullName: (json['full_name'] ?? json['fullName'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      role: (json['role'] ?? '').toString(),
    );
  }
}

/// Sent email audit log entry from `GET /api/emails/recipients`.
@immutable
class SentEmailLog {
  final int id;
  final String recipientEmail;
  final String recipientName;
  final String subject;
  final String body;
  final String deliveryStatus;
  final String createdAt;

  const SentEmailLog({
    required this.id,
    required this.recipientEmail,
    required this.recipientName,
    required this.subject,
    required this.body,
    required this.deliveryStatus,
    this.createdAt = '',
  });

  factory SentEmailLog.fromJson(Map<String, dynamic> json) {
    return SentEmailLog(
      id: _toInt(json['id']),
      recipientEmail: (json['recipient_email'] ?? '').toString(),
      recipientName: (json['recipient_name'] ?? '').toString(),
      subject: (json['subject'] ?? '').toString(),
      body: (json['body'] ?? '').toString(),
      deliveryStatus: (json['delivery_status'] ?? '').toString(),
      createdAt: (json['created_at'] ?? '').toString(),
    );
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
