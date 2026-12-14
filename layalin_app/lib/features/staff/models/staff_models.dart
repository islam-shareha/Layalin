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
      bookingCode: (json['booking_code'] ?? json['bookingCode'] ?? '')
          .toString(),
      partyTitle: (json['party_title'] ?? json['partyTitle'] ?? '').toString(),
      requestedDate: (json['requested_date'] ?? json['requestedDate'] ?? '')
          .toString(),
      guestCount: _toInt(json['guest_count'] ?? json['guestCount']),
      totalPrice: total,
      paidAmount: paid,
      remainingAmount: remaining,
      depositRequired: _toDouble(
        json['deposit_required'] ?? json['depositRequired'],
      ),
      status: (json['status'] ?? 'pending_manager').toString(),
      managerNote: (json['manager_note'] ?? json['managerNote'] ?? '')
          .toString(),
      customerName: (json['customer_name'] ?? json['customerName'] ?? '')
          .toString(),
      customerPhone: (json['customer_phone'] ?? json['customerPhone'] ?? '')
          .toString(),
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
      statusLabel:
          (json['statusLabel'] ??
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

/// Allowed CRM task status strings matching `CRM_STATUSES` in `routes/api.js`.
const Set<String> kValidCrmStatuses = {
  'pending',
  'in_progress',
  'completed',
  'cancelled',
};

/// CRM task row from `GET /api/crm/tasks`.
@immutable
class CrmTask {
  final int id;
  final String customerCode;
  final String customerName;
  final String contactNumber;
  final String area;
  final String status;
  final String lastComment;
  final String nextMove;
  final String scheduledDate;
  final int meetingsCount;
  final int? assignedStaffId;
  final String assignedStaffName;

  const CrmTask({
    required this.id,
    this.customerCode = '',
    required this.customerName,
    this.contactNumber = '',
    this.area = '',
    required this.status,
    this.lastComment = '',
    this.nextMove = '',
    this.scheduledDate = '',
    this.meetingsCount = 0,
    this.assignedStaffId,
    this.assignedStaffName = '',
  });

  factory CrmTask.fromJson(Map<String, dynamic> json) {
    return CrmTask(
      id: _toInt(json['id']),
      customerCode: (json['customer_code'] ?? '').toString(),
      customerName: (json['customer_name'] ?? '').toString(),
      contactNumber: (json['contact_number'] ?? '').toString(),
      area: (json['area'] ?? '').toString(),
      status: (json['status'] ?? 'pending').toString(),
      lastComment: (json['last_comment'] ?? '').toString(),
      nextMove: (json['next_move'] ?? '').toString(),
      scheduledDate: (json['scheduled_date'] ?? '').toString(),
      meetingsCount: _toInt(json['meetings_count']),
      assignedStaffId: json['assigned_staff_id'] == null
          ? null
          : _toInt(json['assigned_staff_id']),
      assignedStaffName: (json['assigned_staff_name'] ?? '').toString(),
    );
  }
}

/// CRM customer directory item from `GET /api/crm/customers`.
@immutable
class CrmCustomer {
  final int id;
  final String fullName;
  final String phone;
  final String email;
  final String area;
  final int? userId;

  const CrmCustomer({
    required this.id,
    required this.fullName,
    this.phone = '',
    this.email = '',
    this.area = '',
    this.userId,
  });

  factory CrmCustomer.fromJson(Map<String, dynamic> json) {
    return CrmCustomer(
      id: _toInt(json['id']),
      fullName: (json['full_name'] ?? json['name'] ?? '').toString(),
      phone: (json['phone'] ?? json['phone_raw'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      area: (json['area'] ?? '').toString(),
      userId: json['user_id'] != null
          ? _toInt(json['user_id'])
          : (json['userId'] != null ? _toInt(json['userId']) : null),
    );
  }
}

/// CRM reminder item from `GET /api/crm/reminders`.
@immutable
class CrmReminder {
  final int id;
  final String title;
  final String body;
  final String status;
  final String dueAt;
  final String customerName;

  const CrmReminder({
    required this.id,
    required this.title,
    this.body = '',
    required this.status,
    this.dueAt = '',
    this.customerName = '',
  });

  factory CrmReminder.fromJson(Map<String, dynamic> json) {
    return CrmReminder(
      id: _toInt(json['id']),
      title: (json['title'] ?? '').toString(),
      body: (json['body'] ?? '').toString(),
      status: (json['status'] ?? 'pending').toString(),
      dueAt: (json['due_at'] ?? '').toString(),
      customerName: (json['customer_name'] ?? '').toString(),
    );
  }
}

/// Royal Gate venue from `GET /api/rg/catalog`.
@immutable
class RgVenue {
  final int id;
  final String slug;
  final String nameAr;
  final String nameEn;
  final double priceHalfDay;
  final double priceFullDay;

  const RgVenue({
    required this.id,
    this.slug = '',
    required this.nameAr,
    this.nameEn = '',
    this.priceHalfDay = 0,
    this.priceFullDay = 0,
  });

  factory RgVenue.fromJson(Map<String, dynamic> json) {
    return RgVenue(
      id: _toInt(json['id']),
      slug: (json['slug'] ?? '').toString(),
      nameAr: (json['nameAr'] ?? '').toString(),
      nameEn: (json['nameEn'] ?? '').toString(),
      priceHalfDay: _toDouble(json['priceHalfDay']),
      priceFullDay: _toDouble(json['priceFullDay']),
    );
  }
}

/// Royal Gate item from `GET /api/rg/catalog`.
@immutable
class RgItem {
  final int id;
  final String category;
  final String nameAr;
  final String nameEn;
  final double price;
  final bool perPax;

  const RgItem({
    required this.id,
    required this.category,
    required this.nameAr,
    this.nameEn = '',
    required this.price,
    this.perPax = false,
  });

  factory RgItem.fromJson(Map<String, dynamic> json) {
    return RgItem(
      id: _toInt(json['id']),
      category: (json['category'] ?? 'equipment').toString(),
      nameAr: (json['nameAr'] ?? '').toString(),
      nameEn: (json['nameEn'] ?? '').toString(),
      price: _toDouble(json['price']),
      perPax: json['perPax'] == true,
    );
  }
}

/// Royal Gate package from `GET /api/rg/catalog`.
@immutable
class RgPackage {
  final int id;
  final String nameAr;
  final String nameEn;
  final double price;
  final String pricingMode;

  const RgPackage({
    required this.id,
    required this.nameAr,
    this.nameEn = '',
    required this.price,
    this.pricingMode = 'per_person',
  });

  factory RgPackage.fromJson(Map<String, dynamic> json) {
    return RgPackage(
      id: _toInt(json['id']),
      nameAr: (json['nameAr'] ?? '').toString(),
      nameEn: (json['nameEn'] ?? '').toString(),
      price: _toDouble(json['price']),
      pricingMode: (json['pricingMode'] ?? 'per_person').toString(),
    );
  }
}

/// Full Royal Gate catalog from `GET /api/rg/catalog`.
@immutable
class RgCatalog {
  final List<RgVenue> venues;
  final List<RgItem> items;
  final List<RgPackage> packages;

  const RgCatalog({
    this.venues = const [],
    this.items = const [],
    this.packages = const [],
  });

  factory RgCatalog.fromJson(Map<String, dynamic> json) {
    final rawVenues = json['venues'];
    final rawItems = json['items'];
    final rawPkgs = json['packages'];
    return RgCatalog(
      venues: rawVenues is List
          ? rawVenues
                .whereType<Map>()
                .map((e) => RgVenue.fromJson(Map<String, dynamic>.from(e)))
                .toList(growable: false)
          : const [],
      items: rawItems is List
          ? rawItems
                .whereType<Map>()
                .map((e) => RgItem.fromJson(Map<String, dynamic>.from(e)))
                .toList(growable: false)
          : const [],
      packages: rawPkgs is List
          ? rawPkgs
                .whereType<Map>()
                .map((e) => RgPackage.fromJson(Map<String, dynamic>.from(e)))
                .toList(growable: false)
          : const [],
    );
  }
}

/// Calculated quote line & total from `POST /api/rg/quote`.
@immutable
class RgQuoteLine {
  final String labelAr;
  final String labelEn;
  final double total;

  const RgQuoteLine({
    required this.labelAr,
    this.labelEn = '',
    required this.total,
  });

  factory RgQuoteLine.fromJson(Map<String, dynamic> json) {
    return RgQuoteLine(
      labelAr: (json['labelAr'] ?? '').toString(),
      labelEn: (json['labelEn'] ?? '').toString(),
      total: _toDouble(json['total']),
    );
  }
}

@immutable
class RgQuoteResult {
  final double total;
  final List<RgQuoteLine> lines;

  const RgQuoteResult({required this.total, required this.lines});

  factory RgQuoteResult.fromJson(Map<String, dynamic> json) {
    final root = json['quote'] is Map
        ? Map<String, dynamic>.from(json['quote'] as Map)
        : json;
    final rawLines = root['lines'];
    return RgQuoteResult(
      total: _toDouble(root['total']),
      lines: rawLines is List
          ? rawLines
                .whereType<Map>()
                .map((e) => RgQuoteLine.fromJson(Map<String, dynamic>.from(e)))
                .toList(growable: false)
          : const [],
    );
  }
}

/// Confirmed Royal Gate quote order from `GET /api/rg/quote-orders`.
@immutable
class RgQuoteOrder {
  final int id;
  final String createdByName;
  final double total;
  final String createdAt;

  const RgQuoteOrder({
    required this.id,
    this.createdByName = '',
    required this.total,
    this.createdAt = '',
  });

  factory RgQuoteOrder.fromJson(Map<String, dynamic> json) {
    final snapshot = json['quote_snapshot'] is Map
        ? Map<String, dynamic>.from(json['quote_snapshot'] as Map)
        : const <String, dynamic>{};
    return RgQuoteOrder(
      id: _toInt(json['id']),
      createdByName: (json['created_by_name'] ?? '').toString(),
      total: _toDouble(snapshot['total']),
      createdAt: (json['created_at'] ?? '').toString(),
    );
  }
}

/// Site booking summary row from `GET /api/rg/site-bookings`.
@immutable
class RgSiteBooking {
  final int id;
  final String reference;
  final String title;
  final String typeLabel;
  final String customerName;
  final double total;
  final String status;

  const RgSiteBooking({
    required this.id,
    required this.reference,
    required this.title,
    this.typeLabel = '',
    this.customerName = '',
    required this.total,
    required this.status,
  });

  factory RgSiteBooking.fromJson(Map<String, dynamic> json) {
    return RgSiteBooking(
      id: _toInt(json['id']),
      reference: (json['reference'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      typeLabel: (json['typeLabel'] ?? '').toString(),
      customerName: (json['customerName'] ?? '').toString(),
      total: _toDouble(json['total']),
      status: (json['status'] ?? '').toString(),
    );
  }
}

/// Desk ticket collection payload for `POST /api/tickets/collect` (never allows `paymob`).
@immutable
class DeskTicketCollectPayload {
  final int customerId;
  final int? eventId;
  final int? offerId;
  final int tickets;
  final String method;
  final String? transferImage;
  final String promoCode;

  const DeskTicketCollectPayload({
    required this.customerId,
    this.eventId,
    this.offerId,
    required this.tickets,
    required this.method,
    this.transferImage,
    this.promoCode = '',
  });

  Map<String, dynamic> toJson() {
    final cleanMethod = method.trim().toLowerCase();
    final cleanImg = transferImage?.trim() ?? '';
    final cleanPromo = promoCode.trim();
    return <String, dynamic>{
      'customerId': customerId,
      if (eventId != null) 'eventId': eventId,
      if (offerId != null) 'offerId': offerId,
      'tickets': tickets,
      'method': cleanMethod,
      if (cleanImg.isNotEmpty) 'transferImage': cleanImg,
      if (cleanPromo.isNotEmpty) 'promoCode': cleanPromo,
    };
  }
}

/// Pending desk ticket confirmation from `GET /api/tickets/pending`.
@immutable
class PendingDeskTicket {
  final int id;
  final String bookingCode;
  final String partyTitle;
  final int ticketCount;
  final double totalPrice;
  final String paymentMethod;
  final String clientName;

  const PendingDeskTicket({
    required this.id,
    required this.bookingCode,
    required this.partyTitle,
    required this.ticketCount,
    required this.totalPrice,
    required this.paymentMethod,
    this.clientName = '',
  });

  factory PendingDeskTicket.fromJson(Map<String, dynamic> json) {
    return PendingDeskTicket(
      id: _toInt(json['id']),
      bookingCode: (json['booking_code'] ?? '').toString(),
      partyTitle: (json['party_title'] ?? '').toString(),
      ticketCount: _toInt(json['ticket_count'], 1),
      totalPrice: _toDouble(json['total_price']),
      paymentMethod: (json['payment_method'] ?? '').toString(),
      clientName: (json['client_name'] ?? '').toString(),
    );
  }
}

/// Staff personal performance metrics from `GET /api/dashboard/me`.
@immutable
class StaffDashboardMe {
  final String month;
  final String name;
  final double sales;
  final double collected;
  final double outstanding;
  final int bookings;
  final double target;
  final double? percent;
  final int? rank;
  final int staffCount;

  const StaffDashboardMe({
    required this.month,
    this.name = '',
    this.sales = 0,
    this.collected = 0,
    this.outstanding = 0,
    this.bookings = 0,
    this.target = 0,
    this.percent,
    this.rank,
    this.staffCount = 0,
  });

  factory StaffDashboardMe.fromJson(Map<String, dynamic> json) {
    final me = json['me'] is Map
        ? Map<String, dynamic>.from(json['me'] as Map)
        : const <String, dynamic>{};
    return StaffDashboardMe(
      month: (json['month'] ?? '').toString(),
      name: (me['name'] ?? '').toString(),
      sales: _toDouble(me['sales']),
      collected: _toDouble(me['collected']),
      outstanding: _toDouble(me['outstanding']),
      bookings: _toInt(me['bookings']),
      target: _toDouble(me['target']),
      percent: me['percent'] == null ? null : _toDouble(me['percent']),
      rank: me['rank'] == null ? null : _toInt(me['rank']),
      staffCount: _toInt(me['staffCount']),
    );
  }
}
