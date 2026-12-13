'use strict';

/**
 * The venue list behind every «القاعة / الكافيه» dropdown.
 *
 * It used to be hardcoded in four places; the manager now adds, renames and
 * deletes venues and every booking, offer and quote reads the same list.
 * Runs against PGDATABASE=layali_test.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

test('the manager edits the venue list and every booking form follows it', async (t) => {
  const prevDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  const base = `http://127.0.0.1:${server.address().port}`;
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const venueName = `قاعة اختبار ${unique}`;
  const renamed = `قاعة اختبار معدلة ${unique}`;

  // 1. The seeded list is the old dropdown, exactly, with its capacities.
  const initial = await (await fetch(`${base}/api/venues`)).json();
  const names = initial.venues.map((v) => v.name);
  assert.ok(names.includes('Alegria'), 'the short Alegria option is still there');
  assert.ok(names.includes('Royal Gate Conference Hall'), 'the printed Royal Gate names are kept');
  assert.ok(names.includes('Alegria Cafe — أسيوط'), 'the Arabic venue names are kept');
  const hall = initial.venues.find((v) => v.name === 'Royal Gate Conference Hall');
  assert.equal(Number(hall.capacity), 200);
  assert.equal(Number(hall.price_half), 6800);
  assert.equal(Number(hall.price_full), 10000);
  assert.equal(initial.venues.length >= 15, true, 'the whole old list is seeded');

  // 2. A manager adds a venue and it reaches the public list.
  const managerLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.MANAGER_USERNAME || 'Shady',
      password: process.env.MANAGER_PASSWORD || '12345678'
    })
  });
  assert.equal(managerLogin.status, 200);
  const mgrCookie = managerLogin.headers.get('set-cookie').split(';')[0];
  const mgr = { 'Content-Type': 'application/json', Cookie: mgrCookie };

  const created = await fetch(`${base}/api/manager/venues`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ name: venueName, capacity: 120, priceHalf: 1500, priceFull: 2400 })
  });
  assert.equal(created.status, 201);
  const venueId = Number((await created.json()).venue.id);
  assert.ok(venueId > 0);

  const afterAdd = await (await fetch(`${base}/api/venues`)).json();
  const added = afterAdd.venues.find((v) => v.name === venueName);
  assert.ok(added, 'the new venue is in the dropdown list');

  // A duplicate name is refused instead of quietly doubling the option.
  const duplicate = await fetch(`${base}/api/manager/venues`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ name: venueName, capacity: 10 })
  });
  assert.equal(duplicate.status, 409);

  // 3. A customer books at the new venue and is charged its own price.
  const customer = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل قاعات تجريبي كامل',
      phone: `0105${String(unique).slice(-7)}`,
      email: `venue_${unique}@example.com`,
      password: 'Password123!',
      gender: 'male'
    })
  });
  assert.equal(customer.status, 201);
  const custCookie = customer.headers.get('set-cookie').split(';')[0];

  const bookingBody = (venue) => JSON.stringify({
    bookingType: 'custom',
    customVenue: venue,
    customDurationPackage: 'half_none',
    customCoffeeBreakId: 'none',
    customMealId: 'none',
    customEquipmentIds: [],
    wantsChairs: false,
    wantsSoundSystem: false,
    wantsPhotography: false,
    partyTitle: `حجز قاعة ${unique}`,
    requestedDate: '2026-12-29',
    guestCount: 30,
    customerNotes: ''
  });

  const booked = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: bookingBody(venueName)
  });
  assert.equal(booked.status, 201, await booked.clone().text());
  const booking = (await booked.json()).booking;
  assert.equal(Number(booking.total_price), 1500, 'the new venue charges the price the manager set');

  // 4. Rename: the new name is offered, the booking keeps the text it was made with.
  const patched = await fetch(`${base}/api/manager/venues/${venueId}`, {
    method: 'PATCH',
    headers: mgr,
    body: JSON.stringify({ name: renamed, capacity: 130 })
  });
  assert.equal(patched.status, 200);
  const afterRename = await (await fetch(`${base}/api/venues`)).json();
  assert.equal(afterRename.venues.some((v) => v.name === venueName), false, 'the old name left the list');
  assert.ok(afterRename.venues.some((v) => v.name === renamed), 'the new name is offered');

  const stored = await getPool().query('SELECT custom_venue FROM bookings WHERE id = $1', [booking.id]);
  assert.equal(stored.rows[0].custom_venue, venueName, 'the old booking keeps the name it was made with');

  // 5. Delete hides it from the list and refuses new bookings under that name.
  const deleted = await fetch(`${base}/api/manager/venues/${venueId}`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  assert.equal(deleted.status, 200);
  const afterDelete = await (await fetch(`${base}/api/venues`)).json();
  assert.equal(afterDelete.venues.some((v) => v.name === renamed), false, 'the deleted venue is gone from the dropdown');

  const managerList = await (await fetch(`${base}/api/manager/venues`, { headers: { Cookie: mgrCookie } })).json();
  const row = managerList.venues.find((v) => Number(v.id) === venueId);
  assert.ok(row, 'the manager still sees it, so it can come back');
  assert.equal(row.is_active, false);

  const refused = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: bookingBody(renamed)
  });
  assert.equal(refused.status, 400, 'a deleted venue cannot be booked');

  // 6. Only the manager edits the list.
  const staffLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.STAFF_USERNAME || 'Alexander',
      password: process.env.STAFF_PASSWORD || '12345678'
    })
  });
  const staffCookie = staffLogin.headers.get('set-cookie').split(';')[0];
  assert.equal(
    (await fetch(`${base}/api/manager/venues`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ name: 'قاعة موظف' })
    })).status,
    403
  );

  // 7. Clean up what this test created.
  const pool = getPool();
  await pool.query('DELETE FROM payments WHERE booking_id = $1', [booking.id]);
  await pool.query('DELETE FROM bookings WHERE id = $1', [booking.id]);
  await pool.query('DELETE FROM customers WHERE email = $1', [`venue_${unique}@example.com`]);
  await pool.query('DELETE FROM users WHERE LOWER(email) = $1', [`venue_${unique}@example.com`]);
  await pool.query('DELETE FROM venues WHERE id = $1', [venueId]);
});
