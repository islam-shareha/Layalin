import 'package:flutter/foundation.dart';

/// Authenticated user role matching `users.role` in the Layalin backend.
enum UserRole {
  customer,
  staff,
  manager;

  /// Parses a backend role string safely, defaulting unknown values to [UserRole.customer].
  static UserRole fromString(String? raw) {
    return switch (raw?.trim().toLowerCase()) {
      'staff' => UserRole.staff,
      'manager' => UserRole.manager,
      _ => UserRole.customer,
    };
  }

  /// Canonical role string sent/received by `/api/*`.
  String get apiValue => name;

  /// Default landing route for this role.
  String get homeRoute => switch (this) {
        UserRole.customer => '/customer',
        UserRole.staff => '/staff',
        UserRole.manager => '/manager',
      };
}

/// Authenticated user profile returned by `/api/auth/me`, `/api/auth/login`, and `/api/auth/register`.
@immutable
class AppUser {
  /// Numeric user ID (parsed safely from JSON `int` or PostgreSQL `bigint` string).
  final int id;
  final String username;
  final String email;
  final String fullName;
  final String phone;
  final UserRole role;
  final String gender;
  final String avatarUrl;

  const AppUser({
    required this.id,
    required this.username,
    required this.email,
    required this.fullName,
    required this.phone,
    required this.role,
    this.gender = '',
    this.avatarUrl = '',
  });

  /// Parses a user object from backend JSON (`full_name` or `fullName`, `avatar_url` or `avatarUrl`).
  factory AppUser.fromJson(Map<String, dynamic> json) {
    final rawId = json['id'];
    final parsedId = rawId is int
        ? rawId
        : int.tryParse((rawId ?? '0').toString()) ?? 0;
    return AppUser(
      id: parsedId,
      username: (json['username'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      fullName: (json['full_name'] ?? json['fullName'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      role: UserRole.fromString(json['role']?.toString()),
      gender: (json['gender'] ?? '').toString(),
      avatarUrl: (json['avatar_url'] ?? json['avatarUrl'] ?? '').toString(),
    );
  }

  /// Serializes this user back to backend-compatible JSON.
  Map<String, dynamic> toJson() => <String, dynamic>{
        'id': id,
        'username': username,
        'email': email,
        'full_name': fullName,
        'phone': phone,
        'role': role.apiValue,
        'gender': gender,
        'avatar_url': avatarUrl,
      };

  /// Returns a copy of this user with updated fields.
  AppUser copyWith({
    int? id,
    String? username,
    String? email,
    String? fullName,
    String? phone,
    UserRole? role,
    String? gender,
    String? avatarUrl,
  }) {
    return AppUser(
      id: id ?? this.id,
      username: username ?? this.username,
      email: email ?? this.email,
      fullName: fullName ?? this.fullName,
      phone: phone ?? this.phone,
      role: role ?? this.role,
      gender: gender ?? this.gender,
      avatarUrl: avatarUrl ?? this.avatarUrl,
    );
  }

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is AppUser &&
          runtimeType == other.runtimeType &&
          id == other.id &&
          username == other.username &&
          email == other.email &&
          fullName == other.fullName &&
          phone == other.phone &&
          role == other.role &&
          gender == other.gender &&
          avatarUrl == other.avatarUrl;

  @override
  int get hashCode => Object.hash(
        id,
        username,
        email,
        fullName,
        phone,
        role,
        gender,
        avatarUrl,
      );
}

/// Portal section visibility flags from `GET /api/portal-visibility` (`services/portal-visibility.js`).
@immutable
class PortalVisibility {
  /// Ordered list of staff portal panel keys matching the backend `DEFAULT_VISIBILITY.staff`.
  static const List<String> staffKeys = <String>[
    'bookings',
    'qr',
    'offers',
    'crm',
    'quotes',
    'quote_orders',
    'reports',
    'notifications',
    'email',
    'tickets',
  ];

  /// Ordered list of customer portal panel keys matching `DEFAULT_VISIBILITY.client`.
  static const List<String> clientKeys = <String>[
    'gallery',
    'party_offers',
    'booking',
    'custom_booking',
    'promo_code',
    'my_bookings',
    'reviews',
  ];

  static const Map<String, bool> defaultStaff = <String, bool>{
    'bookings': true,
    'qr': true,
    'offers': true,
    'crm': true,
    'quotes': true,
    'quote_orders': true,
    'reports': true,
    'notifications': true,
    'email': true,
    'tickets': true,
  };

  static const Map<String, bool> defaultClient = <String, bool>{
    'gallery': true,
    'party_offers': true,
    'booking': true,
    'custom_booking': true,
    'promo_code': true,
    'my_bookings': true,
    'reviews': true,
  };

  final Map<String, bool> staff;
  final Map<String, bool> client;

  const PortalVisibility({
    this.staff = defaultStaff,
    this.client = defaultClient,
  });

  /// Returns default visibility where every staff and client panel is enabled.
  factory PortalVisibility.defaults() => const PortalVisibility(
        staff: defaultStaff,
        client: defaultClient,
      );

  /// Parses `{ visibility: { staff: {...}, client: {...} } }` or `{ staff: {...}, client: {...} }`.
  factory PortalVisibility.fromJson(Map<String, dynamic> json) {
    final root = json['visibility'] is Map
        ? Map<String, dynamic>.from(json['visibility'] as Map)
        : json;

    return PortalVisibility(
      staff: _mergeSection(root['staff'], defaultStaff),
      client: _mergeSection(root['client'], defaultClient),
    );
  }

  static Map<String, bool> _mergeSection(
    dynamic rawSection,
    Map<String, bool> defaults,
  ) {
    final merged = Map<String, bool>.from(defaults);
    if (rawSection is Map) {
      for (final entry in rawSection.entries) {
        if (entry.value is bool) {
          merged[entry.key.toString()] = entry.value as bool;
        }
      }
    }
    return Map<String, bool>.unmodifiable(merged);
  }

  /// Returns whether the staff panel [key] is enabled.
  bool staffEnabled(String key) => staff[key] ?? false;

  /// Returns whether the client panel [key] is enabled.
  bool clientEnabled(String key) => client[key] ?? false;

  /// Returns the first enabled staff panel key in canonical order, or `null` if all are disabled.
  String? firstEnabledStaffPanel() => _firstEnabled(staffKeys, staff);

  /// Returns the first enabled client panel key in canonical order, or `null` if all are disabled.
  String? firstEnabledClientPanel() => _firstEnabled(clientKeys, client);

  static String? _firstEnabled(List<String> ordered, Map<String, bool> flags) {
    for (final key in ordered) {
      if (flags[key] == true) return key;
    }
    for (final entry in flags.entries) {
      if (entry.value == true) return entry.key;
    }
    return null;
  }

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is PortalVisibility &&
          runtimeType == other.runtimeType &&
          mapEquals(staff, other.staff) &&
          mapEquals(client, other.client);

  @override
  int get hashCode => Object.hash(
        Object.hashAllUnordered(staff.entries.map((e) => Object.hash(e.key, e.value))),
        Object.hashAllUnordered(client.entries.map((e) => Object.hash(e.key, e.value))),
      );
}

/// Response returned by `POST /api/auth/password-reset/request`.
@immutable
class PasswordResetRequestResult {
  final bool ok;
  final String message;
  final String? devCode;
  final int? expiresInMinutes;

  const PasswordResetRequestResult({
    required this.ok,
    required this.message,
    this.devCode,
    this.expiresInMinutes,
  });

  factory PasswordResetRequestResult.fromJson(Map<String, dynamic> json) {
    final rawCode = json['devCode']?.toString().trim();
    final rawExpiry = json['expiresInMinutes'];
    return PasswordResetRequestResult(
      ok: json['ok'] == true,
      message: (json['message'] ?? '').toString(),
      devCode: (rawCode != null && rawCode.isNotEmpty) ? rawCode : null,
      expiresInMinutes: rawExpiry is int
          ? rawExpiry
          : int.tryParse(rawExpiry?.toString() ?? ''),
    );
  }
}
