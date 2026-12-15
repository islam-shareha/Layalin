# Manager-Controlled Portal Visibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable the manager to globally toggle visibility of Staff portal panels and Client portal sections/buttons from the Manager Dashboard, enforced in both the browser UI and backend APIs.

**Architecture:** Store visibility toggles as JSON in `app_settings` (`key = 'portal_visibility'`), read/validated/merged via `services/portal-visibility.js`, enforced on Express routes via `middleware/visibility.js`, managed in a new Manager Dashboard panel (`visibility`), and applied dynamically in `staff.js` and `index.js` (plus `party-offers.js` and `tickets.js`).

**Tech Stack:** Node.js, Express 4, PostgreSQL (`pg`), `node:test` + `node:assert/strict`, Vanilla JS, HTML/CSS.

**Spec:** [2026-12-13-portal-visibility-design.md](file:///c:/Users/Islam/Desktop/layalin/docs/superpowers/specs/2026-12-13-portal-visibility-design.md)

## Global Constraints

- Persist configuration in existing `app_settings` table under key `'portal_visibility'`; all flags default to `true`.
- Never block `manager` role on any endpoint; `staff.*` guards apply only when `req.user && req.user.role === 'staff'`; `client.*` write guards apply after `401` authentication when `req.user && req.user.role === 'customer'`.
- Public read endpoints (`GET /api/gallery`, `GET /api/party-offers`, `GET /api/events`, `GET /api/reviews`, `GET /api/tickets/upcoming`) return empty payloads when disabled for `!req.user || req.user.role === 'customer'`, leaving `manager` and `staff` unaffected.
- Reject non-object or non-boolean or unknown-key payloads on `PUT /api/manager/portal-visibility` with HTTP `400`; partial updates merge onto the currently stored visibility state (merged over `DEFAULT_VISIBILITY`).
- Preserve existing CSRF checks, `requireRole`, `recordAudit` (`portal_visibility.update`), and bilingual AR/EN support (`public/js/i18n.js`).

## Review Focus

- Corrupted or empty JSON in `app_settings` (`portal_visibility`) must gracefully fall back to `DEFAULT_VISIBILITY` instead of crashing `GET /api/portal-visibility` or route guards.
- Direct URL hash navigation (`staff.html#/crm`) or browser history `popstate` when a panel is disabled must not reveal the hidden panel or trigger its API calls.
- Partial `PUT /api/manager/portal-visibility` (e.g., updating only `{ client: { reviews: false } }`) must preserve previously saved `staff` and other `client` toggles.
- Turning off `client.booking` while leaving `client.party_offers` enabled must still display `#party-offers-section` and allow booking party-offer tickets from it even if `client.gallery` is also disabled.
- Unauthenticated `POST /api/tickets` must still return `401` before any `403` visibility check, and `customer` sending a non-empty `promoCode` to `POST /api/bookings` or `POST /api/tickets` when `client.promo_code` is `false` must return `403`.

---

### Task 1: Visibility Service, Middleware & Settings Endpoints

**Files:**
- Create: `services/portal-visibility.js`
- Create: `middleware/visibility.js`
- Modify: `routes/api.js:440-475`
- Test: `tests/portal-visibility.test.js`

**Interfaces:**
- Produces (`services/portal-visibility.js`):
  - `PORTAL_VISIBILITY_KEY` (`'portal_visibility'`)
  - `DEFAULT_VISIBILITY` (`{ staff: { bookings, qr, offers, crm, quotes, quote_orders, reports, notifications, email, tickets }, client: { gallery, party_offers, booking, custom_booking, promo_code, my_bookings, reviews } }` — all `true`)
  - `mergeVisibility(raw: object) -> { staff: Record<string, boolean>, client: Record<string, boolean> }`
  - `validateVisibilityPatch(body: unknown) -> { staff?: Record<string, boolean>, client?: Record<string, boolean> }` (throws `400` error on non-object, unknown group/key, or non-boolean value)
  - `getPortalVisibility(db) -> Promise<VisibilityConfig>`
  - `savePortalVisibility(db, patch) -> Promise<VisibilityConfig>`
- Produces (`middleware/visibility.js`):
  - `isClientViewer(req) -> boolean` (`!req.user || req.user.role === 'customer'`)
  - `isStaffRole(req) -> boolean` (`Boolean(req.user && req.user.role === 'staff')`)
  - `isCustomerRole(req) -> boolean` (`Boolean(req.user && req.user.role === 'customer')`)
  - `checkVisibility(db, group, key) -> Promise<boolean>`
  - `requireVisibility(group, key, options?: { roles?: string[], anyOf?: Array<[string, string]>, message?: string }) -> ExpressMiddleware`

- [ ] **Step 1: Write failing unit & endpoint tests for portal visibility service and manager endpoints**

In `tests/portal-visibility.test.js`, add server harness (`layali_test`, `initTestDatabase`, cleanup restoring `DEFAULT_VISIBILITY`) and tests:
- `GET /api/portal-visibility` returns `200` with all `staff` (10 keys) and `client` (7 keys) `true` by default.
- Corrupted JSON in `app_settings` (`portal_visibility = '{bad'`) still returns `200` with `DEFAULT_VISIBILITY`.
- `PUT /api/manager/portal-visibility` rejects `staff`/`customer`/unauthenticated (`401`/`403`), rejects unknown keys/non-boolean values (`400`), accepts partial updates (`{ client: { reviews: false } }`), preserves other disabled toggles on subsequent partial `PUT`, and writes an `audit_logs` row (`portal_visibility.update`).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/portal-visibility.test.js`
Expected: FAIL (`Cannot find module '../services/portal-visibility'` or `404` on `/api/portal-visibility`).

- [ ] **Step 3: Implement `services/portal-visibility.js` and `middleware/visibility.js`**

- In `services/portal-visibility.js`: define `DEFAULT_VISIBILITY`, `mergeVisibility(raw)` (safely merges boolean entries over fresh clone of defaults), `validateVisibilityPatch(body)` (strict plain-object check, allowed groups `['staff', 'client']`, allowed keys in `DEFAULT_VISIBILITY[group]`, strict `typeof val === 'boolean'`, requires at least one key unless valid empty groups), `getPortalVisibility(db)` (reads `app_settings` where `key = 'portal_visibility'`, parses JSON with `try/catch` fallback to defaults), `savePortalVisibility(db, body)` (validates patch, reads current visibility, merges patch onto current state, upserts `app_settings`, returns new merged visibility).
- In `middleware/visibility.js`: export `VISIBILITY_BLOCKED_MSG = 'هذا القسم غير متاح حالياً بقرار الإدارة.'`, `isClientViewer(req)`, `isStaffRole(req)`, `isCustomerRole(req)`, `checkVisibility(db, group, key)`, and `requireVisibility(group, key, opts)` (defaults `roles` to `group === 'staff' ? ['staff'] : ['customer']`, supports `opts.anyOf` e.g. `[['staff', 'qr'], ['staff', 'bookings']]`, returns `403` JSON `{ error }` when blocked).

- [ ] **Step 4: Mount `/api/portal-visibility`, `/api/manager/portal-visibility` in `routes/api.js`**

Add `GET /portal-visibility`, `GET /manager/portal-visibility` (`requireRole('manager')`), and `PUT /manager/portal-visibility` (`requireRole('manager')`, calling `savePortalVisibility` + `recordAudit(getPool(), { actor: req.user, action: 'portal_visibility.update', targetType: 'app_settings', targetId: 'portal_visibility', details: visibility, ipAddress: req.ip })`) near line 473 of `routes/api.js`.

- [ ] **Step 5: Run tests and verify they pass**

Run: `node --test tests/portal-visibility.test.js`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add services/portal-visibility.js middleware/visibility.js routes/api.js tests/portal-visibility.test.js
git commit -m "feat: add portal visibility service, middleware, and manager API"
```

---

### Task 2: Enforce Staff Visibility Guards Across Backend Routes

**Files:**
- Modify: `routes/api.js` (bookings, passes, events, offer-draft, crm tasks, notifications, emails)
- Modify: `routes/party-offers.js` (`POST /party-offers`)
- Modify: `routes/crm-hub.js` (`/crm/*`, `/bookings/:id/payments`)
- Modify: `routes/royal-gate.js` (`/rg/*`)
- Modify: `routes/event-equipment.js` (`POST/PATCH /event-equipment*`)
- Modify: `routes/dashboard.js` (`GET /dashboard/me`)
- Modify: `routes/tickets.js` (`/tickets/customers`, `/tickets/collect`, `/tickets/:id/confirm`, `/tickets/pending`)
- Test: `tests/portal-visibility.test.js`

**Interfaces:**
- Consumes: `requireVisibility`, `checkVisibility`, `isStaffRole` from `middleware/visibility.js` and `getPortalVisibility` from `services/portal-visibility.js`.

- [ ] **Step 1: Add failing API guard tests for every `staff.*` key in `tests/portal-visibility.test.js`**

Test that when a `staff.*` key is set to `false`:
- `staff` receives `403` on the guarded routes for each of the 10 keys (`bookings` -> `GET /api/staff/bookings`, `POST /api/events`, `POST /api/event-equipment`; `qr` -> `POST /api/passes/verify`; `offers` -> `POST /api/party-offers`; `crm` -> `GET /api/crm/tasks`, `GET /api/crm/customers`; `quotes` -> `GET /api/rg/catalog`; `quote_orders` -> `GET /api/rg/quote-orders`, `GET /api/rg/site-bookings`; `reports` -> `GET /api/dashboard/me`; `notifications` -> `GET /api/notifications`; `email` -> `GET /api/emails/recipients`; `tickets` -> `GET /api/tickets/pending`).
- `manager` still receives non-`403` (`200`/`400` validation) on those same endpoints while disabled for `staff`.
- When `staff.qr = false` and `staff.bookings = true`, `staff` still passes the visibility check on `GET /api/passes/:id/pdf` (returns `404` for non-existent id, not `403`); when both are `false`, returns `403`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/portal-visibility.test.js`
Expected: FAIL (`staff` gets `200`/`400` instead of `403`).

- [ ] **Step 3: Add `requireVisibility('staff', ...)` middlewares to `routes/*.js`**

Apply `requireVisibility` right after `requireRole(...)` on each staff route per the spec's Staff Key-to-UI & API Mapping table:
- `routes/api.js`:
  - `staff.bookings`: `/staff/bookings`, `/staff/bookings/:id/decision`, `/staff/bookings/:id/passes`, `POST/PUT/DELETE /events`, `POST /pdf/offer-draft`.
  - `staff.qr`: `POST /passes/verify` (`staff.qr`), and `GET /passes/:id/qr.png` & `GET /passes/:id/pdf` (`anyOf: [['staff', 'qr'], ['staff', 'bookings']]` for `staff` — plus `client.my_bookings` for `customer` handled in Task 3 or cleanly in one helper).
  - `staff.crm`: `GET /crm/tasks`, `PATCH /crm/tasks/:id/staff-update`, `GET /crm/tasks/:id/summary-pdf`.
  - `staff.notifications`: `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all` (only for `roles: ['staff']` here; `customer` added in Task 3).
  - `staff.email`: `GET /emails/recipients`, `POST /emails/send`.
- `routes/party-offers.js`: `POST /party-offers` -> `requireVisibility('staff', 'offers')`.
- `routes/crm-hub.js`: `GET/POST /crm/customers*`, `GET /bookings/:id/payments`, `GET/PATCH /crm/reminders*` -> `requireVisibility('staff', 'crm')`.
- `routes/royal-gate.js`: `GET /rg/catalog`, `POST/PATCH /rg/items*`, `POST /rg/packages`, `POST /rg/quote`, `POST /rg/quote-orders`, `POST /rg/quote/pdf` -> `requireVisibility('staff', 'quotes')`; `GET /rg/quote-orders` and `GET /rg/site-bookings` -> `requireVisibility('staff', 'quote_orders')`.
- `routes/event-equipment.js`: `POST /event-equipment`, `PATCH /event-equipment/:slug` -> `requireVisibility('staff', 'bookings')`.
- `routes/dashboard.js`: `GET /dashboard/me` -> `requireVisibility('staff', 'reports')`.
- `routes/tickets.js`: `GET /tickets/customers`, `POST /tickets/collect`, `POST /tickets/:id/confirm`, `GET /tickets/pending` -> `requireVisibility('staff', 'tickets')`.

- [ ] **Step 4: Run tests and verify they pass**

Run: `node --test tests/portal-visibility.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add routes/api.js routes/party-offers.js routes/crm-hub.js routes/royal-gate.js routes/event-equipment.js routes/dashboard.js routes/tickets.js tests/portal-visibility.test.js
git commit -m "feat: enforce staff portal visibility guards on backend routes"
```

---

### Task 3: Enforce Client Visibility Guards Across Backend Routes

**Files:**
- Modify: `routes/api.js` (`GET /events`, `POST /bookings`, `POST /bookings/:id/paymob-deposit`, `GET /bookings/mine`, `GET /bookings/:id/summary-pdf`, `/notifications*`, `/passes/:id/*`)
- Modify: `routes/gallery.js` (`GET /gallery`)
- Modify: `routes/party-offers.js` (`GET /party-offers`)
- Modify: `routes/promos-reviews.js` (`GET /promos/validate`, `GET /reviews`, `POST /reviews`)
- Modify: `routes/tickets.js` (`GET /tickets/upcoming`, `POST /tickets`, `GET /tickets/mine`)
- Test: `tests/portal-visibility.test.js`

**Interfaces:**
- Consumes: `getPortalVisibility` from `services/portal-visibility.js`, `requireVisibility`, `isClientViewer`, `isCustomerRole`, `VISIBILITY_BLOCKED_MSG` from `middleware/visibility.js`.

- [ ] **Step 1: Add failing API tests for all `client.*` keys in `tests/portal-visibility.test.js`**

Test:
- `client.gallery = false`: `GET /api/gallery` returns `{ photos: [] }` for `customer` and unauthenticated, still returns photos for `manager`.
- `client.party_offers = false`: `GET /api/party-offers` returns `{ offers: [] }` for `customer` and unauthenticated; `POST /api/tickets` with `offerId` returns `403` for `customer` while unauthenticated `POST /api/tickets` still returns `401`.
- `client.gallery = false` AND `client.party_offers = false`: `GET /api/tickets/upcoming` returns `{ events: [] }` for `customer` and unauthenticated; `POST /api/tickets` returns `403` for `customer`.
- `client.booking = false`: `GET /api/events` returns `{ events: [] }` for `customer` and unauthenticated (still returns events for `staff`/`manager`); `POST /api/bookings` and `POST /api/bookings/1/paymob-deposit` return `403` for `customer`.
- `client.custom_booking = false` (while `client.booking = true`): `POST /api/bookings` with `bookingType: 'custom'` returns `403` for `customer`.
- `client.promo_code = false`: `GET /api/promos/validate?code=X` returns `403` for `customer`; `POST /api/bookings` with non-empty `promoCode` returns `403` for `customer`; `POST /api/tickets` with non-empty `promoCode` returns `403` for `customer`.
- `client.my_bookings = false`: `GET /api/bookings/mine`, `GET /api/tickets/mine`, `GET /api/notifications`, `GET /api/bookings/1/summary-pdf`, `GET /api/passes/1/qr.png`, `GET /api/passes/1/pdf` return `403` for `customer`.
- `client.reviews = false`: `GET /api/reviews` returns `{ reviews: [], averageRating: 0, count: 0 }` for `customer` and unauthenticated; `POST /api/reviews` returns `403` for `customer`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/portal-visibility.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement client visibility guards in routes**

- `routes/gallery.js`: in `GET /gallery`, if `isClientViewer(req)` and `!(await getPortalVisibility(getPool())).client.gallery`, return `res.json({ photos: [] })`.
- `routes/party-offers.js`: in `GET /party-offers`, if `isClientViewer(req)` and `!(await getPortalVisibility(getPool())).client.party_offers`, return `res.json({ offers: [] })`.
- `routes/promos-reviews.js`:
  - `GET /promos/validate`: add `requireVisibility('client', 'promo_code')`.
  - `GET /reviews`: if `isClientViewer(req)` and `!(await getPortalVisibility(getPool())).client.reviews`, return `{ reviews: [], averageRating: 0, count: 0, pagination: { nextCursor: null, hasMore: false } }`.
  - `POST /reviews`: add `requireVisibility('client', 'reviews')`.
- `routes/api.js`:
  - `GET /events`: if `isClientViewer(req)` and `!(await getPortalVisibility(getPool())).client.booking`, return `{ events: [], pagination: { nextCursor: null, hasMore: false } }`.
  - `POST /bookings`: add `requireVisibility('client', 'booking')`, plus inside handler check if `body.bookingType === 'custom'` and `!vis.client.custom_booking` -> `403`, and if `String(body.promoCode || '').trim()` and `!vis.client.promo_code` -> `403`.
  - `POST /bookings/:id/paymob-deposit`: add `requireVisibility('client', 'booking')`.
  - `GET /bookings/mine`: add `requireVisibility('client', 'my_bookings')`.
  - `GET /bookings/:id/summary-pdf`: add `requireVisibility('client', 'my_bookings')` (applies to `customer` only).
  - `/notifications*`: enforce `staff.notifications` for `staff` and `client.my_bookings` for `customer`.
  - `/passes/:id/qr.png` & `/passes/:id/pdf`: enforce `staff.qr || staff.bookings` for `staff` and `client.my_bookings` for `customer`.
- `routes/tickets.js`:
  - `GET /tickets/upcoming`: if `isClientViewer(req)` and `!vis.client.gallery && !vis.client.party_offers`, return `{ events: [], settings, providers, payableMethods }`.
  - `POST /tickets`: keep `if (!req.user) throw httpError(401, ...)` first; then if `isCustomerRole(req)`, check `vis = await getPortalVisibility(client)`: reject `403` if `(!vis.client.gallery && !vis.client.party_offers)` or `(body.offerId && !vis.client.party_offers)` or `(String(body.promoCode || '').trim() && !vis.client.promo_code)`.
  - `GET /tickets/mine`: if `isCustomerRole(req)` and `!(await getPortalVisibility(getPool())).client.my_bookings`, return `403`.

- [ ] **Step 4: Run tests and verify they pass**

Run: `node --test tests/portal-visibility.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add routes/api.js routes/gallery.js routes/party-offers.js routes/promos-reviews.js routes/tickets.js tests/portal-visibility.test.js
git commit -m "feat: enforce client portal visibility guards on backend routes"
```

---

### Task 4: Manager Dashboard Visibility Control Panel UI

**Files:**
- Modify: `public/manager.html:105-124` and `public/manager.html:1068-1085`
- Modify: `public/js/pages/manager.js:1466-1535` (and helper init)
- Modify: `public/css/styles.css`
- Modify: `public/js/i18n.js`
- Test: `tests/portal-visibility.test.js`

**Interfaces:**
- Consumes: `GET /api/manager/portal-visibility`, `PUT /api/manager/portal-visibility`.
- Produces: `#mgr-cards [data-mgr-open="visibility"]`, `[data-panel="visibility"]` in `public/manager.html`, and toggle controls with `data-vis-group` + `data-vis-key`.

- [ ] **Step 1: Add failing static contract test in `tests/portal-visibility.test.js`**

Assert `public/manager.html` contains `data-mgr-open="visibility"` and `data-panel="visibility"`, and `public/js/pages/manager.js` registers `'visibility'` in `PANEL_TITLES` and calls `/api/manager/portal-visibility`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/portal-visibility.test.js`
Expected: FAIL.

- [ ] **Step 3: Add Manager UI markup, JS logic, CSS, and i18n entries**

- In `public/manager.html`: add `<button type="button" class="portal-half-btn" data-mgr-open="visibility">16. التحكم في الظهور (Staff & Client)</button>` inside `#mgr-cards`, and `<section class="card stack-md hidden" id="mgr-visibility-section" data-panel="visibility">` with header (`التحكم في الظهور للـ Staff والـ Client`), "إظهار الكل" button (`#mgr-visibility-reset-btn`), "حفظ الإعدادات" button (`#mgr-visibility-save-btn`), status alert (`#mgr-visibility-msg`), and two `.card-subtle` containers inside `.split-grid`: `#mgr-visibility-staff-list` and `#mgr-visibility-client-list`.
- In `public/js/pages/manager.js`: add `visibility: 'التحكم في الظهور (Staff & Client)'` to `PANEL_TITLES`; add `initPortalVisibilityPanel()` that renders all 10 Staff switches and 7 Client switches with Arabic labels matching the portal buttons, loads state when opening `visibility` panel (or at startup), handles "حفظ الإعدادات" (`PUT /api/manager/portal-visibility`) and "إظهار الكل" (sets all checkboxes `true` and saves), and shows toast + inline status.
- In `public/css/styles.css`: add compact `.visibility-toggle-row` and `.visibility-switch` styles that follow existing dark/light CSS variables.
- In `public/js/i18n.js`: add English translations for the manager visibility card, section titles, and Staff/Client toggle labels.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/portal-visibility.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/manager.html public/js/pages/manager.js public/css/styles.css public/js/i18n.js tests/portal-visibility.test.js
git commit -m "feat: add manager portal visibility control panel UI"
```

---

### Task 5: Staff Portal UI Visibility Enforcement

**Files:**
- Modify: `public/js/pages/staff.js:740-940`
- Test: `tests/portal-visibility.test.js`

**Interfaces:**
- Consumes: `GET /api/portal-visibility` (`{ visibility: { staff: {...} } }`).
- Produces: `applyStaffVisibility(vis)` and `isStaffPanelAllowed(slug)` inside `public/js/pages/staff.js`.

- [ ] **Step 1: Add failing static/wiring test in `tests/portal-visibility.test.js`**

Assert `public/js/pages/staff.js` fetches `/api/portal-visibility`, maps `quote-orders` <-> `quote_orders`, blocks disabled panels in `openPanel`, hides `#staff-party-offer-btn` when `staff.offers` is `false`, and renders `#staff-cards-empty` when all panels are disabled.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/portal-visibility.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement Staff visibility enforcement in `public/js/pages/staff.js`**

- Track `let staffVisibility = { ... }` (all `true` initially) and `const PANEL_VIS_KEY = { 'quote-orders': 'quote_orders' }`.
- `loadStaffVisibility()`: fetches `/api/portal-visibility` (falls back silently to all `true` if network fails) and calls `applyStaffVisibility(staffVisibility)`.
- `applyStaffVisibility(vis)`:
  - For each `[data-staff-open]` button in `#staff-cards`, compute `allowed = Boolean(vis[key])`; toggle `.hidden` on the button and hide all matching `[data-panel="<slug>"]` elements when `!allowed`.
  - Toggle `.hidden` on `#staff-party-offer-btn` when `!vis.offers` (and if `#staff-party-offer-section` was open when `offers` is off, close it).
  - Show/create `#staff-cards-empty` notice inside `#staff-cards` when zero `[data-staff-open]` buttons remain visible.
  - If currently active hash/open panel is now disallowed, call `openPanel('')` to return to `#staff-cards`.
- Update `openPanel(slug, options)` so `isStaffPanelAllowed(wanted)` must be `true` (otherwise `active = ''`).
- Guard startup/refresh calls (`showWorkspace` & `#staff-refresh-btn`): only call `loadBookings`, `loadStaffCrmTasks`, `loadStaffReminders`, `loadNotifications`, `loadEmailData`, `staffPartyOffersCtrl.reload` when their flag is `true`; also mount `LayaliRG` / `LayaliTickets` only when `quotes` / `tickets` are enabled (or hide & skip reloads), and refresh visibility on `focus` / `visibilitychange`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/portal-visibility.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/js/pages/staff.js tests/portal-visibility.test.js
git commit -m "feat: enforce portal visibility in staff dashboard UI"
```

---

### Task 6: Client Portal UI Visibility Enforcement & Full Suite Verification

**Files:**
- Modify: `public/index.html:200-275` and `public/index.html:430-446`
- Modify: `public/js/party-offers.js:60-85` and `public/js/party-offers.js:397-435`
- Modify: `public/js/tickets.js:120-265`
- Modify: `public/js/pages/index.js:75-130`, `885-970`, `1180-1283`
- Modify: `public/js/business-features.js:99-160`
- Test: `tests/portal-visibility.test.js`

**Interfaces:**
- Consumes: `GET /api/portal-visibility` (`{ visibility: { client: {...} } }`).
- Produces: `window.__layaliPortalVisibility`, `applyClientVisibility(vis)` in `public/js/pages/index.js`, bookable public cards in `public/js/party-offers.js`.

- [ ] **Step 1: Add failing static/contract tests for Client UI in `tests/portal-visibility.test.js`**

Assert:
- In `public/index.html`, `#party-offers-section` is NOT nested inside `#events-view`, and `#booking-promo-wrap` wraps the promo code UI in `#booking-form`.
- `public/js/party-offers.js` renders a ticket booking button (`data-offer-book-btn`) on public cards when `LayaliTickets.openOfferBooking` is available.
- `public/js/pages/index.js` fetches `/api/portal-visibility` and handles all 7 `client.*` keys (`gallery`, `party_offers`, `booking`, `custom_booking`, `promo_code`, `my_bookings`, `reviews`).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/portal-visibility.test.js`
Expected: FAIL.

- [ ] **Step 3: Update `public/index.html`, `public/js/party-offers.js`, `public/js/tickets.js`, `public/js/business-features.js`, and `public/js/pages/index.js`**

- `public/index.html`: Move `<section class="stack-md hidden" id="party-offers-section">...</section>` out of `#events-view` to sit right after `#photos-gallery-card` (above `#booking-cta`). Wrap the promo code input/button/message rows inside `#booking-promo-wrap` inside `#booking-form`.
- `public/js/party-offers.js`: In `cardHtml`, when `!options.canEdit` and `options.bookable`, include `<button type="button" class="btn btn-gold btn-sm" data-offer-book-btn="${offer.id}">احجز تذكرة</button>`. In `mountPublic`, inspect `root.__layaliPortalVisibility?.client?.party_offers === false` (skip loading & hide section), store fetched offers by ID, and delegate click on `[data-offer-book-btn]` to `root.LayaliTickets.openOfferBooking(offer)`.
- `public/js/tickets.js`: In `openOfferBooking` / customer ticket dialog, hide the promo code row when `root.__layaliPortalVisibility?.client?.promo_code === false`. In `mountCustomer`, skip `/api/tickets/upcoming` if both `gallery` and `party_offers` are `false` in `root.__layaliPortalVisibility?.client`.
- `public/js/business-features.js`: In `initCustomerReviews()`, skip `loadReviews()` if `window.__layaliPortalVisibility?.client?.reviews === false`.
- `public/js/pages/index.js`:
  - Fetch `/api/portal-visibility` early on `DOMContentLoaded` (before `loadCarouselHighlights`, `loadEvents`, `updateAuthUI`), store on `window.__layaliPortalVisibility`, and refresh on `focus`/`visibilitychange`.
  - `applyClientVisibility(clientVis)`:
    - `gallery`: toggle `.hidden` on `#photos-gallery-card`.
    - `party_offers`: toggle `.hidden` on `#party-offers-section` if false (and trigger `party-offers` reload when re-enabled).
    - `booking`: toggle `.hidden` on `[data-section="events-view"]`, `#booking-cta`, and `#events-view`; if false, never show `#booking-cta` or `#events-view` even when `showCustomerPackages()` or `updateAuthUI()` runs.
    - `custom_booking`: toggle `.hidden` on `#open-custom-booking-btn`, `#sidebar-custom-booking-btn`, and `#custom-booking-options`; if `bookingMode === 'custom'` and false, switch back to `package` mode.
    - `promo_code`: toggle `.hidden` on `#booking-promo-wrap` (and clear `window.__layaliAppliedPromo`).
    - `my_bookings`: toggle `.hidden` on `#nav-bookings-btn` and `#bookings-view`; if currently viewing `#bookings-view`, switch to `events-view` (if `booking` enabled) or hide `#bookings-view`.
    - `reviews`: toggle `.hidden` on `#customer-reviews-section`.
  - In `loadCarouselHighlights()`: return early if `!clientVis.gallery`; skip `/api/party-offers` slides if `!clientVis.party_offers`; skip `/api/events` slides if `!clientVis.booking`.

- [ ] **Step 4: Run `tests/portal-visibility.test.js` and full test suite**

Run: `node --test tests/portal-visibility.test.js`
Expected: PASS.
Run: `npm test`
Expected: All test suites PASS.

- [ ] **Step 5: Commit**

```bash
git add public/index.html public/js/party-offers.js public/js/tickets.js public/js/business-features.js public/js/pages/index.js tests/portal-visibility.test.js
git commit -m "feat: enforce portal visibility in client page UI"
```

---

## Self-Review Check

1. **Spec coverage:** Every requirement in `docs/superpowers/specs/2026-12-13-portal-visibility-design.md` maps to a task:
   - `app_settings` storage + defaults + endpoints + audit log -> Task 1
   - 10 Staff route guards + shared endpoint rules -> Task 2
   - 7 Client route guards + public read filters + promoCode/ticket ordering -> Task 3
   - Manager card 16 + UI panel + i18n -> Task 4
   - Staff UI hiding + hash guard + skip disabled fetches + empty state -> Task 5
   - Client UI hiding + `#party-offers-section` independence + bookable public party offers + carousel filtering -> Task 6
2. **Type/name consistency:** `PORTAL_VISIBILITY_KEY`, `DEFAULT_VISIBILITY`, `getPortalVisibility`, `savePortalVisibility`, `requireVisibility`, `isClientViewer`, `isCustomerRole`, `VISIBILITY_BLOCKED_MSG`, `quote_orders` <-> `quote-orders` match across all 6 tasks.
3. **Review Focus coverage:** All 5 failure modes have explicit tests in Tasks 1, 3, 5, and 6.
