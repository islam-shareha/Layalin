import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/auth/auth_provider.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/network/api_exception.dart';
import '../../core/theme/layalin_theme.dart';
import '../../core/utils/validators.dart';

/// Two-step dialog for `/api/auth/password-reset/request` and `/api/auth/password-reset/complete`.
class PasswordResetDialog extends ConsumerStatefulWidget {
  final String? initialIdentifier;

  const PasswordResetDialog({super.key, this.initialIdentifier});

  /// Opens [PasswordResetDialog] as a modal dialog.
  static Future<bool?> show(
    BuildContext context, {
    String? initialIdentifier,
  }) {
    return showDialog<bool>(
      context: context,
      builder: (_) => PasswordResetDialog(initialIdentifier: initialIdentifier),
    );
  }

  @override
  ConsumerState<PasswordResetDialog> createState() =>
      _PasswordResetDialogState();
}

class _PasswordResetDialogState extends ConsumerState<PasswordResetDialog> {
  final _step1FormKey = GlobalKey<FormState>();
  final _step2FormKey = GlobalKey<FormState>();

  late final TextEditingController _identifierController;
  final TextEditingController _codeController = TextEditingController();
  final TextEditingController _newPasswordController = TextEditingController();
  final TextEditingController _confirmPasswordController =
      TextEditingController();

  bool _isStep2 = false;
  bool _submitting = false;
  bool _obscureNew = true;
  bool _obscureConfirm = true;
  String? _errorMessage;
  String? _infoMessage;
  String? _devCode;

  @override
  void initState() {
    super.initState();
    _identifierController = TextEditingController(
      text: widget.initialIdentifier?.trim() ?? '',
    );
  }

  @override
  void dispose() {
    _identifierController.dispose();
    _codeController.dispose();
    _newPasswordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  Future<void> _requestCode() async {
    if (!(_step1FormKey.currentState?.validate() ?? false)) return;
    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    try {
      final result = await ref
          .read(authProvider.notifier)
          .requestPasswordReset(_identifierController.text);
      if (!mounted) return;
      setState(() {
        _isStep2 = true;
        _devCode = result.devCode;
        _infoMessage = result.message.isNotEmpty ? result.message : null;
      });
    } on ApiException catch (err) {
      if (mounted) setState(() => _errorMessage = err.message);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _completeReset() async {
    if (!(_step2FormKey.currentState?.validate() ?? false)) return;
    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    try {
      final serverMessage = await ref
          .read(authProvider.notifier)
          .completePasswordReset(
            identifier: _identifierController.text,
            code: _codeController.text,
            newPassword: _newPasswordController.text,
          );
      if (!mounted) return;
      final strings = AppStrings.of(context);
      final feedback = serverMessage.isNotEmpty
          ? serverMessage
          : strings.t('password_reset_success');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(feedback)),
      );
      Navigator.of(context).pop(true);
    } on ApiException catch (err) {
      if (mounted) setState(() => _errorMessage = err.message);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;

    return AlertDialog(
      title: Row(
        children: [
          Icon(Icons.lock_reset_outlined, color: colors.accentBright),
          const SizedBox(width: 8),
          Expanded(child: Text(strings.t('reset_password'))),
        ],
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_errorMessage != null) ...[
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: colors.statusRejectedBg,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color: colors.statusRejected.withValues(alpha: 0.4),
                  ),
                ),
                child: Text(
                  _errorMessage!,
                  style: TextStyle(color: colors.statusRejected),
                ),
              ),
              const SizedBox(height: 12),
            ],
            if (!_isStep2)
              Form(
                key: _step1FormKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      strings.t('password_reset_step1_hint'),
                      style: Theme.of(context)
                          .textTheme
                          .bodySmall
                          ?.copyWith(color: colors.inkMuted),
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      key: const ValueKey('reset_identifier_input'),
                      controller: _identifierController,
                      keyboardType: TextInputType.emailAddress,
                      textDirection: TextDirection.ltr,
                      decoration: InputDecoration(
                        labelText: strings.t('email'),
                        prefixIcon: const Icon(Icons.email_outlined),
                      ),
                      validator: (value) => Validators.isValidEmail(value)
                          ? null
                          : strings.t('invalid_email'),
                    ),
                  ],
                ),
              )
            else
              Form(
                key: _step2FormKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      _infoMessage ?? strings.t('password_reset_step2_hint'),
                      style: Theme.of(context)
                          .textTheme
                          .bodySmall
                          ?.copyWith(color: colors.inkMuted),
                    ),
                    if (_devCode != null) ...[
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 8,
                        ),
                        decoration: BoxDecoration(
                          color: colors.statusReviewBg,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: colors.statusReview.withValues(alpha: 0.4),
                          ),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: SelectableText(
                                strings.t(
                                  'dev_code_label',
                                  args: {'code': _devCode!},
                                ),
                                style: TextStyle(
                                  color: colors.statusReview,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                            TextButton(
                              onPressed: () {
                                _codeController.text = _devCode!;
                              },
                              child: Text(strings.t('use_dev_code')),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    TextFormField(
                      key: const ValueKey('reset_code_input'),
                      controller: _codeController,
                      keyboardType: TextInputType.number,
                      textDirection: TextDirection.ltr,
                      maxLength: 6,
                      decoration: InputDecoration(
                        labelText: strings.t('verification_code'),
                        hintText: strings.t('verification_code_hint'),
                        counterText: '',
                        prefixIcon: const Icon(Icons.pin_outlined),
                      ),
                      validator: (value) {
                        final clean = (value ?? '').trim();
                        if (!RegExp(r'^\d{6}$').hasMatch(clean)) {
                          return strings.t('invalid_verification_code');
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      key: const ValueKey('reset_new_password_input'),
                      controller: _newPasswordController,
                      obscureText: _obscureNew,
                      decoration: InputDecoration(
                        labelText: strings.t('new_password'),
                        prefixIcon: const Icon(Icons.lock_outline),
                        suffixIcon: IconButton(
                          onPressed: () =>
                              setState(() => _obscureNew = !_obscureNew),
                          icon: Icon(
                            _obscureNew
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined,
                          ),
                        ),
                      ),
                      validator: (value) => Validators.isPasswordValid(value)
                          ? null
                          : strings.t('invalid_password'),
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      key: const ValueKey('reset_confirm_password_input'),
                      controller: _confirmPasswordController,
                      obscureText: _obscureConfirm,
                      decoration: InputDecoration(
                        labelText: strings.t('confirm_password'),
                        prefixIcon: const Icon(Icons.lock_outline),
                        suffixIcon: IconButton(
                          onPressed: () => setState(
                            () => _obscureConfirm = !_obscureConfirm,
                          ),
                          icon: Icon(
                            _obscureConfirm
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined,
                          ),
                        ),
                      ),
                      validator: (value) =>
                          (value ?? '') == _newPasswordController.text
                              ? null
                              : strings.t('passwords_mismatch'),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
      actions: [
        if (_isStep2)
          TextButton(
            onPressed: _submitting
                ? null
                : () => setState(() {
                      _isStep2 = false;
                      _errorMessage = null;
                    }),
            child: Text(strings.t('back')),
          )
        else
          TextButton(
            onPressed:
                _submitting ? null : () => Navigator.of(context).pop(false),
            child: Text(strings.t('cancel')),
          ),
        if (!_isStep2)
          FilledButton(
            key: const ValueKey('reset_request_button'),
            onPressed: _submitting ? null : _requestCode,
            child: _submitting
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : Text(strings.t('send_reset_code')),
          )
        else
          FilledButton(
            key: const ValueKey('reset_complete_button'),
            onPressed: _submitting ? null : _completeReset,
            child: _submitting
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : Text(strings.t('confirm')),
          ),
      ],
    );
  }
}
