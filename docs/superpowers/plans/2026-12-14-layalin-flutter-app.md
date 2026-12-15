# Layalin Unified Mobile & Desktop Flutter App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a unified native Mobile (Android/iOS) & Desktop (Windows/macOS/Linux) Flutter application in `layalin_app/` serving Customer, Staff, and Manager roles against the existing Layalin Node.js `/api/*` backend.

**Architecture:** Feature-first modular Flutter codebase (`core/` + `features/{auth,customer,staff,manager}/`) using `flutter_riverpod` for state, `go_router` for role- and visibility-guarded navigation, and `dio` + `dio_cookie_manager` + `PersistCookieJar` for persistent `layali_sid` cookie sessions with zero Node.js backend modifications. An adaptive shell switches between `NavigationBar` + `Drawer` (`< 720dp`) and persistent `NavigationRail` + multi-column layouts (`>= 720dp`).

**Tech Stack:** Flutter 3.47.8, Dart 3.13.7, `flutter_riverpod`, `go_router`, `dio`, `dio_cookie_manager`, `cookie_jar`, `path_provider`, `shared_preferences`, `google_fonts`, `image_picker`, `file_picker`, `mobile_scanner`, `qr_flutter`, `url_launcher`, `webview_flutter`, `open_filex`, `share_plus`.

**Spec:** [2026-12-14-layalin-flutter-app-design.md](file:///c:/Users/Islam/Desktop/layalin/docs/superpowers/specs/2026-12-14-layalin-flutter-app-design.md)

## Global Constraints

- Target directory is `layalin_app/` at repository root; do **not** modify existing Node.js routes, `db/`, `public/`, or `tests/*.test.js`.
- Target platforms are native Mobile (`android`, `ios`) and native Desktop (`windows`, `macos`, `linux`); do **not** target Flutter Web.
- Authentication uses persistent `layali_sid` cookie via `PersistCookieJar`; requests omit browser `Origin`/`Referer` headers.
- Colors and typography must follow `design-system/layalin/MASTER.md` (Dark `#090812` default + Light `#F8FAFC`, accent `#EA580C`/`#FB923C`, Cairo/Tajawal fonts, AR RTL / EN LTR parity).
- Paymob online checkout (`POST /api/tickets`) and Loyalty/Referral redemption apply **only** to Ticket Checkout (plus read-only `GET /api/loyalty/me`); party bookings (`POST /api/bookings`) use Promo Codes (`GET /api/promos/validate`) and manual deposit/full mode — never call `POST /api/bookings/:id/paymob-deposit`.
- Image uploads convert to Base64 Data URLs (`<= 6 MB`, JPEG/PNG/WebP/GIF).
- Minimum touch target size `44×44` on interactive mobile controls; adaptive breakpoint `< 720dp` vs `>= 720dp`.
- Local toolchain note: `flutter analyze`, `flutter test`, and `flutter build apk --debug` must pass on this Windows host; `flutter build windows` requires the Visual Studio "Desktop development with C++" workload if not installed.

## Review Focus

- **Expired `401` / Visibility-Blocked `403` mid-session:** `ApiClient` clears auth on `401` and redirects to `/login`; `403` triggers `VisibilityController.refresh()` and surfaces the localized server message without crashing or looping (Task 1, Task 3).
- **Malformed Server URL or Non-JSON HTML Error Response:** URL normalizer strips trailing slashes, rejects invalid schemes/hosts before saving, and `ApiClient` converts HTML/timeout/socket errors into clean `ApiException` messages (Task 1).
- **Validation Parity (`services/validation.js`):** Egyptian mobile normalization (`+20`, `0020`, RTL marks `\u200f`, spaces) and exact 4-part `fullName` check behave identically to backend rules (Task 2).
- **Oversized (`> 6 MB`) / Invalid MIME Image Selection:** `ImagePickerField` rejects oversized or unsupported files locally before Base64 encoding (Task 4).
- **Zero or Single Visible Tab Edge Case:** Material 3 `NavigationBar` throws if `destinations.length < 2`; `AdaptiveShell` must fall back to single-pane/empty-state body without rendering a `< 2`-item `NavigationBar`, and `GoRouter` must avoid redirect loops when all `staff.*` or `client.*` flags are `false` (Task 3, Task 4).

---

### Task 1: Project Scaffold, Config Storage & Cookie-Backed `ApiClient`

**Files:**
- Create: `layalin_app/pubspec.yaml` (via `flutter create` + package additions)
- Create: `layalin_app/lib/core/config/server_config.dart`
- Create: `layalin_app/lib/core/network/api_exception.dart`
- Create: `layalin_app/lib/core/network/api_client.dart`
- Test: `layalin_app/test/core/server_config_test.dart`
- Test: `layalin_app/test/core/api_client_test.dart`

**Interfaces:**
- Produces:
  - `class ServerConfig { String get baseUrl; Future<void> setBaseUrl(String rawUrl); static String normalizeUrl(String rawUrl); static String defaultBaseUrl({bool isAndroid = false}); }`
  - `class ApiException implements Exception { final int? statusCode; final String message; final bool isUnauthorized; final bool isVisibilityBlocked; }`
  - `class ApiClient { Future<Map<String, dynamic>> getJson(String path, {Map<String, dynamic>? query}); Future<Map<String, dynamic>> postJson(String path, {Object? data}); Future<Map<String, dynamic>> putJson(String path, {Object? data}); Future<Map<String, dynamic>> patchJson(String path, {Object? data}); Future<Map<String, dynamic>> deleteJson(String path); Future<Uint8List> getBytes(String path, {Map<String, dynamic>? query}); Future<Uint8List> postBytes(String path, {Object? data}); Future<void> clearCookies(); }`

- [ ] **Step 1: Scaffold Flutter project for Mobile & Desktop**

Run:
```powershell
flutter create --project-name layalin_app --org com.layalin --platforms=android,ios,windows,macos,linux layalin_app
```
Expected: `layalin_app/` created with `android/`, `ios/`, `windows/`, `macos/`, `linux/`, `lib/`, `test/`.

- [ ] **Step 2: Add dependencies to `layalin_app/pubspec.yaml`**

Add `flutter_riverpod`, `go_router`, `dio`, `dio_cookie_manager`, `cookie_jar`, `path_provider`, `shared_preferences`, `google_fonts`, `image_picker`, `file_picker`, `mobile_scanner`, `qr_flutter`, `url_launcher`, `webview_flutter`, `open_filex`, `share_plus`, `intl`, and `http_mock_adapter` (dev) or fake `HttpClientAdapter`. Run `flutter pub get`.
Expected: `Got dependencies!` with exit code 0.

- [ ] **Step 3: Write failing tests for URL normalization & API error handling**

In `layalin_app/test/core/server_config_test.dart` and `layalin_app/test/core/api_client_test.dart`:
- `test('normalizeUrl strips trailing slash and rejects non-http schemes')`: asserts `ServerConfig.normalizeUrl('http://192.168.1.10:3000/') == 'http://192.168.1.10:3000'` and `FormatException` on `'ftp://bad'` or `'not a url'`.
- `test('ApiClient maps 401, 403 visibility, and non-JSON HTML error bodies cleanly')`: uses a mock `HttpClientAdapter` returning `401`, `403 {"error": "هذا القسم غير متاح"}`, and `502 "<html>Bad Gateway</html>"` and asserts `ApiException.isUnauthorized`, `ApiException.isVisibilityBlocked`, and non-crashing `ApiException.message`.

- [ ] **Step 4: Run tests to verify they fail**

Run: `flutter test test/core/server_config_test.dart test/core/api_client_test.dart` (inside `layalin_app`)
Expected: FAIL (classes not defined yet).

- [ ] **Step 5: Implement `ServerConfig`, `ApiException`, and `ApiClient`**

Implement `ServerConfig` (persisted via `SharedPreferences`), `ApiException`, and `ApiClient` (backed by `Dio` + `CookieManager(PersistCookieJar)` with `onUnauthorized` / `onVisibilityBlocked` callbacks, `validateStatus` handling, and safe binary/JSON parsing).

- [ ] **Step 6: Run tests to verify pass and commit**

Run: `flutter test test/core/server_config_test.dart test/core/api_client_test.dart`
Expected: PASS.
Commit: `feat(flutter): scaffold layalin_app with server config and cookie ApiClient`

---

### Task 2: Design System Theme (`MASTER.md`), Bilingual AR/EN Strings & Validators

**Files:**
- Create: `layalin_app/lib/core/theme/layalin_theme.dart`
- Create: `layalin_app/lib/core/l10n/app_strings.dart`
- Create: `layalin_app/lib/core/l10n/locale_provider.dart`
- Create: `layalin_app/lib/core/utils/validators.dart`
- Test: `layalin_app/test/core/validators_test.dart`
- Test: `layalin_app/test/core/theme_and_locale_test.dart`

**Interfaces:**
- Consumes: `SharedPreferences` (Task 1)
- Produces:
  - `class LayalinColors extends ThemeExtension<LayalinColors>` (canvas, surface, surfaceSolid, subtle, inkPrimary, inkMuted, borderHairline, borderStrong, accentPrimary, accentBright, accentSoft, statusApproved/Review/Staff/Rejected + bg variants)
  - `ThemeData buildLayalinTheme(Brightness brightness, {String fontFamily})`
  - `class AppStrings { static AppStrings of(BuildContext context); String t(String key, {Map<String, String>? args}); bool get isArabic; }`
  - `final themeModeProvider = StateNotifierProvider<ThemeModeNotifier, ThemeMode>(...)`
  - `final localeProvider = StateNotifierProvider<LocaleNotifier, Locale>(...)`
  - `class Validators { static String normalizePhone(String? value); static bool isValidPhone(String? value); static bool isValidEmail(String? value); static bool isValidFullName(String? value); static bool isPasswordValid(String? value); }`

- [ ] **Step 1: Write failing tests for validators, theme tokens, and AR/EN directionality**

In `layalin_app/test/core/validators_test.dart`:
- `test('normalizePhone handles +20, 0020, spaces, hyphens, and RTL marks')`: asserts `'+20 100 123 4567'` and `'0020\u200f0100-123-4567'` (Wait: `'00201001234567'`) normalize to `'01001234567'`.
- `test('isValidFullName requires exact 4 parts')`: 3 parts `false`, 4 parts `true`, 5 parts `false`.
- `test('isValidEmail rejects missing TLD or single-char TLD')`: `'a@b.c'` `false`, `'user@layalin.com'` `true`.
In `layalin_app/test/core/theme_and_locale_test.dart`:
- `testWidgets('Dark default theme matches #090812 and Locale switches RTL/LTR')`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/core/validators_test.dart test/core/theme_and_locale_test.dart`
Expected: FAIL.

- [ ] **Step 3: Implement `layalin_theme.dart`, `app_strings.dart`, `locale_provider.dart`, and `validators.dart`**

Match exact hex values from `design-system/layalin/MASTER.md` (`#090812`, `#14121E`, `#EA580C`, `#FB923C`, `#F8FAFC`, `#FFFFFF`, status colors), `GoogleFonts.cairoTextTheme` / `Tajawal`, and `services/validation.js` rules.

- [ ] **Step 4: Run tests to verify pass and commit**

Run: `flutter test test/core/validators_test.dart test/core/theme_and_locale_test.dart`
Expected: PASS.
Commit: `feat(flutter): add Layalin theme tokens, AR/EN i18n, and form validators`

---

### Task 3: Auth & Portal Visibility State, Role Router & Auth Screens

**Files:**
- Create: `layalin_app/lib/core/auth/models.dart` (`AppUser`, `UserRole`, `PortalVisibility`)
- Create: `layalin_app/lib/core/auth/auth_provider.dart`
- Create: `layalin_app/lib/core/auth/visibility_provider.dart`
- Create: `layalin_app/lib/core/router/app_router.dart`
- Create: `layalin_app/lib/features/auth/login_screen.dart`
- Create: `layalin_app/lib/features/auth/register_sheet.dart`
- Create: `layalin_app/lib/features/auth/password_reset_dialog.dart`
- Create: `layalin_app/lib/features/auth/server_url_dialog.dart`
- Test: `layalin_app/test/core/auth_and_router_test.dart`

**Interfaces:**
- Consumes: `ApiClient`, `ServerConfig` (Task 1), `AppStrings`, `Validators` (Task 2)
- Produces:
  - `enum UserRole { customer, staff, manager }`
  - `class AppUser { final int id; final String username; final String email; final String fullName; final String phone; final UserRole role; final String gender; final String avatarUrl; }`
  - `class PortalVisibility { final Map<String, bool> staff; final Map<String, bool> client; bool staffEnabled(String key); bool clientEnabled(String key); }`
  - `final authProvider = AsyncNotifierProvider<AuthController, AppUser?>(...)` (`login`, `register`, `logout`, `refresh`, `updateAvatar`, `clearAvatar`)
  - `final visibilityProvider = AsyncNotifierProvider<VisibilityController, PortalVisibility>(...)`
  - `final routerProvider = Provider<GoRouter>(...)`

- [ ] **Step 1: Write failing tests for AuthController, PortalVisibility parsing, and GoRouter role/visibility redirects**

In `layalin_app/test/core/auth_and_router_test.dart`:
- `test('Unauthenticated redirects to /login; customer->/customer; staff->/staff; manager->/manager')`
- `test('401 clears auth state; 403 triggers visibility refresh')`
- `test('Staff cannot route to disabled staff panel; all-disabled falls back cleanly without redirect loop')`

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/core/auth_and_router_test.dart`
Expected: FAIL.

- [ ] **Step 3: Implement models, providers, `GoRouter`, and Auth UI screens**

- Login screen (`POST /api/auth/login` accepting `identifier` + `password`, plus link to Server URL settings dialog, Register sheet, and Password Reset dialog).
- Registration (`POST /api/auth/register` with `fullName`, `phone`, `email`, `password`, optional `gender`, optional `avatarData` base64 <= 6 MB).
- Password Reset (`POST /api/auth/password-reset/request` + `POST /api/auth/password-reset/complete`, surfacing `devCode` if returned by dev server).

- [ ] **Step 4: Run tests to verify pass and commit**

Run: `flutter test test/core/auth_and_router_test.dart`
Expected: PASS.
Commit: `feat(flutter): add auth state, portal visibility gating, router, and auth screens`

---

### Task 4: Adaptive Mobile & Desktop Shell + Shared UI Components

**Files:**
- Create: `layalin_app/lib/core/widgets/adaptive_shell.dart`
- Create: `layalin_app/lib/core/widgets/kpi_card.dart`
- Create: `layalin_app/lib/core/widgets/status_badge.dart`
- Create: `layalin_app/lib/core/widgets/image_picker_field.dart`
- Create: `layalin_app/lib/core/widgets/pdf_download_button.dart`
- Create: `layalin_app/lib/core/widgets/async_state_view.dart`
- Test: `layalin_app/test/core/adaptive_shell_test.dart`
- Test: `layalin_app/test/core/image_picker_field_test.dart`

**Interfaces:**
- Consumes: `AuthController`, `ThemeModeNotifier`, `LocaleNotifier`, `AppStrings`, `LayalinColors`, `ApiClient`
- Produces:
  - `class NavDestinationItem { final String id; final String label; final IconData icon; final int badgeCount; }`
  - `class AdaptiveShell extends ConsumerWidget` (`destinations`, `selectedId`, `onSelect`, `body`, `title`)
  - `class KpiCard`, `class StatusBadge`, `class ImagePickerField` (`validateImageBytes(Uint8List bytes, String mimeOrExt)` enforcing `<= 6 MB` & allowed types, returning `data:image/...;base64,...`), `class PdfDownloadButton` (fetches bytes via `ApiClient` and opens/shares with `open_filex` / `share_plus`), `class AsyncStateView`

- [ ] **Step 1: Write failing widget & unit tests for AdaptiveShell and ImagePickerField**

- `testWidgets('AdaptiveShell renders NavigationBar on 375px width and NavigationRail on 1024px width')`
- `testWidgets('AdaptiveShell renders empty state safely when destinations has 0 or 1 items without NavigationBar assertion')`
- `test('validateImageBytes rejects >6MB and non-image extensions; formats base64 Data URL')`

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/core/adaptive_shell_test.dart test/core/image_picker_field_test.dart`
Expected: FAIL.

- [ ] **Step 3: Implement `AdaptiveShell` and shared widgets**

Ensure `< 720dp` uses `NavigationBar` (only when `destinations.length >= 2`, up to 4 primary items + `Drawer` for all items) and `>= 720dp` uses collapsible `NavigationRail` / sidebar + top `AppBar` with avatar menu (`/api/me/avatar`), theme toggle, language toggle, server config access, and logout.

- [ ] **Step 4: Run tests to verify pass and commit**

Run: `flutter test test/core/adaptive_shell_test.dart test/core/image_picker_field_test.dart`
Expected: PASS.
Commit: `feat(flutter): add adaptive mobile/desktop shell and shared UI widgets`

---

### Task 5: Customer Discovery & Party Booking Flow

**Files:**
- Create: `layalin_app/lib/features/customer/data/customer_repository.dart`
- Create: `layalin_app/lib/features/customer/models/customer_models.dart`
- Create: `layalin_app/lib/features/customer/presentation/customer_shell.dart`
- Create: `layalin_app/lib/features/customer/presentation/events_home_tab.dart`
- Create: `layalin_app/lib/features/customer/presentation/party_booking_tab.dart`
- Test: `layalin_app/test/features/customer_booking_test.dart`

**Interfaces:**
- Consumes: `ApiClient`, `VisibilityController`, `AdaptiveShell`, `PdfDownloadButton`, `Validators`
- Produces:
  - `CustomerRepository` methods for `GET /api/gallery`, `GET /api/party-offers`, `GET /api/venues`, `GET /api/venues/availability`, `GET /api/events`, `GET /api/price-settings`, `GET /api/time-slots`, `GET /api/event-equipment`, `GET /api/cancellation-policy`, `GET /api/promos/validate`, `POST /api/bookings`, `POST /api/pdf/booking-draft`
  - `CustomerShell` routing between Customer tabs respecting `visibility.client.*`

- [ ] **Step 1: Write failing tests for CustomerRepository & PartyBooking price/promo calculation**

- `test('Booking payload matches POST /api/bookings contract for package and custom venue bookings')`
- `testWidgets('Hidden client.gallery or client.party_offers or client.promo_code hides respective UI sections')`

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/features/customer_booking_test.dart`
Expected: FAIL.

- [ ] **Step 3: Implement Customer discovery (`Events`, `Gallery`, `PartyOffers`, `Venues`) & `PartyBookingTab`**

Include live venue availability lookup (`/api/venues/availability`), chairs & chair style selector, sound system count, photography toggle, extra equipment (`/api/event-equipment`), promo validation (`/api/promos/validate`), cancellation policy card (`/api/cancellation-policy`), draft PDF download (`/api/pdf/booking-draft`), and submission (`POST /api/bookings`).

- [ ] **Step 4: Run tests to verify pass and commit**

Run: `flutter test test/features/customer_booking_test.dart`
Expected: PASS.
Commit: `feat(flutter): add customer discovery and party booking flow`

---

### Task 6: Customer Tickets, Waitlist, Loyalty & My Bookings / Reviews

**Files:**
- Create: `layalin_app/lib/features/customer/presentation/tickets_tab.dart`
- Create: `layalin_app/lib/features/customer/presentation/paymob_checkout_screen.dart`
- Create: `layalin_app/lib/features/customer/presentation/my_bookings_tab.dart`
- Create: `layalin_app/lib/features/customer/presentation/reviews_sheet.dart`
- Modify: `layalin_app/lib/features/customer/data/customer_repository.dart`
- Modify: `layalin_app/lib/features/customer/presentation/customer_shell.dart`
- Test: `layalin_app/test/features/customer_tickets_test.dart`

**Interfaces:**
- Consumes: `CustomerRepository`, `CustomerShell`, `ImagePickerField`, `PdfDownloadButton`, `QrImageView` (`qr_flutter`)
- Produces:
  - Ticket checkout & tracking methods: `GET /api/tickets/upcoming`, `GET /api/tickets/settings`, `POST /api/tickets`, `GET /api/tickets/mine`, `GET /api/tickets/status/:bookingCode`, `POST/DELETE/GET /api/tickets/waitlist*`, `GET /api/loyalty/me`, `POST /api/loyalty/validate-referral`, `GET /api/bookings/mine`, `POST /api/bookings/:id/cancel`, `GET /api/bookings/:id/summary-pdf`, `GET /api/passes/:id/qr.png`, `GET /api/passes/:id/pdf`, `GET /api/notifications*`, `GET/POST /api/reviews`

- [ ] **Step 1: Write failing tests for Ticket Checkout (InstaPay/Fawry/Paymob + Loyalty/Referral) & My Bookings**

- `test('Ticket order validation enforces InstaPay screenshot when method is instapay and allows Paymob redirectUrl handling')`
- `test('Referral validation & redeemPoints apply only to ticket checkout payload')`

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/features/customer_tickets_test.dart`
Expected: FAIL.

- [ ] **Step 3: Implement Tickets, Paymob Checkout (`WebView` on mobile / `url_launcher` on desktop), Waitlist, Loyalty Card, My Bookings + QR/PDF passes, Notifications & Reviews**

- [ ] **Step 4: Run tests to verify pass and commit**

Run: `flutter test test/features/customer_tickets_test.dart`
Expected: PASS.
Commit: `feat(flutter): add customer tickets, Paymob checkout, loyalty, bookings, and reviews`

---

### Task 7: Staff Operations Core (Bookings, Packages, QR Scanner, Party Offers, Notifications & Email)

**Files:**
- Create: `layalin_app/lib/features/staff/data/staff_repository.dart`
- Create: `layalin_app/lib/features/staff/models/staff_models.dart`
- Create: `layalin_app/lib/features/staff/presentation/staff_shell.dart`
- Create: `layalin_app/lib/features/staff/presentation/staff_bookings_panel.dart`
- Create: `layalin_app/lib/features/staff/presentation/qr_scanner_panel.dart`
- Create: `layalin_app/lib/features/staff/presentation/party_offers_panel.dart`
- Create: `layalin_app/lib/features/staff/presentation/notifications_email_panel.dart`
- Test: `layalin_app/test/features/staff_core_test.dart`

**Interfaces:**
- Consumes: `ApiClient`, `VisibilityController`, `AdaptiveShell`, `PdfDownloadButton`
- Produces:
  - `StaffRepository` methods for `/api/staff/bookings*`, `/api/events*`, `/api/event-equipment*`, `/api/passes/verify`, `/api/party-offers`, `/api/notifications*`, `/api/emails/recipients`, `/api/emails/send`, `/api/pdf/offer-draft`
  - Reusable panels (`StaffBookingsPanel`, `QrScannerPanel`, `PartyOffersPanel`, `NotificationsEmailPanel`) also reusable by Manager Portal (`isManager` flag unlocks manager-only actions like deleting party offers/equipment).

- [ ] **Step 1: Write failing tests for Staff visibility gating & QR verification response handling**

- `testWidgets('StaffShell hides disabled staff.* panels and skips loading their endpoints')`
- `test('QrScannerPanel submits POST /api/passes/verify and renders accepted/rejected verdict')`

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/features/staff_core_test.dart`
Expected: FAIL.

- [ ] **Step 3: Implement Staff Core panels & QR scanner (`mobile_scanner` on Android/iOS + manual/USB code input on all platforms)**

- [ ] **Step 4: Run tests to verify pass and commit**

Run: `flutter test test/features/staff_core_test.dart`
Expected: PASS.
Commit: `feat(flutter): add staff bookings, QR scanner, offers, notifications, and email panels`

---

### Task 8: Staff CRM, Royal Gate Quotes, Tickets Desk & Performance Reports

**Files:**
- Create: `layalin_app/lib/features/staff/presentation/crm_panel.dart`
- Create: `layalin_app/lib/features/staff/presentation/royal_gate_panel.dart`
- Create: `layalin_app/lib/features/staff/presentation/quote_orders_panel.dart`
- Create: `layalin_app/lib/features/staff/presentation/tickets_desk_panel.dart`
- Create: `layalin_app/lib/features/staff/presentation/staff_reports_panel.dart`
- Modify: `layalin_app/lib/features/staff/data/staff_repository.dart`
- Modify: `layalin_app/lib/features/staff/presentation/staff_shell.dart`
- Test: `layalin_app/test/features/staff_operations_test.dart`

**Interfaces:**
- Consumes: `StaffRepository`, `StaffShell`, `KpiCard`, `PdfDownloadButton`
- Produces:
  - `StaffRepository` methods for `/api/crm/tasks*`, `/api/crm/customers*`, `/api/bookings/:id/payments`, `/api/crm/reminders*`, `/api/rg/*`, `/api/tickets/customers`, `/api/tickets/collect`, `/api/tickets/:id/confirm`, `/api/tickets/pending`, `/api/dashboard/me`, `/api/dashboard/export/attendance`
  - Reusable panels (`CrmPanel`, `RoyalGatePanel`, `QuoteOrdersPanel`, `TicketsDeskPanel`) shared with Manager Portal.

- [ ] **Step 1: Write failing tests for CRM staff update, RG quote calculation, and Tickets Desk collection**

- `test('Tickets desk blocks Paymob method for desk collection and allows Fawry/InstaPay/Cash')`
- `test('CRM staff update calls PATCH /api/crm/tasks/:id/staff-update with validated status/notes')`

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/features/staff_operations_test.dart`
Expected: FAIL.

- [ ] **Step 3: Implement CRM, Royal Gate catalog/quote/orders, Tickets Desk, and Staff Performance panels**

- [ ] **Step 4: Run tests to verify pass and commit**

Run: `flutter test test/features/staff_operations_test.dart`
Expected: PASS.
Commit: `feat(flutter): add staff CRM, Royal Gate, tickets desk, and performance panels`

---

### Task 9: Manager Portal (Bookings, Admin CRUD, Reports, Account, Audit Logs & Portal Visibility)

**Files:**
- Create: `layalin_app/lib/features/manager/data/manager_repository.dart`
- Create: `layalin_app/lib/features/manager/presentation/manager_shell.dart`
- Create: `layalin_app/lib/features/manager/presentation/manager_bookings_panel.dart`
- Create: `layalin_app/lib/features/manager/presentation/prices_and_venues_panel.dart`
- Create: `layalin_app/lib/features/manager/presentation/staff_and_customers_panel.dart`
- Create: `layalin_app/lib/features/manager/presentation/gallery_promos_reviews_panel.dart`
- Create: `layalin_app/lib/features/manager/presentation/tickets_admin_and_reports_panel.dart`
- Create: `layalin_app/lib/features/manager/presentation/account_audit_visibility_panel.dart`
- Test: `layalin_app/test/features/manager_portal_test.dart`

**Interfaces:**
- Consumes: `ApiClient`, `VisibilityController`, `AdaptiveShell`, reusable Staff panels (`QrScannerPanel`, `RoyalGatePanel`, `QuoteOrdersPanel`, `NotificationsEmailPanel`, `CrmPanel`, `TicketsDeskPanel`)
- Produces:
  - `ManagerRepository` covering `/api/manager/bookings*`, `/api/bookings/:id/payments`, `/api/price-settings`, `/api/chair-styles/rename`, `/api/manager/staff*`, `/api/staff-targets/:userId`, `/api/manager/customers*`, `/api/crm/tasks` (POST/PUT/DELETE), `/api/crm/reminders/run`, `/api/crm/sync`, `/api/gallery`, `/api/manager/venues*`, `/api/party-offers/:id`, `/api/rg/venues/:id`, `/api/rg/items/:id`, `/api/rg/packages/:id`, `/api/manager/promos*`, `/api/manager/reviews*`, `/api/manager/cancellation-policy`, `/api/manager/tickets/waitlist`, `/api/tickets/settings`, `/api/tickets/events/:id`, `/api/tickets/register`, `/api/dashboard/sales`, `/api/dashboard/export/*`, `/api/manager/account`, `/api/manager/profile/name`, `/api/manager/audit-logs`, `/api/manager/portal-visibility`

- [ ] **Step 1: Write failing tests for Manager Portal Visibility toggles, Price Settings, and Manager Bookings actions**

- `testWidgets('PortalVisibilityPanel loads toggles, updates state via PUT /api/manager/portal-visibility, and refreshes VisibilityController')`
- `test('ManagerRepository endpoints map assign-staff, record payment, and sales export queries accurately')`

- [ ] **Step 2: Run tests to verify they fail**

Run: `flutter test test/features/manager_portal_test.dart`
Expected: FAIL.

- [ ] **Step 3: Implement `ManagerRepository`, `ManagerShell`, and all Manager admin panels**

Ensure Manager retains unrestricted access regardless of `portal_visibility` flags, can create/edit/delete across all admin resources, export sales & attendance reports (`PdfDownloadButton` / save file), view audit logs, and manage `staff.*` / `client.*` visibility switches.

- [ ] **Step 4: Run tests to verify pass and commit**

Run: `flutter test test/features/manager_portal_test.dart`
Expected: PASS.
Commit: `feat(flutter): add manager dashboard, admin modules, reports, audit logs, and visibility controls`

---

### Task 10: Full Verification, Static Analysis & Platform Builds

**Files:**
- Modify: `layalin_app/README.md` (document server URL setup, Android/Desktop run commands, and Windows VS C++ workload prerequisite)

**Interfaces:**
- Consumes: Complete `layalin_app/` project (Tasks 1–9)

- [ ] **Step 1: Run `flutter analyze` across `layalin_app/`**

Run: `flutter analyze` (in `layalin_app/`)
Expected: `No issues found!` (0 errors, 0 warnings).

- [ ] **Step 2: Run complete `flutter test` suite**

Run: `flutter test` (in `layalin_app/`)
Expected: All unit and widget tests pass with 0 failures.

- [ ] **Step 3: Build Android APK & check Windows desktop toolchain**

Run: `flutter build apk --debug` (in `layalin_app/`)
Expected: `Built build/app/outputs/flutter-apk/app-debug.apk`.
If Visual Studio C++ workload is present, run `flutter build windows`; otherwise record the exact `flutter doctor` finding cleanly in `layalin_app/README.md` and final report.

- [ ] **Step 4: Verify existing Node.js tests remain untouched & green**

Run: `git status` and `npm test` (or report if PostgreSQL test DB is not running, without modifying backend files).

- [ ] **Step 5: Commit final polish & README**

Commit: `docs(flutter): add layalin_app setup and platform build guide`

---

## Self-Review

1. **Spec coverage:** Every requirement in `docs/superpowers/specs/2026-12-14-layalin-flutter-app-design.md` maps directly to a task:
   - Scaffold, cookie session, base URL config -> Task 1
   - Theme tokens (`MASTER.md`), RTL/LTR, validators -> Task 2
   - Auth, registration, password reset, `portal_visibility` gating, router -> Task 3
   - Adaptive `< 720dp` / `>= 720dp` shell, avatar, PDF/image helpers -> Task 4
   - Customer discovery & party booking -> Task 5
   - Customer tickets, Paymob, waitlist, loyalty, my bookings, reviews -> Task 6
   - Staff core (bookings, QR, offers, notifications, email) -> Task 7
   - Staff operations (CRM, Royal Gate, tickets desk, personal reports) -> Task 8
   - Manager admin & reports & visibility controls -> Task 9
   - Verification & Android/Desktop builds -> Task 10
2. **Step scan:** Every step specifies exact files, test assertions, signatures/interfaces, and verification commands.
3. **Type consistency:** `ServerConfig`, `ApiClient`, `ApiException`, `AppUser`, `PortalVisibility`, `AdaptiveShell`, `CustomerRepository`, `StaffRepository`, `ManagerRepository` match consistently across `Interfaces` blocks.
4. **Review Focus:** All 5 failure modes (`401`/`403`, bad URL/HTML errors, validator parity, `>6MB` image upload, `<2` NavigationBar destinations) are assigned explicit test cases in Tasks 1–4.
