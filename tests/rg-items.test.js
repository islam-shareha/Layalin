'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

/**
 * Royal Gate catalogue items: the manager and the staff both keep the lists
 * current. The staff adds a new item and edits an existing one; retiring an
 * item from the lists stays with the manager.
 *
 * Everything here is created inside this file and removed in the after hook, so
 * the seeded catalogue the other test files assert on is left exactly as it was.
 * New items are always equipment: the meal list is counted exactly elsewhere.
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

  const createdIds = [];

  t.after(async () => {
    if (createdIds.length > 0) {
      await pool.query('DELETE FROM rg_items WHERE id = ANY($1::int[])', [createdIds]);
    }
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  return { pool, base: `http://127.0.0.1:${server.address().port}`, createdIds };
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

const manager = (base) => login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');
const staff = (base) => login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');

async function catalog(base, cookie) {
  const res = await fetch(`${base}/api/rg/catalog`, { headers: { cookie } });
  assert.equal(res.status, 200);
  return res.json();
}

test('royal gate items: the staff add an item and it reaches both lists, the totals and the PDF', async (t) => {
  const { base, createdIds } = await startServer(t);
  const stf = await staff(base);
  const mgr = await manager(base);

  const createRes = await fetch(`${base}/api/rg/items`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({
      category: 'equipment',
      nameAr: 'شاشة عرض تفاعلية',
      nameEn: 'Interactive Display',
      price: 1250,
      unitAr: 'لليوم',
      unitEn: 'per day',
      descriptionAr: 'شاشة 65 بوصة باللمس',
      perPax: false
    })
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).item;
  createdIds.push(created.id);
  assert.equal(created.nameAr, 'شاشة عرض تفاعلية');
  assert.equal(created.price, 1250);
  assert.equal(created.category, 'equipment');
  assert.equal(created.unitAr, 'لليوم');
  assert.equal(created.slug, created.slug.toLowerCase());

  // Both roles see it in the catalogue immediately.
  for (const cookie of [stf, mgr]) {
    const listed = await catalog(base, cookie);
    const found = listed.items.find((i) => i.id === created.id);
    assert.ok(found, 'the new item must be listed for both roles');
    assert.equal(found.nameAr, 'شاشة عرض تفاعلية');
    assert.equal(found.price, 1250);
  }

  // It is priced into the quote like any other item.
  const hall = (await catalog(base, stf)).venues.find((v) => v.slug === 'conference-hall');
  const quoteRes = await fetch(`${base}/api/rg/quote`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ venueId: null, dayType: 'half', tier: 'none', pax: 10, items: [{ id: created.id, qty: 2 }] })
  });
  assert.equal(quoteRes.status, 200);
  const { quote } = await quoteRes.json();
  assert.equal(quote.lines.length, 1);
  assert.equal(quote.lines[0].unitPrice, 1250);
  assert.equal(quote.lines[0].amount, 2500);
  assert.equal(quote.subtotal, 2500);
  assert.equal(quote.vat, Math.round(2500 * 14) / 100);
  assert.equal(quote.total, 2500 + quote.vat);

  // And the printed quote still comes out.
  const pdfRes = await fetch(`${base}/api/rg/quote/pdf`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ venueId: hall.id, dayType: 'half', tier: 'none', pax: 10, items: [{ id: created.id, qty: 2 }] })
  });
  assert.equal(pdfRes.status, 200);
  const pdf = Buffer.from(await pdfRes.arrayBuffer());
  assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdf.length > 2000);
});

test('royal gate items: the staff edit an item, only the manager retires it', async (t) => {
  const { base, createdIds } = await startServer(t);
  const stf = await staff(base);
  const mgr = await manager(base);

  const createRes = await fetch(`${base}/api/rg/items`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ category: 'equipment', nameAr: 'بند للتعديل', price: 100, unitAr: 'لليوم' })
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).item;
  createdIds.push(created.id);

  // The staff can change the name, the price, the unit, the description and per-pax.
  const patchRes = await fetch(`${base}/api/rg/items/${created.id}`, {
    method: 'PATCH',
    headers: json(stf),
    body: JSON.stringify({
      nameAr: 'بند بعد التعديل',
      price: 875,
      unitAr: 'للفرد',
      descriptionAr: 'وصف جديد من الموظف',
      perPax: true
    })
  });
  assert.equal(patchRes.status, 200);
  const patched = (await patchRes.json()).item;
  assert.equal(patched.nameAr, 'بند بعد التعديل');
  assert.equal(patched.price, 875);
  assert.equal(patched.unitAr, 'للفرد');
  assert.equal(patched.descriptionAr, 'وصف جديد من الموظف');
  assert.equal(patched.perPax, true);

  // The edit is what the catalogue and the quote use from now on.
  const listed = await catalog(base, mgr);
  const found = listed.items.find((i) => i.id === created.id);
  assert.equal(found.nameAr, 'بند بعد التعديل');
  assert.equal(found.price, 875);

  const quoteRes = await fetch(`${base}/api/rg/quote`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ venueId: null, dayType: 'half', tier: 'none', pax: 3, items: [{ id: created.id, qty: 3 }] })
  });
  const { quote } = await quoteRes.json();
  assert.equal(quote.lines[0].amount, 2625);

  // Deleting is the manager's call only.
  const staffDelete = await fetch(`${base}/api/rg/items/${created.id}`, { method: 'DELETE', headers: { cookie: stf } });
  assert.equal(staffDelete.status, 403);
  assert.ok((await catalog(base, stf)).items.some((i) => i.id === created.id), 'a refused delete must leave the item in place');

  const mgrDelete = await fetch(`${base}/api/rg/items/${created.id}`, { method: 'DELETE', headers: { cookie: mgr } });
  assert.equal(mgrDelete.status, 200);
  assert.equal((await catalog(base, stf)).items.some((i) => i.id === created.id), false);

  // Nothing was loosened on the venue prices: those stay manager-only.
  const staffVenue = await fetch(`${base}/api/rg/venues/${listed.venues[0].id}`, {
    method: 'PATCH',
    headers: json(stf),
    body: JSON.stringify({ pkg450Full: 1 })
  });
  assert.equal(staffVenue.status, 403);
});

test('royal gate items: bad input is refused', async (t) => {
  const { base } = await startServer(t);
  const stf = await staff(base);

  const shortName = await fetch(`${base}/api/rg/items`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ category: 'equipment', nameAr: 'ا', price: 100 })
  });
  assert.equal(shortName.status, 400);

  const badCategory = await fetch(`${base}/api/rg/items`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ category: 'rooms', nameAr: 'بند غلط', price: 100 })
  });
  assert.equal(badCategory.status, 400);

  const badPrice = await fetch(`${base}/api/rg/items`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ category: 'equipment', nameAr: 'بند بسعر غلط', price: -5 })
  });
  assert.equal(badPrice.status, 400);

  const nothingToChange = await fetch(`${base}/api/rg/items/1`, { method: 'PATCH', headers: json(stf), body: JSON.stringify({}) });
  assert.equal(nothingToChange.status, 400);

  const missing = await fetch(`${base}/api/rg/items/999999`, { method: 'PATCH', headers: json(stf), body: JSON.stringify({ price: 10 }) });
  assert.equal(missing.status, 404);

  // A customer has no business in this catalogue at all.
  const anon = await fetch(`${base}/api/rg/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'equipment', nameAr: 'بند من غير تسجيل', price: 100 })
  });
  assert.equal(anon.status, 401);
});
