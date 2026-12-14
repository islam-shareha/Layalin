/// Shared validation and normalization rules matching `services/validation.js`.
class Validators {
  Validators._();

  /// Required number of whitespace-separated parts in a customer's full name.
  static const int namePartsCount = 4;

  /// Minimum password length enforced by `services/auth.js`.
  static const int minPasswordLength = 8;

  static final RegExp _mobileLocalPattern = RegExp(r'^01[0125]\d{8}$');
  static final RegExp _stripPhoneChars = RegExp(
    r'[\s\-().\u00a0\u200f\u200e]',
  );
  static final RegExp _nonDigitPattern = RegExp(r'\D');
  static final RegExp _emailLocalPattern = RegExp(
    r"^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$",
  );
  static final RegExp _emailLabelPattern = RegExp(r'^[A-Za-z0-9-]+$');
  static final RegExp _emailTldPattern = RegExp(r'^[A-Za-z]{2,}$');

  /// Normalizes Egyptian mobile numbers into 11 local digits (e.g. `01001234567`).
  ///
  /// Strips whitespace, hyphens, parentheses, dots, non-breaking spaces, and
  /// RTL/LTR marks, then strips leading `+`, `00`, and country code `20`.
  static String normalizePhone(String? value) {
    var text = (value ?? '').trim().replaceAll(_stripPhoneChars, '');
    if (text.startsWith('+')) text = text.substring(1);
    if (text.startsWith('00')) text = text.substring(2);
    if (text.startsWith('20') && text.length > 10) {
      text = '0${text.substring(2)}';
    }
    return text.replaceAll(_nonDigitPattern, '');
  }

  /// Returns `true` when [value] normalizes to an 11-digit Egyptian mobile (`010`/`011`/`012`/`015`).
  static bool isValidPhone(String? value) =>
      _mobileLocalPattern.hasMatch(normalizePhone(value));

  /// Validates email format using the exact RFC-subset rules from `services/validation.js`.
  static bool isValidEmail(String? value) {
    final email = (value ?? '').trim();
    if (email.isEmpty || email.length > 254) return false;
    final at = email.indexOf('@');
    if (at < 1 || at != email.lastIndexOf('@')) return false;

    final local = email.substring(0, at);
    final domain = email.substring(at + 1);
    if (local.isEmpty || local.length > 64) return false;
    if (local.startsWith('.') ||
        local.endsWith('.') ||
        local.contains('..')) {
      return false;
    }
    if (!_emailLocalPattern.hasMatch(local)) return false;

    if (domain.isEmpty || domain.length > 253 || domain.contains('..')) {
      return false;
    }
    final labels = domain.split('.');
    if (labels.length < 2) return false;
    for (final label in labels) {
      if (label.isEmpty || label.length > 63) return false;
      if (!_emailLabelPattern.hasMatch(label)) return false;
      if (label.startsWith('-') || label.endsWith('-')) return false;
    }
    return _emailTldPattern.hasMatch(labels.last);
  }

  /// Splits [value] into non-empty whitespace-delimited parts.
  static List<String> nameParts(String? value) => (value ?? '')
      .trim()
      .split(RegExp(r'\s+'))
      .where((part) => part.isNotEmpty)
      .toList();

  /// Returns `true` when [value] contains exactly 4 name parts.
  static bool isValidFullName(String? value) =>
      nameParts(value).length == namePartsCount;

  /// Returns `true` when [value] has at least [minPasswordLength] characters.
  static bool isPasswordValid(String? value) =>
      (value ?? '').length >= minPasswordLength;
}
