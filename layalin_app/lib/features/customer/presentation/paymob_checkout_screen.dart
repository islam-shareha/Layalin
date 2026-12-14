import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/layalin_theme.dart';
import '../../../core/widgets/status_badge.dart';
import '../data/customer_repository.dart';

/// Hosted Paymob checkout screen:
/// - Mobile (Android/iOS): renders an in-app [WebViewWidget] and refreshes status on callback/return.
/// - Desktop (Windows/macOS/Linux): launches system browser via `url_launcher` and lets user refresh status.
class PaymobCheckoutScreen extends ConsumerStatefulWidget {
  final String bookingCode;
  final String redirectUrl;

  const PaymobCheckoutScreen({
    super.key,
    required this.bookingCode,
    required this.redirectUrl,
  });

  static Future<String?> open(
    BuildContext context, {
    required String bookingCode,
    required String redirectUrl,
  }) {
    return Navigator.of(context).push<String>(
      MaterialPageRoute<String>(
        builder: (_) => PaymobCheckoutScreen(
          bookingCode: bookingCode,
          redirectUrl: redirectUrl,
        ),
      ),
    );
  }

  @override
  ConsumerState<PaymobCheckoutScreen> createState() =>
      _PaymobCheckoutScreenState();
}

class _PaymobCheckoutScreenState extends ConsumerState<PaymobCheckoutScreen> {
  WebViewController? _webController;
  bool _checkingStatus = false;
  String _latestStatus = 'pending';
  String? _error;

  bool get _useInAppWebView =>
      !kIsWeb && (Platform.isAndroid || Platform.isIOS);

  @override
  void initState() {
    super.initState();
    if (_useInAppWebView) {
      _webController = WebViewController()
        ..setJavaScriptMode(JavaScriptMode.unrestricted)
        ..setNavigationDelegate(
          NavigationDelegate(
            onNavigationRequest: (request) {
              if (request.url.contains(
                '/api/tickets/webhooks/paymob/response',
              )) {
                Future.microtask(_refreshStatus);
              }
              return NavigationDecision.navigate;
            },
          ),
        )
        ..loadRequest(Uri.parse(widget.redirectUrl));
    } else {
      Future.microtask(_launchExternal);
    }
  }

  Future<void> _launchExternal() async {
    final uri = Uri.tryParse(widget.redirectUrl);
    if (uri == null) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Future<void> _refreshStatus() async {
    setState(() {
      _checkingStatus = true;
      _error = null;
    });
    try {
      final res = await ref
          .read(customerRepositoryProvider)
          .getTicketStatus(widget.bookingCode);
      if (!mounted) return;
      setState(() {
        _latestStatus = res.status.isNotEmpty
            ? res.status
            : res.booking.paymentStatus;
        _checkingStatus = false;
      });
      if (_latestStatus == 'paid') {
        Navigator.of(context).pop('paid');
      }
    } on ApiException catch (err) {
      if (mounted) {
        setState(() {
          _error = err.message;
          _checkingStatus = false;
        });
      }
    } catch (err) {
      if (mounted) {
        setState(() {
          _error = err.toString();
          _checkingStatus = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;

    return Scaffold(
      appBar: AppBar(
        title: Text(strings.t('checkout_title')),
        actions: [
          Padding(
            padding: const EdgeInsetsDirectional.only(end: 8),
            child: Center(
              child: StatusBadge(status: _latestStatus, compact: true),
            ),
          ),
          IconButton(
            onPressed: _checkingStatus ? null : _refreshStatus,
            tooltip: strings.t('verify_payment_status'),
            icon: _checkingStatus
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.refresh),
          ),
        ],
      ),
      body: Column(
        children: [
          if (_error != null)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              color: colors.statusRejectedBg,
              child: Text(
                _error!,
                style: TextStyle(color: colors.statusRejected),
              ),
            ),
          Expanded(
            child: _useInAppWebView && _webController != null
                ? WebViewWidget(controller: _webController!)
                : Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 440),
                        child: Card(
                          child: Padding(
                            padding: const EdgeInsets.all(20),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  Icons.open_in_browser,
                                  size: 48,
                                  color: colors.accentBright,
                                ),
                                const SizedBox(height: 12),
                                Text(
                                  widget.bookingCode,
                                  style: Theme.of(context).textTheme.titleMedium
                                      ?.copyWith(fontWeight: FontWeight.w700),
                                ),
                                const SizedBox(height: 16),
                                FilledButton.icon(
                                  onPressed: _launchExternal,
                                  icon: const Icon(Icons.open_in_new),
                                  label: Text(strings.t('open_in_browser')),
                                ),
                                const SizedBox(height: 10),
                                OutlinedButton.icon(
                                  onPressed: _checkingStatus
                                      ? null
                                      : _refreshStatus,
                                  icon: const Icon(Icons.refresh),
                                  label: Text(
                                    strings.t('verify_payment_status'),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}
