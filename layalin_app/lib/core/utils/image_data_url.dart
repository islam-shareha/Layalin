import 'dart:convert';
import 'dart:typed_data';

/// Validates uploaded image bytes and builds `data:image/<mime>;base64,...` URLs
/// matching `services/upload-validation.js`.
class ImageDataUrl {
  ImageDataUrl._();

  /// Maximum allowed upload size in bytes (`6 MB`), matching `MAX_UPLOAD_BYTES`.
  static const int maxUploadBytes = 6 * 1024 * 1024;

  /// Sniffs image magic bytes (`PNG`, `JPEG`, `GIF`, `WEBP`) before falling
  /// back to [fileName] extension for short (< 12 byte) buffers.
  ///
  /// Returns `null` when the bytes/extension do not match a supported image.
  static String? detectImageMime(Uint8List bytes, {String? fileName}) {
    if (bytes.isEmpty) return null;

    if (_isPng(bytes)) return 'image/png';
    if (_isJpeg(bytes)) return 'image/jpeg';
    if (_isGif(bytes)) return 'image/gif';
    if (_isWebp(bytes)) return 'image/webp';

    // Backend `hasValidImageMagicBytes` requires >= 12 bytes with valid header.
    if (bytes.length >= 12) return null;

    return _mimeFromExtension(fileName);
  }

  /// Validates [bytes] size and format and returns a base64 Data URL.
  ///
  /// Throws [FormatException] if [bytes] is empty, exceeds [maxUploadBytes], or
  /// does not match a supported image format.
  static String encode(Uint8List bytes, {String? fileName}) {
    if (bytes.isEmpty) {
      throw const FormatException('Image is empty');
    }
    if (bytes.lengthInBytes > maxUploadBytes) {
      throw const FormatException('Image exceeds 6 MB limit');
    }
    final mime = detectImageMime(bytes, fileName: fileName);
    if (mime == null) {
      throw const FormatException('Unsupported image format');
    }
    return 'data:$mime;base64,${base64Encode(bytes)}';
  }

  static bool _isPng(Uint8List b) =>
      b.length >= 8 &&
      b[0] == 0x89 &&
      b[1] == 0x50 &&
      b[2] == 0x4E &&
      b[3] == 0x47 &&
      b[4] == 0x0D &&
      b[5] == 0x0A &&
      b[6] == 0x1A &&
      b[7] == 0x0A;

  static bool _isJpeg(Uint8List b) =>
      b.length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF;

  static bool _isGif(Uint8List b) {
    if (b.length < 6) return false;
    final header = String.fromCharCodes(b.sublist(0, 6));
    return header == 'GIF87a' || header == 'GIF89a';
  }

  static bool _isWebp(Uint8List b) {
    if (b.length < 12) return false;
    final riff = String.fromCharCodes(b.sublist(0, 4));
    final webp = String.fromCharCodes(b.sublist(8, 12));
    return riff == 'RIFF' && webp == 'WEBP';
  }

  static String? _mimeFromExtension(String? fileName) {
    if (fileName == null) return null;
    final trimmed = fileName.trim();
    final dot = trimmed.lastIndexOf('.');
    if (dot < 0 || dot == trimmed.length - 1) return null;
    final ext = trimmed.substring(dot + 1).toLowerCase();
    return switch (ext) {
      'jpg' || 'jpeg' => 'image/jpeg',
      'png' => 'image/png',
      'webp' => 'image/webp',
      'gif' => 'image/gif',
      _ => null,
    };
  }
}
