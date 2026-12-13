'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const paymob = require('../services/paymob');
const { createApp } = require('../server');

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(Boolean).map((value) => String(value).split(';')[0]).join('; ');
}

function transaction(overrides = {}) {
  return {
    amount_cents: 30000,
    created_at: '2026-12-11T12:00:00.000000+02:00',
    currency: 'EGP',
    error_occured: false,
    has_parent_transaction: false,
    id: 701122,
    integration_id: 54321,
    is_3d_secure: true,
    is_auth: false,
    is_capture: false,
    is_refunded: false,
    is_standalone_payment: true,
    is_voided: false,
    order: { id: 801133, merchant_order_id: '' },
    owner: 456,
    pending: false,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
    success: true,
    ...overrides
  };
}

function signature(tx, secret) {
  return crypto.createHmac('sha512', secret).update(paymob.hmacPreimage(tx)).digest('hex');
}

function responseSignature(tx, secret) {
  return crypto.createHmac('sha512', secret).update(paymob.hmacPreimage(tx, { response: true })).digest('hex');
}

test('Paymob HMAC uses the documented exact 20-field order and response order_id field', () => {
  const tx = transaction();
  const expected = '300002026-12-11T12:00:00.000000+02:00EGPfalsefalse70112254321truefalsefalsefalsetruefalse801133456false2346MasterCardcardtrue';
  assert.equal(paymob.HMAC_FIELDS.length, 20);
  assert.equal(paymob.hmacPreimage(tx), expected);
  const secret = 'hmac-test-secret';
  const digest = signature(tx, secret);
  assert.equal(digest.length, 128);
  assert.equal(paymob.verifyHmac(tx, digest, secret), true);
  assert.equal(paymob.verifyHmac(tx, digest.slice(1), secret), false);
  assert.equal(paymob.verifyHmac(tx, '00', secret), false);

  const getTx = { ...tx, order_id: '801133' };
  delete getTx.order;
  assert.equal(paymob.hmacPreimage(getTx, { response: true }), expected);
  assert.equal(paymob.verifyHmac(getTx, responseSignature(getTx, secret), secret, { response: true }), true);
});

test('Paymob live intention uses exact Accept body, official path and hosted checkout URL', async (t) => {
  const saved = {};
  for (const name of ['PAYMOB_SECRET_KEY', 'PAYMOB_PUBLIC_KEY', 'PAYMOB_API_KEY', 'PAYMOB_HMAC_SECRET', 'PAYMOB_INTEGRATION_IDS', 'PAYMOB_MODE', 'PAYMOB_BASE_URL', 'PUBLIC_BASE_URL']) saved[name] = process.env[name];
  Object.assign(process.env, {
    PAYMOB_SECRET_KEY: 'sk_test_demo',
    PAYMOB_PUBLIC_KEY: 'pk_test_demo',
    PAYMOB_API_KEY: 'api_demo',
    PAYMOB_HMAC_SECRET: 'hmac_demo',
    PAYMOB_INTEGRATION_IDS: '54321,54322',
    PAYMOB_MODE: 'test',
    PAYMOB_BASE_URL: 'http://127.0.0.1:55501',
    PUBLIC_BASE_URL: 'https://layalin.example'
  });
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/v1/intention/');
      assert.equal(req.headers.authorization, 'Token sk_test_demo');
      const body = JSON.parse(raw);
      assert.equal(body.amount, 30000);
      assert.equal(body.currency, 'EGP');
      assert.deepEqual(body.payment_methods, [54321, 54322]);
      assert.equal(body.special_reference, 'TKT-ABC123');
      assert.equal(body.notification_url, 'https://layalin.example/api/tickets/webhooks/paymob');
      assert.equal(body.redirection_url, 'https://layalin.example/api/tickets/webhooks/paymob/response');
      assert.equal(body.billing_data.phone_number, '+201000000000');
      assert.equal(body.items[0].amount, 30000);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ intention_order_id: 801133, client_secret: 'cs_test_demo' }));
    });
  });
  await new Promise((resolve) => server.listen(55501, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  const result = await paymob.createIntent({
    amount: 300,
    bookingCode: 'TKT-ABC123',
    description: 'Party tickets',
    customer: { name: 'Test Customer', phone: '+201000000000', email: 'test@example.com' },
    notificationUrl: 'https://layalin.example/api/tickets/webhooks/paymob',
    redirectionUrl: 'https://layalin.example/api/tickets/webhooks/paymob/response'
  });
  assert.equal(result.mode, 'test');
  assert.equal(result.providerRef, 'paymob-order:801133');
  assert.equal(result.redirectUrl, 'https://eg.checkout.paymob.com/?publicKey=pk_test_demo&clientSecret=cs_test_demo');
});

test('Paymob inquiry uses official auth and transaction inquiry endpoints with merchant reference', async (t) => {
  const saved = {};
  for (const name of ['PAYMOB_API_KEY', 'PAYMOB_BASE_URL']) saved[name] = process.env[name];
  Object.assign(process.env, { PAYMOB_API_KEY: 'api_demo', PAYMOB_BASE_URL: 'http://127.0.0.1:55503' });
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/auth/tokens') {
        assert.equal(JSON.parse(raw).api_key, 'api_demo');
        res.end(JSON.stringify({ token: 'bearer-demo' }));
        return;
      }
      assert.equal(req.url, '/api/ecommerce/orders/transaction_inquiry');
      assert.equal(req.headers.authorization, 'Bearer bearer-demo');
      assert.deepEqual(JSON.parse(raw), { merchant_order_id: 'TKT-ABC123' });
      res.end(JSON.stringify({ id: 701122, success: true, amount_cents: 30000, order: { merchant_order_id: 'TKT-ABC123' } }));
    });
  });
  await new Promise((resolve) => server.listen(55503, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  const raw = await paymob.inquireByMerchantReference('TKT-ABC123');
  assert.equal(raw.order.merchant_order_id, 'TKT-ABC123');
});

test('Paymob fake callbacks settle, reject bad HMAC, no-op duplicates, ignore GET, and release failed tickets', async (t) => {
  const saved = {};
  for (const name of ['PAYMOB_SECRET_KEY', 'PAYMOB_PUBLIC_KEY', 'PAYMOB_API_KEY', 'PAYMOB_HMAC_SECRET', 'PAYMOB_INTEGRATION_IDS', 'PAYMOB_MODE', 'PAYMOB_BASE_URL', 'PUBLIC_BASE_URL']) saved[name] = process.env[name];
  Object.assign(process.env, {
    PAYMOB_SECRET_KEY: 'sk_test_demo', PAYMOB_PUBLIC_KEY: 'pk_test_demo', PAYMOB_API_KEY: 'api_demo',
    PAYMOB_HMAC_SECRET: 'hmac-test-secret', PAYMOB_INTEGRATION_IDS: '54321', PAYMOB_MODE: 'test',
    PAYMOB_BASE_URL: 'http://127.0.0.1:55502', PUBLIC_BASE_URL: 'https://layalin.example'
  });
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();
  const pool = getPool();
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const suffix = String(unique).slice(-8);
  const app = createApp();
  const appServer = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${appServer.address().port}`;
  t.after(async () => {
    appServer.close();
    await pool.query("DELETE FROM payment_webhook_events WHERE merchant_ref LIKE $1", [`TKT-PAYMOB-${suffix}%`]);
    await pool.query("DELETE FROM notifications WHERE booking_id IN (SELECT id FROM bookings WHERE booking_code LIKE $1)", [`TKT-PAYMOB-${suffix}%`]);
    await pool.query("DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE booking_code LIKE $1)", [`TKT-PAYMOB-${suffix}%`]);
    await pool.query("DELETE FROM guest_passes WHERE booking_id IN (SELECT id FROM bookings WHERE booking_code LIKE $1)", [`TKT-PAYMOB-${suffix}%`]);
    await pool.query("DELETE FROM bookings WHERE booking_code LIKE $1", [`TKT-PAYMOB-${suffix}%`]);
    await pool.query("DELETE FROM events WHERE title LIKE $1", [`Paymob test party ${suffix}%`]);
    await pool.query("DELETE FROM users WHERE username LIKE $1", [`paymob_test_${suffix}%`]);
    await closePool();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  const user = (await pool.query(
    `INSERT INTO users (username, password_hash, full_name, role) VALUES ($1,'x','Test Customer','customer') RETURNING id`,
    [`paymob_test_${suffix}_1`]
  )).rows[0];
  const event = (await pool.query(
    `INSERT INTO events (title, category, venue_name, capacity, chairs_count, photography_price, event_date, time_slot, price, description, image_url, tickets_enabled, ticket_price)
     VALUES ($1,'Party','Test Hall',20,0,0,CURRENT_DATE + 5,'Evening',1000,'Test','',true,100) RETURNING id`,
    [`Paymob test party ${suffix}`]
  )).rows[0];
  const codes = [`TKT-PAYMOB-${suffix}-PAID`, `TKT-PAYMOB-${suffix}-FAILED`];
  const bookingIds = [];
  for (const code of codes) {
    const row = (await pool.query(
      `INSERT INTO bookings (booking_code,user_id,event_id,booking_type,party_title,requested_date,guest_count,client_name,client_phone,customer_notes,total_price,status,ticket_count,payment_method,payment_status,payment_reference)
       VALUES ($1,$2,$3,'ticket','Test party',CURRENT_DATE + 5,2,'Test Customer','+201000000000','',200,'pending_manager',2,'paymob','pending','paymob-order:' || CASE WHEN $1 LIKE '%PAID' THEN '801133' ELSE '801144' END) RETURNING id`,
      [code, user.id, event.id]
    )).rows[0];
    bookingIds.push(Number(row.id));
  }
  const makeTx = (code, id, orderId, success) => transaction({
    id, order: { id: orderId, merchant_order_id: code }, success, amount_cents: 20000,
    integration_id: 54321, owner: 456, is_live: false
  });
  const post = async (tx, hmac) => fetch(`${base}/api/tickets/webhooks/paymob?hmac=${encodeURIComponent(hmac)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ obj: tx })
  });
  const paidTx = makeTx(codes[0], 701122, 801133, true);
  let response = await post(paidTx, 'bad');
  assert.equal(response.status, 401);
  response = await post(paidTx, signature(paidTx, process.env.PAYMOB_HMAC_SECRET));
  assert.equal(response.status, 200);
  const paidResponse = await response.json();
  assert.equal(paidResponse.outcome, 'paid', JSON.stringify(paidResponse));
  const paid = (await pool.query('SELECT status,payment_status,payment_reference,settlement_source FROM bookings WHERE id=$1',[bookingIds[0]])).rows[0];
  assert.equal(paid.payment_status, 'paid');
  assert.equal(paid.status, 'approved');
  assert.equal(paid.settlement_source, 'webhook-paymob');
  assert.equal(paid.payment_reference, 'paymob:701122:801133');
  assert.equal((await pool.query('SELECT count(*)::int n FROM guest_passes WHERE booking_id=$1',[bookingIds[0]])).rows[0].n, 2);
  await post(paidTx, signature(paidTx, process.env.PAYMOB_HMAC_SECRET));
  assert.equal((await pool.query('SELECT count(*)::int n FROM guest_passes WHERE booking_id=$1',[bookingIds[0]])).rows[0].n, 2);
  const redirectTx = { ...paidTx, order_id: '801133' }; delete redirectTx.order;
  const redirectQuery = { ...redirectTx, 'source_data.pan': redirectTx.source_data.pan, 'source_data.sub_type': redirectTx.source_data.sub_type, 'source_data.type': redirectTx.source_data.type, hmac: responseSignature(redirectTx, process.env.PAYMOB_HMAC_SECRET) };
  delete redirectQuery.source_data;
  response = await fetch(`${base}/api/tickets/webhooks/paymob/response?${new URLSearchParams(redirectQuery)}`);
  assert.equal(response.status, 200);
  assert.equal((await pool.query('SELECT count(*)::int n FROM guest_passes WHERE booking_id=$1',[bookingIds[0]])).rows[0].n, 2);
  const failedTx = makeTx(codes[1], 701144, 801144, false);
  response = await post(failedTx, signature(failedTx, process.env.PAYMOB_HMAC_SECRET));
  assert.equal(response.status, 200);
  const failed = (await pool.query('SELECT status,payment_status FROM bookings WHERE id=$1',[bookingIds[1]])).rows[0];
  assert.equal(failed.status, 'cancelled');
  assert.equal(failed.payment_status, 'failed');
  const held = Number((await pool.query("SELECT COALESCE(SUM(ticket_count),0)::int n FROM bookings WHERE event_id=$1 AND status IN ('pending_manager','approved','completed')",[event.id])).rows[0].n);
  assert.equal(held, 2, 'failed booking released its two tickets; only paid tickets remain held');
});
