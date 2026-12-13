'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

/**
 * Royal Gate catalogue: the price lists from the two PDFs, the custom request
 * quote (venue + package tier + items + 14% VAT) and packages built on top.
 *
 * Hotel room rates per night and the hotel reservation method were excluded on
 * request, so one test pins that they never reach the API.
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

  const createdPackageIds = [];
  const venueBefore = await pool.query('SELECT id, price_half_day, price_full_day, pkg450_half, pkg450_full, pkg650_half, pkg650_full FROM rg_venues ORDER BY id');

  t.after(async () => {
    if (createdPackageIds.length > 0) {
      await pool.query('DELETE FROM rg_packages WHERE id = ANY($1::int[])', [createdPackageIds]);
    }
    // Leave the catalogue exactly as the schema seeded it for the other files.
    for (const row of venueBefore.rows) {
      await pool.query(
        `UPDATE rg_venues
            SET price_half_day = $2, price_full_day = $3, pkg450_half = $4,
                pkg450_full = $5, pkg650_half = $6, pkg650_full = $7
          WHERE id = $1`,
        [row.id, row.price_half_day, row.price_full_day, row.pkg450_half, row.pkg450_full, row.pkg650_half, row.pkg650_full]
      );
    }
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  return { pool, base: `http://127.0.0.1:${server.address().port}`, createdPackageIds };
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

test('royal gate catalogue: venues, equipment, beverages and meals load without hotel room rates', async (t) => {
  const { base } = await startServer(t);
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');

  const res = await fetch(`${base}/api/rg/catalog`, { headers: { cookie: mgr } });
  assert.equal(res.status, 200);
  const catalog = await res.json();

  assert.deepEqual(Object.keys(catalog).sort(), ['items', 'packages', 'settings', 'venues']);
  assert.equal(catalog.venues.length, 9);
  assert.equal(catalog.items.filter((i) => i.category === 'meal').length, 18);
  assert.ok(catalog.items.filter((i) => i.category === 'equipment').length >= 10);
  assert.ok(catalog.items.filter((i) => i.category === 'beverage').length >= 5);
  assert.equal(catalog.settings.vatRate, 14);
  assert.equal(catalog.settings.depositPercent, 50);

  // Every meal keeps the PDF's own description and price.
  const meal = catalog.items.find((i) => i.slug === 'meal-chicken-kofta-half');
  assert.ok(meal);
  assert.equal(meal.price, 460);
  assert.ok(meal.descriptionAr.length > 10);
  assert.ok(meal.descriptionEn.length > 10);

  // The excluded hotel room rates must not appear anywhere in the payload.
  const text = JSON.stringify(catalog).toLowerCase();
  for (const banned of ['suite', 'half board', 'full board', 'per night', 'foreigner', 'reservation method']) {
    assert.equal(text.includes(banned), false, `catalogue must not mention "${banned}"`);
  }
  const keyPattern = /room|board|night|suite|foreign/i;
  for (const venue of catalog.venues) {
    for (const key of Object.keys(venue)) {
      assert.equal(keyPattern.test(key), false, `venue key "${key}" looks like a room rate`);
    }
  }
});

test('royal gate quote: venue + 450 package + items, 14% VAT and a printable PDF', async (t) => {
  const { base } = await startServer(t);
  const stf = await login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');

  const catalog = await (await fetch(`${base}/api/rg/catalog`, { headers: { cookie: stf } })).json();
  const hall = catalog.venues.find((v) => v.slug === 'conference-hall');
  const beverages = catalog.items.find((i) => i.slug === 'ongoing-beverages');
  assert.ok(hall && beverages);

  const payload = {
    venueId: hall.id,
    dayType: 'full',
    tier: 'pkg450',
    pax: 40,
    items: [{ id: beverages.id, qty: 40 }]
  };

  const res = await fetch(`${base}/api/rg/quote`, { method: 'POST', headers: json(stf), body: JSON.stringify(payload) });
  assert.equal(res.status, 200);
  const { quote } = await res.json();

  const venueCharge = hall.pkg450.full;
  const expectedSubtotal = venueCharge + 450 * 40 + beverages.price * 40;
  assert.equal(quote.lines.length, 3);
  assert.equal(quote.subtotal, expectedSubtotal);
  assert.equal(quote.vatRate, 14);
  assert.equal(quote.vat, Math.round(expectedSubtotal * 14) / 100);
  assert.equal(quote.total, quote.subtotal + quote.vat);
  assert.equal(quote.currency, 'EGP');
  assert.ok(quote.termsAr.includes('50%'));
  assert.ok(quote.termsEn.length > 20);

  const pdfRes = await fetch(`${base}/api/rg/quote/pdf`, { method: 'POST', headers: json(stf), body: JSON.stringify(payload) });
  assert.equal(pdfRes.status, 200);
  const pdf = Buffer.from(await pdfRes.arrayBuffer());
  assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdf.length > 2000);

  // An empty request has nothing to print.
  const emptyRes = await fetch(`${base}/api/rg/quote/pdf`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({ venueId: null, items: [] })
  });
  assert.equal(emptyRes.status, 400);
});

test('confirmed Royal Gate quotes persist and appear in the bookings log', async (t) => {
  const { base, pool } = await startServer(t);
  const stf = await login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');
  const catalog = await (await fetch(`${base}/api/rg/catalog`, { headers: { cookie: stf } })).json();
  const venue = catalog.venues.find((v) => v.slug === 'conference-hall');
  const item = catalog.items.find((v) => v.slug === 'ongoing-beverages');
  assert.ok(venue && item);

  const request = { venueId: venue.id, dayType: 'full', tier: 'pkg450', pax: 5, items: [{ id: item.id, qty: 5 }] };
  const created = await fetch(`${base}/api/rg/quote-orders`, { method: 'POST', headers: json(stf), body: JSON.stringify(request) });
  assert.equal(created.status, 201);
  const { order } = await created.json();
  assert.ok(order.id);
  assert.equal(order.request_snapshot.pax, 5);
  assert.equal(order.quote_snapshot.venue.nameAr, venue.nameAr);
  assert.equal(order.quote_snapshot.total, order.quote_snapshot.subtotal + order.quote_snapshot.vat);

  const listed = await fetch(`${base}/api/rg/quote-orders`, { headers: { cookie: stf } });
  assert.equal(listed.status, 200);
  const { orders } = await listed.json();
  assert.ok(orders.some((row) => String(row.id) === String(order.id)));
  assert.ok(orders.find((row) => String(row.id) === String(order.id)).quote_snapshot.lines.length >= 2);

  const siteLog = await fetch(`${base}/api/rg/site-bookings?type=quote`, { headers: { cookie: stf } });
  assert.equal(siteLog.status, 200);
  const siteRows = (await siteLog.json()).bookings;
  assert.ok(siteRows.some((row) => row.source === 'quote' && String(row.id) === String(order.id)));
  assert.ok(siteRows.find((row) => row.source === 'quote' && String(row.id) === String(order.id)).createdByName);

  const staffUser = await pool.query('SELECT id FROM users WHERE username = $1', [process.env.STAFF_USERNAME || 'Alexander']);
  const testBookings = await pool.query(
    `INSERT INTO bookings (booking_code, user_id, booking_type, party_title, requested_date, guest_count, client_name, total_price, ticket_count)
     VALUES ('LOG-EVENT-TEST', $1, 'custom', 'اختبار حفلة', CURRENT_DATE, 3, 'عميل اختبار', 1234, 0),
            ('LOG-TICKET-TEST', $1, 'ticket', 'اختبار تذاكر', CURRENT_DATE, 2, 'عميل تذاكر', 400, 2)
     RETURNING id`,
    [staffUser.rows[0].id]
  );
  const allLog = await fetch(`${base}/api/rg/site-bookings?type=all`, { headers: { cookie: stf } });
  assert.equal(allLog.status, 200);
  const allRows = (await allLog.json()).bookings;
  for (const sourceType of ['event', 'ticket', 'quote']) assert.ok(allRows.some((row) => row.type === sourceType));
  const eventOnly = await fetch(`${base}/api/rg/site-bookings?type=event`, { headers: { cookie: stf } });
  assert.ok((await eventOnly.json()).bookings.every((row) => row.type === 'event'));
  await pool.query('DELETE FROM bookings WHERE id = ANY($1::bigint[])', [testBookings.rows.map((row) => row.id)]);

  const invalid = await fetch(`${base}/api/rg/quote-orders`, {
    method: 'POST', headers: json(stf), body: JSON.stringify({ venueId: null, dayType: 'half', tier: 'none', pax: 0, items: [] })
  });
  assert.equal(invalid.status, 400);
  const afterInvalid = await fetch(`${base}/api/rg/quote-orders`, { headers: { cookie: stf } });
  assert.equal((await afterInvalid.json()).orders.length, orders.length);

  const unknownItem = await fetch(`${base}/api/rg/quote-orders`, {
    method: 'POST', headers: json(stf), body: JSON.stringify({ ...request, items: [{ id: 99999999, qty: 1 }] })
  });
  assert.equal(unknownItem.status, 400);
});

 test('royal gate packages: staff create and use them, only the manager edits or deletes', async (t) => {
  const { base, createdPackageIds } = await startServer(t);
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');
  const stf = await login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');

  const catalog = await (await fetch(`${base}/api/rg/catalog`, { headers: { cookie: stf } })).json();
  const coffee = catalog.items.find((i) => i.slug === 'coffee-break-2');

  const createRes = await fetch(`${base}/api/rg/packages`, {
    method: 'POST',
    headers: json(stf),
    body: JSON.stringify({
      nameAr: 'باقة اختبار رويال جيت',
      pricingMode: 'per_person',
      price: 650,
      venueId: catalog.venues[0].id,
      items: [{ id: coffee.id, qty: 1 }]
    })
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).package;
  createdPackageIds.push(created.id);
  assert.equal(created.nameAr, 'باقة اختبار رويال جيت');
  assert.equal(created.items.length, 1);

  // The new package is listed for both roles.
  const listed = await (await fetch(`${base}/api/rg/catalog`, { headers: { cookie: mgr } })).json();
  assert.ok(listed.packages.some((p) => p.id === created.id));

  // Staff cannot edit or delete a package.
  const staffPatch = await fetch(`${base}/api/rg/packages/${created.id}`, {
    method: 'PATCH',
    headers: json(stf),
    body: JSON.stringify({ price: 1 })
  });
  assert.equal(staffPatch.status, 403);
  const staffDelete = await fetch(`${base}/api/rg/packages/${created.id}`, { method: 'DELETE', headers: { cookie: stf } });
  assert.equal(staffDelete.status, 403);

  // The manager can.
  const mgrPatch = await fetch(`${base}/api/rg/packages/${created.id}`, {
    method: 'PATCH',
    headers: json(mgr),
    body: JSON.stringify({ price: 700, items: [{ id: coffee.id, qty: 2 }] })
  });
  assert.equal(mgrPatch.status, 200);
  const patched = (await mgrPatch.json()).package;
  assert.equal(patched.price, 700);
  assert.equal(patched.items[0].qty, 2);

  const mgrDelete = await fetch(`${base}/api/rg/packages/${created.id}`, { method: 'DELETE', headers: { cookie: mgr } });
  assert.equal(mgrDelete.status, 200);
  createdPackageIds.length = 0;

  // Staff still cannot touch prices.
  const staffPrice = await fetch(`${base}/api/rg/venues/${catalog.venues[0].id}`, {
    method: 'PATCH',
    headers: json(stf),
    body: JSON.stringify({ pkg450Full: 1 })
  });
  assert.equal(staffPrice.status, 403);
});

test('royal gate prices: a manager edit changes the next quote', async (t) => {
  const { pool, base } = await startServer(t);
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');

  const catalog = await (await fetch(`${base}/api/rg/catalog`, { headers: { cookie: mgr } })).json();
  const venue = catalog.venues.find((v) => v.slug === 'the-horizon');
  assert.ok(venue);

  const patch = await fetch(`${base}/api/rg/venues/${venue.id}`, {
    method: 'PATCH',
    headers: json(mgr),
    body: JSON.stringify({ pkg450Half: 4321 })
  });
  assert.equal(patch.status, 200);

  const quoteRes = await fetch(`${base}/api/rg/quote`, {
    method: 'POST',
    headers: json(mgr),
    body: JSON.stringify({ venueId: venue.id, dayType: 'half', tier: 'pkg450', pax: 10, items: [] })
  });
  const { quote } = await quoteRes.json();
  assert.equal(quote.lines[0].amount, 4321);
  assert.equal(quote.subtotal, 4321 + 4500);
  assert.equal(quote.vat, Math.round((4321 + 4500) * 14) / 100);

  // The manager's edit survives a reload of the catalogue.
  const after = await (await fetch(`${base}/api/rg/catalog`, { headers: { cookie: mgr } })).json();
  assert.equal(after.venues.find((v) => v.id === venue.id).pkg450.half, 4321);
  const stored = await pool.query('SELECT pkg450_half FROM rg_venues WHERE id = $1', [venue.id]);
  assert.equal(Number(stored.rows[0].pkg450_half), 4321);
});

test('royal gate published packages become customer events and stay in sync on edit and delete', async (t) => {
  const { base, pool, createdPackageIds } = await startServer(t);
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');
  const catalog = await (await fetch(`${base}/api/rg/catalog`, { headers: { cookie: mgr } })).json();
  const venue = catalog.venues.find((v) => v.slug === 'conference-hall');
  const payload = { package: { nameAr: 'باقة اختبار منشورة', price: 18000, venueId: venue.id, notesAr: 'تفاصيل للعميل' }, publish: { eventDate: '2027-12-30', timeSlot: 'مسائية', capacity: 80, chairsCount: 80, photographyPrice: 0, audience: 'mixed' } };
  const createdRes = await fetch(`${base}/api/rg/published-packages`, { method: 'POST', headers: json(mgr), body: JSON.stringify(payload) });
  assert.equal(createdRes.status, 201);
  const { package: published } = await createdRes.json();
  createdPackageIds.push(published.id);
  assert.ok(published.published.eventId);
  assert.equal(published.published.imageUrl, '/images/pkg-royal-wedding.jpg');
  const events = async () => (await (await fetch(`${base}/api/events?limit=50&sort=recent`)).json()).events;
  let event = (await events()).find((row) => Number(row.id) === published.published.eventId);
  assert.ok(event);
  assert.equal(event.title, payload.package.nameAr);
  assert.equal(Number(event.price), 18000);
  assert.equal(event.description, payload.package.notesAr);
  const patch = await fetch(`${base}/api/rg/packages/${published.id}`, { method: 'PATCH', headers: json(mgr), body: JSON.stringify({ nameAr: 'اسم معدل', venueId: catalog.venues[1].id, price: 19500, notesAr: 'ملاحظات معدلة' }) });
  assert.equal(patch.status, 200);
  event = (await events()).find((row) => Number(row.id) === published.published.eventId);
  assert.equal(event.title, 'اسم معدل');
  assert.equal(Number(event.price), 19500);
  assert.equal(event.description, 'ملاحظات معدلة');
  const removed = await fetch(`${base}/api/rg/packages/${published.id}`, { method: 'DELETE', headers: { cookie: mgr } });
  assert.equal(removed.status, 200);
  assert.equal((await events()).some((row) => Number(row.id) === published.published.eventId), false);
  assert.equal((await pool.query('SELECT is_active FROM events WHERE id=$1', [published.published.eventId])).rows[0].is_active, false);
  createdPackageIds.length = 0;
});
