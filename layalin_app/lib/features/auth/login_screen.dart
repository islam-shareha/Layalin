import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/auth/auth_provider.dart';
import '../../core/auth/visibility_provider.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/l10n/locale_provider.dart';
import '../../core/network/api_exception.dart';
import '../../core/network/providers.dart';
import '../../core/theme/layalin_theme.dart';
import 'password_reset_dialog.dart';
import 'register_sheet.dart';
import 'server_url_dialog.dart';

/// Main sign-in screen for customers, staff, and managers (`POST /api/auth/login`).
class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _identifierController = TextEditingController();
  final _passwordController = TextEditingController();

  bool _obscurePassword = true;
  bool _submitting = false;
  String? _errorMessage;

  @override
  void dispose() {
    _identifierController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    try {
      await ref.read(authProvider.notifier).login(
            identifier: _identifierController.text,
            password: _passwordController.text,
          );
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
    final themeMode = ref.watch(themeModeProvider);
    final baseUrl = ref.watch(serverConfigProvider).baseUrl;

    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: Row(
                children: [
                  OutlinedButton.icon(
                    onPressed: () =>
                        ref.read(localeProvider.notifier).toggleLocale(),
                    icon: const Icon(Icons.language, size: 18),
                    label: Text(strings.t('lang_toggle_label')),
                  ),
                  const Spacer(),
                  IconButton(
                    onPressed: () =>
                        ref.read(themeModeProvider.notifier).toggleTheme(),
                    tooltip: strings.t('theme_toggle'),
                    icon: Icon(
                      themeMode == ThemeMode.dark
                          ? Icons.light_mode_outlined
                          : Icons.dark_mode_outlined,
                    ),
                  ),
                  IconButton(
                    key: const ValueKey('login_server_url_button'),
                    onPressed: () async {
                      final saved = await ServerUrlDialog.show(context);
                      if (saved == true && mounted) {
                        unawaited(ref.read(authProvider.notifier).refresh());
                        unawaited(
                          ref
                              .read(visibilityProvider.notifier)
                              .refresh(silent: true),
                        );
                        setState(() {});
                      }
                    },
                    tooltip: strings.t('server_settings'),
                    icon: const Icon(Icons.dns_outlined),
                  ),
                ],
              ),
            ),
            Expanded(
              child: Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(20),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 440),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        // High-contrast Layalin stage header
                        Container(
                          padding: const EdgeInsets.all(20),
                          decoration: BoxDecoration(
                            gradient: const LinearGradient(
                              begin: AlignmentDirectional.topStart,
                              end: AlignmentDirectional.bottomEnd,
                              colors: [
                                LayalinColors.heroStageBlack,
                                LayalinColors.heroStageBackground,
                              ],
                            ),
                            borderRadius: BorderRadius.circular(20),
                            border: Border.all(
                              color: colors.accentBright.withValues(alpha: 0.35),
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Container(
                                    width: 44,
                                    height: 44,
                                    decoration: BoxDecoration(
                                      color: colors.accentPrimary,
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                    child: const Icon(
                                      Icons.celebration_outlined,
                                      color: LayalinColors.heroStageInk,
                                    ),
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Text(
                                      strings.t('app_name'),
                                      style: Theme.of(context)
                                          .textTheme
                                          .headlineSmall
                                          ?.copyWith(
                                            color: LayalinColors.heroStageInk,
                                            fontWeight: FontWeight.w700,
                                          ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 10),
                              Text(
                                strings.t('login_subtitle'),
                                style: Theme.of(context)
                                    .textTheme
                                    .bodyMedium
                                    ?.copyWith(
                                      color: LayalinColors.heroStageInk
                                          .withValues(alpha: 0.85),
                                    ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 18),
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(20),
                            child: Form(
                              key: _formKey,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Text(
                                    strings.t('sign_in'),
                                    style: Theme.of(context)
                                        .textTheme
                                        .titleLarge
                                        ?.copyWith(fontWeight: FontWeight.w700),
                                  ),
                                  const SizedBox(height: 14),
                                  if (_errorMessage != null) ...[
                                    Container(
                                      padding: const EdgeInsets.all(12),
                                      decoration: BoxDecoration(
                                        color: colors.statusRejectedBg,
                                        borderRadius: BorderRadius.circular(12),
                                        border: Border.all(
                                          color: colors.statusRejected
                                              .withValues(alpha: 0.4),
                                        ),
                                      ),
                                      child: Text(
                                        _errorMessage!,
                                        style: TextStyle(
                                          color: colors.statusRejected,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(height: 12),
                                  ],
                                  TextFormField(
                                    key: const ValueKey(
                                      'login_identifier_input',
                                    ),
                                    controller: _identifierController,
                                    textInputAction: TextInputAction.next,
                                    decoration: InputDecoration(
                                      labelText: strings.t('identifier_label'),
                                      prefixIcon: const Icon(
                                        Icons.person_outline,
                                      ),
                                    ),
                                    validator: (value) =>
                                        (value ?? '').trim().isEmpty
                                            ? strings.t('identifier_required')
                                            : null,
                                  ),
                                  const SizedBox(height: 12),
                                  TextFormField(
                                    key: const ValueKey('login_password_input'),
                                    controller: _passwordController,
                                    obscureText: _obscurePassword,
                                    textInputAction: TextInputAction.done,
                                    onFieldSubmitted: (_) => _submit(),
                                    decoration: InputDecoration(
                                      labelText: strings.t('password'),
                                      prefixIcon: const Icon(
                                        Icons.lock_outline,
                                      ),
                                      suffixIcon: IconButton(
                                        onPressed: () => setState(
                                          () => _obscurePassword =
                                              !_obscurePassword,
                                        ),
                                        icon: Icon(
                                          _obscurePassword
                                              ? Icons.visibility_outlined
                                              : Icons.visibility_off_outlined,
                                        ),
                                      ),
                                    ),
                                    validator: (value) =>
                                        (value ?? '').isEmpty
                                            ? strings.t('password_required')
                                            : null,
                                  ),
                                  const SizedBox(height: 6),
                                  Align(
                                    alignment: AlignmentDirectional.centerEnd,
                                    child: TextButton(
                                      key: const ValueKey(
                                        'login_forgot_password_button',
                                      ),
                                      onPressed: _submitting
                                          ? null
                                          : () => PasswordResetDialog.show(
                                                context,
                                                initialIdentifier:
                                                    _identifierController.text,
                                              ),
                                      child: Text(strings.t('forgot_password')),
                                    ),
                                  ),
                                  const SizedBox(height: 8),
                                  FilledButton(
                                    key: const ValueKey('login_submit_button'),
                                    onPressed: _submitting ? null : _submit,
                                    style: FilledButton.styleFrom(
                                      minimumSize: const Size.fromHeight(48),
                                    ),
                                    child: _submitting
                                        ? const SizedBox(
                                            width: 20,
                                            height: 20,
                                            child: CircularProgressIndicator(
                                              strokeWidth: 2,
                                              color: Colors.white,
                                            ),
                                          )
                                        : Text(strings.t('sign_in')),
                                  ),
                                  const SizedBox(height: 14),
                                  const Divider(height: 1),
                                  const SizedBox(height: 12),
                                  Wrap(
                                    alignment: WrapAlignment.center,
                                    crossAxisAlignment:
                                        WrapCrossAlignment.center,
                                    spacing: 6,
                                    children: [
                                      Text(
                                        strings.t('no_account_prompt'),
                                        style: TextStyle(
                                          color: colors.inkMuted,
                                        ),
                                      ),
                                      TextButton(
                                        key: const ValueKey(
                                          'login_register_button',
                                        ),
                                        onPressed: _submitting
                                            ? null
                                            : () => RegisterSheet.show(context),
                                        child: Text(strings.t('sign_up')),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 12),
                        Center(
                          child: Text(
                            baseUrl,
                            textDirection: TextDirection.ltr,
                            style: Theme.of(context)
                                .textTheme
                                .labelSmall
                                ?.copyWith(color: colors.inkMuted),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
