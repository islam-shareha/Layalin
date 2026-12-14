import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../network/providers.dart';
import 'models.dart';

/// Fetches and caches `/api/portal-visibility` flags and refreshes on 403 visibility blocks.
class VisibilityController extends AsyncNotifier<PortalVisibility> {
  @override
  Future<PortalVisibility> build() async {
    final api = ref.watch(apiClientProvider);

    void onBlocked(String _) {
      if (ref.mounted) {
        unawaited(refresh(silent: true));
      }
    }

    api.onVisibilityBlocked = onBlocked;
    ref.onDispose(() {
      if (identical(api.onVisibilityBlocked, onBlocked)) {
        api.onVisibilityBlocked = null;
      }
    });

    try {
      return await _fetch();
    } catch (_) {
      return PortalVisibility.defaults();
    }
  }

  Future<PortalVisibility> _fetch() async {
    final api = ref.read(apiClientProvider);
    final data = await api.getJson('/api/portal-visibility');
    return PortalVisibility.fromJson(data);
  }

  /// Refreshes portal visibility flags from `/api/portal-visibility`.
  Future<PortalVisibility> refresh({bool silent = false}) async {
    try {
      final next = await _fetch();
      if (ref.mounted) {
        state = AsyncData<PortalVisibility>(next);
      }
      return next;
    } catch (err) {
      if (!silent) rethrow;
      return state.value ?? PortalVisibility.defaults();
    }
  }
}

/// Global Riverpod provider for [PortalVisibility] gating.
final visibilityProvider =
    AsyncNotifierProvider<VisibilityController, PortalVisibility>(
      VisibilityController.new,
    );
