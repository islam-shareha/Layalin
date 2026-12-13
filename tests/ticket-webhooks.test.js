'use strict';

/**
 * Provider callbacks settle ticket payments.
 *
 * Fawry's Server To Server Notification V2 is signed with a plain SHA-256 over the
 * documented fields plus the security key; the InstaPay/PSP gateway signs the raw
 * body with HMAC-SHA256 in a configurable header. A callback that does not verify
 * is refused with 401 and logged; a verified one settles the order once, and every
 * repeat is a no-op.
 *
 * The provider's own API is stubbed on a local port, so this runs with no network
 * and no merchant account. Runs against PGDATABASE=layali_test.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');

process.env.FAWRY_MERCHANT_CODE = 'test-merchant';
process.env.FAWRY_SECURITY_KEY = 'test-security-key';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-gateway-secret';
process.env.PAYMENT_WEBHOOK_HEADER = 'x-payment-signature';

const { createApp } = require('../server');
const { fawrySignature } = require('../services/payment-webhooks');

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(Boolean).map((value) => String(value).split(';')[0]).join('; ');
}

test('payment webhooks: a signed callback settles a ticket once, a forged one is refused, and a failed one releases its places', async (t) => {
  const prevDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();

  // The provider API, stubbed: Fawry's charge endpoint and a gateway's create call.
  const stub = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (String(req.url || '').includes('/ECommerceWeb/Fawry/payments/charge')) {
        const parsed = JSON.parse(body || '{}');
        res.end(JSON.stringify({ statusCode: '200', referenceNumber: `FR-${parsed.merchantRefNum || 'x'}` }));
        return;
      }
      const parsed = JSON.parse(body || '{}');
      res.end(JSON.stringify({ id: `GW-${parsed.reference || 'x'}`, redirectUrl: 'https://gateway.test/pay' }));
    });
  });
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const stubPort = stub.address().port;
  process.env.FAWRY_BASE_URL = `http://127.0.0.1:${stubPort}`;
  process.env.INSTAPAY_API_URL = `http://127.0.0.1:${stubPort}/create`;
  process.env.INSTAPAY_API_KEY = 'test-gateway-key';
  t.after(() => { stub.close(); });

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    server.close();
    await closePool();
    delete process.env.FAWRY_BASE_URL;
    delete process.env.INSTAPAY_API_URL;
    delete process.env.INSTAPAY_API_KEY;
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  const base = `http://127.0.0.1:${server.address().port}`;
  const json = async (res) => ({ status: res.status, body: await res.json().catch(() => ({})) });
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const pool = getPool();

  t.after(async () => {
    const db = getPool();
    await db.query("DELETE FROM notifications WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1)", [`%${unique}%`]);
    await db.query("DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1)", [`%${unique}%`]);
    await db.query("DELETE FROM guest_passes WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1)", [`%${unique}%`]);
    await db.query("DELETE FROM payment_webhook_events WHERE merchant_ref IN (SELECT booking_code FROM bookings WHERE party_title LIKE $1)", [`%${unique}%`]);
    await db.query("DELETE FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1", [`%${unique}%`]);
    await db.query('DELETE FROM events WHERE title LIKE $1', [`حفلة ويب هوك ${unique}%`]);
    await db.query('DELETE FROM customers WHERE full_name LIKE $1', [`%${unique}%`]);
    await db.query('DELETE FROM users WHERE email LIKE $1', [`webhook_${unique}%`]);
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

  const customerName = `عميل ويب هوك ${unique}`;
  const reg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: customerName,
      phone: `0106${String(unique).slice(-7)}`,
      email: `webhook_${unique}@example.com`,
      password: 'Password123!'
    })
  });
  assert.equal(reg.status, 201);
  const customerCookie = cookieFrom(reg);

  const eventRes = await pool.query(
    `INSERT INTO events (title, category, venue_name, capacity, chairs_count, photography_price,
                         event_date, time_slot, price, description, image_url, is_active,
                         tickets_enabled, ticket_price)
     VALUES ($1, 'حفلات', 'قاعة الويب هوك', 10, 0, 0, CURRENT_DATE + 10, 'مسائي', 10000, 'اختبار', '', true, true, 250)
     RETURNING id`,
    [`حفلة ويب هوك ${unique}`]
  );
  const eventId = Number(eventRes.rows[0].id);

  const book = async (tickets, method) => {
    const res = await json(await fetch(`${base}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
      body: JSON.stringify({ eventId, tickets, method })
    }));
    return res;
  };
  const bookingState = async (code) => (await pool.query(
    `SELECT id, status, payment_status, payment_reference, settlement_source
       FROM bookings WHERE booking_code = $1`,
    [code]
  )).rows[0];
  const passCount = async (bookingId) => (await pool.query(
    'SELECT count(*)::int AS n FROM guest_passes WHERE booking_id = $1',
    [bookingId]
  )).rows[0].n;

  const fawryPayload = (code, status, amount, overrides) => {
    const payload = Object.assign({
      requestId: crypto.randomUUID(),
      fawryRefNumber: `9700${String(unique).slice(-6)}`,
      merchantRefNumber: code,
      customerName,
      customerMobile: '01000000000',
      customerMail: 'hook@example.com',
      paymentAmount: Number(amount).toFixed(2),
      orderAmount: Number(amount).toFixed(2),
      fawryFees: '0.00',
      orderStatus: status,
      paymentMethod: 'PAYATFAWRY',
      paymentTime: Date.now(),
      paymentRefrenceNumber: `PR${unique}`
    }, overrides || {});
    payload.messageSignature = fawrySignature(payload, process.env.FAWRY_SECURITY_KEY);
    return payload;
  };

  // A live Fawry order: the provider reference comes back from the stubbed charge API.
  const paidOrder = await book(2, 'fawry');
  assert.equal(paidOrder.status, 201);
  const paidCode = paidOrder.body.booking.booking_code;
  const paidBookingId = Number(paidOrder.body.booking.id);
  assert.match(paidOrder.body.booking.payment_reference, /^FR-TKT-/, 'the provider reference is stored');

  // Signed PAID callback settles it: paid, passes issued, provider ref recorded.
  const paidCallback = fawryPayload(paidCode, 'PAID', 500);
  let res = await fetch(`${base}/api/tickets/webhooks/fawry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(paidCallback)
  });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '', 'Fawry expects an empty 200');
  let state = await bookingState(paidCode);
  assert.equal(state.payment_status, 'paid');
  assert.equal(state.status, 'approved');
  assert.equal(state.settlement_source, 'webhook-fawry');
  assert.equal(state.payment_reference, paidCallback.fawryRefNumber, 'the provider reference replaces the charge-time one');
  assert.equal(await passCount(paidBookingId), 2, 'one QR pass per ticket');

  // The same notification again: no second set of passes, no rewritten settlement.
  res = await fetch(`${base}/api/tickets/webhooks/fawry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(paidCallback)
  });
  assert.equal(res.status, 200);
  assert.equal(await passCount(paidBookingId), 2);
  state = await bookingState(paidCode);
  assert.equal(state.settlement_source, 'webhook-fawry');

  // A forged signature is refused and logged.
  const forged = fawryPayload(paidCode, 'PAID', 500);
  forged.messageSignature = 'f'.repeat(64);
  res = await fetch(`${base}/api/tickets/webhooks/fawry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(forged)
  });
  assert.equal(res.status, 401);
  const rejectedLog = await pool.query(
    "SELECT signature_ok, outcome FROM payment_webhook_events WHERE merchant_ref = $1 AND signature_ok = false",
    [paidCode]
  );
  assert.ok(rejectedLog.rowCount >= 1, 'the refused callback left a log row');

  // A callback with no security key configured is refused the same way.
  const savedKey = process.env.FAWRY_SECURITY_KEY;
  delete process.env.FAWRY_SECURITY_KEY;
  res = await fetch(`${base}/api/tickets/webhooks/fawry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fawryPayload(paidCode, 'PAID', 500, { messageSignature: 'x' }))
  });
  assert.equal(res.status, 401, 'no key configured means no callback is trusted');
  process.env.FAWRY_SECURITY_KEY = savedKey;

  // An amount that does not match the booking never settles it.
  const mismatchOrder = await book(1, 'fawry');
  const mismatchCode = mismatchOrder.body.booking.booking_code;
  res = await fetch(`${base}/api/tickets/webhooks/fawry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fawryPayload(mismatchCode, 'PAID', 1))
  });
  assert.equal(res.status, 200, 'answered, so the provider does not retry forever');
  const mismatchState = await bookingState(mismatchCode);
  assert.equal(mismatchState.payment_status, 'pending', 'a wrong amount is not a payment');
  const mismatchLog = await pool.query(
    "SELECT outcome FROM payment_webhook_events WHERE merchant_ref = $1 ORDER BY id DESC LIMIT 1",
    [mismatchCode]
  );
  assert.equal(mismatchLog.rows[0].outcome, 'amount-mismatch');

  // A failed notification releases the places the order held.
  const failedOrder = await book(3, 'fawry');
  const failedCode = failedOrder.body.booking.booking_code;
  res = await fetch(`${base}/api/tickets/webhooks/fawry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fawryPayload(failedCode, 'FAILED', 750))
  });
  assert.equal(res.status, 200);
  const failedState = await bookingState(failedCode);
  assert.equal(failedState.status, 'cancelled');
  assert.equal(failedState.payment_status, 'failed');
  const heldAfterFailure = (await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN status IN ('pending_manager','approved','completed') THEN ticket_count ELSE 0 END), 0)::int AS held
       FROM bookings WHERE booking_type = 'ticket' AND event_id = $1`,
    [eventId]
  )).rows[0].held;
  assert.equal(heldAfterFailure, 3, 'only the 2 paid + 1 mismatched-pending tickets still hold places');

  // Gateway (InstaPay/PSP): HMAC over the raw body, configurable header.
  const gwOrder = await book(1, 'instapay');
  assert.equal(gwOrder.status, 201, 'with a live gateway no transfer screenshot is required');
  const gwCode = gwOrder.body.booking.booking_code;
  const gwBookingId = Number(gwOrder.body.booking.id);
  const gwBody = JSON.stringify({
    reference: gwCode,
    providerReference: `GW-${unique}`,
    status: 'paid',
    amount: '250.00'
  });
  const sign = (body) => crypto.createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET).update(body).digest('hex');

  const badGw = await fetch(`${base}/api/tickets/webhooks/gateway`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-payment-signature': 'sha256=' + 'a'.repeat(64) },
    body: gwBody
  });
  assert.equal(badGw.status, 401);
  assert.equal((await bookingState(gwCode)).payment_status, 'pending');

  const goodGw = await fetch(`${base}/api/tickets/webhooks/gateway`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-payment-signature': `sha256=${sign(gwBody)}` },
    body: gwBody
  });
  assert.equal(goodGw.status, 200);
  const gwState = await bookingState(gwCode);
  assert.equal(gwState.payment_status, 'paid');
  assert.equal(gwState.settlement_source, 'webhook-gateway');
  assert.equal(await passCount(gwBookingId), 1);

  const repeatGw = await fetch(`${base}/api/tickets/webhooks/gateway`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-payment-signature': sign(gwBody) },
    body: gwBody
  });
  assert.equal(repeatGw.status, 200);
  assert.equal(await passCount(gwBookingId), 1, 'a repeat issues nothing new');

  // The manual path still works and both routes coexist on one order.
  const manualOrder = await book(1, 'fawry');
  const manualCode = manualOrder.body.booking.booking_code;
  const manualId = Number(manualOrder.body.booking.id);
  const manualConfirm = await json(await fetch(`${base}/api/tickets/${manualId}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ reference: `BNK-${unique}` })
  }));
  assert.equal(manualConfirm.status, 200);
  assert.equal((await bookingState(manualCode)).settlement_source, 'manager');
  assert.equal(await passCount(manualId), 1);

  // The provider's callback arriving after the manager already settled it: a no-op.
  res = await fetch(`${base}/api/tickets/webhooks/fawry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fawryPayload(manualCode, 'PAID', 250))
  });
  assert.equal(res.status, 200);
  assert.equal(await passCount(manualId), 1, 'no second set of passes');
  assert.equal((await bookingState(manualCode)).settlement_source, 'manager', 'the recorded settlement stands');

  // And the manager clicking after the webhook settled: also a no-op, not an error.
  const lateConfirm = await json(await fetch(`${base}/api/tickets/${paidBookingId}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ reference: `LATE-${unique}` })
  }));
  assert.equal(lateConfirm.status, 200);
  assert.equal(lateConfirm.body.alreadyPaid, true);
  assert.equal(lateConfirm.body.settledBy, 'webhook-fawry');
  assert.equal(await passCount(paidBookingId), 2);
  assert.equal((await bookingState(paidCode)).settlement_source, 'webhook-fawry');
  assert.equal((await bookingState(paidCode)).payment_reference, paidCallback.fawryRefNumber);

  // The desk sees who settled what.
  const pending = await json(await fetch(`${base}/api/tickets/pending`, { headers: { Cookie: managerCookie } }));
  assert.equal(pending.status, 200);
  const settledRow = pending.body.settled.find((row) => row.booking_code === paidCode);
  assert.ok(settledRow, 'a settled order is listed for the desk');
  assert.equal(settledRow.settlement_source, 'webhook-fawry');
  assert.equal(settledRow.settledByLabel, 'فوري (ويب هوك)');

  const register = await json(await fetch(`${base}/api/tickets/register?q=${paidCode}`, { headers: { Cookie: managerCookie } }));
  assert.equal(register.status, 200);
  const registerRow = register.body.tickets.find((row) => row.booking_code === paidCode);
  assert.equal(registerRow.settledByLabel, 'فوري (ويب هوك)');
  const manualRegister = await json(await fetch(`${base}/api/tickets/register?q=${manualCode}`, { headers: { Cookie: managerCookie } }));
  assert.equal(manualRegister.body.tickets[0].settledByLabel, 'المدير');
});
