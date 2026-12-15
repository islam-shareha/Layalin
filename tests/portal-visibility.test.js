'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

async function startServer(t) {
  const prevDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test_portal_visibility';
  await initTestDatabase();

  const pool = getPool();
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  t.after(async () => {
    await pool.query("DELETE FROM app_settings WHERE key = 'portal_visibility'");
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  return { pool, base: `http://127.0.0.1:${server.address().port}` };
}

async function login(base, username, password, expectedRole) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, expectedRole })
  });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

async function registerCustomer(base, tag) {
  const uniqueSuffix = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'أحمد محمد علي محمود',
      phone: `0108${Math.floor(Math.random() * 9000000) + 1000000}`,
      email: `vis_${tag}_${uniqueSuffix}@example.com`,
      gender: 'male',
      password: 'Password123!'
    })
  });
  assert.equal(res.status, 201);
  return res.headers.get('set-cookie').split(';')[0];
}

test('portal visibility: service defaults, corrupted JSON fallback, and manager PUT validation + audit', async (t) => {
  const { pool, base } = await startServer(t);
  const visibilitySvc = require('../services/portal-visibility');

  assert.equal(visibilitySvc.PORTAL_VISIBILITY_KEY, 'portal_visibility');
  assert.equal(Object.keys(visibilitySvc.DEFAULT_VISIBILITY.staff).length, 10);
  assert.equal(Object.keys(visibilitySvc.DEFAULT_VISIBILITY.client).length, 7);

  const mgrCookie = await login(
    base,
    process.env.MANAGER_USERNAME || 'Shady',
    process.env.MANAGER_PASSWORD || '12345678',
    'manager'
  );
  const stfCookie = await login(
    base,
    process.env.STAFF_USERNAME || 'Alexander',
    process.env.STAFF_PASSWORD || '12345678',
    'staff'
  );
  const custCookie = await registerCustomer(base, 'svc');

  // 1. Default visibility returns all true
  const defRes = await fetch(`${base}/api/portal-visibility`);
  assert.equal(defRes.status, 200);
  const defJson = await defRes.json();
  assert.equal(defJson.visibility.staff.crm, true);
  assert.equal(defJson.visibility.client.reviews, true);

  // 2. Corrupted JSON in app_settings falls back safely to defaults
  await pool.query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('portal_visibility', '{bad', now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`
  );
  const badRes = await fetch(`${base}/api/portal-visibility`);
  assert.equal(badRes.status, 200);
  const badJson = await badRes.json();
  assert.deepEqual(badJson.visibility, visibilitySvc.DEFAULT_VISIBILITY);

  // 3. Non-manager cannot read manager endpoint or update settings
  const noAuthPut = await fetch(`${base}/api/manager/portal-visibility`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staff: { crm: false } })
  });
  assert.equal(noAuthPut.status, 401);

  const stfPut = await fetch(`${base}/api/manager/portal-visibility`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: stfCookie },
    body: JSON.stringify({ staff: { crm: false } })
  });
  assert.equal(stfPut.status, 403);

  const custPut = await fetch(`${base}/api/manager/portal-visibility`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ client: { reviews: false } })
  });
  assert.equal(custPut.status, 403);

  // 4. Invalid payloads return 400
  for (const badBody of [
    null,
    'str',
    { unknownGroup: { x: false } },
    { staff: { nonexistent: false } },
    { client: { reviews: 'false' } }
  ]) {
    const res = await fetch(`${base}/api/manager/portal-visibility`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
      body: JSON.stringify(badBody)
    });
    assert.equal(res.status, 400);
  }

  // 5. Partial updates merge onto stored state and preserve prior toggles + log audit
  const put1 = await fetch(`${base}/api/manager/portal-visibility`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ staff: { crm: false } })
  });
  assert.equal(put1.status, 200);
  const put1Json = await put1.json();
  assert.equal(put1Json.visibility.staff.crm, false);
  assert.equal(put1Json.visibility.staff.bookings, true);

  const put2 = await fetch(`${base}/api/manager/portal-visibility`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ client: { reviews: false } })
  });
  assert.equal(put2.status, 200);
  const put2Json = await put2.json();
  assert.equal(put2Json.visibility.staff.crm, false);
  assert.equal(put2Json.visibility.client.reviews, false);

  const auditRes = await pool.query(
    "SELECT action, target_type, target_id FROM audit_logs WHERE action = 'portal_visibility.update' ORDER BY id DESC LIMIT 1"
  );
  assert.equal(auditRes.rowCount, 1);
  assert.equal(auditRes.rows[0].target_type, 'app_settings');
  assert.equal(auditRes.rows[0].target_id, 'portal_visibility');
});

test('portal visibility: staff route guards block disabled staff sections with 403 while manager remains unrestricted', async (t) => {
  const { base } = await startServer(t);

  const mgrCookie = await login(
    base,
    process.env.MANAGER_USERNAME || 'Shady',
    process.env.MANAGER_PASSWORD || '12345678',
    'manager'
  );
  const stfCookie = await login(
    base,
    process.env.STAFF_USERNAME || 'Alexander',
    process.env.STAFF_PASSWORD || '12345678',
    'staff'
  );

  const cases = [
    { key: 'bookings', method: 'GET', path: '/api/staff/bookings' },
    { key: 'bookings', method: 'POST', path: '/api/events', body: {} },
    { key: 'bookings', method: 'POST', path: '/api/event-equipment', body: {} },
    { key: 'qr', method: 'POST', path: '/api/passes/verify', body: {} },
    { key: 'offers', method: 'POST', path: '/api/party-offers', body: {} },
    { key: 'crm', method: 'GET', path: '/api/crm/tasks' },
    { key: 'crm', method: 'GET', path: '/api/crm/customers' },
    { key: 'quotes', method: 'GET', path: '/api/rg/catalog' },
    { key: 'quote_orders', method: 'GET', path: '/api/rg/quote-orders' },
    { key: 'quote_orders', method: 'GET', path: '/api/rg/site-bookings' },
    { key: 'reports', method: 'GET', path: '/api/dashboard/me' },
    { key: 'notifications', method: 'GET', path: '/api/notifications' },
    { key: 'email', method: 'GET', path: '/api/emails/recipients' },
    { key: 'tickets', method: 'GET', path: '/api/tickets/pending' }
  ];

  // Disable all 10 staff keys at once
  const allOff = {
    bookings: false, qr: false, offers: false, crm: false, quotes: false,
    quote_orders: false, reports: false, notifications: false, email: false, tickets: false
  };
  const offRes = await fetch(`${base}/api/manager/portal-visibility`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ staff: allOff })
  });
  assert.equal(offRes.status, 200);

  for (const c of cases) {
    const opts = {
      method: c.method,
      headers: { Cookie: stfCookie, ...(c.body ? { 'Content-Type': 'application/json' } : {}) },
      ...(c.body ? { body: JSON.stringify(c.body) } : {})
    };
    const stfRes = await fetch(`${base}${c.path}`, opts);
    assert.equal(stfRes.status, 403, `expected 403 for staff on ${c.method} ${c.path} (${c.key})`);

    const mgrOpts = {
      method: c.method,
      headers: { Cookie: mgrCookie, ...(c.body ? { 'Content-Type': 'application/json' } : {}) },
      ...(c.body ? { body: JSON.stringify(c.body) } : {})
    };
    const mgrRes = await fetch(`${base}${c.path}`, mgrOpts);
    assert.notEqual(mgrRes.status, 403, `manager must not be blocked on ${c.method} ${c.path}`);
  }

  // Both qr and bookings off -> staff gets 403 on pass pdf
  const passBlocked = await fetch(`${base}/api/passes/999999/pdf`, { headers: { Cookie: stfCookie } });
  assert.equal(passBlocked.status, 403);

  // Enable bookings while qr stays false -> pass pdf is allowed (404 for nonexistent id, not 403)
  await fetch(`${base}/api/manager/portal-visibility`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ staff: { bookings: true } })
  });
  const passAllowedViaBookings = await fetch(`${base}/api/passes/999999/pdf`, { headers: { Cookie: stfCookie } });
  assert.equal(passAllowedViaBookings.status, 404);
});

test('portal visibility: client route guards hide disabled reads and reject disabled actions with 403', async (t) => {
  const { base } = await startServer(t);

  const mgrCookie = await login(
    base,
    process.env.MANAGER_USERNAME || 'Shady',
    process.env.MANAGER_PASSWORD || '12345678',
    'manager'
  );
  const stfCookie = await login(
    base,
    process.env.STAFF_USERNAME || 'Alexander',
    process.env.STAFF_PASSWORD || '12345678',
    'staff'
  );
  const custCookie = await registerCustomer(base, 'clientguard');

  async function setClientVis(patch) {
    const res = await fetch(`${base}/api/manager/portal-visibility`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
      body: JSON.stringify({ client: patch })
    });
    assert.equal(res.status, 200);
  }

  // 1. gallery = false
  await setClientVis({ gallery: false });
  const anonGallery = await (await fetch(`${base}/api/gallery`)).json();
  const custGallery = await (await fetch(`${base}/api/gallery`, { headers: { Cookie: custCookie } })).json();
  const mgrGallery = await (await fetch(`${base}/api/gallery`, { headers: { Cookie: mgrCookie } })).json();
  assert.deepEqual(anonGallery.photos, []);
  assert.deepEqual(custGallery.photos, []);
  assert.ok(mgrGallery.photos.length > 0);

  // 2. party_offers = false: empty list, 401 before 403 for anon POST /tickets, 403 for customer offerId
  await setClientVis({ party_offers: false });
  const anonOffers = await (await fetch(`${base}/api/party-offers`)).json();
  const custOffers = await (await fetch(`${base}/api/party-offers`, { headers: { Cookie: custCookie } })).json();
  assert.deepEqual(anonOffers.offers, []);
  assert.deepEqual(custOffers.offers, []);

  const anonTicket = await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ offerId: 1, tickets: 1, method: 'instapay' })
  });
  assert.equal(anonTicket.status, 401);

  const custOfferTicket = await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ offerId: 1, tickets: 1, method: 'instapay' })
  });
  assert.equal(custOfferTicket.status, 403);

  // Both gallery and party_offers false -> /tickets/upcoming empty and POST /tickets 403
  const upcomingEmpty = await (await fetch(`${base}/api/tickets/upcoming`, { headers: { Cookie: custCookie } })).json();
  assert.deepEqual(upcomingEmpty.events, []);
  const custEventTicket = await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ eventId: 1, tickets: 1, method: 'instapay' })
  });
  assert.equal(custEventTicket.status, 403);

  // 3. booking = false
  await setClientVis({ gallery: true, party_offers: true, booking: false });
  const custEvents = await (await fetch(`${base}/api/events`, { headers: { Cookie: custCookie } })).json();
  const stfEvents = await (await fetch(`${base}/api/events`, { headers: { Cookie: stfCookie } })).json();
  assert.deepEqual(custEvents.events, []);
  assert.ok(stfEvents.events.length > 0);

  const custBook = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ bookingType: 'package', eventId: 1 })
  });
  assert.equal(custBook.status, 403);

  const custPaymob = await fetch(`${base}/api/bookings/1/paymob-deposit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({})
  });
  assert.equal(custPaymob.status, 403);

  // 4. custom_booking = false (while booking = true)
  await setClientVis({ booking: true, custom_booking: false });
  const custCustomBook = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ bookingType: 'custom', customVenue: 'Alegria' })
  });
  assert.equal(custCustomBook.status, 403);

  // 5. promo_code = false
  await setClientVis({ custom_booking: true, promo_code: false });
  const promoVal = await fetch(`${base}/api/promos/validate?code=TEST&amount=1000`, {
    headers: { Cookie: custCookie }
  });
  assert.equal(promoVal.status, 403);

  const promoBook = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ bookingType: 'package', eventId: 1, promoCode: 'TEST' })
  });
  assert.equal(promoBook.status, 403);

  const promoTicket = await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ eventId: 1, tickets: 1, method: 'instapay', promoCode: 'TEST' })
  });
  assert.equal(promoTicket.status, 403);

  // 6. my_bookings = false
  await setClientVis({ promo_code: true, my_bookings: false });
  for (const [method, p] of [
    ['GET', '/api/bookings/mine'],
    ['GET', '/api/tickets/mine'],
    ['GET', '/api/notifications'],
    ['POST', '/api/notifications/read-all'],
    ['GET', '/api/bookings/1/summary-pdf'],
    ['GET', '/api/passes/1/qr.png'],
    ['GET', '/api/passes/1/pdf']
  ]) {
    const r = await fetch(`${base}${p}`, { method, headers: { Cookie: custCookie } });
    assert.equal(r.status, 403, `expected 403 for customer on ${method} ${p}`);
  }

  // 7. reviews = false
  await setClientVis({ my_bookings: true, reviews: false });
  const anonReviews = await (await fetch(`${base}/api/reviews`)).json();
  assert.deepEqual(anonReviews.reviews, []);
  assert.equal(anonReviews.count, 0);
  const custReviewPost = await fetch(`${base}/api/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ rating: 5, comment: 'تجربة ممتازة جدا' })
  });
  assert.equal(custReviewPost.status, 403);
});

test('portal visibility: manager HTML and JS expose visibility panel and controls', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const mgrHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'manager.html'), 'utf8');
  const mgrJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'manager.js'), 'utf8');

  assert.ok(mgrHtml.includes('data-mgr-open="visibility"'));
  assert.ok(mgrHtml.includes('data-panel="visibility"'));
  assert.ok(mgrHtml.includes('id="mgr-visibility-staff-list"'));
  assert.ok(mgrHtml.includes('id="mgr-visibility-client-list"'));
  assert.ok(mgrHtml.includes('id="mgr-visibility-save-btn"'));
  assert.ok(mgrHtml.includes('id="mgr-visibility-reset-btn"'));
  assert.ok(mgrJs.includes('/api/manager/portal-visibility'));
  assert.ok(mgrJs.includes("visibility:"));
});

test('portal visibility: staff JS enforces portal visibility, hash blocking, and empty state', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const staffJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'staff.js'), 'utf8');

  assert.ok(staffJs.includes('/api/portal-visibility'));
  assert.ok(staffJs.includes('quote_orders'));
  assert.ok(staffJs.includes('isStaffPanelAllowed'));
  assert.ok(staffJs.includes('staff-cards-empty'));
  assert.ok(staffJs.includes('staff-party-offer-btn'));
  assert.ok(staffJs.includes('applyStaffVisibility'));
});

test('portal visibility: client HTML and JS enforce visibility and decouple party-offers from booking', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const indexJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'index.js'), 'utf8');
  const offersJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'party-offers.js'), 'utf8');

  const partyPos = indexHtml.indexOf('id="party-offers-section"');
  const eventsViewPos = indexHtml.indexOf('id="events-view"');
  assert.ok(partyPos > -1 && eventsViewPos > -1 && partyPos < eventsViewPos, 'party-offers-section must live outside events-view');
  assert.ok(indexHtml.includes('id="booking-promo-wrap"'));
  assert.ok(offersJs.includes('data-offer-book-btn'));
  assert.ok(indexJs.includes('/api/portal-visibility'));
  assert.ok(indexJs.includes('applyClientVisibility'));
  for (const key of ['gallery', 'party_offers', 'booking', 'custom_booking', 'promo_code', 'my_bookings', 'reviews']) {
    assert.ok(indexJs.includes(key), `index.js must handle client.${key}`);
  }
});

test('portal visibility: uses isolated test DB and wraps POST /api/bookings visibility read in try/catch', async (t) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { pool } = await startServer(t);
  const dbRes = await pool.query('SELECT current_database() AS name');
  assert.equal(dbRes.rows[0].name, 'layali_test_portal_visibility');

  const apiJs = fs.readFileSync(path.join(__dirname, '..', 'routes', 'api.js'), 'utf8');
  const postBookingsStart = apiJs.indexOf("router.post('/bookings', requireRole('customer')");
  assert.ok(postBookingsStart > -1);
  const slice = apiJs.slice(postBookingsStart, postBookingsStart + 700);
  const tryIdx = slice.indexOf('try {');
  const visIdx = slice.indexOf('getPortalVisibility(');
  assert.ok(tryIdx > -1 && visIdx > tryIdx, 'getPortalVisibility in POST /bookings must run inside try/catch');
});

test('portal visibility: i18n translates all 17 manager visibility toggle labels', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const mgrJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'manager.js'), 'utf8');
  const i18nJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'i18n.js'), 'utf8');

  const blockMatch = mgrJs.match(/const VISIBILITY_LABELS = \{([\s\S]*?)\n  \};/);
  assert.ok(blockMatch, 'VISIBILITY_LABELS block must exist in manager.js');
  const labels = Array.from(blockMatch[1].matchAll(/\['[^']+',\s*'([^']+)'\]/g)).map((m) => m[1]);
  assert.equal(labels.length, 17);
  for (const label of labels) {
    assert.ok(i18nJs.includes(`'${label}':`), `missing AR_TO_EN translation for: ${label}`);
  }
});

test('portal visibility: client startup waits on shared visibility promise and handles live transitions', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const indexJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'index.js'), 'utf8');
  const offersJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'party-offers.js'), 'utf8');
  const bizJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'business-features.js'), 'utf8');

  assert.ok(indexJs.includes('__layaliVisibilityReady'));
  assert.ok(offersJs.includes('__layaliVisibilityReady'));
  assert.ok(bizJs.includes('__layaliVisibilityReady'));
  assert.ok(indexJs.includes('__layaliReloadReviews'));
  assert.ok(indexJs.includes('.gallery-item.is-offer'));
  assert.ok(indexJs.includes('if (clientVisibility.my_bookings) await loadMyBookings()'));
});

test('portal visibility: staff JS reloads skipped panels on false->true transition and full refresh', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const staffJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'staff.js'), 'utf8');

  assert.ok(staffJs.includes('staffWorkspaceShown'));
  assert.ok(staffJs.includes('!prevVis.crm && staffVisibility.crm'));
  assert.ok(staffJs.includes('!prevVis.bookings && staffVisibility.bookings'));
});
