import 'dart:convert';
import 'dart:io' show Platform;
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show MissingPluginException;
import 'package:image_picker/image_picker.dart';

import '../l10n/app_strings.dart';
import '../theme/layalin_theme.dart';
import '../utils/image_data_url.dart';

/// Optional custom image picker callback returning raw bytes and extension.
typedef ImageFilePicker = Future<({Uint8List bytes, String ext})?> Function();

/// Reusable image upload field with 6 MB limit, magic-byte validation, and
/// Data URL (`data:image/<mime>;base64,...`) encoding.
class ImagePickerField extends StatefulWidget {
  /// Maximum allowed upload size in bytes (`6 MB`).
  static const int maxUploadBytes = ImageDataUrl.maxUploadBytes;

  /// Optional field heading/label above or beside the preview.
  final String? label;

  /// Optional initial Data URL or image URL to preview.
  final String? initialValue;

  /// Invoked when an image is picked and validated, or cleared (`null`).
  final ValueChanged<String?> onChanged;

  /// Optional custom picker callback (useful in tests).
  final ImageFilePicker? picker;

  /// Whether the picker controls are interactive.
  final bool enabled;

  const ImagePickerField({
    super.key,
    this.label,
    this.initialValue,
    required this.onChanged,
    this.picker,
    this.enabled = true,
  });

  /// Validates [bytes] size (`<= 6 MB`) and image format ([mimeOrExt] plus
  /// magic-byte sniffing via [ImageDataUrl]), returning a base64 Data URL.
  ///
  /// Throws [FormatException] when [bytes] is empty, exceeds 6 MB, or is not
  /// a supported `JPG`/`PNG`/`WEBP`/`GIF` image.
  static String validateImageBytes(Uint8List bytes, String mimeOrExt) {
    final normalizedName = _normalizeMimeOrExt(mimeOrExt);
    if (mimeOrExt.trim().isNotEmpty && normalizedName == null) {
      throw const FormatException('Unsupported image format');
    }
    return ImageDataUrl.encode(bytes, fileName: normalizedName);
  }

  /// Picks an image using [primaryPicker] (`ImagePicker` by default) and falls
  /// back to [fallbackPicker] (`FilePicker` by default) ONLY on desktop when
  /// [MissingPluginException] or [UnimplementedError] is thrown.
  ///
  /// Mobile errors (including `PlatformException` and `MissingPluginException`)
  /// and desktop `PlatformException`s are surfaced directly to the caller.
  static Future<({Uint8List bytes, String ext})?> pickImageWithFallback({
    ImageFilePicker? primaryPicker,
    ImageFilePicker? fallbackPicker,
    bool? isDesktop,
  }) async {
    final desktop =
        isDesktop ??
        (!kIsWeb &&
            (Platform.isWindows || Platform.isLinux || Platform.isMacOS));
    try {
      return await (primaryPicker ?? _defaultPrimaryPickImage)();
    } on MissingPluginException {
      if (!desktop) rethrow;
      return (fallbackPicker ?? _defaultFallbackPickImage)();
    } on UnimplementedError {
      if (!desktop) rethrow;
      return (fallbackPicker ?? _defaultFallbackPickImage)();
    }
  }

  static Future<({Uint8List bytes, String ext})?>
  _defaultPrimaryPickImage() async {
    final picked = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: 1600,
    );
    if (picked == null) return null;
    final bytes = await picked.readAsBytes();
    return (bytes: bytes, ext: _extractExtension(picked.name));
  }

  static Future<({Uint8List bytes, String ext})?>
  _defaultFallbackPickImage() async {
    final file = await FilePicker.pickFile(type: FileType.image);
    if (file == null) return null;
    final bytes = await file.readAsBytes();
    return (bytes: bytes, ext: _extractExtension(file.name));
  }

  /// Picks an image using [ImagePicker] with [FilePicker] fallback on desktop,
  /// validates it, and returns the encoded base64 Data URL (or `null` if cancelled).
  static Future<String?> pickAndEncode({ImageFilePicker? picker}) async {
    final picked = await (picker ?? pickImageWithFallback)();
    if (picked == null) return null;
    return validateImageBytes(picked.bytes, picked.ext);
  }

  static String _extractExtension(String filename) {
    final dot = filename.lastIndexOf('.');
    if (dot < 0 || dot == filename.length - 1) return '';
    return filename.substring(dot + 1).toLowerCase();
  }

  static String? _normalizeMimeOrExt(String raw) {
    final trimmed = raw.trim().toLowerCase();
    if (trimmed.isEmpty) return null;

    if (trimmed.startsWith('image/')) {
      return switch (trimmed) {
        'image/jpeg' || 'image/jpg' => 'upload.jpg',
        'image/png' => 'upload.png',
        'image/webp' => 'upload.webp',
        'image/gif' => 'upload.gif',
        _ => null,
      };
    }

    final ext = trimmed.contains('.')
        ? trimmed.substring(trimmed.lastIndexOf('.') + 1)
        : trimmed;
    return switch (ext) {
      'jpg' || 'jpeg' => 'upload.jpg',
      'png' => 'upload.png',
      'webp' => 'upload.webp',
      'gif' => 'upload.gif',
      _ => null,
    };
  }

  @override
  State<ImagePickerField> createState() => _ImagePickerFieldState();
}

class _ImagePickerFieldState extends State<ImagePickerField> {
  String? _currentValue;
  Uint8List? _previewBytes;
  String? _errorText;
  bool _picking = false;

  @override
  void initState() {
    super.initState();
    _syncInitialValue(widget.initialValue);
  }

  @override
  void didUpdateWidget(covariant ImagePickerField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialValue != oldWidget.initialValue) {
      _syncInitialValue(widget.initialValue);
    }
  }

  void _syncInitialValue(String? value) {
    _currentValue = value;
    _previewBytes = _decodeDataUrlBytes(value);
  }

  static Uint8List? _decodeDataUrlBytes(String? value) {
    if (value == null || !value.startsWith('data:image/')) return null;
    final comma = value.indexOf(',');
    if (comma < 0 || comma == value.length - 1) return null;
    try {
      return base64Decode(value.substring(comma + 1));
    } catch (_) {
      return null;
    }
  }

  Future<void> _handlePick() async {
    if (!widget.enabled || _picking) return;
    final strings = AppStrings.of(context);
    setState(() {
      _picking = true;
      _errorText = null;
    });

    try {
      final dataUrl = await ImagePickerField.pickAndEncode(
        picker: widget.picker,
      );
      if (!mounted) return;
      if (dataUrl == null) {
        setState(() => _picking = false);
        return;
      }
      setState(() {
        _currentValue = dataUrl;
        _previewBytes = _decodeDataUrlBytes(dataUrl);
        _picking = false;
      });
      widget.onChanged(dataUrl);
    } on FormatException catch (err) {
      if (!mounted) return;
      final isSize = err.message.contains('6 MB');
      setState(() {
        _picking = false;
        _errorText = isSize
            ? strings.t('avatar_too_large')
            : strings.t('invalid_image_format');
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _picking = false;
        _errorText = strings.t('avatar_pick_failed');
      });
    }
  }

  void _handleClear() {
    if (!widget.enabled || _picking) return;
    setState(() {
      _currentValue = null;
      _previewBytes = null;
      _errorText = null;
    });
    widget.onChanged(null);
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;

    ImageProvider? previewImage;
    if (_previewBytes != null) {
      previewImage = MemoryImage(_previewBytes!);
    } else if (_currentValue != null &&
        (_currentValue!.startsWith('http://') ||
            _currentValue!.startsWith('https://'))) {
      previewImage = NetworkImage(_currentValue!);
    }

    final hasImage = _currentValue != null && _currentValue!.trim().isNotEmpty;

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: colors.subtle,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: _errorText != null
              ? colors.statusRejected
              : colors.borderHairline,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              CircleAvatar(
                radius: 26,
                backgroundColor: colors.accentSoft,
                backgroundImage: previewImage,
                onBackgroundImageError: previewImage != null ? (_, _) {} : null,
                child: previewImage == null
                    ? Icon(Icons.image_outlined, color: colors.accentBright)
                    : null,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      widget.label ?? strings.t('avatar_optional'),
                      style: Theme.of(context).textTheme.bodySmall
                          ?.copyWith(color: colors.inkMuted),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        OutlinedButton.icon(
                          key: const ValueKey('image_picker_pick_button'),
                          onPressed: (widget.enabled && !_picking)
                              ? _handlePick
                              : null,
                          icon: _picking
                              ? const SizedBox(
                                  width: 16,
                                  height: 16,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Icon(
                                  Icons.add_a_photo_outlined,
                                  size: 18,
                                ),
                          label: Text(strings.t('pick_photo')),
                        ),
                        if (hasImage)
                          TextButton(
                            key: const ValueKey('image_picker_clear_button'),
                            onPressed: (widget.enabled && !_picking)
                                ? _handleClear
                                : null,
                            child: Text(strings.t('remove_photo')),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (_errorText != null) ...[
            const SizedBox(height: 8),
            Text(
              _errorText!,
              key: const ValueKey('image_picker_error'),
              style: Theme.of(context).textTheme.bodySmall
                  ?.copyWith(color: colors.statusRejected),
            ),
          ],
        ],
      ),
    );
  }
}
