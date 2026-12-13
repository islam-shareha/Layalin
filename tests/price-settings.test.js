'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');
const pricing = require('../services/pricing');

const DEFAULTS = {
  photography: pricing.DEFAULT_PRICES.photography,
  soundSystem: pricing.DEFAULT_PRICES.soundSystem,
  chairs: Object.assign({}, pricing.DEFAULT_PRICES.chairs)
};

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
    // Leave the shared test database as it was found: the manager booking list in
    // the other test files is a single page, so stray bookings push theirs out of it.
    if (createdBookingIds.length > 0) {
      await pool.query('DELETE FROM bookings WHERE id = ANY($1::bigint[])', [createdBookingIds]);
    }
    await pricing.savePriceSettings(pool, DEFAULTS);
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

test('price settings: manager edits, others are refused, and bookings charge the edited price', async (t) => {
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

  const uniqueSuffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const regRes = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل إعدادات الأسعار تجريبي',
      phone: `0109${Math.floor(Math.random() * 9000000) + 1000000}`,
      email: `prices_${uniqueSuffix}@example.com`,
      password: 'Password123!'
    })
  });
  assert.equal(regRes.status, 201);
  const custCookie = regRes.headers.get('set-cookie').split(';')[0];

  // 1. Reading is open (the booking form shows prices before signing in)
  const readRes = await fetch(`${base}/api/price-settings`);
  assert.equal(readRes.status, 200);
  const readData = await readRes.json();
  assert.ok(readData.settings);
  assert.equal(typeof readData.settings.photography, 'number');
  assert.equal(typeof readData.settings.soundSystem, 'number');
  assert.equal(readData.settings.chairs.length, pricing.CHAIR_STYLES.length);
  const chairStyles = readData.settings.chairs.map((row) => row.style);
  assert.deepEqual(chairStyles, pricing.CHAIR_STYLES);

  // 2. Only a manager may change them
  const body = JSON.stringify({ photography: 2400, soundSystem: 3100 });
  const anonPut = await fetch(`${base}/api/price-settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body
  });
  assert.equal(anonPut.status, 401);

  const staffPut = await fetch(`${base}/api/price-settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: stfCookie },
    body
  });
  assert.equal(staffPut.status, 403);

  const custPut = await fetch(`${base}/api/price-settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body
  });
  assert.equal(custPut.status, 403);

  // 3. Invalid values are rejected and nothing is written
  const invalidBodies = [
    { photography: -5 },
    { photography: 'abc' },
    { soundSystem: null },
    { soundSystem: 1e9 },
    { chairs: { '   ': 10 } },
    { chairs: { 'نوع:بكولون': 10 } },
    { chairs: 'nope' },
    {}
  ];
  for (const invalid of invalidBodies) {
    const res = await fetch(`${base}/api/price-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
      body: JSON.stringify(invalid)
    });
    assert.equal(res.status, 400, `Expected 400 for ${JSON.stringify(invalid)}`);
  }
  const afterInvalid = await (await fetch(`${base}/api/price-settings`)).json();
  assert.equal(afterInvalid.settings.photography, DEFAULTS.photography);
  assert.equal(afterInvalid.settings.soundSystem, DEFAULTS.soundSystem);

  // 3b. A brand new chair type is accepted: the manager owns the chair list
  const addChair = await fetch(`${base}/api/price-settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ chairs: { 'كراسي جديدة للاختبار': 123 } })
  });
  assert.equal(addChair.status, 200);
  const withNewChair = await (await fetch(`${base}/api/price-settings`)).json();
  assert.ok(withNewChair.settings.chairs.some((row) => row.style === 'كراسي جديدة للاختبار' && row.price === 123));

  // 3c. A rename moves the row and keeps its price
  const renameRes = await fetch(`${base}/api/chair-styles/rename`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ from: 'كراسي جديدة للاختبار', to: 'كراسي جديدة بعد التعديل' })
  });
  assert.equal(renameRes.status, 200);
  const afterRename = await (await fetch(`${base}/api/price-settings`)).json();
  assert.ok(afterRename.settings.chairs.some((row) => row.style === 'كراسي جديدة بعد التعديل' && row.price === 123));
  assert.ok(!afterRename.settings.chairs.some((row) => row.style === 'كراسي جديدة للاختبار'));

  const anonRename = await fetch(`${base}/api/chair-styles/rename`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'كراسي جديدة بعد التعديل', to: 'x' })
  });
  assert.equal(anonRename.status, 401);

  // 4. Manager update is stored and read back
  const targetStyle = 'كراسي مسرح / مؤتمرات';
  const updateRes = await fetch(`${base}/api/price-settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({
      photography: 500,
      soundSystem: 1000,
      chairs: { [targetStyle]: 100 }
    })
  });
  assert.equal(updateRes.status, 200);
  const updateData = await updateRes.json();
  assert.equal(updateData.settings.photography, 500);
  assert.equal(updateData.settings.soundSystem, 1000);
  assert.equal(updateData.settings.chairs.find((row) => row.style === targetStyle).price, 100);

  const storedRow = await pool.query('SELECT amount::float8 AS amount FROM price_settings WHERE key = $1', [
    pricing.chairKey(targetStyle)
  ]);
  assert.equal(storedRow.rows[0].amount, 100);

  // 5. A new custom booking charges the edited prices
  const bookingRes = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({
      bookingType: 'custom',
      customVenue: 'Alegria',
      customDurationPackage: 'half_none',
      customCoffeeBreakId: 'none',
      customMealId: 'none',
      customEquipmentIds: [],
      wantsChairs: true,
      chairStyle: targetStyle,
      chairsCount: 2,
      wantsSoundSystem: true,
      soundSystemCount: 1,
      wantsPhotography: true,
      partyTitle: `حجز أسعار ${uniqueSuffix}`,
      requestedDate: '2026-12-27',
      guestCount: 40,
      customerNotes: ''
    })
  });
  assert.equal(bookingRes.status, 201);
  const booking = (await bookingRes.json()).booking;
  createdBookingIds.push(Number(booking.id));
  // Alegria base 8000 + 2 chairs x 100 + 1 sound x 1000 + photography 500
  assert.equal(Number(booking.total_price), 9700);

  // 6. The deposit the customer enters becomes a real payment record
  const depositRes = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({
      bookingType: 'custom',
      customVenue: 'Alegria',
      customDurationPackage: 'half_none',
      customCoffeeBreakId: 'none',
      customMealId: 'none',
      customEquipmentIds: [],
      wantsChairs: false,
      wantsSoundSystem: false,
      wantsPhotography: false,
      depositAmount: 1500,
      depositMethod: 'instapay',
      partyTitle: `حجز عربون ${uniqueSuffix}`,
      requestedDate: '2026-12-28',
      guestCount: 30,
      customerNotes: ''
    })
  });
  assert.equal(depositRes.status, 201);
  const depositBooking = (await depositRes.json()).booking;
  createdBookingIds.push(Number(depositBooking.id));

  const paymentsRes = await fetch(`${base}/api/bookings/${depositBooking.id}/payments`, {
    headers: { Cookie: mgrCookie }
  });
  assert.equal(paymentsRes.status, 200);
  const paymentsData = await paymentsRes.json();
  const depositRow = (paymentsData.payments || []).find((p) => p.kind === 'deposit');
  assert.ok(depositRow, 'Expected the deposit to be recorded as a payment');
  assert.equal(Number(depositRow.amount), 1500);
  assert.equal(depositRow.method, 'instapay');

  // 7. A deposit larger than the booking total is refused
  const tooMuchRes = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({
      bookingType: 'custom',
      customVenue: 'Alegria',
      customDurationPackage: 'half_none',
      customCoffeeBreakId: 'none',
      customMealId: 'none',
      customEquipmentIds: [],
      wantsChairs: false,
      wantsSoundSystem: false,
      wantsPhotography: false,
      depositAmount: 999999,
      depositMethod: 'cash',
      partyTitle: `حجز عربون كبير ${uniqueSuffix}`,
      requestedDate: '2026-12-29',
      guestCount: 30,
      customerNotes: ''
    })
  });
  assert.equal(tooMuchRes.status, 400);

  // 8. A deposit without a payment type is refused
  const noMethodRes = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({
      bookingType: 'custom',
      customVenue: 'Alegria',
      customDurationPackage: 'half_none',
      customCoffeeBreakId: 'none',
      customMealId: 'none',
      customEquipmentIds: [],
      wantsChairs: false,
      wantsSoundSystem: false,
      wantsPhotography: false,
      depositAmount: 100,
      depositMethod: '',
      partyTitle: `حجز عربون بدون نوع ${uniqueSuffix}`,
      requestedDate: '2026-12-30',
      guestCount: 30,
      customerNotes: ''
    })
  });
  assert.equal(noMethodRes.status, 400);

  // 9. The manager page carries the price settings form
  const mgrPage = await fetch(`${base}/manager`, { headers: { Cookie: mgrCookie } });
  assert.equal(mgrPage.status, 200);
  const mgrHtml = await mgrPage.text();
  assert.ok(mgrHtml.includes('id="mgr-price-settings-form"'));
  assert.ok(mgrHtml.includes('id="mgr-price-photography"'));
  assert.ok(mgrHtml.includes('id="mgr-price-sound"'));
  assert.ok(mgrHtml.includes('id="mgr-price-chairs"'));

  // 10. The customer booking form carries the renamed questions and the deposit fields
  const homePage = await fetch(`${base}/`, { headers: { Cookie: custCookie } });
  assert.equal(homePage.status, 200);
  const homeHtml = await homePage.text();
  assert.ok(homeHtml.includes('id="booking-deposit-amount"'));
  assert.ok(homeHtml.includes('id="booking-deposit-method"'));
  assert.ok(homeHtml.includes('خدمة التصوير'));
  assert.ok(homeHtml.includes('id="booking-chair-unit-label"'));
  assert.ok(homeHtml.includes('id="booking-sound-unit-label"'));

  // 11. The staff and manager custom-request forms use the same labels and prices
  const staffPage = await fetch(`${base}/staff`);
  assert.equal(staffPage.status, 200);
  const staffHtml = await staffPage.text();
  assert.ok(staffHtml.includes('id="staff-chair-price-label"'));
  assert.ok(staffHtml.includes('id="staff-sound-unit-label"'));
  assert.ok(staffHtml.includes('id="staff-photo-price-label"'));
  assert.ok(!staffHtml.includes('هل تريد كراسي؟'));
  assert.ok(!staffHtml.includes('هل تريد ساوند سيستيم؟'));
  assert.ok(mgrHtml.includes('id="mgr-chair-price-label"'));
  assert.ok(mgrHtml.includes('id="mgr-sound-unit-label"'));
  assert.ok(mgrHtml.includes('id="mgr-photo-price-label"'));
  assert.ok(!mgrHtml.includes('هل تريد كراسي؟'));
  assert.ok(!mgrHtml.includes('هل تريد ساوند سيستيم؟'));
  assert.ok(!homeHtml.includes('هل تريد كراسي؟'));
});
