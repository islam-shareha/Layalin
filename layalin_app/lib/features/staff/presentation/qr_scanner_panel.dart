import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/layalin_theme.dart';
import '../data/staff_repository.dart';
import '../models/staff_models.dart';

/// Reusable QR Guest Pass Scanner (`mobile_scanner` on Android/iOS + manual/USB
/// token verification on all platforms via `POST /api/passes/verify`).
class QrScannerPanel extends ConsumerStatefulWidget {
  const QrScannerPanel({super.key});

  @override
  ConsumerState<QrScannerPanel> createState() => _QrScannerPanelState();
}

class _QrScannerPanelState extends ConsumerState<QrScannerPanel> {
  final _tokenController = TextEditingController();
  bool _cameraOpen = false;
  bool _verifying = false;
  QrVerifyResult? _result;
  String? _error;

  bool get _supportsCamera =>
      !kIsWeb && (Platform.isAndroid || Platform.isIOS);

  @override
  void dispose() {
    _tokenController.dispose();
    super.dispose();
  }

  Future<void> _verify([String? overrideToken]) async {
    final token = (overrideToken ?? _tokenController.text).trim();
    if (token.isEmpty || _verifying) return;
    setState(() {
      _verifying = true;
      _error = null;
    });
    try {
      final res =
          await ref.read(staffRepositoryProvider).verifyQrToken(token);
      if (!mounted) return;
      setState(() {
        _result = res;
        _verifying = false;
        _cameraOpen = false;
      });
    } on ApiException catch (err) {
      if (mounted) {
        setState(() {
          _error = err.message;
          _verifying = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 600),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      TextField(
                        key: const ValueKey('qr_manual_input'),
                        controller: _tokenController,
                        textDirection: TextDirection.ltr,
                        onSubmitted: (_) => _verify(),
                        decoration: InputDecoration(
                          labelText: strings.t('qr_manual_label'),
                          prefixIcon: const Icon(Icons.qr_code_scanner),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Wrap(
                        spacing: 10,
                        runSpacing: 8,
                        children: [
                          FilledButton.icon(
                            key: const ValueKey('qr_verify_button'),
                            onPressed: _verifying ? null : () => _verify(),
                            icon: _verifying
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : const Icon(Icons.verified_outlined),
                            label: Text(strings.t('verify_qr')),
                          ),
                          if (_supportsCamera)
                            OutlinedButton.icon(
                              onPressed: () =>
                                  setState(() => _cameraOpen = !_cameraOpen),
                              icon: Icon(
                                _cameraOpen
                                    ? Icons.videocam_off_outlined
                                    : Icons.camera_alt_outlined,
                              ),
                              label: Text(strings.t('toggle_camera_scanner')),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              if (_supportsCamera && _cameraOpen) ...[
                const SizedBox(height: 12),
                SizedBox(
                  height: 260,
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(16),
                    child: MobileScanner(
                      onDetect: (capture) {
                        final raw = capture.barcodes.firstOrNull?.rawValue;
                        if (raw != null && raw.trim().isNotEmpty) {
                          _tokenController.text = raw.trim();
                          _verify(raw);
                        }
                      },
                    ),
                  ),
                ),
              ],
              if (_error != null) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: colors.statusRejectedBg,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    _error!,
                    style: TextStyle(color: colors.statusRejected),
                  ),
                ),
              ],
              if (_result != null) ...[
                const SizedBox(height: 14),
                Card(
                  color: _result!.isAccepted
                      ? colors.statusApprovedBg
                      : colors.statusRejectedBg,
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              _result!.isAccepted
                                  ? Icons.check_circle_outline
                                  : Icons.cancel_outlined,
                              color: _result!.isAccepted
                                  ? colors.statusApproved
                                  : colors.statusRejected,
                              size: 28,
                            ),
                            const SizedBox(width: 10),
                            Text(
                              _result!.statusLabel,
                              style: Theme.of(context)
                                  .textTheme
                                  .titleLarge
                                  ?.copyWith(
                                    color: _result!.isAccepted
                                        ? colors.statusApproved
                                        : colors.statusRejected,
                                    fontWeight: FontWeight.w800,
                                  ),
                            ),
                          ],
                        ),
                        if (_result!.isAccepted) ...[
                          const SizedBox(height: 10),
                          Text(
                            '${_result!.guestName} • ${_result!.partyTitle}',
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          Text(
                            '${_result!.venueName} • ${_result!.requestedDate} (${_result!.bookingCode})',
                            style: TextStyle(color: colors.inkMuted),
                          ),
                        ] else if (_result!.reason.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Text(
                            _result!.reason,
                            style: TextStyle(color: colors.statusRejected),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
