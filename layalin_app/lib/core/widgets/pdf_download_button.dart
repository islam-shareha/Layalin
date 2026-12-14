import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../l10n/app_strings.dart';
import '../network/api_exception.dart';
import '../network/providers.dart';

/// Callback invoked once the downloaded PDF/export bytes have been saved to [file].
typedef PdfFileHandler = Future<void> Function(File file, String fileName);

/// Button that fetches binary PDF/export bytes via `ApiClient`, writes them to a
/// temporary file, and opens or shares the file with `open_filex` / `share_plus`.
class PdfDownloadButton extends ConsumerStatefulWidget {
  /// Backend API path returning binary PDF/export bytes.
  final String path;

  /// Target file name in the temporary directory (e.g. `booking-123.pdf`).
  final String fileName;

  /// Optional button label (defaults to localized `download_pdf`).
  final String? label;

  /// Leading icon displayed on the button.
  final IconData icon;

  /// Optional query parameters for `GET` requests.
  final Map<String, dynamic>? query;

  /// Optional request payload for `POST` requests when [usePost] is `true`.
  final Object? postBody;

  /// Uses `POST` instead of `GET` when `true`.
  final bool usePost;

  /// Invokes the system share sheet via `share_plus` when `true`; otherwise opens
  /// with `open_filex` and falls back to `share_plus` if no viewer is available.
  final bool share;

  /// Optional callback overriding default `open_filex` / `share_plus` handling.
  final PdfFileHandler? onFileReady;

  /// Optional temporary directory override for deterministic tests.
  final Directory? tempDirectoryOverride;

  /// Renders as a compact `OutlinedButton` when `true`, or `FilledButton` when `false`.
  final bool compact;

  const PdfDownloadButton({
    super.key,
    required this.path,
    required this.fileName,
    this.label,
    this.icon = Icons.picture_as_pdf_outlined,
    this.query,
    this.postBody,
    this.usePost = false,
    this.share = false,
    this.onFileReady,
    this.tempDirectoryOverride,
    this.compact = false,
  });

  @override
  ConsumerState<PdfDownloadButton> createState() => _PdfDownloadButtonState();
}

class _PdfDownloadButtonState extends ConsumerState<PdfDownloadButton> {
  bool _downloading = false;

  String _sanitizeFileName(String raw) {
    final cleaned = raw
        .trim()
        .replaceAll(RegExp(r'[\\/:*?"<>|]+'), '_')
        .replaceAll(RegExp(r'\s+'), '_');
    return cleaned.isEmpty ? 'layalin_document.pdf' : cleaned;
  }

  Future<void> _download() async {
    if (_downloading) return;
    final strings = AppStrings.of(context);
    setState(() => _downloading = true);

    try {
      final api = ref.read(apiClientProvider);
      final bytes = widget.usePost
          ? await api.postBytes(widget.path, data: widget.postBody)
          : await api.getBytes(widget.path, query: widget.query);

      final dir = widget.tempDirectoryOverride ?? await getTemporaryDirectory();
      if (!dir.existsSync()) {
        await dir.create(recursive: true);
      }

      final safeName = _sanitizeFileName(widget.fileName);
      final file = File('${dir.path}${Platform.pathSeparator}$safeName');
      await file.writeAsBytes(bytes, flush: true);

      if (widget.onFileReady != null) {
        await widget.onFileReady!(file, safeName);
      } else if (widget.share) {
        await SharePlus.instance.share(
          ShareParams(
            files: <XFile>[XFile(file.path)],
            text: safeName,
          ),
        );
      } else {
        final result = await OpenFilex.open(file.path);
        if (result.type != ResultType.done) {
          await SharePlus.instance.share(
            ShareParams(
              files: <XFile>[XFile(file.path)],
              text: safeName,
            ),
          );
        }
      }
    } on ApiException catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err.message)),
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(strings.t('pdf_error'))),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _downloading = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final labelText = widget.label ?? strings.t('download_pdf');
    final iconWidget = _downloading
        ? const SizedBox(
            width: 18,
            height: 18,
            child: CircularProgressIndicator(strokeWidth: 2),
          )
        : Icon(widget.icon, size: 18);

    if (widget.compact) {
      return OutlinedButton.icon(
        onPressed: _downloading ? null : _download,
        icon: iconWidget,
        label: Text(labelText),
      );
    }

    return FilledButton.icon(
      onPressed: _downloading ? null : _download,
      icon: iconWidget,
      label: Text(labelText),
    );
  }
}
