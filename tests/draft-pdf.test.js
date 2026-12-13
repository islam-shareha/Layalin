'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');
const pricing = require('../services/pricing');

async function startServer(t) {
  const prevDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();

  const pool = getPool();
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const createdBookingIds = [];

  t.after(async () => {
    if (createdBookingIds.length > 0) {
      await pool.query('DELETE FROM payments WHERE booking_id = ANY($1::bigint[])', [createdBookingIds]);
      await pool.query('DELETE FROM bookings WHERE id = ANY($1::bigint[])', [createdBookingIds]);
    }
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  return { pool, base: `http://127.0.0.1:${server.address().port}`, createdBookingIds };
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

function isPdfResponse(res, buffer) {
  return res.status === 200
    && String(res.headers.get('content-type')).includes('application/pdf')
    && buffer.length > 1000
    && buffer.subarray(0, 4).toString() === '%PDF';
}

test('draft PDFs: the typed request comes back as a PDF and nothing is stored', async (t) => {
  const { pool, base, createdBookingIds } = await startServer(t);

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

  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const regRes = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل مسودة الـ PDF',
      phone: `0107${Math.floor(Math.random() * 9000000) + 1000000}`,
      email: `draft_${suffix}@example.com`,
      password: 'Password123!'
    })
  });
  assert.equal(regRes.status, 201);
  const custCookie = regRes.headers.get('set-cookie').split(';')[0];

  const customPayload = {
    bookingType: 'custom',
    customVenue: 'Alegria',
    customDurationPackage: 'half_none',
    customCoffeeBreakId: 'none',
    customMealId: 'none',
    customEquipmentIds: ['sound1', 'podium'],
    wantsChairs: true,
    chairStyle: 'كراسي شيفاري ذهبي',
    chairsCount: 50,
    wantsSoundSystem: true,
    soundSystemCount: 1,
    wantsPhotography: true,
    partyTitle: `حفلة مسودة ${suffix}`,
    requestedDate: '2027-02-14',
    guestCount: 80,
    customerNotes: 'ملاحظة من الفورم',
    depositAmount: 3000,
    depositMethod: 'cash'
  };

  // 1. The draft PDF is served to a signed-out visitor too: the customer form is
  //    filled before anyone logs in, and the route only reads.
  const bookingsBefore = await pool.query('SELECT COUNT(*)::int AS cnt FROM bookings');
  const draftRes = await fetch(`${base}/api/pdf/booking-draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(customPayload)
  });
  const draftBuffer = Buffer.from(await draftRes.arrayBuffer());
  assert.ok(isPdfResponse(draftRes, draftBuffer), 'expected a PDF from the draft route');
  const bookingsAfter = await pool.query('SELECT COUNT(*)::int AS cnt FROM bookings');
  assert.equal(bookingsAfter.rows[0].cnt, bookingsBefore.rows[0].cnt, 'draft must not create a booking');

  // 2. Saving the same request charges exactly what the draft helper computed.
  const createRes = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify(customPayload)
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).booking;
  createdBookingIds.push(created.id);

  const stored = await pool.query('SELECT total_price::float8 AS total_price FROM bookings WHERE id = $1', [created.id]);
  const priceSettings = await pricing.getPriceSettings(pool);
  const expected = require('../routes/api').computeCustomBookingTotals({
    venue: customPayload.customVenue,
    durationPackage: customPayload.customDurationPackage,
    guests: customPayload.guestCount,
    coffeeBreakId: customPayload.customCoffeeBreakId,
    mealId: customPayload.customMealId,
    equipmentIds: customPayload.customEquipmentIds,
    needChairs: true,
    chairStyle: customPayload.chairStyle,
    chairsCount: customPayload.chairsCount,
    needSound: true,
    soundCount: customPayload.soundSystemCount,
    needPhotography: true,
    priceSettings,
    mergedNotes: ''
  });
  assert.equal(stored.rows[0].total_price, expected.totalPrice);
  assert.equal(stored.rows[0].total_price, 8000 + 50 * 60 + 2500 + 1950 + 1200 + priceSettings.photography);

  // 3. A package draft works and stays empty of rows as well.
  const evRes = await pool.query('SELECT id FROM events WHERE is_active = true ORDER BY id LIMIT 1');
  if (evRes.rowCount > 0) {
    const beforePkg = await pool.query('SELECT COUNT(*)::int AS cnt FROM bookings');
    const pkgDraft = await fetch(`${base}/api/pdf/booking-draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingType: 'package',
        eventId: evRes.rows[0].id,
        wantsPhotography: true,
        partyTitle: `باقة مسودة ${suffix}`,
        requestedDate: '2027-03-01',
        guestCount: 60
      })
    });
    const pkgBuffer = Buffer.from(await pkgDraft.arrayBuffer());
    assert.ok(isPdfResponse(pkgDraft, pkgBuffer), 'expected a PDF for the package draft');
    const afterPkg = await pool.query('SELECT COUNT(*)::int AS cnt FROM bookings');
    assert.equal(afterPkg.rows[0].cnt, beforePkg.rows[0].cnt, 'package draft must not create a booking');
  }

  // 4. The offer draft is for staff and managers only.
  const offerPayload = {
    title: 'عرض مسودة',
    venueName: 'Alegria',
    price: 15000,
    capacity: 120,
    chairsCount: 100,
    photographyPrice: 2000,
    category: 'زفاف',
    timeSlot: 'مسائية (5:00 م - 10:00 م)',
    description: 'تفاصيل تجريبية'
  };
  const anonOffer = await fetch(`${base}/api/pdf/offer-draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(offerPayload)
  });
  assert.equal(anonOffer.status, 401);

  const staffOffer = await fetch(`${base}/api/pdf/offer-draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: stfCookie },
    body: JSON.stringify(offerPayload)
  });
  const offerBuffer = Buffer.from(await staffOffer.arrayBuffer());
  assert.ok(isPdfResponse(staffOffer, offerBuffer), 'expected a PDF from the offer draft route');

  const mgrOffer = await fetch(`${base}/api/pdf/offer-draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify(offerPayload)
  });
  assert.equal(mgrOffer.status, 200);

  const eventsAfter = await pool.query('SELECT COUNT(*)::int AS cnt FROM events WHERE title = $1', [offerPayload.title]);
  assert.equal(eventsAfter.rows[0].cnt, 0, 'offer draft must not create an event');

  // 5. The time picker list is served from the packages already saved.
  const slotsRes = await fetch(`${base}/api/time-slots`);
  assert.equal(slotsRes.status, 200);
  const slotsData = await slotsRes.json();
  assert.ok(Array.isArray(slotsData.slots));
});
