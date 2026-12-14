import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/server_config.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/network/providers.dart';
import '../../../core/theme/layalin_theme.dart';

/// Dialog allowing users to configure and persist the Layalin backend base URL.
class ServerUrlDialog extends ConsumerStatefulWidget {
  const ServerUrlDialog({super.key});

  /// Opens [ServerUrlDialog] as a modal dialog.
  static Future<bool?> show(BuildContext context) {
    return showDialog<bool>(
      context: context,
      builder: (_) => const ServerUrlDialog(),
    );
  }

  @override
  ConsumerState<ServerUrlDialog> createState() => _ServerUrlDialogState();
}

class _ServerUrlDialogState extends ConsumerState<ServerUrlDialog> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _urlController;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final current = ref.read(serverConfigProvider).baseUrl;
    _urlController = TextEditingController(text: current);
  }

  @override
  void dispose() {
    _urlController.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _saving = true);
    try {
      await ref.read(serverConfigProvider).setBaseUrl(_urlController.text);
      if (!mounted) return;
      final strings = AppStrings.of(context);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(strings.t('server_url_saved'))));
      Navigator.of(context).pop(true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _resetToDefault() {
    _urlController.text = ref.read(serverConfigProvider).platformDefaultBaseUrl;
  }

  @override
  Widget build(BuildContext context) {
    final strings = AppStrings.of(context);
    final colors = Theme.of(context).extension<LayalinColors>()!;

    return AlertDialog(
      title: Row(
        children: [
          Icon(Icons.dns_outlined, color: colors.accentBright),
          const SizedBox(width: 8),
          Expanded(child: Text(strings.t('server_settings'))),
        ],
      ),
      content: Form(
        key: _formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextFormField(
              key: const ValueKey('server_url_input'),
              controller: _urlController,
              keyboardType: TextInputType.url,
              textDirection: TextDirection.ltr,
              autofocus: true,
              decoration: InputDecoration(
                labelText: strings.t('server_url'),
                hintText: strings.t('server_url_hint'),
              ),
              validator: (value) {
                try {
                  ServerConfig.normalizeUrl(value ?? '');
                  return null;
                } on FormatException {
                  return strings.t('invalid_server_url');
                }
              },
            ),
            const SizedBox(height: 8),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton.icon(
                key: const ValueKey('server_url_reset_button'),
                onPressed: _saving ? null : _resetToDefault,
                icon: const Icon(Icons.restore, size: 18),
                label: Text(strings.t('reset_default')),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          child: Text(strings.t('cancel')),
        ),
        FilledButton(
          key: const ValueKey('server_url_save_button'),
          onPressed: _saving ? null : _save,
          child: _saving
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : Text(strings.t('save')),
        ),
      ],
    );
  }
}
