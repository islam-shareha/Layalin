# Party Booking Prototype Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a complete Arabic RTL multi-page HTML/CSS/JavaScript prototype for a party booking system covering 4 roles (Requester, Regular User QR Login, Staff Organizer, Manager Approver) backed by shared `localStorage`.

**Architecture:** Five separate HTML pages (`index.html`, `book.html`, `qr-login.html`, `staff.html`, `manager.html`) share a common stylesheet (`css/styles.css`) and classic deferred scripts (`js/store.js`, `js/qr.js`, `js/nav.js`) attached to `window.*` namespaces (and conditionally exported via `module.exports` for Node unit tests). All state persists in `localStorage` under `party_booking_prototype_v1` with pre-seeded demo bookings across every status.

**Tech Stack:** HTML5, CSS3, Vanilla ES6+ JavaScript (classic `<script defer>`), built-in `node:test` for unit tests, Python `http.server` + browser verification for end-to-end UI checks.

**Spec:** `docs/superpowers/specs/2026-12-01-party-booking-prototype-design.md`

## Global Constraints
- Pure HTML5, CSS3, and Vanilla JavaScript only — no build step, no Node server required to run the app, and no external CDN dependencies for core features (QR generation must work 100% offline).
- Never use `<script type="module">` so all pages run without CORS errors when opened directly via `file://` or served via `http://localhost`.
- Full Arabic RTL (`lang="ar"`, `dir="rtl"`), responsive from `375px` mobile to desktop.
- All state lives in `localStorage` under key `party_booking_prototype_v1` with realistic pre-seeded Arabic demo bookings.
- Native `BarcodeDetector` is used for live camera / image-upload QR scanning when supported, with 1-click demo QR simulation and manual token entry guaranteed in all browsers and on `file://`.

## Review Focus
- Booking guest count exceeding hall capacity (`guestCount > hall.capacity`) must be rejected cleanly in `createBooking()` and blocked in the UI.
- Hall + date + timeSlot conflict detection (`findHallConflict`) must detect active `ready_for_manager` / `approved` collisions, ignore `rejected` orders, and exclude `excludeBookingId`.
- QR login (`checkInWithQr`) must reject tokens for `pending_staff`, `ready_for_manager`, `rejected`, or unknown codes with an actionable Arabic reason without setting an active `qr_user` session.
- Missing `BarcodeDetector` or unavailable `navigator.mediaDevices` (e.g., `file://` or desktop without camera) must degrade gracefully without uncaught exceptions.
- User-entered strings (`customerName`, `partyTitle`, `notes`, `attendeeName`) must be escaped with `escapeHtml()` before any `innerHTML` rendering.

---

## File Structure
- `css/styles.css`: Visual design tokens (`#F7F4EE`, `#FFFFFF`, `#16211E`, `#1B4D3E`, `#B8862D`), Arabic RTL layout, navbar, forms, badges, QR pass cards, print rules.
- `js/store.js`: `window.PartyStore` data model, seed data, `localStorage` persistence, booking/staff/manager/QR workflow logic.
- `js/qr.js`: `window.PartyQR` self-contained QR Version 1–4 Byte-mode matrix generator, SVG/Canvas renderer, and `BarcodeDetector` helper.
- `js/nav.js`: `window.PartyUI` shared top navbar, toast notifications, `escapeHtml`, currency/date formatters, role auth helpers.
- `index.html` + `js/pages/index.js`: Main portal, live KPIs, 4 role cards, quick Staff/Manager login, reset demo data.
- `book.html` + `js/pages/book.js`: Booking request form, live price & capacity validation, "طلباتي" list with QR pass display.
- `qr-login.html` + `js/pages/qr-login.js`: Regular user QR login (camera, image upload, demo pass simulator, manual token), event pass & check-in log.
- `staff.html` + `js/pages/staff.js`: Staff login gate, status tabs, conflict alerts, hall/price/checklist/notes editor, submit to manager.
- `manager.html` + `js/pages/manager.js`: Manager login gate, KPI strip, order inspection, approve (+ QR generation) / reject (with reason).
- `tests/store.test.js` & `tests/qr.test.js`: Automated Node unit tests (`node --test`).

---

### Task 1: Core Data Store & Workflow State Machine

**Files:**
- Create: `js/store.js`
- Test: `tests/store.test.js`

**Interfaces:**
- Produces on `window.PartyStore` (and `module.exports`):
  - `STORAGE_KEY`, `HALLS`, `ADDONS`, `TIME_SLOTS`, `PARTY_TYPES`, `STATUS_META`
  - `loadState()`, `saveState(state)`, `resetDemoData()`
  - `getSession()`, `setSession(role, displayName, qrBookingId = null)`, `logout()`
  - `listBookings(statusFilter = 'all')`, `getBookingById(id)`, `getBookingByQrToken(token)`
  - `calculateEstimatedPrice(hallId, addonIds)` -> `number`
  - `findHallConflict(hallId, eventDate, timeSlot, excludeBookingId = null)` -> `booking | null`
  - `createBooking(payload)` -> `{ ok, booking?, error? }`
  - `organizeBooking(id, orgPayload)` -> `{ ok, booking?, error? }`
  - `updateApprovedPrep(id, checklist, notes)` -> `{ ok, booking?, error? }`
  - `decideBooking(id, decision, note, decidedBy)` -> `{ ok, booking?, error? }`
  - `checkInWithQr(qrToken, attendeeName)` -> `{ ok, booking?, reason? }`
  - `getStats()` -> `{ total, pending_staff, ready_for_manager, approved, rejected, approvedRevenue }`

- [ ] **Step 1: Write failing unit tests in `tests/store.test.js`**

Write tests with a mock `global.localStorage` covering:
- `test_seed_data_initializes_all_statuses`: fresh `loadState()` seeds 5 bookings spanning `pending_staff`, `ready_for_manager`, `approved`, `rejected`, plus 3 halls (`pearl` 400, `jasmine` 180, `terrace` 120).
- `test_create_booking_validates_capacity_and_computes_price`: rejects `guestCount: 250` on `jasmine` (`capacity: 180`), accepts `guestCount: 150` on `jasmine` with `['decor', 'catering']` and sets `status: 'pending_staff'`.
- `test_hall_conflict_detection`: `findHallConflict` returns an existing `approved` or `ready_for_manager` booking on the same hall/date/timeSlot, ignores `rejected` and `excludeBookingId`.
- `test_staff_organize_and_manager_approve_generates_qr`: `organizeBooking` moves `pending_staff` -> `ready_for_manager`; `decideBooking(..., 'approved', ...)` moves to `approved` and sets non-empty `qrToken` matching `/^EVT-2026-\d+$/`; `decideBooking(..., 'rejected', 'السبب', ...)` sets `rejected` with note.
- `test_qr_checkin_rejects_non_approved_and_logs_approved`: `checkInWithQr` fails for `pending_staff`, `ready_for_manager`, `rejected`, and `'UNKNOWN'`; succeeds for `approved`, appends entry to `checkIns`, and updates `session.role === 'qr_user'`.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test tests/store.test.js`
Expected: FAIL with module not found (`Cannot find module '../js/store.js'`).

- [ ] **Step 3: Implement `js/store.js`**

Implement `window.PartyStore` inside an IIFE that attaches to `window.PartyStore` (when `window` exists) and exports via `module.exports` (when `module` exists). Include:
- `HALLS`: `pearl` (قاعة اللؤلؤ الكبرى, 400, 18000), `jasmine` (قاعة الياسمين, 180, 10000), `terrace` (التراس المفتوح, 120, 7500).
- `ADDONS`: `decor` (ديكور وتنسيق زهور, 3500), `catering` (بوفيه ضيافة فاخر, 5000), `photo` (تصوير فوتوغرافي وفيديو, 2500), `audio` (نظام صوتيات وDJ, 2000).
- 5 rich Arabic seed bookings (`REQ-101` approved with `EVT-2026-101`, `REQ-102` approved with `EVT-2026-102`, `REQ-103` `ready_for_manager`, `REQ-104` `pending_staff`, `REQ-105` `rejected`).
- Full validation in `createBooking`, `organizeBooking`, `decideBooking`, and `checkInWithQr`.

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/store.test.js`
Expected: PASS (5/5 tests passing).

---

### Task 2: Self-Contained Pure-JS QR Generator & Scanner Helper

**Files:**
- Create: `js/qr.js`
- Test: `tests/qr.test.js`

**Interfaces:**
- Produces on `window.PartyQR` (and `module.exports`):
  - `encodeMatrix(text)` -> `{ size: number, modules: boolean[][] }` (Standard QR Code Byte-mode Versions 1–4, ECC level M, with finder/timing/alignment patterns, Reed-Solomon GF(256) ECC, mask pattern selection, and format info so real QR scanners & `BarcodeDetector` can read it).
  - `renderQrSvg(text, sizePx = 180)` -> `string` (complete `<svg>` markup with quiet zone).
  - `renderQrCanvas(canvasEl, text, sizePx = 180)` -> `void`
  - `isBarcodeDetectorSupported()` -> `boolean`
  - `decodeQrFromSource(imageOrVideoSource)` -> `Promise<{ ok: boolean, rawValue?: string, errorCode?: string }>`

- [ ] **Step 1: Write failing unit tests in `tests/qr.test.js`**

Test:
- `test_encode_matrix_dimensions_and_finders`: `encodeMatrix('EVT-2026-101')` returns `size === 21` (Version 1) or `25` (Version 2) with 7x7 finder pattern corners set properly (`modules[0][0] === true`, `modules[1][1] === false`, `modules[3][3] === true`, and dark module at `modules[size - 8][8] === true`).
- `test_encode_matrix_handles_longer_tokens`: `encodeMatrix('EVT-2026-101|REQ-101')` succeeds cleanly with valid square boolean matrix and throws or safely sizes up to Version 4 (capacity >= 62 bytes at ECC M).
- `test_render_qr_svg_contains_svg_and_rects`: `renderQrSvg('EVT-2026-101', 200)` returns string starting with `<svg`, `width="200"`, `height="200"`, and `<rect` elements.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test tests/qr.test.js`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `js/qr.js`**

Implement compact standard QR Code generator (Byte mode, ECC Level M, Versions 1–4 supporting up to 62 ASCII bytes, GF(256) polynomial `0x11d` Reed-Solomon generator, best mask penalty scoring, 15-bit BCH format info), plus SVG/Canvas rendering and safe `BarcodeDetector` wrapper (`try/catch`, checking `'BarcodeDetector' in window`).

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/qr.test.js`
Expected: PASS (3/3 tests passing).

---

### Task 3: Shared Design System CSS & UI/Navigation Helpers

**Files:**
- Create: `css/styles.css`
- Create: `js/nav.js`

**Interfaces:**
- Consumes: `window.PartyStore`
- Produces on `window.PartyUI`:
  - `escapeHtml(str)` -> `string`
  - `formatCurrency(amount)` -> `string` (e.g. `28,500 ج.م`)
  - `formatDateAr(isoString)` -> `string`
  - `renderNavbar(activePage)` -> renders shared top navigation into `#app-navbar` with links to `index.html`, `book.html`, `qr-login.html`, `staff.html`, `manager.html`, active role badge, and logout/switch control.
  - `renderStatusBadge(status)` -> `string` HTML badge
  - `showToast(message, type = 'info')` -> transient accessible toast banner

- [ ] **Step 1: Create `css/styles.css`**

Define the palette tokens (`--bg-canvas: #F7F4EE`, `--bg-surface: #FFFFFF`, `--ink-primary: #16211E`, `--accent-primary: #1B4D3E`, `--accent-gold: #B8862D`, semantic status tokens), `Cairo` font stack (`'Cairo', 'Tajawal', 'Segoe UI', Tahoma, sans-serif`), RTL layout grid classes (`.container`, `.split-grid`, `.kpi-grid`, `.card`, `.btn`, `.badge`, `.navbar`, `.qr-pass-card`, `.checklist`, `.toast-container`, `@media print` for printing QR passes, and mobile `@media (max-width: 860px)` rules). Ensure visible `:focus-visible` outlines and accessible contrast.

- [ ] **Step 2: Create `js/nav.js`**

Implement `window.PartyUI` with `escapeHtml`, `formatCurrency`, `formatDateAr`, `renderStatusBadge`, `showToast`, and `renderNavbar(activePage)` including a working logout button that calls `PartyStore.logout()` and refreshes the page/nav.

- [ ] **Step 3: Verify JS syntax with Node check**

Run: `node --check js/nav.js`
Expected: exit code 0.

---

### Task 4: Main Portal & Role Entry Page (`index.html`)

**Files:**
- Create: `index.html`
- Create: `js/pages/index.js`

**Interfaces:**
- Consumes: `PartyStore`, `PartyUI`

- [ ] **Step 1: Create `index.html`**

Arabic RTL document (`dir="rtl"`, `lang="ar"`) linking `css/styles.css` and deferred scripts `js/store.js`, `js/nav.js`, `js/pages/index.js`. Include `#app-navbar`, hero welcome header, live KPI summary strip (`#portal-kpis`), 4 role cards (Requester -> `book.html`, Regular User QR Login -> `qr-login.html`, Staff -> `staff.html`, Manager -> `manager.html`) with quick demo sign-in buttons, and a "إعادة ضبط البيانات التجريبية" button (`#reset-demo-btn`).

- [ ] **Step 2: Create `js/pages/index.js`**

Render live stats from `PartyStore.getStats()`, handle quick role session shortcuts (setting session role before navigating to `staff.html` or `manager.html`), and wire `#reset-demo-btn` with confirmation + toast feedback.

- [ ] **Step 3: Verify syntax**

Run: `node --check js/pages/index.js`
Expected: exit code 0.

---

### Task 5: Customer Party Booking & My-Orders QR Pass Page (`book.html`)

**Files:**
- Create: `book.html`
- Create: `js/pages/book.js`

**Interfaces:**
- Consumes: `PartyStore`, `PartyQR`, `PartyUI`

- [ ] **Step 1: Create `book.html`**

Arabic RTL document with `#app-navbar` and asymmetric 2-column layout:
- Left/Main column: Booking request form (`#booking-form`) with customer name, phone, party title, party type select, event date (min today or valid date), time slot select, guest count, hall selector cards/radios (showing capacity & base price), add-on checkboxes, live capacity warning (`#capacity-warning`), live estimated price (`#price-preview`), and submit button `"إرسال طلب الحجز"`.
- Side/Lower column: `"طلباتي وحالة الحجوزات"` with search input (`#orders-search`) + status filter (`#orders-filter`) and `#my-bookings-list`.

- [ ] **Step 2: Create `js/pages/book.js`**

Implement dynamic hall/addon rendering, live `calculateEstimatedPrice` & capacity check (`guestCount > hall.capacity` disables submit or shows clear inline error), `PartyStore.createBooking(...)` on submit with `PartyStore.setSession('requester', customerName)`, and rendering of `#my-bookings-list` showing status badges, staff/manager notes, and for `approved` bookings: rendered `PartyQR.renderQrSvg(booking.qrToken, 160)`, token copy button, and direct link `qr-login.html?token=${encodeURIComponent(booking.qrToken)}` (`"تجربة مسح الـ QR"`).

- [ ] **Step 3: Verify syntax**

Run: `node --check js/pages/book.js`
Expected: exit code 0.

---

### Task 6: Regular User QR Login & Event Check-in Page (`qr-login.html`)

**Files:**
- Create: `qr-login.html`
- Create: `js/pages/qr-login.js`

**Interfaces:**
- Consumes: `PartyStore`, `PartyQR`, `PartyUI`

- [ ] **Step 1: Create `qr-login.html`**

Arabic RTL document with `#app-navbar` and two mutually exclusive views (`#qr-scanner-view` and `#qr-session-view`):
- `#qr-scanner-view`: optional attendee name input (`#qr-attendee-name`), 3 input methods:
  1. Camera live scan (`#start-camera-btn`, `#stop-camera-btn`, `<video id="qr-video">`, `#camera-status-msg`)
  2. Upload QR image (`#qr-file-input`)
  3. Manual token form (`#manual-qr-form`, `#qr-token-input`) + quick demo approved passes container (`#demo-qr-passes`)
- `#qr-error-box` for clear rejection messages (e.g. pending/rejected/unknown).
- `#qr-session-view`: Authenticated user Event Pass showing party title, hall, date/time, organizer checklist readiness summary, check-in confirmation badge, attendance history for that event, and `"تسجيل خروج"` button.

- [ ] **Step 2: Create `js/pages/qr-login.js`**

Implement:
- Auto-restore active `qr_user` session if `session.role === 'qr_user'` and `session.qrBookingId` exists.
- Pre-fill `#qr-token-input` if `?token=` query param is present.
- Render clickable approved booking QR cards in `#demo-qr-passes` (with mini `PartyQR.renderQrSvg`) so anyone can test scanning in 1 click.
- Implement safe camera start/stop (`navigator.mediaDevices?.getUserMedia` + `requestAnimationFrame` loop calling `PartyQR.decodeQrFromSource`) and image upload decoding via `createImageBitmap` + `PartyQR.decodeQrFromSource`, gracefully explaining when `BarcodeDetector` or camera is unavailable (such as `file://` or unsupported browsers).
- Call `PartyStore.checkInWithQr(token, attendeeName)` on scan/submit and transition cleanly to `#qr-session-view` or display `#qr-error-box`.

- [ ] **Step 3: Verify syntax**

Run: `node --check js/pages/qr-login.js`
Expected: exit code 0.

---

### Task 7: Staff Order Organization Dashboard (`staff.html`)

**Files:**
- Create: `staff.html`
- Create: `js/pages/staff.js`

**Interfaces:**
- Consumes: `PartyStore`, `PartyUI`

- [ ] **Step 1: Create `staff.html`**

Arabic RTL document with `#app-navbar`, staff login gate (`#staff-login-gate` with coordinator name / PIN `1234` + `"دخول سريع كموظف"` button), and `#staff-workspace` containing:
- Filter tabs (`pending_staff`, `ready_for_manager`, `approved`, `rejected`, `all`) with live counts.
- Order list (`#staff-orders-list`) and sticky organization panel (`#staff-detail-panel`).

- [ ] **Step 2: Create `js/pages/staff.js`**

Implement staff auth gate, tab filtering, order selection, hall conflict alert (`PartyStore.findHallConflict`), editable hall select (checking capacity), final price input, 4-item preparation checklist (`venue`, `decor`, `catering`, `audio`), staff notes, `"حفظ التنظيم وإرسال للمدير"` (`PartyStore.organizeBooking`), and for `approved` orders: `"تحديث حالة التحضير"` (`PartyStore.updateApprovedPrep`) + live check-in count & list.

- [ ] **Step 3: Verify syntax**

Run: `node --check js/pages/staff.js`
Expected: exit code 0.

---

### Task 8: Manager Review & Approve/Reject Dashboard (`manager.html`) + End-to-End Verification

**Files:**
- Create: `manager.html`
- Create: `js/pages/manager.js`

**Interfaces:**
- Consumes: `PartyStore`, `PartyQR`, `PartyUI`

- [ ] **Step 1: Create `manager.html`**

Arabic RTL document with `#app-navbar`, manager login gate (`#manager-login-gate` with manager name / PIN `1234` + `"دخول سريع كمدير"` button), and `#manager-workspace` containing:
- Executive KPI strip (`#manager-kpis`).
- Filter tabs (`ready_for_manager` default, `pending_staff`, `approved`, `rejected`, `all`).
- Order queue (`#manager-orders-list`) and sticky decision panel (`#manager-detail-panel`).

- [ ] **Step 2: Create `js/pages/manager.js`**

Implement manager auth gate, KPI rendering, full order review (customer info + staff checklist progress + staff notes + warning if `pending_staff` hasn't been organized yet + hall conflict indicator), `"موافقة وتوليد QR Code"` (`PartyStore.decideBooking(id, 'approved', note, managerName)`), `"رفض الطلب"` (requires/uses rejection note -> `PartyStore.decideBooking(id, 'rejected', note, managerName)`), and immediate display of the generated SVG QR Code upon approval.

- [ ] **Step 3: Run all unit tests and syntax checks**

Run:
- `node --test tests/store.test.js tests/qr.test.js`
- `node --check js/store.js js/qr.js js/nav.js js/pages/index.js js/pages/book.js js/pages/qr-login.js js/pages/staff.js js/pages/manager.js`
Expected: All tests pass and all syntax checks exit 0.

- [ ] **Step 4: End-to-end browser verification**

Serve the workspace via `python -m http.server` on an ephemeral port and verify all 5 pages via headless/browser inspection:
1. Open `index.html`, verify KPIs and role navigation.
2. On `book.html`, submit a new party booking (and test capacity rejection), verify it appears in "طلباتي" as `بانتظار تنظيم الموظف`.
3. On `staff.html`, log in, organize the new booking, and submit to manager (`جاهز للمدير`).
4. On `manager.html`, log in, approve the booking (confirm QR Code renders) and test rejecting another booking with a reason.
5. On `qr-login.html`, scan/select the newly approved booking's QR token, confirm regular user logs in and check-in counter increments; test entering a rejected/pending token and confirm clean error message.
6. Check zero console errors and responsive layout on desktop & mobile viewport.
