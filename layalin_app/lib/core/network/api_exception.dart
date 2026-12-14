/// Typed exception representing HTTP, API, visibility, or transport failures.
class ApiException implements Exception {
  /// HTTP status code when the server returned a response; `null` on transport failures.
  final int? statusCode;

  /// Human-readable error message safe to display in UI.
  final String message;

  /// True when the server returned HTTP 401 (unauthenticated/expired session).
  final bool isUnauthorized;

  /// True when the server returned HTTP 403 due to `portal_visibility` blocking.
  final bool isVisibilityBlocked;

  /// Creates an [ApiException].
  const ApiException({
    this.statusCode,
    required this.message,
    this.isUnauthorized = false,
    this.isVisibilityBlocked = false,
  });

  @override
  String toString() => 'ApiException($statusCode): $message';
}
