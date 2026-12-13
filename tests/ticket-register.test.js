'use strict';

/**
 * Manager ticket register.
 *
 * One read-only list of every ticket booking: who it is for, the customer, the
 * ticket count, the amount, the payment method and status, the booking code, when
 * it was booked, plus the transfer image and the QR passes the desk already has.
 * Search by customer/code, filter by payment status and by party, newest first.
 * Confirming a payment stays in the pending list, so nothing here mutates.
 * Runs against PGDATABASE=layali_test.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(Boolean).map((value) => String(value).split(';')[0]).join('; ');
}

test('tickets register: manager lists every booked ticket, filters it, and never confirms a payment', async (t) => {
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
  const json = async (res) => ({ status: res.status, body: await res.json().catch(() => ({})) });
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const phone = `0107${String(unique).slice(-7)}`;
  const customerName = `عميل سجل التذاكر ${unique}`;
  const pool = getPool();

  t.after(async () => {
    const db = getPool();
    await db.query("DELETE FROM guest_passes WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1)", [`%${unique}%`]);
    await db.query("DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1)", [`%${unique}%`]);
    await db.query("DELETE FROM notifications WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1)", [`%${unique}%`]);
    await db.query("DELETE FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1", [`%${unique}%`]);
    await db.query('DELETE FROM events WHERE title LIKE $1', [`حفلة سجل ${unique}%`]);
    await db.query('DELETE FROM customers WHERE full_name LIKE $1', [`%${unique}%`]);
    await db.query('DELETE FROM users WHERE email LIKE $1', [`register_${unique}%`]);
    await closePool();
  });

  const managerLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.MANAGER_USERNAME || 'Shady',
      password: process.env.MANAGER_PASSWORD || '12345678'
    })
  });
  assert.equal(managerLogin.status, 200);
  const managerCookie = cookieFrom(managerLogin);

  const staffLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.STAFF_USERNAME || 'Alexander',
      password: process.env.STAFF_PASSWORD || '12345678'
    })
  });
  assert.equal(staffLogin.status, 200);
  const staffCookie = cookieFrom(staffLogin);

  const reg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: customerName,
      phone,
      email: `register_${unique}@example.com`,
      password: 'Password123!'
    })
  });
  assert.equal(reg.status, 201);
  const customerCookie = cookieFrom(reg);

  const eventRes = await pool.query(
    `INSERT INTO events (title, category, venue_name, capacity, chairs_count, photography_price,
                         event_date, time_slot, price, description, image_url, is_active,
                         tickets_enabled, ticket_price)
     VALUES ($1, 'حفلات', 'قاعة السجل', 20, 0, 0, CURRENT_DATE + 10, 'مسائي', 10000, 'اختبار', '', true, true, 250)
     RETURNING id`,
    [`حفلة سجل ${unique}`]
  );
  const eventId = Number(eventRes.rows[0].id);

  // 1. The customer books two tickets and pays by InstaPay: pending, no QR yet.
  const pendingBook = await json(await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({ eventId, tickets: 2, method: 'instapay', transferImage: TINY_PNG })
  }));
  assert.equal(pendingBook.status, 201);
  const pendingCode = pendingBook.body.booking.booking_code;
  assert.match(pendingCode, /^TKT-/);

  // 2. The desk sells one ticket and records the payment: paid, QR issued.
  const customers = await json(await fetch(`${base}/api/tickets/customers?q=${encodeURIComponent(customerName)}`, {
    headers: { Cookie: managerCookie }
  }));
  assert.equal(customers.status, 200);
  const customerId = customers.body.customers[0].id;

  const paidCollect = await json(await fetch(`${base}/api/tickets/collect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ eventId, customerId, tickets: 1, method: 'fawry' })
  }));
  assert.equal(paidCollect.status, 201);
  const paidCode = paidCollect.body.booking.booking_code;
  assert.ok(Array.isArray(paidCollect.body.passes) && paidCollect.body.passes.length === 1);

  // Access: signed out and non-managers get nothing.
  assert.equal((await fetch(`${base}/api/tickets/register`)).status, 401);
  assert.equal((await fetch(`${base}/api/tickets/register`, { headers: { Cookie: customerCookie } })).status, 403);
  assert.equal((await fetch(`${base}/api/tickets/register`, { headers: { Cookie: staffCookie } })).status, 403);

  const full = await json(await fetch(`${base}/api/tickets/register`, { headers: { Cookie: managerCookie } }));
  assert.equal(full.status, 200);
  assert.ok(Array.isArray(full.body.tickets));
  assert.ok(full.body.summary && typeof full.body.summary.collected === 'number');

  const pendingRow = full.body.tickets.find((row) => row.booking_code === pendingCode);
  const paidRow = full.body.tickets.find((row) => row.booking_code === paidCode);
  assert.ok(pendingRow, 'the customer booking is in the register');
  assert.ok(paidRow, 'the desk booking is in the register');

  // Every column the register promises.
  assert.equal(pendingRow.party_title, `حفلة سجل ${unique}`);
  assert.equal(pendingRow.client_name, customerName);
  assert.equal(Number(pendingRow.ticket_count), 2);
  assert.equal(Number(pendingRow.total_price), 500);
  assert.equal(pendingRow.payment_method, 'instapay');
  assert.equal(pendingRow.payment_status, 'pending');
  assert.ok(pendingRow.transfer_image, 'the InstaPay transfer image is reachable from the register');
  assert.ok(pendingRow.created_at);
  assert.equal(pendingRow.passes.length, 0, 'an unconfirmed payment has no QR');

  assert.equal(paidRow.payment_status, 'paid');
  assert.equal(paidRow.passes.length, 1);
  assert.ok(paidRow.passes[0].qr_token);
  assert.equal(paidRow.passes[0].qrUrl, `/api/passes/${paidRow.passes[0].id}/qr.png`);
  assert.equal(paidRow.passes[0].pdfUrl, `/api/passes/${paidRow.passes[0].id}/pdf`);

  // Newest first.
  const indexOf = (code) => full.body.tickets.findIndex((row) => row.booking_code === code);
  assert.ok(indexOf(paidCode) < indexOf(pendingCode), 'the newest booking comes first');

  // The QR image the register links to is really served to the manager.
  const qr = await fetch(`${base}${paidRow.passes[0].qrUrl}`, { headers: { Cookie: managerCookie } });
  assert.equal(qr.status, 200);
  assert.equal(qr.headers.get('content-type'), 'image/png');

  // Search by booking code.
  const byCode = await json(await fetch(`${base}/api/tickets/register?q=${pendingCode}`, { headers: { Cookie: managerCookie } }));
  assert.equal(byCode.status, 200);
  assert.deepEqual(byCode.body.tickets.map((row) => row.booking_code), [pendingCode]);

  // Search by customer name finds both of this customer's tickets.
  const byName = await json(await fetch(`${base}/api/tickets/register?q=${encodeURIComponent(customerName)}`, { headers: { Cookie: managerCookie } }));
  assert.equal(byName.status, 200);
  const nameCodes = byName.body.tickets.map((row) => row.booking_code);
  assert.ok(nameCodes.includes(pendingCode) && nameCodes.includes(paidCode));

  // Search by phone.
  const byPhone = await json(await fetch(`${base}/api/tickets/register?q=${phone}`, { headers: { Cookie: managerCookie } }));
  assert.equal(byPhone.status, 200);
  assert.ok(byPhone.body.tickets.some((row) => row.booking_code === paidCode));

  // Filter by payment status.
  const onlyPending = await json(await fetch(`${base}/api/tickets/register?status=pending&q=${encodeURIComponent(customerName)}`, { headers: { Cookie: managerCookie } }));
  assert.equal(onlyPending.status, 200);
  assert.deepEqual(onlyPending.body.tickets.map((row) => row.booking_code), [pendingCode]);

  const onlyPaid = await json(await fetch(`${base}/api/tickets/register?status=paid&q=${encodeURIComponent(customerName)}`, { headers: { Cookie: managerCookie } }));
  assert.equal(onlyPaid.status, 200);
  assert.deepEqual(onlyPaid.body.tickets.map((row) => row.booking_code), [paidCode]);

  // Filter by party: the party list carries this event, and the filter uses it.
  const partyKey = `e${eventId}`;
  assert.ok(full.body.parties.some((party) => party.key === partyKey && party.title === `حفلة سجل ${unique}`));
  const byParty = await json(await fetch(`${base}/api/tickets/register?party=${partyKey}&q=${encodeURIComponent(customerName)}`, { headers: { Cookie: managerCookie } }));
  assert.equal(byParty.status, 200);
  assert.equal(byParty.body.tickets.length, 2);
  const wrongParty = await json(await fetch(`${base}/api/tickets/register?party=e999999&q=${encodeURIComponent(customerName)}`, { headers: { Cookie: managerCookie } }));
  assert.equal(wrongParty.status, 200);
  assert.equal(wrongParty.body.tickets.length, 0);

  // The register is read-only: it has no route that could confirm a payment.
  const postAttempt = await fetch(`${base}/api/tickets/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ id: pendingRow.id })
  });
  assert.equal(postAttempt.status, 404);
  const stillPending = await pool.query('SELECT payment_status FROM bookings WHERE booking_code = $1', [pendingCode]);
  assert.equal(stillPending.rows[0].payment_status, 'pending', 'the register never changed a payment');
});
