# Layalin Flutter App (`layalin_app`)

Unified native Mobile (Android) and Desktop (Windows) client for **Layalin (`ليالين`)**, connecting Customer, Staff, and Manager portals to the existing Node.js + PostgreSQL backend (`/api/*`).

## Server Configuration

- Default backend URLs:
  - **Android Emulator:** `http://10.0.2.2:3000`
  - **Desktop / Physical Devices on LAN:** `http://localhost:3000` or `http://<YOUR_LAN_IP>:3000`
- You can inspect or change the Server URL at runtime from the **Server Settings** icon in the Login screen or inside the top app bar of any portal. Changes persist locally via `SharedPreferences`.

## Implemented Portals

- **Auth & Router (`lib/core/auth/`, `lib/core/router/`):** Cookie-based session (`sid`), bilingual AR (RTL default) / EN (LTR) localization, Light/Dark themes, GoRouter role redirection (`/customer`, `/staff`, `/manager`), automatic `401` logout and `403` visibility refresh, password reset via 6-digit code, and profile avatar upload (6 MB max, magic-byte validation).
- **Customer Portal (`lib/features/customer/`):** Events/packages discovery, gallery, party offers, package & custom venue booking with availability checks, promo & referral codes, loyalty balance, standalone ticket booking + waitlist, Paymob checkout WebView/browser launch & payment verification, pass QR cards & PDF export, cancellation preview & execution, and verified reviews.
- **Staff Portal (`lib/features/staff/`):** Dynamically gated by `PortalVisibility.staff` flags (empty-state safe when all modules disabled): Booking approvals & QR pass issuance, QR camera + USB/manual scanner, Party Offers manager, Notifications & Email center, CRM tasks/customers/reminders, Royal Gate custom quote calculator & PDF export, Quote Orders & Site Bookings view, Tickets Desk (`Cash`, `Fawry`, `InstaPay` — Paymob intentionally excluded at desk collection), and Staff Performance KPIs + attendance exports.
- **Manager Portal (`lib/features/manager/`):** Unrestricted access to Manager Booking Controls (decisions with `allowConflict`, staff assignment, payment ledger), Chair Prices & Venues + Royal Gate Admin Catalog, Staff Accounts & Monthly Targets + Customer Accounts & Cancellation Policy, Gallery/Promos/Reviews Moderation, Sales Analytics Dashboard (PDF/CSV/Excel exports) + Ticket Waitlist/Lookup, Audit Logs, Manager Account settings, live Portal Visibility toggles, and reused Staff tools.

## Verification & Build Commands

Run commands from inside `layalin_app/`:

```powershell
# Static analysis
flutter analyze

# Full automated widget & unit test suite
flutter test --timeout=20s

# Android debug APK
flutter build apk --debug

# Windows desktop build (requires Visual Studio "Desktop development with C++")
flutter build windows --debug
```
