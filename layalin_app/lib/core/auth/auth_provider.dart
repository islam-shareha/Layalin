import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../network/api_exception.dart';
import '../network/providers.dart';
import '../utils/validators.dart';
import 'models.dart';

/// Manages cookie-backed session state via `/api/auth/*` and `/api/me/avatar`.
class AuthController extends AsyncNotifier<AppUser?> {
  @override
  Future<AppUser?> build() async {
    final api = ref.watch(apiClientProvider);

    void onUnauthorized() {
      unawaited(api.clearCookies());
      if (!ref.mounted) return;
      Future.microtask(() {
        if (!ref.mounted) return;
        if (state.hasValue && state.value == null) return;
        state = const AsyncData<AppUser?>(null);
      });
    }

    api.onUnauthorized = onUnauthorized;
    ref.onDispose(() {
      if (identical(api.onUnauthorized, onUnauthorized)) {
        api.onUnauthorized = null;
      }
    });

    return _fetchMe();
  }

  Future<AppUser?> _fetchMe() async {
    final api = ref.read(apiClientProvider);
    try {
      final data = await api.getJson('/api/auth/me');
      final rawUser = data['user'];
      if (rawUser is Map) {
        return AppUser.fromJson(Map<String, dynamic>.from(rawUser));
      }
      return null;
    } on ApiException catch (err) {
      if (err.isUnauthorized) {
        await api.clearCookies();
        return null;
      }
      return null;
    }
  }

  /// Signs in using [identifier] (username, email, or phone) and [password].
  Future<AppUser> login({
    required String identifier,
    required String password,
  }) async {
    final api = ref.read(apiClientProvider);
    final res = await api.postJson(
      '/api/auth/login',
      data: <String, dynamic>{
        'identifier': identifier.trim(),
        'password': password,
      },
    );
    final rawUser = res['user'];
    if (rawUser is! Map) {
      throw const ApiException(
        message: 'Unexpected login response from server.',
      );
    }
    final user = AppUser.fromJson(Map<String, dynamic>.from(rawUser));
    if (ref.mounted) {
      state = AsyncData<AppUser?>(user);
    }
    return user;
  }

  /// Registers a new customer account and establishes an authenticated session.
  Future<AppUser> register({
    required String fullName,
    required String phone,
    required String email,
    required String password,
    String? gender,
    String? avatarData,
  }) async {
    final api = ref.read(apiClientProvider);
    final cleanGender = gender?.trim().toLowerCase() ?? '';
    final cleanAvatar = avatarData?.trim() ?? '';
    final payload = <String, dynamic>{
      'fullName': fullName.trim().replaceAll(RegExp(r'\s+'), ' '),
      'phone': Validators.normalizePhone(phone),
      'email': email.trim().toLowerCase(),
      'password': password,
      if (cleanGender.isNotEmpty) 'gender': cleanGender,
      if (cleanAvatar.isNotEmpty) 'avatarData': cleanAvatar,
    };

    final res = await api.postJson('/api/auth/register', data: payload);
    final rawUser = res['user'];
    if (rawUser is! Map) {
      throw const ApiException(
        message: 'Unexpected registration response from server.',
      );
    }
    final user = AppUser.fromJson(Map<String, dynamic>.from(rawUser));
    if (ref.mounted) {
      state = AsyncData<AppUser?>(user);
    }
    return user;
  }

  /// Logs out of the backend session and always clears local cookies and auth state.
  Future<void> logout() async {
    final api = ref.read(apiClientProvider);
    try {
      await api.postJson('/api/auth/logout');
    } catch (_) {
      // Still clear local session state even if network call fails.
    } finally {
      await api.clearCookies();
      if (ref.mounted) {
        state = const AsyncData<AppUser?>(null);
      }
    }
  }

  /// Refreshes the current user profile from `GET /api/auth/me`.
  Future<AppUser?> refresh() async {
    final user = await _fetchMe();
    if (ref.mounted) {
      state = AsyncData<AppUser?>(user);
    }
    return user;
  }

  /// Uploads a new profile avatar Data URL via `PUT /api/me/avatar`.
  Future<AppUser?> updateAvatar(String imageData) async {
    final api = ref.read(apiClientProvider);
    final res = await api.putJson(
      '/api/me/avatar',
      data: <String, dynamic>{'imageData': imageData},
    );
    final current = state.value;
    if (current == null) return null;

    final rawUser = res['user'];
    final nextAvatar = rawUser is Map
        ? (rawUser['avatar_url'] ?? rawUser['avatarUrl'] ?? '').toString()
        : '';
    final updated = current.copyWith(avatarUrl: nextAvatar);
    if (ref.mounted) {
      state = AsyncData<AppUser?>(updated);
    }
    return updated;
  }

  /// Clears the authenticated user's profile avatar via `DELETE /api/me/avatar`.
  Future<AppUser?> clearAvatar() async {
    final api = ref.read(apiClientProvider);
    await api.deleteJson('/api/me/avatar');
    final current = state.value;
    if (current == null) return null;
    final updated = current.copyWith(avatarUrl: '');
    if (ref.mounted) {
      state = AsyncData<AppUser?>(updated);
    }
    return updated;
  }

  /// Requests a 6-digit password reset code via `POST /api/auth/password-reset/request`.
  Future<PasswordResetRequestResult> requestPasswordReset(
    String identifier,
  ) async {
    final api = ref.read(apiClientProvider);
    final res = await api.postJson(
      '/api/auth/password-reset/request',
      data: <String, dynamic>{'identifier': identifier.trim().toLowerCase()},
    );
    return PasswordResetRequestResult.fromJson(res);
  }

  /// Completes password reset using the 6-digit [code] and [newPassword].
  Future<String> completePasswordReset({
    required String identifier,
    required String code,
    required String newPassword,
  }) async {
    final api = ref.read(apiClientProvider);
    final res = await api.postJson(
      '/api/auth/password-reset/complete',
      data: <String, dynamic>{
        'identifier': identifier.trim().toLowerCase(),
        'code': code.trim(),
        'newPassword': newPassword,
      },
    );
    return (res['message'] ?? '').toString();
  }
}

/// Global Riverpod provider exposing the authenticated [AppUser] or `null`.
final authProvider = AsyncNotifierProvider<AuthController, AppUser?>(
  AuthController.new,
);
