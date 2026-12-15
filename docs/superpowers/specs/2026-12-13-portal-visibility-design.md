# Manager-Controlled Portal Visibility (Staff & Client) Design

## Intent

Give the manager a single control panel in the Manager Dashboard to globally show or hide sections and key action buttons across the Staff portal (`/staff`) and Client portal (`/`), enforced in both the browser UI and server APIs.

## Goals

- Persist global visibility toggles in the existing `app_settings` table under key `portal_visibility` as a JSON object with two groups: `staff` and `client`.
- Default every toggle to `true` (visible) and deep-merge stored values with `DEFAULT_VISIBILITY` so existing deployments and any future keys stay visible unless explicitly disabled.
- Add a new section in the Manager Dashboard (`public/manager.html`, card `16. التحكم في الظهور (Staff & Client)`, panel `visibility`) with on/off switches grouped into Staff and Client controls, a Save button, and a Reset-all-visible button.
- Enforce visibility in the Staff UI (`public/staff.html` / `public/js/pages/staff.js`): hide disabled cards in `#staff-cards`, hide their `[data-panel]` elements, prevent opening disabled panels via `#/<slug>` URL hash or back/forward navigation, and skip initial/refresh API fetches for disabled panels.
- Enforce visibility in the Client UI (`public/index.html` / `public/js/pages/index.js` / `public/js/party-offers.js` / `public/js/business-features.js`): hide disabled sections and action buttons cleanly, switch away from disabled views (`bookings-view` or `events-view`), and keep the page layout functional when any subset is hidden.
- Enforce visibility on backend routes via a shared service and middleware (`services/portal-visibility.js` and `middleware/visibility.js`) so requests to disabled features return HTTP `403`, while `manager` retains unrestricted access.
- Record an audit log entry (`services/audit.js`) whenever the manager updates portal visibility settings.

## Non-goals

- Per-user or per-staff-member visibility overrides (all toggles apply globally to every `staff` account or every `customer` account).
- Field-level hiding inside an enabled panel (only whole sections and top-level buttons).
- Hiding any panels or controls in the Manager portal (`/manager`).
- Blocking authentication, health, build-version, avatar, static asset, or payment webhook endpoints.

## Constraints

- Reuse `app_settings` (`key text PRIMARY KEY, value text NOT NULL DEFAULT '', updated_at timestamptz`) rather than creating a new table; merge safely on read so missing rows never fail.
- Never lock out `manager` accounts on shared endpoints (`requireRole('manager', 'staff')` or `requireRole('customer', 'staff', 'manager')`):
  - `staff.*` guards only apply when `req.user && req.user.role === 'staff'`.
  - `client.*` write guards only apply after authentication when `req.user && req.user.role === 'customer'` (`401` unauthenticated comes before `403` visibility).
  - `client.*` public read endpoints (`GET /api/gallery`, `GET /api/party-offers`, `GET /api/events`, `GET /api/reviews`, `GET /api/tickets/upcoming`) apply the `client.*` empty-result filter when `!req.user || req.user.role === 'customer'`, leaving `manager` and `staff` callers unaffected.
- Preserve existing CSRF origin checks, `requireRole` checks, and bilingual AR/EN support (`public/js/i18n.js`).
- Keep `GET /api/portal-visibility` fast and lightweight for `index.html`, `staff.html`, and `manager.html` to fetch on load, refresh, and window focus.

## Approaches

1. **UI + API Guard backed by `app_settings` (chosen):** Store `portal_visibility` JSON in `app_settings`, apply it in `staff.js` and `index.js`, and enforce the same flags on backend route handlers for `staff` and `customer`. Prevents bypassing hidden sections via direct `#hash` URLs or API requests while keeping `manager` unrestricted.
2. **UI-Only Toggle:** Store `portal_visibility` in `app_settings` and hide buttons/panels only in client-side JS. Simpler and leaves route files untouched, but users could still hit backend APIs directly. Rejected by the user in favor of Approach 1.

## Visibility Schema & Endpoints

### Default Visibility Shape (`services/portal-visibility.js`)

```json
{
  "staff": {
    "bookings": true,
    "qr": true,
    "offers": true,
    "crm": true,
    "quotes": true,
    "quote_orders": true,
    "reports": true,
    "notifications": true,
    "email": true,
    "tickets": true
  },
  "client": {
    "gallery": true,
    "party_offers": true,
    "booking": true,
    "custom_booking": true,
    "promo_code": true,
    "my_bookings": true,
    "reviews": true
  }
}
```

### API Endpoints (`routes/api.js`)

- `GET /api/portal-visibility`: returns `{ visibility: { staff: {...}, client: {...} } }` by merging the `portal_visibility` row in `app_settings` over `DEFAULT_VISIBILITY`. Invalid/corrupted JSON falls back safely to `DEFAULT_VISIBILITY`.
- `GET /api/manager/portal-visibility` (`requireRole('manager')`): returns `{ visibility }`.
- `PUT /api/manager/portal-visibility` (`requireRole('manager')`):
  - **Builder call:** Accepts full or partial `{ staff?: {...}, client?: {...} }` payloads, validates that the body is a plain object, each provided group is a plain object, every provided key exists in `DEFAULT_VISIBILITY[group]`, and every provided value is a strict boolean (`typeof v === 'boolean'`), rejecting invalid inputs with `400`.
  - Merges validated updates onto the **currently stored** `portal_visibility` (itself merged over `DEFAULT_VISIBILITY`), so partial updates preserve previously saved toggles rather than resetting omitted keys.
  - Persists JSON to `app_settings` (`ON CONFLICT (key) DO UPDATE`), records an audit log (`action: 'portal_visibility.update'`, `targetType: 'app_settings'`, `targetId: 'portal_visibility'`), and returns `{ visibility }`.

## Staff Key-to-UI & API Mapping

Each key maps 1-to-1 to a card/panel in `public/staff.html` (`[data-staff-open="<slug>"]` and `[data-panel="<slug>"]`, where `quote_orders` maps to `quote-orders`):

| Key | Staff Card / Panel | Guarded for `req.user.role === 'staff'` |
|---|---|---|
| `staff.bookings` | `1. الحجوزات` (`bookings`, including package selection/creation/editing `#staff-offer-form` and custom booking equipment inside `bookings`) | `GET /api/staff/bookings`, `POST /api/staff/bookings`, `POST /api/staff/bookings/:id/decision`, `POST /api/staff/bookings/:id/passes`, `POST /api/events`, `PUT /api/events/:id`, `DELETE /api/events/:id`, `POST /api/pdf/offer-draft`, `POST /api/event-equipment`, `PATCH /api/event-equipment/:slug` |
| `staff.qr` | `2. فحص وإصدار QR` (`qr`) | `POST /api/passes/verify` (`GET /api/passes/:id/qr.png` & `GET /api/passes/:id/pdf` remain allowed for `staff` if either `staff.qr` or `staff.bookings` is `true`) |
| `staff.offers` | `3. الحفلات` (`offers` — `#staff-party-offer-section`, `#staff-party-offers-card`, plus `#staff-party-offer-btn` inside `bookings`) | `POST /api/party-offers` |
| `staff.crm` | `4. الـ CRM وتقويم العمليات القادمة` (`crm`) | `GET /api/crm/tasks`, `PATCH /api/crm/tasks/:id/staff-update`, `GET /api/crm/tasks/:id/summary-pdf`, `GET/POST /api/crm/customers*`, `GET /api/bookings/:id/payments`, `GET/PATCH /api/crm/reminders*` |
| `staff.quotes` | `5. طلب مخصص وباقات رويال جيت` (`quotes`) | `GET /api/rg/catalog`, `POST/PATCH /api/rg/items*`, `POST /api/rg/packages`, `POST /api/rg/quote`, `POST /api/rg/quote-orders`, `POST /api/rg/quote/pdf` |
| `staff.quote_orders` | `6. سجل الحجوزات` (`quote-orders`) | `GET /api/rg/quote-orders`, `GET /api/rg/site-bookings` |
| `staff.reports` | `7. لوحة أدائي ومبيعاتي` (`reports`) | `GET /api/dashboard/me` |
| `staff.notifications` | `8. إشعارات الموظف من المدير` (`notifications`) | `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all` |
| `staff.email` | `9. إرسال بريد إلكتروني` (`email`) | `GET /api/emails/recipients`, `POST /api/emails/send` |
| `staff.tickets` | `10. حجز التذاكر` (`tickets`) | `GET /api/tickets/customers`, `POST /api/tickets/collect`, `POST /api/tickets/:id/confirm`, `GET /api/tickets/pending` |

### Staff Notes & Codebase-Verified Details

- In `public/staff.html`, package CRUD (`#staff-mode-offer-btn`, `#staff-offer-form`, `#staff-edit-pkg-btn`, `#staff-delete-pkg-btn`) and custom-booking conference equipment (`#staff-custom-pdf-extras` / `#staff-pdf-preset-builder` calling `/api/event-equipment*`) live inside `[data-panel="bookings"]`. Therefore `staff.bookings` owns `/api/events` package CRUD and `/api/event-equipment*` for `staff`, while `staff.offers` owns `party_offers` (`3. الحفلات`) and also hides `#staff-party-offer-btn` inside `bookings` when `staff.offers` is `false`.
- Shared read endpoints (`GET /api/events`, `GET /api/party-offers`, `GET /api/venues`, `GET /api/price-settings`, `GET /api/time-slots`, `GET /api/event-equipment`) remain readable for `staff` so any enabled panel works cleanly.
- When a `staff.*` flag is `false`, `staff.js` skips its initial and refresh fetches (`loadBookings`, `loadStaffCrmTasks`, `loadStaffReminders`, `loadNotifications`, `loadEmailData`, `staffPartyOffersCtrl.reload`, `LayaliRG.mount`, `LayaliTickets.mountDesk`).
- When all 10 staff panels are disabled, `#staff-cards` renders a clear empty-state notice (`لا توجد أقسام متاحة حالياً — تواصل مع المدير.`).

## Client Key-to-UI & API Mapping

| Key | Client UI Elements (`public/index.html`) | Guarded for `customer` / non-staff-or-manager callers |
|---|---|---|
| `client.gallery` | `#photos-gallery-card` (carousel of hall photos and upcoming party cards) | `GET /api/gallery` returns `{ photos: [] }` when `!req.user \|\| req.user.role === 'customer'`. |
| `client.party_offers` | `#party-offers-section` (and offer cards in the gallery carousel) | `GET /api/party-offers` returns `{ offers: [] }` when `!req.user \|\| req.user.role === 'customer'`. `POST /api/tickets` with `offerId` returns `403` for `customer` when `client.party_offers` is `false`. |
| `client.gallery` & `client.party_offers` (both `false`) | — | `GET /api/tickets/upcoming` returns `{ events: [] }` when `!req.user \|\| req.user.role === 'customer'`; `POST /api/tickets` (after `401` auth check) returns `403` for `customer`. |
| `client.booking` | `#booking-cta`, `#events-view` booking elements (`#events-grid`, `.ly-discover-bar`, `#booking-form-card`, package header/custom buttons), `[data-section="events-view"]`, `#open-booking-btn` | `POST /api/bookings` and `POST /api/bookings/:id/paymob-deposit` return `403` for `customer`; `GET /api/events` returns `{ events: [] }` when `!req.user \|\| req.user.role === 'customer'`. |
| `client.custom_booking` | `#open-custom-booking-btn`, `#sidebar-custom-booking-btn`, `#custom-booking-options` (force `bookingMode = 'package'` if `'custom'` was active) | `POST /api/bookings` with `bookingType === 'custom'` returns `403` for `customer`. |
| `client.promo_code` | Promo code input/button/message wrapper in `#booking-form` and in `tickets.js` customer ticket dialog | `GET /api/promos/validate` returns `403` for `customer`. Also in `POST /api/bookings` and `POST /api/tickets`, if `customer` supplies a non-empty `promoCode` while `client.promo_code` is `false`, return `403`. |
| `client.my_bookings` | `#nav-bookings-btn`, `#bookings-view` (if currently active when toggled off, switch away cleanly) | `GET /api/bookings/mine`, `GET /api/tickets/mine`, `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`, `GET /api/bookings/:id/summary-pdf`, `GET /api/passes/:id/qr.png`, `GET /api/passes/:id/pdf` return `403` for `customer`. |
| `client.reviews` | `#customer-reviews-section` | `POST /api/reviews` returns `403` for `customer`; `GET /api/reviews` returns `{ reviews: [], count: 0, averageRating: 0 }` when `!req.user \|\| req.user.role === 'customer'`. |

### Important Implementation Calls

1. **Client `party_offers` vs `booking` independence (Builder call):** Currently `#party-offers-section` lives inside `#events-view` in `public/index.html`. Move `#party-offers-section` directly above `#booking-cta` / outside `#events-view` (or wrap only the booking/package parts in `#events-view`) so hiding `client.booking` never hides `client.party_offers`.
2. **Bookable `#party-offers-section` when `client.gallery` is `false` (Builder call):** Currently only carousel cards in `#photos-gallery-card` open `LayaliTickets.openOfferBooking`. Add an "احجز تذكرة" button to public cards rendered by `party-offers.js` (`mountPublic`) that calls `window.LayaliTickets.openOfferBooking(offer)` so party offer tickets remain purchasable even if `client.gallery` is hidden.
3. **Carousel interaction:** In `index.js`, `loadCarouselHighlights()` pulls from `/api/party-offers`, `/api/events`, and `/api/gallery`. Skip loading when `client.gallery` is `false`; when `client.gallery` is `true` and `client.party_offers` is `false`, skip party-offer slides in the carousel; when `client.booking` is `false`, skip legacy event slides in the carousel.
4. **Middleware design (`middleware/visibility.js`):**
   - `requireVisibility(group, key)` and helper `isVisibleForRequest(req, group, key)`: reads from `services/portal-visibility.js` directly from `app_settings` (single PK query, zero cross-process stale cache risk) and returns `403` `{ error: 'هذا القسم غير متاح حالياً بقرار الإدارة.' }` when blocked.
   - `POST /api/tickets` continues checking `if (!req.user)` (`401`) first, then applies `client` visibility guards when `req.user.role === 'customer'`.
5. **Live/Refresh sync:** `staff.js` and `index.js` fetch `/api/portal-visibility` on `DOMContentLoaded` and re-apply visibility on manual refresh or window `focus`.
6. **Manager UI (`manager.html` / `manager.js`):**
   - Add card `16. التحكم في الظهور (Staff & Client)` (`data-mgr-open="visibility"`) in `#mgr-cards`.
   - Inside `[data-panel="visibility"]`, render two side-by-side cards (`.split-grid`): **بوابة الموظف (Staff)** (10 switches) and **صفحة العميل (Client)** (7 switches), with Arabic labels (+ i18n English entries in `public/js/i18n.js`), "إظهار الكل" / "حفظ الإعدادات" buttons, and toast/alert feedback.

## Open to the Implementer

- Exact CSS styling of the toggle switch rows in `public/css/styles.css` (reusing existing card/toggle/pill patterns).
- Exact wording of Arabic/English error messages and i18n dictionary keys.
