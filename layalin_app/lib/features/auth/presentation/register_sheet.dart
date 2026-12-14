import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../../core/auth/auth_provider.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/layalin_theme.dart';
import '../../../core/utils/image_data_url.dart';
import '../../../core/utils/validators.dart';

/// Optional custom picker callback returning raw image bytes and extension.
typedef AvatarFilePicker = Future<({Uint8List bytes, String ext})?> Function();

/// Bottom sheet registration form matching `POST /api/auth/register`.
class RegisterSheet extends ConsumerStatefulWidget {
  final AvatarFilePicker? avatarPicker;

  const RegisterSheet({super.key, this.avatarPicker});

  /// Opens [RegisterSheet] as a modal bottom sheet.
  static Future<bool?> show(
    BuildContext context, {
    AvatarFilePicker? avatarPicker,
  }) {
    return showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => RegisterSheet(avatarPicker: avatarPicker),
    );
  }

  @override
  ConsumerState<RegisterSheet> createState() => _RegisterSheetState();
}

class _RegisterSheetState extends ConsumerState<RegisterSheet> {
  final _formKey = GlobalKey<FormState>();
  final _fullNameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();

  String? _gender;
  Uint8List? _avatarBytes;
  String? _avatarDataUrl;
  bool _obscurePassword = true;
  bool _obscureConfirm = true;
  bool _submitting = false;
  String? _errorMessage;

  @override
  void dispose() {
    _fullNameController.dispose();
    _phoneController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  Future<({Uint8List bytes, String ext})?> _defaultPickAvatar() async {
    try {
      final picked = await ImagePicker().pickImage(
        source: ImageSource.gallery,
        maxWidth: 1600,
      );
      if (picked != null) {
        final bytes = await picked.readAsBytes();
        return (bytes: bytes, ext: _extractExtension(picked.name));
      }
      return null;
    } catch (_) {
      // Fall back to FilePicker when ImagePicker lacks a platform implementation.
      final file = await FilePicker.pickFile(type: FileType.image);
      if (file == null) return null;
      final bytes = await file.readAsBytes();
      return (bytes: bytes, ext: _extractExtension(file.name));
    }
  }

  String _extractExtension(String filename) {
    final dot = filename.lastIndexOf('.');
    if (dot < 0 || dot == filename.length - 1) return '';
    return filename.substring(dot + 1).toLowerCase();
  }

  Future<void> _pickAvatar() async {
    final strings = AppStrings.of(context);
    setState(() => _errorMessage = null);
    try {
      final picker = widget.avatarPicker ?? _defaultPickAvatar;
      final result = await picker();
      if (!mounted || result == null) return;
      if (result.bytes.lengthInBytes > ImageDataUrl.maxUploadBytes) {
        setState(() => _errorMessage = strings.t('avatar_too_large'));
        return;
      }
      final fileName = result.ext.trim().isNotEmpty
          ? 'photo.${result.ext.trim()}'
          : null;
      final mime = ImageDataUrl.detectImageMime(
        result.bytes,
        fileName: fileName,
      );
      if (mime == null) {
        setState(() => _errorMessage = strings.t('invalid_image_format'));
        return;
      }
      final dataUrl = ImageDataUrl.encode(result.bytes, fileName: fileName);
      setState(() {
        _avatarBytes = result.bytes;
        _avatarDataUrl = dataUrl;
      });
    } catch (_) {
      if (mounted) {
        setState(() => _errorMessage = strings.t('avatar_pick_failed'));
      }
    }
  }

  void _clearAvatar() {
    setState(() {
      _avatarBytes = null;
      _avatarDataUrl = null;
    });
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    try {
      await ref
          .read(authProvider.notifier)
          .register(
            fullName: _fullNameController.text,
            phone: _phoneController.text,
            email: _emailController.text,
            password: _passwordController.text,
            gender: _gender,
            avatarData: _avatarDataUrl,
          );
      if (!mounted) return;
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
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;

    return Container(
      decoration: BoxDecoration(
        color: colors.surfaceSolid,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
      ),
      padding: EdgeInsets.fromLTRB(20, 12, 20, 20 + bottomInset),
      child: SingleChildScrollView(
        child: Form(
          key: _formKey,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 44,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: 14),
                  decoration: BoxDecoration(
                    color: colors.borderStrong,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      strings.t('sign_up'),
                      style: Theme.of(context).textTheme.titleLarge
                          ?.copyWith(fontWeight: FontWeight.w700),
                    ),
                  ),
                  IconButton(
                    onPressed: _submitting
                        ? null
                        : () => Navigator.of(context).pop(),
                    icon: const Icon(Icons.close),
                    tooltip: strings.t('close'),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              if (_errorMessage != null) ...[
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: colors.statusRejectedBg,
                    borderRadius: BorderRadius.circular(12),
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
              // Optional avatar picker
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: colors.subtle,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: colors.borderHairline),
                ),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 26,
                      backgroundColor: colors.accentSoft,
                      backgroundImage: _avatarBytes != null
                          ? MemoryImage(_avatarBytes!)
                          : null,
                      onBackgroundImageError: _avatarBytes != null
                          ? (_, _) {}
                          : null,
                      child: _avatarBytes == null
                          ? Icon(
                              Icons.person_outline,
                              color: colors.accentBright,
                            )
                          : null,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            strings.t('avatar_optional'),
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: colors.inkMuted),
                          ),
                          const SizedBox(height: 6),
                          Wrap(
                            spacing: 8,
                            runSpacing: 4,
                            children: [
                              OutlinedButton.icon(
                                key: const ValueKey(
                                  'register_pick_avatar_button',
                                ),
                                onPressed: _submitting ? null : _pickAvatar,
                                icon: const Icon(
                                  Icons.add_a_photo_outlined,
                                  size: 18,
                                ),
                                label: Text(strings.t('pick_photo')),
                              ),
                              if (_avatarBytes != null)
                                TextButton(
                                  onPressed: _submitting ? null : _clearAvatar,
                                  child: Text(strings.t('remove_photo')),
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const ValueKey('register_fullname_input'),
                controller: _fullNameController,
                textInputAction: TextInputAction.next,
                decoration: InputDecoration(
                  labelText: strings.t('full_name'),
                  hintText: strings.t('full_name_hint'),
                  prefixIcon: const Icon(Icons.badge_outlined),
                ),
                validator: (value) => Validators.isValidFullName(value)
                    ? null
                    : strings.t('invalid_full_name'),
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const ValueKey('register_phone_input'),
                controller: _phoneController,
                keyboardType: TextInputType.phone,
                textDirection: TextDirection.ltr,
                textInputAction: TextInputAction.next,
                decoration: InputDecoration(
                  labelText: strings.t('phone'),
                  hintText: '01001234567',
                  prefixIcon: const Icon(Icons.phone_android_outlined),
                ),
                validator: (value) => Validators.isValidPhone(value)
                    ? null
                    : strings.t('invalid_phone'),
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const ValueKey('register_email_input'),
                controller: _emailController,
                keyboardType: TextInputType.emailAddress,
                textDirection: TextDirection.ltr,
                textInputAction: TextInputAction.next,
                decoration: InputDecoration(
                  labelText: strings.t('email'),
                  hintText: 'name@example.com',
                  prefixIcon: const Icon(Icons.email_outlined),
                ),
                validator: (value) => Validators.isValidEmail(value)
                    ? null
                    : strings.t('invalid_email'),
              ),
              const SizedBox(height: 12),
              Text(
                strings.t('gender_optional'),
                style: Theme.of(context).textTheme.labelMedium
                    ?.copyWith(color: colors.inkMuted),
              ),
              const SizedBox(height: 6),
              Row(
                children: [
                  Expanded(
                    child: _GenderChoiceChip(
                      label: strings.t('male'),
                      selected: _gender == 'male',
                      onTap: _submitting
                          ? null
                          : () => setState(
                              () => _gender = _gender == 'male' ? null : 'male',
                            ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _GenderChoiceChip(
                      label: strings.t('female'),
                      selected: _gender == 'female',
                      onTap: _submitting
                          ? null
                          : () => setState(
                              () => _gender = _gender == 'female'
                                  ? null
                                  : 'female',
                            ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const ValueKey('register_password_input'),
                controller: _passwordController,
                obscureText: _obscurePassword,
                textInputAction: TextInputAction.next,
                decoration: InputDecoration(
                  labelText: strings.t('password'),
                  prefixIcon: const Icon(Icons.lock_outline),
                  suffixIcon: IconButton(
                    onPressed: () =>
                        setState(() => _obscurePassword = !_obscurePassword),
                    icon: Icon(
                      _obscurePassword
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
                key: const ValueKey('register_confirm_password_input'),
                controller: _confirmPasswordController,
                obscureText: _obscureConfirm,
                textInputAction: TextInputAction.done,
                onFieldSubmitted: (_) => _submit(),
                decoration: InputDecoration(
                  labelText: strings.t('confirm_password'),
                  prefixIcon: const Icon(Icons.lock_outline),
                  suffixIcon: IconButton(
                    onPressed: () =>
                        setState(() => _obscureConfirm = !_obscureConfirm),
                    icon: Icon(
                      _obscureConfirm
                          ? Icons.visibility_outlined
                          : Icons.visibility_off_outlined,
                    ),
                  ),
                ),
                validator: (value) => (value ?? '') == _passwordController.text
                    ? null
                    : strings.t('passwords_mismatch'),
              ),
              const SizedBox(height: 18),
              FilledButton(
                key: const ValueKey('register_submit_button'),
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
                    : Text(strings.t('create_account')),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _GenderChoiceChip extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback? onTap;

  const _GenderChoiceChip({
    required this.label,
    required this.selected,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).extension<LayalinColors>()!;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        constraints: const BoxConstraints(minHeight: 44),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: selected ? colors.accentSoft : colors.subtle,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: selected ? colors.accentBright : colors.borderStrong,
            width: selected ? 1.5 : 1,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: selected ? colors.accentBright : colors.inkPrimary,
            fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
          ),
        ),
      ),
    );
  }
}
