# Layalin Unification, Postgres Optimization, Cursor Pagination & Playwright E2E Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unify Layalin's Dark/Light UI design system and fix contrast/accessibility bugs, apply PostgreSQL indexing/pooling/cleanup best practices and cursor-based pagination across all list APIs and portals, and verify everything end-to-end with Node tests and Python Playwright.

**Architecture:** Keep Layalin's existing Vanilla Node.js/Express + PostgreSQL (`pg`) + Vanilla HTML/CSS/JS stack intact. Refactor `public/css/styles.css` around one semantic token layer (`:root` dark + `html[data-theme="light"]`), add a pure keyset cursor helper (`services/pagination.js`) consumed by `routes/api.js` and the three portal scripts (`index.js`, `staff.js`, `manager.js`), and run isolated integration + Playwright E2E checks against `PGDATABASE=layali_test`.

**Tech Stack:** Node.js (`node:test`), Express, PostgreSQL (`pg`), Vanilla HTML5/CSS3/JS, Python 3 + Playwright `1.65.2`, UI UX Pro Max CLI (`search.py`).

**Spec:** [2026-12-09-layalin-unification-optimization-design.md](file:///c:/Users/Islam/Desktop/layaly/docs/superpowers/specs/2026-12-09-layalin-unification-optimization-design.md)

## Global Constraints
- Preserve all existing DOM IDs, routes (`/`, `/staff`, `/manager`, `/vendor/jsQR.js`), and `tests/layali.test.js` security assertions (never expose `/staff`, `/manager`, `Layali@Mgr2026`, or `Layali@Stf2026` in `public/index.html`).
- Zero `OFFSET` pagination anywhere; use deterministic keyset/cursor pagination (`limit + 1` for `hasMore`).
- Backward compatibility: list endpoints without `?cursor=` or `?limit=` must return page 1 with the existing top-level JSON keys (`events`, `bookings`, `notifications`, `tasks`) plus `pagination: { limit, nextCursor, hasMore }`.
- Preserve RTL default (`lang="ar" dir="rtl"`) and smooth EN (`dir="ltr"`) toggle via `public/js/i18n.js`.
- Note: Workspace is not a git repository (`git status` fails), so verify each task with automated test runs rather than git commits.

## Review Focus
- **Malformed or stale cursor token:** Passing invalid base64/JSON or wrong-type cursor fields to any paginated endpoint must return `400` with a clear Arabic error, never `500` or silent fallback to page 1.
- **Rapid search/filter race on `/`:** Typing fast in `#events-search-input` or switching `#events-category-bar` pills must not append stale page-2 results onto a newly filtered page-1 list.
- **Light mode contrast on dynamic elements:** `.notif-item`, `.order-item`, `.crm-xlsx-table`, and `.cal-v2-shell` injected dynamically by JS must maintain >= 4.5:1 contrast in `html[data-theme="light"]` without `!important` color overrides.
- **Modal keyboard flow on `#auth-modal`:** Opening the modal from `#confirm-booking-btn` or `#nav-login-btn`, tabbing inside, pressing `Escape`, or clicking backdrop must trap focus cleanly and restore focus to the opener.
- **KPI & Calendar accuracy under pagination:** Manager KPIs (`#mgr-kpis`, `#mgr-crm-kpis`) and Operations Calendars (`#mgr-crm-calendar`, `#staff-operations-calendar`) must reflect full database totals/events via page-1 `summary` / `calendarEvents` rather than only the currently loaded page slice.

---

### Task 1: Design System Reference & Unified Semantic CSS (`design-system/layalin/MASTER.md`, `public/css/styles.css`)

**Files:**
- Create: `design-system/layalin/MASTER.md`
- Modify: `public/css/styles.css:1-120`, `:root` / `html[data-theme="light"]` token blocks, `.notif-item` trailing block `2540-2553`
- Test: `tests/layali.test.js` (plus manual CSS token audit)

**Interfaces:**
- Produces: Semantic CSS custom properties (`--bg-canvas`, `--bg-surface`, `--bg-subtle`, `--bg-elevated`, `--ink-primary`, `--ink-muted`, `--border-hairline`, `--border-strong`, `--accent-primary`, `--accent-primary-hover`, `--status-*`) mapped consistently for both dark (default `:root`) and `html[data-theme="light"]`, plus `.pagination-footer` and `.btn-load-more`.

- [ ] **Step 1: Generate UI UX Pro Max `MASTER.md` reference**

Run:
```powershell
py "C:\Users\Islam\Desktop\Git hub Rebos\ui-ux-pro-max-skill\.claude\skills\ui-ux-pro-max\scripts\search.py" "event booking hospitality luxury party" --design-system --persist -p "Layalin" --output-dir "c:\Users\Islam\Desktop\layaly"
```
Expected: Creates `c:\Users\Islam\Desktop\layaly\design-system\layalin\MASTER.md`.

- [ ] **Step 2: Align `design-system/layalin/MASTER.md` with Layalin's approved dark/orange + light identity**

Review `design-system/layalin/MASTER.md` and document Layalin's preserved dark-stage (`#0D091A` / `#000000` hero + `#F97316` / `#EA580C` orange accents) and light-canvas (`#F7F4EE` / `#FFFFFF` + `#16211E` ink) semantic token table, RTL rules, `44x44px` touch target floor, and `4.5:1` contrast requirement.

- [ ] **Step 3: Audit and consolidate `public/css/styles.css` token layers**

Refactor `public/css/styles.css`:
1. Establish a single authoritative `:root` (Dark theme default) and `html[data-theme="light"]` semantic variable block at the top of the file; remove the duplicate mid-file `:root` declarations (around lines `964` and `1284` and `1523`) that redefine overlapping tokens.
2. Remove the broken trailing `!important` override on `.notif-item .notif-body, .notif-item p, .notif-item span { color: #e2dcf5 !important; }` (lines `2544-2553`) and bind `.notif-item`, `.notif-item .notif-body`, `.notif-item small`, and `.notif-item span` to `var(--ink-primary)` / `var(--ink-muted)` so both Dark and Light modes achieve >= 4.5:1 contrast.
3. Add consistent `:focus-visible` rule (`outline: 2px solid var(--accent-primary); outline-offset: 2px;`), `min-height: 44px` for `.btn`, `.tab-btn`, `.ly-cat-pill`, `.portal-half-btn` on mobile (`@media (max-width: 720px)`), `@media (prefers-reduced-motion: reduce)` rule disabling non-essential animations/transitions, and clean `.pagination-footer` / `.btn-load-more` styling (with subtle micro-interaction and `[aria-busy="true"]` loading visual state).

- [ ] **Step 4: Run existing test suite to ensure zero regressions**

Run: `npm test`
Expected: `4/4` tests PASS.

---

### Task 2: Modal Accessibility & Pagination UI Scaffolding (`public/*.html`, `public/js/i18n.js`, `public/js/pages/index.js`)

**Files:**
- Modify: `public/index.html:150-154,370-388`
- Modify: `public/staff.html:80-89, CRM table section`
- Modify: `public/manager.html:80-86, CRM table section`
- Modify: `public/js/i18n.js:6-241`
- Modify: `public/js/pages/index.js:397-420`
- Test: `tests/layali.test.js`

**Interfaces:**
- Consumes: `.pagination-footer`, `.btn-load-more` from Task 1.
- Produces: `#events-pagination`, `#my-bookings-pagination`, `#notifications-pagination` in `index.html`; `#staff-bookings-pagination`, `#staff-crm-pagination` in `staff.html`; `#mgr-bookings-pagination`, `#mgr-crm-pagination` in `manager.html`; i18n keys (`'عرض المزيد': 'Load More'`, `'جاري التحميل...': 'Loading...'`, etc.) in `i18n.js`; accessible `openAuthModal(withPendingBanner, triggerEl)` / `closeAuthModal()` in `index.js`.

- [ ] **Step 1: Add failing test in `tests/layali.test.js` for new pagination mount IDs and modal aria attributes**

Add assertions in `tests/layali.test.js` checking `homeHtml` includes `id="events-pagination"`, `id="my-bookings-pagination"`, `id="notifications-pagination"`, `staffHtml` includes `id="staff-bookings-pagination"`, and `mgrHtml` includes `id="mgr-bookings-pagination"`.

- [ ] **Step 2: Run `npm test` to verify new assertions fail**

Run: `npm test`
Expected: FAIL on missing pagination mount IDs.

- [ ] **Step 3: Add pagination containers, i18n strings, and `#auth-modal` keyboard/focus trap**

1. Add the pagination mount containers (`div.pagination-footer.hidden`) in `public/index.html`, `public/staff.html`, and `public/manager.html`.
2. Add Arabic-to-English translations for pagination buttons/counts (`عرض المزيد`, `جاري التحميل...`, `تم عرض كل النتائج`) in `public/js/i18n.js`.
3. Update `openAuthModal` and `closeAuthModal` in `public/js/pages/index.js` to store `lastAuthTrigger = document.activeElement`, focus the first visible input inside `#auth-modal`, trap `Tab`/`Shift+Tab` within visible focusable elements inside `#auth-modal`, close on `Escape` or backdrop click, and restore focus to `lastAuthTrigger` on close.

- [ ] **Step 4: Run `npm test` to verify assertions pass**

Run: `npm test`
Expected: PASS.

---

### Task 3: Postgres Best Practices — Pool Guardrails, Indexes & Session Cleanup (`db/pool.js`, `db/schema.sql`, `db/init.js`)

**Files:**
- Modify: `db/pool.js:5-16`
- Modify: `db/schema.sql:19,35,66-69,82,107,134-136`
- Modify: `db/init.js:240-266`
- Test: `tests/layali.test.js`

**Interfaces:**
- Produces: `getPgConfig()` with `statement_timeout: 15000` and `query_timeout: 15000`; indexes `events_active_id_idx`, `bookings_user_cursor_idx`, `bookings_status_created_idx`, `bookings_decided_cursor_idx`, `guest_passes_booking_id_desc_idx`, `notifications_user_cursor_idx`, `crm_tasks_cursor_idx`, `sessions_expires_at_idx`.

- [ ] **Step 1: Write failing test in `tests/layali.test.js` for `getPgConfig` timeouts and required schema indexes**

```javascript
test('getPgConfig sets statement_timeout and query_timeout; schema.sql defines cursor indexes', () => {
  const cfg = getPgConfig();
  assert.equal(cfg.statement_timeout, 15000);
  assert.equal(cfg.query_timeout, 15000);
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  for (const idx of [
    'events_active_id_idx',
    'bookings_user_cursor_idx',
    'bookings_status_created_idx',
    'bookings_decided_cursor_idx',
    'guest_passes_booking_id_desc_idx',
    'notifications_user_cursor_idx',
    'crm_tasks_cursor_idx',
    'sessions_expires_at_idx'
  ]) {
    assert.ok(schema.includes(idx), `Missing index ${idx}`);
  }
});
```

- [ ] **Step 2: Run `npm test` to verify it fails**

Run: `npm test`
Expected: FAIL (`cfg.statement_timeout` undefined, missing index names).

- [ ] **Step 3: Implement pool timeouts and composite/partial indexes**

1. In `db/pool.js`, add `statement_timeout: 15000` and `query_timeout: 15000` to `getPgConfig`.
2. In `db/schema.sql` and `db/init.js` (idempotent `CREATE INDEX IF NOT EXISTS` statements so existing databases upgrade cleanly on startup), add:
   - `CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);`
   - `CREATE INDEX IF NOT EXISTS events_active_id_idx ON events (id ASC) WHERE is_active = true;`
   - `CREATE INDEX IF NOT EXISTS bookings_user_cursor_idx ON bookings (user_id, created_at DESC, id DESC);`
   - `CREATE INDEX IF NOT EXISTS bookings_status_created_idx ON bookings (status, created_at DESC, id DESC);`
   - `CREATE INDEX IF NOT EXISTS bookings_decided_cursor_idx ON bookings ((COALESCE(decided_at, '1970-01-01T00:00:00Z'::timestamptz)) DESC, id DESC);`
   - `CREATE INDEX IF NOT EXISTS guest_passes_booking_id_desc_idx ON guest_passes (booking_id, id DESC);`
   - `CREATE INDEX IF NOT EXISTS notifications_user_cursor_idx ON notifications (user_id, created_at DESC, id DESC);`
   - `CREATE INDEX IF NOT EXISTS crm_tasks_cursor_idx ON crm_tasks ((COALESCE(scheduled_date, DATE '9999-12-31')) ASC, id DESC);`

- [ ] **Step 4: Run `npm test` and `initializeDatabase()` against `PGDATABASE=layali_test` to verify**

Run:
```powershell
npm test; $env:PGDATABASE='layali_test'; node db/init.js; Remove-Item Env:\PGDATABASE
```
Expected: `npm test` PASS and `Database "layali_test" initialized successfully.`

---

### Task 4: Cursor-Based Pagination Utility (`services/pagination.js`)

**Files:**
- Create: `services/pagination.js`
- Test: `tests/layali.test.js`

**Interfaces:**
- Produces:
  - `encodeCursor(payload: object): string`
  - `decodeCursor(rawCursor: string | undefined, expectedKeys: string[]): object | null` (throws `Error` with `err.status = 400` if malformed or missing expected keys)
  - `parseLimit(rawLimit: unknown, defaultLimit?: number, maxLimit?: number): number` (throws `Error` with `err.status = 400` on non-integer / `<= 0`)
  - `sliceCursorPage(rows: any[], limit: number, buildCursor: (lastRow: any) => object): { items: any[], pagination: { limit: number, nextCursor: string | null, hasMore: boolean } }`

- [ ] **Step 1: Write failing unit tests for `services/pagination.js` in `tests/layali.test.js`**

Test `encodeCursor`/`decodeCursor` round-trip, null/empty input returns `null`, malformed/tampered cursor throws `err.status === 400`, `parseLimit` clamps to `maxLimit` and rejects `<= 0` or non-numeric with `400`, and `sliceCursorPage` sets `hasMore: true` + `nextCursor` when `rows.length === limit + 1` and `hasMore: false` + `nextCursor: null` when `rows.length <= limit`.

- [ ] **Step 2: Run `npm test` to verify it fails**

Run: `npm test`
Expected: FAIL (`Cannot find module '../services/pagination'`).

- [ ] **Step 3: Implement `services/pagination.js`**

Implement `encodeCursor`, `decodeCursor`, `parseLimit`, and `sliceCursorPage` with Base64URL encoding and strict Arabic `400` validation errors.

- [ ] **Step 4: Run `npm test` to verify it passes**

Run: `npm test`
Expected: PASS.

---

### Task 5: Apply Cursor Pagination, Batching & Session Cleanup to API Routes (`routes/api.js`)

**Files:**
- Modify: `routes/api.js:19-41,171-185,340-450,792-858,1035-1085,1447-1504`
- Test: `tests/layali.test.js`

**Interfaces:**
- Consumes: `encodeCursor`, `decodeCursor`, `parseLimit`, `sliceCursorPage` from `services/pagination.js`.
- Produces:
  - `GET /api/events?cursor=&limit=&q=&category=` → `{ events, pagination }` (default `limit=12`, max `50`)
  - `GET /api/bookings/mine?cursor=&limit=` → `{ bookings, pagination }` (default `limit=10`, max `50`)
  - `GET /api/notifications?cursor=&limit=` → `{ notifications, unreadCount, pagination }` (default `limit=15`, max `50`)
  - `GET /api/manager/bookings?cursor=&limit=&status=` → `{ bookings, pagination, summary? }` (default `limit=12`, max `50`, `summary` on `!cursor`, batched `passes_count` via `GROUP BY`)
  - `GET /api/staff/bookings?cursor=&limit=&status=` → `{ bookings, pagination }` (default `limit=12`, max `50`)
  - `GET /api/crm/tasks?cursor=&limit=&staffId=&status=` → `{ tasks, staff, manager, pagination, summary?, calendarEvents? }` (default `limit=20`, max `100`, `summary` & `calendarEvents` on `!cursor`)
  - Throttled expired session cleanup (`cleanupExpiredSessionsIfDue(pool)`) called during `createSession`.

- [ ] **Step 1: Write failing API integration tests against `PGDATABASE=layali_test` in `tests/layali.test.js`**

Write tests (guarded cleanly to initialize `layali_test` if Postgres is reachable) covering:
1. `GET /api/events?limit=2` returns 2 events with `pagination.hasMore === true` and `nextCursor`, and fetching `?limit=2&cursor=<nextCursor>` returns the remaining non-overlapping events without duplicates.
2. `GET /api/events?q=...&category=...` filters accurately on the server.
3. Malformed `?cursor=bad_token` on `/api/events` returns `400`.
4. `GET /api/manager/bookings?limit=1` returns `summary` on page 1, omits redundant summary or preserves accurate counts, batches `passes_count`, and paginates with `?cursor=` without duplicate booking IDs.
5. `GET /api/crm/tasks?limit=1` returns `summary`, `calendarEvents` (all scheduled tasks for calendar), and paginates `tasks` via `?cursor=`.

- [ ] **Step 2: Run `npm test` to verify the new integration assertions fail**

Run: `$env:PGDATABASE='layali_test'; npm test; Remove-Item Env:\PGDATABASE`
Expected: FAIL (`pagination` undefined on `/api/events`, etc.).

- [ ] **Step 3: Implement cursor pagination, search/status filtering, batched pass counts, and session cleanup in `routes/api.js`**

Follow exact SQL keyset predicates from Spec Section 5.ب:
- `GET /api/events`: support optional `q` (ILIKE across `title`, `category`, `venue_name`, `description`) and `category` (mapping `'مؤتمرات'`, `'كافيه'`, `'زفاف'`, `'تخرج'`, `'vip'` or general substring, matching current frontend rules), `AND id > $id` when cursor present, `ORDER BY id ASC LIMIT $limitPlusOne`.
- `GET /api/bookings/mine`: `(b.created_at, b.id) < ($1::timestamptz, $2::bigint)` ordered `b.created_at DESC, b.id DESC`.
- `GET /api/notifications`: `(created_at, id) < ($1::timestamptz, $2::bigint)` ordered `created_at DESC, id DESC`, plus `SELECT COUNT(*)::int FROM notifications WHERE user_id = $1 AND is_read = false` for accurate `unreadCount`.
- `GET /api/manager/bookings`: optional `status` filter (`pending_manager`, `approved`, `rejected`), mixed keyset predicate `(status_rank > $rank) OR (status_rank = $rank AND (b.created_at, b.id) < ($createdAt::timestamptz, $id::bigint))`, batch pass counts with `SELECT booking_id, COUNT(*)::int AS cnt FROM guest_passes WHERE booking_id = ANY($1::bigint[]) GROUP BY booking_id` for the returned page IDs only, and conditional aggregate `summary` query when `!cursor`.
- `GET /api/staff/bookings`: optional `status` filter, mixed keyset predicate using `COALESCE(b.decided_at, '1970-01-01T00:00:00Z'::timestamptz) DESC, b.id DESC`, batch passes only for returned page IDs.
- `GET /api/crm/tasks`: keyset predicate on `(COALESCE(t.scheduled_date, DATE '9999-12-31'), t.id)` with `(sdate > $1::date) OR (sdate = $1::date AND t.id < $2::bigint)`, plus `summary` and lightweight `calendarEvents` query when `!cursor`.
- Add `cleanupExpiredSessionsIfDue(pool)` (at most once per 10 minutes via module timestamp) inside `createSession`.

- [ ] **Step 4: Run `npm test` against `layali_test` to verify all tests pass**

Run: `$env:PGDATABASE='layali_test'; npm test; Remove-Item Env:\PGDATABASE`
Expected: PASS (all unit & integration tests).

---

### Task 6: Frontend Cursor Pagination & Filter Sync (`public/js/pages/index.js`, `public/js/pages/staff.js`, `public/js/pages/manager.js`)

**Files:**
- Modify: `public/js/pages/index.js:25-35,209-400,704-733`
- Modify: `public/js/pages/staff.js:25-75,180-250,450-560`
- Modify: `public/js/pages/manager.js:25-75,180-320,520-680`
- Test: `tests/layali.test.js` + Playwright in Task 7

**Interfaces:**
- Consumes: `pagination: { limit, nextCursor, hasMore }`, `summary`, `calendarEvents` from Task 5 APIs; `#*-pagination` mount points and `i18n` keys from Task 2.
- Produces: Reusable pagination state & `"عرض المزيد"` button rendering in all three portal pages, debounced server search/category fetch on `/`, server `status` tab fetch on `/staff` & `/manager`.

- [ ] **Step 1: Inspect remaining CRM & booking list rendering sections in `staff.js` and `manager.js`**

Read lines `160-255` and `450-650` of `staff.js` and lines `160-255` and `500-720` of `manager.js` so exact selectors and state variables are confirmed before editing.

- [ ] **Step 2: Implement cursor pagination in `public/js/pages/index.js`**

1. Maintain `{ eventsNextCursor, eventsHasMore, bookingsNextCursor, bookingsHasMore, notifsNextCursor, notifsHasMore }` and `eventsRequestSeq` guard against stale search responses.
2. `loadEvents({ append = false })` fetches `/api/events` with `q`, `category`, and `cursor` (when `append`), updates `eventsList`, renders cards, and renders/toggles `#events-pagination` button (`عرض المزيد` with `aria-busy` while loading).
3. Debounce `#events-search-input` (`220ms`) and handle `#events-category-bar` clicks by calling `loadEvents({ append: false })`.
4. `loadMyBookings({ append = false })` and `loadNotifications({ append = false })` append rows when `append === true` and toggle `#my-bookings-pagination` / `#notifications-pagination`.

- [ ] **Step 3: Implement cursor pagination + summary/calendar decoupling in `public/js/pages/manager.js` and `staff.js`**

1. In `manager.js`: `loadBookings({ append = false })` passes `status=${activeFilter}` (when not `'all'`) and `cursor`, updates `mgrBookingSummary` from `data.summary` on page 1 so `#mgr-kpis` reflects full DB totals, and renders `#mgr-bookings-pagination`. `loadCrmData({ append = false })` uses `data.summary` for `#mgr-crm-kpis` and `data.calendarEvents` for `#mgr-crm-calendar`, and appends CRM rows on "عرض المزيد" via `#mgr-crm-pagination`.
2. In `staff.js`: `loadBookings({ append = false })` passes `status=${activeFilter}` and `cursor`, renders `#staff-bookings-pagination`. `loadCrmData({ append = false })` uses `data.calendarEvents` for `#staff-operations-calendar` and appends CRM tasks via `#staff-crm-pagination`.

- [ ] **Step 4: Run `npm test` to verify no regressions**

Run: `$env:PGDATABASE='layali_test'; npm test; Remove-Item Env:\PGDATABASE`
Expected: PASS.

---

### Task 7: Playwright E2E Webapp Testing & Full Visual Verification (`tests/e2e/test_layali_e2e.py`)

**Files:**
- Create: `tests/e2e/test_layali_e2e.py`
- Modify: `package.json:6-10` (add `"test:e2e"` convenience script)
- Test: `tests/e2e/test_layali_e2e.py`

**Interfaces:**
- Consumes: Running Express server (`server.js`) connected to `PGDATABASE=layali_test`, Playwright Chromium (`1.65.2`), all DOM IDs and pagination controls from Tasks 1–6.
- Produces: Automated browser verification across `/`, `/staff`, `/manager` + diagnostic screenshots in `C:\Users\Islam\.gemini\antigravity\brain\31b80a21-417c-4943-9639-95d6a4de1674\scratch\e2e-screenshots\`.

- [ ] **Step 1: Write `tests/e2e/test_layali_e2e.py`**

Implement an isolated Playwright E2E runner using `subprocess` (or `webapp-testing/scripts/with_server.py`) that:
1. Initializes `layali_test` cleanly and seeds 15 active events + test booking rows (> default page limit `12`) so pagination is genuinely exercised.
2. Starts `node server.js` on port `3199` with `PGDATABASE=layali_test` and waits for `/api/health` (`ok: true`).
3. Opens Chromium headless and captures `console` errors + `pageerror` exceptions (asserting `0` errors throughout).
4. **Desktop (`1440×900`) & Mobile (`375×812`) layout checks on `/`:**
   - Assert no horizontal overflow (`document.documentElement.scrollWidth <= window.innerWidth`).
   - Test `#theme-toggle-btn` (Dark ↔ Light) and verify computed contrast / visibility on cards and notifications.
   - Test `#lang-toggle-btn` (`dir="rtl"` ↔ `dir="ltr"`).
   - Test `#events-pagination` **"عرض المزيد"** loads the remaining events (total `> 12`) with zero duplicate `data-event-id` cards.
   - Test `#nav-login-btn` opens `#auth-modal`, moves focus inside modal, and pressing `Escape` closes it and returns focus to `#nav-login-btn`.
5. **End-to-end Booking → Manager Approval → Staff QR Pass → QR Verification flow:**
   - Register a unique customer via `#auth-modal`, submit a package booking, verify it appears in `#my-bookings-list`.
   - On `/manager`: sign in as manager (`Shady` / `12345678`), verify `#mgr-kpis` shows accurate counts, approve the customer's booking, verify CRM calendar/table and pagination.
   - On `/staff`: sign in as staff (`Alexander` / `12345678`), select the approved booking, generate a QR guest pass, extract the `qr_token`, submit it via `#manual-qr-input` / `#manual-verify-form`, and assert accepted verdict renders.
   - Capture screenshots of `/` (Dark, Light, Mobile), `/staff`, and `/manager` into the artifact scratch directory for visual inspection.

- [ ] **Step 2: Add `"test:e2e": "py tests/e2e/test_layali_e2e.py"` to `package.json`**

Edit `package.json` scripts cleanly.

- [ ] **Step 3: Run full test verification (`npm test` + `npm run test:e2e`) and inspect screenshots**

Run:
```powershell
$env:PGDATABASE='layali_test'; npm test; Remove-Item Env:\PGDATABASE; npm run test:e2e
```
Expected: All `node:test` suites PASS and `test_layali_e2e.py` exits `0` with all E2E assertions passing and `0` console/page errors. Visually inspect the captured screenshots using `read_file` before declaring done.
