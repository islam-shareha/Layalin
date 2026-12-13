'use strict';

/**
 * Local proof that a provider callback settles a ticket on its own.
 *
 * Everything here is simulated: no merchant account, no real money, no provider.
 * The script creates a throwaway party and two ticket orders in the database you
 * point it at, starts the real app on a random port, and posts correctly signed
 * callbacks at it exactly as Fawry and a gateway would. Then it prints what the
 * database says after each call.
 *
 *   node scripts/webhook-demo.js            (cleans up after itself)
 *   node scripts/webhook-demo.js --keep     (leaves the rows for inspection)
 *
 * What it proves, in order:
 *   1. a signed PAID callback marks the order paid and issues its QR passes
 *   2. the same callback again changes nothing (no second set of passes)
 *   3. a bad signature is refused with 401 and logged
 *   4. a FAILED callback releases the places the order held
 */

const path = require('node:path');

process.env.FAWRY_SECURITY_KEY = process.env.FAWRY_SECURITY_KEY || 'demo-security-key';
process.env.FAWRY_MERCHANT_CODE = process.env.FAWRY_MERCHANT_CODE || 'demo-merchant';
process.env.PAYMENT_WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET || 'demo-gateway-secret';
process.env.PAYMENT_WEBHOOK_HEADER = process.env.PAYMENT_WEBHOOK_HEADER || 'x-payment-signature';

const crypto = require('node:crypto');
const { createApp } = require('../server');
const { getPool, closePool } = require('../db/pool');
const { fawrySignature } = require('../services/payment-webhooks');

const KEEP = process.argv.includes('--keep');
const stamp = `${Date.now()}`.slice(-8);
const created = { users: [], events: [], bookings: [] };

function line(title) {
  console.log(`\n${'='.repeat(64)}\n${title}\n${'='.repeat(64)}`);
}

function money(value) {
  return `${Number(value).toFixed(2)} EGP`;
}

async function stateOf(bookingCode) {
  const pool = getPool();
  const booking = (await pool.query(
    `SELECT id, status, payment_status, payment_reference, settlement_source, settled_at,
            ticket_count, total_price::float8 AS total_price
       FROM bookings WHERE booking_code = $1`,
    [bookingCode]
  )).rows[0];
  const passes = (await pool.query(
    'SELECT count(*)::int AS n FROM guest_passes WHERE booking_id = $1',
    [booking.id]
  )).rows[0].n;
  return { booking, passes };
}

async function makeOrder(options) {
  const pool = getPool();
  const opts = options || {};
  const user = (await pool.query(
    `INSERT INTO users (username, password_hash, full_name, role)
     VALUES ($1, 'x', $2, 'customer') RETURNING id`,
    [`demo_webhook_${stamp}_${opts.n}`, `Demo customer ${stamp}`]
  )).rows[0];
  created.users.push(user.id);
  const event = (await pool.query(
    `INSERT INTO events (title, category, venue_name, capacity, chairs_count, photography_price,
                         event_date, time_slot, price, description, image_url, is_active,
                         tickets_enabled, ticket_price, ticket_limit)
     VALUES ($1, 'Party', 'Demo Hall', 20, 0, 0, CURRENT_DATE + 5, 'Evening', 5000, 'Demo party', '', true, true, 250, 0)
     RETURNING id`,
    [`Webhook demo party ${stamp}`]
  )).rows[0];
  created.events.push(event.id);
  const code = `TKT-DEMO${stamp}${opts.n}`;
  const booking = (await pool.query(
    `INSERT INTO bookings (booking_code, user_id, event_id, booking_type, party_title, requested_date,
                           guest_count, client_name, client_phone, customer_notes, total_price, status,
                           ticket_count, payment_method, payment_status)
     VALUES ($1, $2, $3, 'ticket', $4, CURRENT_DATE + 5, $5, $6, '01000000000', '', $7,
             'pending_manager', $5, $8, 'pending')
     RETURNING id`,
    [code, user.id, event.id, `Webhook demo party ${stamp}`, opts.tickets, `Demo customer ${stamp}`,
      opts.tickets * 250, opts.method]
  )).rows[0];
  created.bookings.push(booking.id);
  return { code, bookingId: Number(booking.id), eventId: Number(event.id), amount: opts.tickets * 250 };
}

function fawryPayload(order, status) {
  const payload = {
    requestId: crypto.randomUUID(),
    fawryRefNumber: `9701${stamp}`,
    merchantRefNumber: order.code,
    customerName: `Demo customer ${stamp}`,
    customerMobile: '01000000000',
    customerMail: 'demo@example.com',
    paymentAmount: Number(order.amount).toFixed(2),
    orderAmount: Number(order.amount).toFixed(2),
    fawryFees: '0.00',
    orderStatus: status,
    paymentMethod: 'PAYATFAWRY',
    paymentTime: Date.now(),
    paymentRefrenceNumber: `PR${stamp}`
  };
  payload.messageSignature = fawrySignature(payload, process.env.FAWRY_SECURITY_KEY);
  return payload;
}

async function post(base, url, body, headers) {
  const res = await fetch(`${base}${url}`, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
    body: JSON.stringify(body)
  });
  const text = await res.text();
  return { status: res.status, body: text };
}

async function main() {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const address = server.address();
  const host = address.address.includes(':') ? `[${address.address}]` : address.address;
  const base = `http://${host}:${address.port}`;

  try {
    line('1) New order + signed successful Fawry payment notification (simulated)');
    const paidOrder = await makeOrder({ n: 1, tickets: 2, method: 'fawry' });
    console.log(`Booking code: ${paidOrder.code} | Amount: ${money(paidOrder.amount)} | Before notification:`);
    let s = await stateOf(paidOrder.code);
    console.log(`  Status: ${s.booking.status} | Payment: ${s.booking.payment_status} | QR passes: ${s.passes}`);

    const paidBody = fawryPayload(paidOrder, 'PAID');
    let r = await post(base, '/api/tickets/webhooks/fawry', paidBody);
    s = await stateOf(paidOrder.code);
    console.log(`  Server response: ${r.status} (Fawry expects an empty body)`);
    console.log(`  After notification: status ${s.booking.status} | payment ${s.booking.payment_status} | QR passes: ${s.passes} | settled by: ${s.booking.settlement_source}`);
    console.log(`  Stored provider reference: ${s.booking.payment_reference}`);

    line('2) Same notification again (provider retry)');
    r = await post(base, '/api/tickets/webhooks/fawry', paidBody);
    s = await stateOf(paidOrder.code);
    console.log(`  Server response: ${r.status}`);
    console.log(`  QR passes after retry: ${s.passes} (the count must remain unchanged)`);
    console.log(`  Payment status: ${s.booking.payment_status} | settled by: ${s.booking.settlement_source}`);

    line('3) Notification with an invalid signature');
    const forged = fawryPayload(paidOrder, 'PAID');
    forged.messageSignature = 'deadbeef'.repeat(8);
    r = await post(base, '/api/tickets/webhooks/fawry', forged);
    const rejected = (await getPool().query(
      "SELECT count(*)::int AS n FROM payment_webhook_events WHERE merchant_ref = $1 AND signature_ok = false",
      [paidOrder.code]
    )).rows[0].n;
    console.log(`  Server response: ${r.status} (401 = rejected)`);
    console.log(`  Rejected records in payment_webhook_events: ${rejected}`);

    line('4) Failed notification on another order');
    const failedOrder = await makeOrder({ n: 2, tickets: 3, method: 'fawry' });
    console.log(`Booking code: ${failedOrder.code} | Tickets: ${failedOrder.tickets || 3}`);
    const remainingBefore = (await getPool().query(
      `SELECT COALESCE(SUM(CASE WHEN booking_type = 'ticket'
              AND status IN ('pending_manager','approved','completed') THEN ticket_count ELSE 0 END), 0)::int AS held
         FROM bookings WHERE event_id = $1`,
      [failedOrder.eventId]
    )).rows[0].held;
    r = await post(base, '/api/tickets/webhooks/fawry', fawryPayload(failedOrder, 'FAILED'));
    s = await stateOf(failedOrder.code);
    const remainingAfter = (await getPool().query(
      `SELECT COALESCE(SUM(CASE WHEN booking_type = 'ticket'
              AND status IN ('pending_manager','approved','completed') THEN ticket_count ELSE 0 END), 0)::int AS held
         FROM bookings WHERE event_id = $1`,
      [failedOrder.eventId]
    )).rows[0].held;
    console.log(`  Server response: ${r.status}`);
    console.log(`  Booking status: ${s.booking.status} | payment: ${s.booking.payment_status}`);
    console.log(`  Tickets held for the party: ${remainingBefore} before -> ${remainingAfter} after (released)`);

    line('5) InstaPay / PSP gateway with HMAC over the request body');
    const gwOrder = await makeOrder({ n: 3, tickets: 1, method: 'instapay' });
    const gwBody = {
      reference: gwOrder.code,
      providerReference: `GW${stamp}`,
      status: 'paid',
      amount: Number(gwOrder.amount).toFixed(2)
    };
    const raw = JSON.stringify(gwBody);
    const sig = crypto.createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET).update(raw).digest('hex');
    const okRes = await fetch(`${base}/api/tickets/webhooks/gateway`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [process.env.PAYMENT_WEBHOOK_HEADER]: sig },
      body: raw
    });
    s = await stateOf(gwOrder.code);
    console.log(`  Valid signature: ${okRes.status} | payment ${s.booking.payment_status} | QR passes: ${s.passes} | ${s.booking.settlement_source}`);
    const badRes = await fetch(`${base}/api/tickets/webhooks/gateway`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [process.env.PAYMENT_WEBHOOK_HEADER]: 'sha256=' + 'a'.repeat(64) },
      body: raw
    });
    console.log(`  Invalid signature: ${badRes.status} (401 = rejected)`);

    line('Summary');
    console.log('This is a local simulation: no real merchant account is used and no money moves.');
    const configuredBase = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
    const webhookBase = configuredBase || base;
    console.log(`Webhook URLs for this demo server:`);
    console.log(`  ${webhookBase}/api/tickets/webhooks/fawry`);
    console.log(`  ${webhookBase}/api/tickets/webhooks/gateway`);
    console.log('A payment provider can reach these URLs only when the base address is public HTTPS, not localhost.');
    if (KEEP) console.log('\n--keep: demo rows are being left in the database.');
  } finally {
    server.close();
    if (!KEEP) {
      const pool = getPool();
      const ids = created.bookings;
      if (ids.length) {
        await pool.query('DELETE FROM notifications WHERE booking_id = ANY($1::bigint[])', [ids]);
        await pool.query('DELETE FROM payments WHERE booking_id = ANY($1::bigint[])', [ids]);
        await pool.query('DELETE FROM guest_passes WHERE booking_id = ANY($1::bigint[])', [ids]);
        await pool.query('DELETE FROM payment_webhook_events WHERE booking_id = ANY($1::bigint[])', [ids]);
        await pool.query('DELETE FROM bookings WHERE id = ANY($1::bigint[])', [ids]);
      }
      if (created.events.length) await pool.query('DELETE FROM events WHERE id = ANY($1::bigint[])', [created.events]);
      if (created.users.length) await pool.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [created.users]);
    }
    await closePool();
  }
}

main().catch(async (err) => {
  console.error('\nDemo failed:', err && (err.code || 'unexpected error'));
  console.error('If a table or column is missing, run: node db/init.js first.');
  try { await closePool(); } catch (_e) { /* ignore */ }
  process.exitCode = 1;
});
