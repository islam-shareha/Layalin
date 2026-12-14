# Layalin Flutter App (`layalin_app`)

Unified native Mobile (Android) and Desktop (Windows) client for **Layalin (`ليالين`)**, connecting Customer, Staff, and Manager portals to the existing Node.js + PostgreSQL backend (`/api/*`).

## Directory Structure

```text
layalin_app/
├── lib/
│   ├── main.dart                     # App entrypoint, persistent CookieJar & Riverpod setup
│   ├── app.dart                      # LayalinApp root MaterialApp.router & shell overrides
│   ├── core/                         # Shared infrastructure, localization, theme & widgets
│   │   ├── auth/                     # AuthController, User/Visibility models, VisibilityController
│   │   ├── config/                   # ServerConfig URL persistence & defaults
│   │   ├── l10n/                     # AppStrings (AR/EN) & LocaleNotifier
│   │   ├── network/                  # Dio ApiClient, ApiException, Riverpod providers
│   │   ├── router/                   # GoRouter role guards & redirects
│   │   ├── theme/                    # LayalinColors, typography (Cairo) & themeModeProvider
│   │   ├── utils/                    # Validation rules & image magic-byte Data URL encoder
│   │   └── widgets/                  # AdaptiveShell, AsyncStateView, ImagePickerField, KpiCard, PdfDownloadButton, StatusBadge
│   └── features/
│       ├── auth/presentation/        # LoginScreen, RegisterSheet, PasswordResetDialog, ServerUrlDialog
│       ├── customer/                 # data/, models/, presentation/ (Discovery, Party Booking, Tickets, Paymob, My Bookings, Reviews)
│       ├── staff/                    # data/, models/, presentation/ (Bookings, QR Scanner, Offers, CRM, Royal Gate, Quotes, Tickets Desk, Reports)
│       └── manager/                  # data/, models/, presentation/ (Bookings Control, Prices & Venues, Staff/Customers/Policy, Content, Sales Reports, Account/Audit/Visibility)
└── test/
    ├── widget_test.dart              # Root LayalinApp smoke test
    ├── core/                         # AdaptiveShell, ApiClient, Auth/Router, ImagePickerField, ServerConfig, Theme/Locale, Validators tests
    └── features/                     # Customer booking & tickets, Staff core & operations, Manager portal tests
```

## Server Configuration

- Default backend URLs:
  - **Android Emulator:** `http://10.0.2.2:3000`
  - **Desktop / Physical Devices on LAN:** `http://localhost:3000` or `http://<YOUR_LAN_IP>:3000`
- You can inspect or change the Server URL at runtime from the **Server Settings** icon in the Login screen or inside the top app bar of any portal. Changes persist locally via `SharedPreferences`.

## Verification & Build Commands

Run commands from inside `layalin_app/`:

```powershell
# Format & static analysis
dart format lib test
dart analyze lib test

# Full automated widget & unit test suite
flutter test --timeout=20s

# Android debug APK
flutter build apk --debug

# Windows desktop build (requires Visual Studio "Desktop development with C++")
flutter build windows --debug
```
