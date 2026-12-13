'use strict';

/**
 * Ticket booking for upcoming parties.
 *
 * A ticket booking is a bookings row with booking_type = 'ticket' that reuses the
 * payments table and the guest_passes QR tokens. InstaPay requires the transfer
 * screenshot, and no QR pass exists until the payment is confirmed.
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

test('tickets: manager prices a party, the customer pays and only a confirmed payment issues QR passes', async (t) => {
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
  const pool = getPool();
  t.after(async () => {
    const db = getPool();
    await db.query("DELETE FROM guest_passes WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND booking_code LIKE 'TKT-%')");
    await db.query("DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND booking_code LIKE 'TKT-%')");
    await db.query("DELETE FROM notifications WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND booking_code LIKE 'TKT-%')");
    await db.query("DELETE FROM bookings WHERE booking_type = 'ticket' AND booking_code LIKE 'TKT-%'");
    await db.query('DELETE FROM events WHERE title LIKE $1', [`حفلة تذاكر ${unique}%`]);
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

  // The seeded settings carry the InstaPay number the manager can edit.
  const settings = await (await fetch(`${base}/api/tickets/settings`)).json();
  assert.equal(settings.instapayNumber, '01151540893');
  assert.equal(settings.providers.fawry.live, false, 'no merchant credentials in tests');
  assert.equal(settings.providers.instapay.live, false);

  // A future party with tickets on sale.
  const eventRes = await pool.query(
    `INSERT INTO events (title, category, venue_name, capacity, chairs_count, photography_price,
                         event_date, time_slot, price, description, image_url, is_active)
     VALUES ($1, 'حفلات', 'قاعة الاختبار', 5, 0, 0, CURRENT_DATE + 10, 'مسائي', 10000, 'اختبار', '', true)
     RETURNING id`,
    [`حفلة تذاكر ${unique}`]
  );
  const eventId = Number(eventRes.rows[0].id);

  const priceRes = await fetch(`${base}/api/tickets/events/${eventId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ ticketPrice: 150, ticketsEnabled: true })
  });
  assert.equal(priceRes.status, 200);
  const priced = await priceRes.json();
  assert.equal(Number(priced.event.ticket_price), 150);
  assert.equal(priced.event.tickets_enabled, true);

  const upcoming = await (await fetch(`${base}/api/tickets/upcoming`)).json();
  const listed = upcoming.events.find((row) => Number(row.id) === eventId);
  assert.ok(listed, 'the party is listed for customers');
  assert.equal(Number(listed.ticketPrice), 150);
  assert.equal(listed.remaining, 5);

  // A customer books two tickets by InstaPay: the screenshot is required.
  const customerEmail = `ticket-${unique}@example.com`;
  const register = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل تذاكر تجريبي اختبار',
      phone: `010${String(Date.now()).slice(-8)}`,
      email: customerEmail,
      password: 'Test1234!',
      confirmPassword: 'Test1234!'
    })
  });
  assert.equal(register.status === 201 || register.status === 200, true, `register ${register.status}`);
  const customerCookie = cookieFrom(register);

  const missingImage = await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({ eventId, tickets: 2, method: 'instapay' })
  });
  assert.equal(missingImage.status, 400, 'InstaPay without a transfer screenshot is refused');

  const created = await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({ eventId, tickets: 2, method: 'instapay', transferImage: TINY_PNG })
  });
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.equal(Number(createdBody.booking.total_price), 300, 'two tickets at 150');
  assert.equal(createdBody.booking.payment_status, 'pending');
  assert.ok(createdBody.booking.transfer_image.startsWith('/photos/uploads/transfer-'), 'the screenshot is stored');
  assert.equal(createdBody.payment.mode, 'manual', 'no merchant credentials, so manual confirmation');

  // No QR pass exists yet, and the manager sees it in the pending list with the image.
  const beforePasses = await pool.query('SELECT count(*)::int AS n FROM guest_passes WHERE booking_id = $1', [createdBody.booking.id]);
  assert.equal(beforePasses.rows[0].n, 0, 'an unpaid ticket never gets a pass');

  const pending = await (await fetch(`${base}/api/tickets/pending`, { headers: { Cookie: managerCookie } })).json();
  const pendingRow = pending.tickets.find((row) => Number(row.id) === Number(createdBody.booking.id));
  assert.ok(pendingRow, 'the pending payment is listed for the manager');
  assert.ok(pendingRow.transfer_image, 'the manager can open the transfer screenshot');

  // The manager confirms it: that is what issues the passes.
  const noRef = await fetch(`${base}/api/tickets/${createdBody.booking.id}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({})
  });
  assert.equal(noRef.status, 400, 'a screenshot alone is not a payment: the bank reference is required');

  const settlementRef = `BNK-${unique}`;
  const confirm = await fetch(`${base}/api/tickets/${createdBody.booking.id}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ reference: settlementRef })
  });
  assert.equal(confirm.status, 200);
  const confirmed = await confirm.json();
  assert.equal(confirmed.passes.length, 2, 'one QR pass per ticket');
  assert.match(confirmed.passes[0].qr_token, /^LAYALI-\d+-[A-F0-9]+$/);

  const afterPasses = await pool.query('SELECT count(*)::int AS n FROM guest_passes WHERE booking_id = $1', [createdBody.booking.id]);
  assert.equal(afterPasses.rows[0].n, 2);

  const paid = await pool.query(
    "SELECT status, payment_status, payment_reference FROM bookings WHERE id = $1",
    [createdBody.booking.id]
  );
  assert.equal(paid.rows[0].payment_status, 'paid');
  assert.equal(paid.rows[0].status, 'approved');
  assert.equal(paid.rows[0].payment_reference, settlementRef, 'the bank reference is stored');

  const paymentRow = await pool.query(
    "SELECT amount::float8 AS amount, method FROM payments WHERE booking_id = $1",
    [createdBody.booking.id]
  );
  assert.equal(paymentRow.rows[0].amount, 300);
  assert.equal(paymentRow.rows[0].method, 'instapay');

  // The customer sees the ticket and its QR in their own view.
  const mine = await (await fetch(`${base}/api/tickets/mine`, { headers: { Cookie: customerCookie } })).json();
  const myTicket = mine.tickets.find((row) => Number(row.id) === Number(createdBody.booking.id));
  assert.ok(myTicket, 'the ticket shows in the customer view');
  assert.equal(myTicket.passes.length, 2);
  assert.equal(myTicket.payment_status, 'paid');

  // Without a Fawry merchant account the customer is never offered it, and the
  // server refuses the order instead of handing out a code that cannot be paid.
  const upcomingAfter = await (await fetch(`${base}/api/tickets/upcoming`)).json();
  assert.equal(upcomingAfter.payableMethods.fawry, false);
  const fawry = await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({ eventId, tickets: 1, method: 'fawry' })
  });
  assert.equal(fawry.status, 400, 'customer Fawry orders are refused while Fawry is not live');

  // A second payment cannot reuse the same bank reference.
  const second = await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({ eventId, tickets: 1, method: 'instapay', transferImage: TINY_PNG })
  });
  assert.equal(second.status, 201);
  const secondBody = await second.json();
  const dupe = await fetch(`${base}/api/tickets/${secondBody.booking.id}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ reference: settlementRef })
  });
  assert.equal(dupe.status, 409, 'a bank reference can only settle one ticket payment');
});
