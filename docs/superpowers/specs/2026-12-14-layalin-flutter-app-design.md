# Layalin Unified Mobile & Desktop Flutter Application Design

**Date:** 2026-12-14  
**Scope:** Project (Full Multi-Role Mobile & Desktop Flutter Application)  
**Target Directory:** `layalin_app/` (alongside existing Node.js + PostgreSQL backend)

---

## 1. Intent & Why

Provide a unified native **Mobile & Desktop Flutter application** for **Layalin (`ليالي`)** serving all three user roles — **Customer (`customer`)**, **Staff (`staff`)**, and **Manager (`manager`)** — connected directly to the existing Node.js + PostgreSQL REST API (`/api/*`).

After signing in, each user is routed automatically to the workspace and permissions matching their account role, while preserving Layalin's Dark-stage & Warm-orange identity (`design-system/layalin/MASTER.md`), bilingual Arabic RTL / English LTR parity, and manager-controlled `portal_visibility` toggles.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Unified Role-Based App:** One Flutter codebase that authenticates against `/api/auth/login` and `/api/auth/register` and routes `customer`, `staff`, and `manager` accounts to their respective workspaces.
- **Full Feature Parity Across All 3 Portals:**
  - **Customer:** Browse events, gallery, venues, party offers, reviews; submit package or custom party bookings (chairs, sound, photography, equipment, promo codes via `/api/promos/validate`, manual deposit/full payment mode, draft PDF); buy/track event tickets (InstaPay screenshot, Fawry, Paymob hosted checkout, promo codes, loyalty points redemption & referral codes via `/api/loyalty/validate-referral`, Waitlist); view bookings, cancel bookings, view/download QR & summary PDFs, view Loyalty & Referral balance (`/api/loyalty/me`), read notifications, submit reviews.
  - **Staff:** View/create/decide bookings, issue & scan/verify QR guest passes (mobile camera QR + desktop manual/USB scanner fallback), manage party offers, CRM tasks/customers/interactions/reminders, Royal Gate quotes & orders, ticket desk collection & confirmation, personal performance/sales dashboard, notifications, and email sending — all gated dynamically by `portal_visibility.staff.*`.
  - **Manager:** Unrestricted access to all Staff modules plus manager-only modules: manager bookings/staff assignment/payments, price settings & chair style renaming, staff accounts & targets, customer accounts admin, gallery & venues CRUD, promos/reviews/cancellation policy/waitlist admin, ticket event settings & ticket register, full sales/profits dashboard & exports, CRM task assignment & reminder/sync triggers, manager account/audit logs, and `portal_visibility` toggles.
- **Responsive Mobile & Desktop UX:** Adaptive navigation (`NavigationBar` + `Drawer` on mobile `< 720dp`, persistent `NavigationRail` / sidebar + multi-column grids and wide tables on tablet/desktop `>= 720dp`), touch targets `>= 44×44`, and keyboard/mouse ergonomics on desktop.
- **Zero Backend Disruption:** Consume the existing Express `/api/*` endpoints using persistent session cookies (`layali_sid`) without modifying existing backend routes, database schemas, or Node.js tests.
- **Configurable Server Endpoint:** Allow switching the backend Base URL from the Login screen and Settings (stored locally) so mobile devices on LAN, emulators, desktop localhost, and production HTTPS servers all work seamlessly.

### Non-Goals
- Rewriting or modifying the existing Node.js backend, PostgreSQL schema, or web PWA (`public/`).
- Building a Flutter Web build (because browser-hosted Flutter Web hits `server.js` CORS/CSRF `Origin` checks and `HttpOnly` cookie restrictions). Target platforms are native Mobile (`android`, `ios`) and native Desktop (`windows`, `macos`, `linux`).
- Offline-first local database replication (data stays authoritative on PostgreSQL via `/api/*`; only session cookie, base URL, theme, and locale preferences persist locally).

### Anti-Goals
- Wrapping the HTML portals in a `WebView` (fails native desktop UX and hardware integration).
- Bypassing `requireRole` or `portal_visibility` checks in the UI (every disabled `client.*` or `staff.*` feature must stay hidden and unreachable, matching the web portals).
- Hardcoding `localhost` with no UI override (would break physical mobile testing over LAN or production).

---

## 3. Approaches Considered

1. **Approach 1 — Native Flutter App Consuming Existing `/api/*` Directly (Chosen)**
   - **How it works:** Flutter project in `layalin_app/` using `dio` + `dio_cookie_manager` + `PersistCookieJar` to persist the `layali_sid` session cookie across app restarts. Sends JSON requests without browser `Origin`/`Referer` headers (passing the existing `server.js` CSRF guard cleanly), uploads images as base64 Data URLs (`data:image/...;base64,...`), downloads binary QR PNGs / PDFs / Excel-CSV exports, and opens Paymob hosted checkout URLs natively.
   - **Trade-offs:** Requires implementing native Flutter screens for all three portals, and requires a configurable server URL in app settings. Keeps the tested Node.js backend completely untouched.
   - **Why chosen:** Delivers genuine native performance, desktop/mobile responsive layouts, hardware camera QR scanning, and native file/PDF handling with zero backend risk.

2. **Approach 2 — Hybrid Flutter WebView Shell**
   - **How it works:** Embeds `public/index.html`, `staff.html`, and `manager.html` inside WebViews.
   - **Trade-offs:** Fast initial build, but desktop WebView support in Flutter is inconsistent across Windows/Linux/macOS, and the UX feels like a wrapped browser tab rather than a native mobile & desktop app. Rejected.

3. **Approach 3 — Native Flutter App + Backend Token/CORS Refactor**
   - **How it works:** Same native Flutter UI, plus adding JWT/Bearer authentication and CORS headers to `server.js` and `middleware/auth.js`.
   - **Trade-offs:** Forces unnecessary changes onto a working, test-covered Node.js backend when native mobile & desktop HTTP clients already support `layali_sid` cookies directly. Rejected.

---

## 4. Constraints & Environment Reality

- **Backend Auth & CSRF (`server.js`, `middleware/auth.js`):**
  - Session token is issued via `Set-Cookie: layali_sid=<token>; HttpOnly; SameSite=Lax` (`7` days TTL).
  - `server.js` checks `Origin`/`Referer` on mutating `/api` requests only when those headers are present; native Dio requests omit them and succeed cleanly.
- **Image Uploads:** Backend endpoints (`/api/me/avatar`, `/api/gallery`, `/api/manager/venues`, InstaPay transfer proof on `/api/tickets`) expect base64 image Data URLs (`<= 6 MB`, JPEG/PNG/WebP/GIF).
- **Payments (Paymob / Fawry / InstaPay) & Loyalty/Referral Scope (Verified Against Backend & Web Frontend):**
  - **Ticket Checkout (`POST /api/tickets`):** Supports Paymob hosted checkout (returns `payment.redirectUrl` when Paymob is configured; opened in an in-app WebView on mobile or system browser via `url_launcher` on desktop, refreshing ticket status upon return), Fawry reference, and InstaPay transfer screenshot. Loyalty points redemption (`redeemPoints`) and friend referral codes (`referralCode`, validated via `POST /api/loyalty/validate-referral`) apply exclusively to Ticket purchases (`POST /api/tickets`, `POST /api/tickets/collect`), matching `routes/tickets.js` and `public/js/tickets.js`. Customer view also displays the read-only Loyalty Points & Referral Code card (`GET /api/loyalty/me`).
  - **Party Bookings (`POST /api/bookings`):** Supports Promo Codes (`GET /api/promos/validate`) and payment mode selection (deposit/full recorded by staff/manager), matching `public/js/pages/index.js`. Do **not** call `POST /api/bookings/:id/paymob-deposit` (unused in `public/` and references an unimplemented `paymob.createIntention` / `/api/webhooks/paymob` in the existing backend) under the zero-backend-changes scope.
- **Desktop & Mobile Toolchain Constraint (Observed on current Windows machine via `flutter doctor`):**
  - **Android SDK 37.0.0** and **Flutter 3.47.8 (Dart 3.13.7)** are installed and ready — `flutter analyze`, `flutter test`, and `flutter build apk` can run locally immediately.
  - **Visual Studio 2022** on this machine is currently missing the **"Desktop development with C++"** workload (MSVC C++ x64/x86 build tools, CMake, Windows 10 SDK). Therefore, `flutter create` can generate the `windows/` desktop platform target and desktop-responsive UI code, but compiling a native Windows `.exe` (`flutter build windows`) will remain blocked until the user installs that Visual Studio workload (or builds on a machine with it). Similarly, `ios`/`macos` builds require macOS/Xcode, and `linux` builds require a Linux host.

---

## 5. Architecture & Technical Decisions

### 5.1 Repository Layout (Builder Call)
Create a self-contained Flutter project at `layalin_app/` in the repository root, leaving all existing Node.js files intact:
```text
layalin_app/
  pubspec.yaml
  lib/
    main.dart
    app.dart
    core/
      config/         # Server URL storage, defaults, environment helpers
      network/        # Dio client, PersistCookieJar, API exception mapping
      theme/          # Dark/Light themes from MASTER.md + Cairo/Tajawal fonts
      l10n/           # Bilingual AR (RTL) / EN (LTR) strings & directionality
      auth/           # Auth state, user model, role & visibility providers
      widgets/        # AdaptiveShell, KpiCard, StatusBadge, PaginatedList, PdfViewer, ImagePickerField
    features/
      auth/           # Login, Register, Password Reset, Server URL config modal
      customer/       # Events & Home, Booking Form, Tickets & Waitlist, My Bookings & Notifications, Reviews
      staff/          # Staff Hub + Bookings/Offers/QR Scanner/CRM/Royal Gate/Tickets Desk/Performance/Email/Notifications
      manager/        # Manager Hub + Manager Bookings/Prices/Staff/Customers/Gallery&Venues/Promos&Reviews/Policy/Waitlist/Ticket Register/Sales Reports/Account/Audit Logs/Portal Visibility
  test/               # Unit & widget tests (auth routing, visibility gating, validators, responsive shell)
```

### 5.2 Key Packages (Builder Call)
- **State & Routing:** `flutter_riverpod`, `go_router`
- **Networking & Cookies:** `dio`, `dio_cookie_manager`, `cookie_jar`, `path_provider`
- **Persistence & Preferences:** `shared_preferences` (base URL, theme mode, locale)
- **UI & Typography:** `google_fonts` (Cairo / Tajawal, with clean fallback)
- **Media, QR & Files:** `image_picker`, `file_picker` (desktop image/file selection), `mobile_scanner` (mobile camera QR verification), `qr_flutter` (display pass QR), `printing` / `pdfx` or `open_filex` / `share_plus` (view/save/share server-generated PDFs & CSV exports), `url_launcher` + `webview_flutter` (Paymob checkout on mobile; external browser via `url_launcher` on desktop).

### 5.3 Design System & Bilingual Parity
Match `design-system/layalin/MASTER.md`:
- **Dark Mode (Default):** Canvas `#090812`, Surface `#14121E`, Subtle `rgba(255,255,255,0.05)`, Ink `#F8FAFC` / `#CBD5E1`, Accent `#EA580C` / `#FB923C`.
- **Light Mode:** Canvas `#F8FAFC`, Surface `#FFFFFF`, Subtle `#F1F5F9`, Ink `#0F172A` / `#475569`, Accent `#C2410C` / `#EA580C`.
- **Status Tokens:** Approved (`#6EE7B7`/`#065F46`), Review (`#7DD3FC`/`#075985`), Staff (`#FDE68A`/`#92400E`), Rejected (`#FCA5A5`/`#991B1B`).
- **Directionality:** Live switching between Arabic (`ar`, RTL) and English (`en`, LTR) using logical `EdgeInsetsDirectional` / `AlignmentDirectional`.

### 5.4 Adaptive Mobile & Desktop Shell
- **Breakpoint `< 720dp` (Mobile):** Top `AppBar` (brand mark, theme/lang toggle, server status/settings, avatar menu) + `NavigationBar` (up to 4–5 primary destinations per role) + `Drawer` for secondary modules (especially Staff 10 modules & Manager 16+ modules).
- **Breakpoint `>= 720dp` (Tablet / Desktop):** Persistent collapsible `NavigationRail` / sidebar listing all role-permitted sections with badges (e.g. unread notifications, pending bookings), multi-column KPI grids, split-pane detail views, and horizontal-scroll/paginated data tables.

### 5.5 Auth, Role Routing & Portal Visibility Enforcement
1. App startup reads saved `baseUrl` (defaulting to `http://10.0.2.2:3000` on Android, `http://localhost:3000` on Desktop/iOS) and calls `GET /api/auth/me` + `GET /api/portal-visibility`.
2. Unauthenticated users go to `/login` (with Login, Customer Sign-Up, Password Reset, and Server URL editor).
3. On login/session restore:
   - `customer` -> Customer Workspace (`/customer`), honoring `visibility.client.*` (`gallery`, `party_offers`, `booking`, `custom_booking`, `promo_code`, `my_bookings`, `reviews`).
   - `staff` -> Staff Workspace (`/staff`), honoring `visibility.staff.*` (`bookings`, `qr`, `offers`, `crm`, `quotes`, `quote_orders`, `reports`, `notifications`, `email`, `tickets`). Disabled modules are hidden from navigation, skipped on data refresh, and guarded in `GoRouter` redirect.
   - `manager` -> Manager Workspace (`/manager`), unrestricted access to all sections, including live control of `PUT /api/manager/portal-visibility`.
4. Any `401` response clears local session state and redirects to `/login`; any `403` visibility block triggers a visibility refresh and displays the server message.

---

## 6. Verification Strategy

- **Static Analysis & Unit/Widget Tests:** `flutter analyze` and `flutter test` covering:
  - API client & cookie session handling (mocked `Dio` adapter)
  - Role routing & `portal_visibility` gating for `customer`, `staff`, and `manager`
  - Validators (phone normalization, 4-part name/email/password rules matching `services/validation.js`)
  - Responsive layout switching (`< 720dp` mobile vs `>= 720dp` desktop) and AR/EN RTL/LTR directionality
- **Platform Build Checks:**
  - `flutter build apk --debug` (or `--release`) to verify Android build cleanly.
  - Windows desktop build (`flutter build windows`) verified if C++ Visual Studio workload is present; otherwise documented clearly for the user with exact steps to enable it.

---

## 7. Left to the Builder

- Exact Flutter package versions compatible with Flutter 3.47.8 / Dart 3.13.7 (`pubspec.yaml` resolution).
- Granular Dart DTO models for each `/api/*` endpoint (`Event`, `Booking`, `TicketOrder`, `CrmTask`, `CrmCustomer`, `Venue`, `RgCatalog`, `DashboardMetrics`, etc.) mapped directly against `routes/*.js` JSON responses.
- Pagination cursors (`?cursor=...&limit=...`), debounced search inputs, and error/loading/empty state widgets across every screen.
