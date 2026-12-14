import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../l10n/app_strings.dart';
import '../network/api_exception.dart';
import '../theme/layalin_theme.dart';

enum _AsyncViewMode { asyncValue, empty, error, loading }

/// Unified loading, error (including offline/403), empty, and content state view.
class AsyncStateView<T> extends StatelessWidget {
  final AsyncValue<T>? value;
  final Widget Function(T data)? builder;
  final bool Function(T data)? isEmpty;
  final VoidCallback? onRetry;
  final String? emptyTitle;
  final String? emptySubtitle;
  final IconData? emptyIcon;
  final String? errorMessage;
  final _AsyncViewMode _mode;

  const AsyncStateView({
    super.key,
    required AsyncValue<T> this.value,
    required Widget Function(T data) this.builder,
    this.isEmpty,
    this.onRetry,
    this.emptyTitle,
    this.emptySubtitle,
    this.emptyIcon,
  })  : errorMessage = null,
        _mode = _AsyncViewMode.asyncValue;

  /// Standalone empty-state view when there are no items or sections to render.
  const AsyncStateView.empty({
    super.key,
    this.emptyTitle,
    this.emptySubtitle,
    this.emptyIcon,
    this.onRetry,
  })  : value = null,
        builder = null,
        isEmpty = null,
        errorMessage = null,
        _mode = _AsyncViewMode.empty;

  /// Standalone error-state view with retry action.
  const AsyncStateView.error({
    super.key,
    required String message,
    this.onRetry,
  })  : value = null,
        builder = null,
        isEmpty = null,
        emptyTitle = null,
        emptySubtitle = null,
        emptyIcon = null,
        errorMessage = message,
        _mode = _AsyncViewMode.error;

  /// Standalone loading-state view.
  const AsyncStateView.loading({super.key})
      : value = null,
        builder = null,
        isEmpty = null,
        onRetry = null,
        emptyTitle = null,
        emptySubtitle = null,
        emptyIcon = null,
        errorMessage = null,
        _mode = _AsyncViewMode.loading;

  @override
  Widget build(BuildContext context) {
    return switch (_mode) {
      _AsyncViewMode.loading => _buildLoading(context),
      _AsyncViewMode.empty => _buildEmpty(context),
      _AsyncViewMode.error => _buildError(context, errorMessage!),
      _AsyncViewMode.asyncValue => value!.when(
          loading: () => _buildLoading(context),
          error: (err, _) => _buildError(context, err),
          data: (data) {
            final emptyCheck = isEmpty?.call(data) ??
                (data is Iterable && data.isEmpty) ||
                    (data is Map && data.isEmpty);
            if (emptyCheck) {
              return _buildEmpty(context);
            }
            return builder!(data);
          },
        ),
    };
  }

  Widget _buildLoading(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CircularProgressIndicator(color: colors.accentBright),
            const SizedBox(height: 12),
            Text(
              strings.t('loading'),
              style: TextStyle(color: colors.inkMuted),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildError(BuildContext context, Object error) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;

    final String message;
    var isNetwork = false;
    if (error is ApiException) {
      message = error.message;
      isNetwork = error.statusCode == null;
    } else if (error is String) {
      message = error;
    } else {
      message = error.toString();
    }

    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    isNetwork ? Icons.wifi_off_rounded : Icons.error_outline,
                    size: 42,
                    color: colors.statusRejected,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    message,
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.bodyLarge?.copyWith(
                          color: colors.inkPrimary,
                          fontWeight: FontWeight.w600,
                        ),
                  ),
                  if (onRetry != null) ...[
                    const SizedBox(height: 16),
                    FilledButton.icon(
                      key: const ValueKey('async_state_retry_button'),
                      onPressed: onRetry,
                      icon: const Icon(Icons.refresh),
                      label: Text(strings.t('retry')),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildEmpty(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    emptyIcon ?? Icons.inbox_outlined,
                    size: 44,
                    color: colors.inkMuted,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    emptyTitle ?? strings.t('empty_title'),
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                          color: colors.inkPrimary,
                        ),
                  ),
                  if (emptySubtitle != null && emptySubtitle!.trim().isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text(
                      emptySubtitle!,
                      textAlign: TextAlign.center,
                      style: TextStyle(color: colors.inkMuted),
                    ),
                  ],
                  if (onRetry != null) ...[
                    const SizedBox(height: 16),
                    OutlinedButton.icon(
                      key: const ValueKey('async_state_retry_button'),
                      onPressed: onRetry,
                      icon: const Icon(Icons.refresh),
                      label: Text(strings.t('refresh')),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
