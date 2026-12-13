'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

/**
 * The conference equipment list on the booking form: the manager and the staff
 * both add an item and edit an existing one, only the manager retires one, and
 * whatever the list says is what the saved booking charges.
 */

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

  const createdSlugs = [];

  t.after(async () => {
    if (createdSlugs.length > 0) {
      await pool.query('DELETE FROM pdf_equipment_items WHERE slug = ANY($1::text[])', [createdSlugs]);
    }
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  return { pool, base: `http://127.0.0.1:${server.address().port}`, createdSlugs };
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

function json(cookie) {
  return { 'Content-Type': 'application/json', cookie };
}

async function createBooking(base, cookie, equipmentIds) {
  const res = await fetch(`${base}/api/manager/bookings`, {
    method: 'POST',
    headers: json(cookie),
    body: JSON.stringify({
      bookingType: 'custom',
      customVenue: 'Royal Gate Conference Hall',
      customDurationPackage: 'half_none',
      guestCount: 10,
      customEquipmentIds: equipmentIds,
      customerName: 'عميل اختبار المعدات',
      partyTitle: 'اختبار قائمة المعدات',
      requestedDate: '2027-03-01',
      wantsChairs: false,
      wantsSoundSystem: false,
      wantsPhotography: false
    })
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  return body.booking;
}

test('equipment list: the printed items are there and the staff can add and edit one', async (t) => {
  const { base, createdSlugs } = await startServer(t);

  // Public read: the customer booking page renders the same chips.
  const listRes = await fetch(`${base}/api/event-equipment`);
  assert.equal(listRes.status, 200);
  const seeded = (await listRes.json()).items;
  assert.ok(seeded.length >= 13);
  const podium = seeded.find((i) => i.slug === 'podium');
  assert.ok(podium);
  assert.equal(podium.price, 1200);
  assert.equal(seeded.find((i) => i.slug === 'led').price, 500);

  const stf = await login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');

  const createRes = await fetch(`${base}/api/event-equipment`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ name: 'شاشة تفاعلية 75 بوصة', price: 3900 })
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).item;
  createdSlugs.push(created.slug);
  assert.equal(created.name, 'شاشة تفاعلية 75 بوصة');
  assert.equal(created.price, 3900);

  // It is on the list both roles read.
  const listed = (await (await fetch(`${base}/api/event-equipment`)).json()).items;
  assert.ok(listed.some((i) => i.slug === created.slug));

  // The staff can re-price and rename it.
  const patchRes = await fetch(`${base}/api/event-equipment/${created.slug}`, {
    method: 'PATCH',
    headers: json(stf),
    body: JSON.stringify({ name: 'شاشة تفاعلية 75 بوصة (تحديث)', price: 4200 })
  });
  assert.equal(patchRes.status, 200);
  const patched = (await patchRes.json()).item;
  assert.equal(patched.price, 4200);
  assert.equal(patched.name, 'شاشة تفاعلية 75 بوصة (تحديث)');

  // And the booking charges exactly what the list says.
  const withoutItem = await createBooking(base, mgr, []);
  const withItem = await createBooking(base, mgr, [created.slug]);
  assert.equal(withItem.total_price - withoutItem.total_price, 4200);

  // Retiring it stays with the manager.
  const staffDelete = await fetch(`${base}/api/event-equipment/${created.slug}`, { method: 'DELETE', headers: { cookie: stf } });
  assert.equal(staffDelete.status, 403);
  const stillThere = (await (await fetch(`${base}/api/event-equipment`)).json()).items;
  assert.ok(stillThere.some((i) => i.slug === created.slug));

  const mgrDelete = await fetch(`${base}/api/event-equipment/${created.slug}`, { method: 'DELETE', headers: { cookie: mgr } });
  assert.equal(mgrDelete.status, 200);
  const afterDelete = (await (await fetch(`${base}/api/event-equipment`)).json()).items;
  assert.equal(afterDelete.some((i) => i.slug === created.slug), false);
});

test('equipment list: bad input and anonymous writes are refused', async (t) => {
  const { base } = await startServer(t);
  const stf = await login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');

  const shortName = await fetch(`${base}/api/event-equipment`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ name: 'ش', price: 100 })
  });
  assert.equal(shortName.status, 400);

  const badPrice = await fetch(`${base}/api/event-equipment`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ name: 'بند بسعر غلط', price: -10 })
  });
  assert.equal(badPrice.status, 400);

  const emptyPatch = await fetch(`${base}/api/event-equipment/podium`, { method: 'PATCH', headers: json(stf), body: JSON.stringify({}) });
  assert.equal(emptyPatch.status, 400);

  const unknown = await fetch(`${base}/api/event-equipment/nope-not-here`, {
    method: 'PATCH',
    headers: json(stf),
    body: JSON.stringify({ price: 10 })
  });
  assert.equal(unknown.status, 404);

  const anon = await fetch(`${base}/api/event-equipment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'بند من غير تسجيل', price: 100 })
  });
  assert.equal(anon.status, 401);
});
