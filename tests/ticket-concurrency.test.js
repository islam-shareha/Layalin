'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(Boolean).map((value) => String(value).split(';')[0]).join('; ');
}

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('concurrent last-ticket booking: only one of two simultaneous buyers succeeds', async (t) => {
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
  const pool = getPool();

  // Create a dedicated event with ticket_limit = 1
  const evRes = await pool.query(
    `INSERT INTO events (title, category, venue_name, capacity, chairs_count, event_date, time_slot, price, description, ticket_price, tickets_enabled, ticket_limit, is_active)
     VALUES ($1, 'سهرة', 'قاعة اختبار التزامن', 100, 100, '2026-12-31', '9:00 م', 5000, 'حفلة اختبار التزامن', 200, true, 1, true)
     RETURNING id`,
    [`حفلة التذكرة الأخيرة ${Date.now()}`]
  );
  const eventId = Number(evRes.rows[0].id);

  // Register two separate customers
  const customers = [];
  const labels = ['الأول', 'الثاني'];
  for (let i = 1; i <= 2; i += 1) {
    const reg = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: `عميل تزامن ${labels[i - 1]} اختبار`,
        phone: `010${String(Date.now() + i * 17).slice(-8)}`,
        email: `race-${i}-${Date.now()}@example.com`,
        password: 'Test1234!',
        confirmPassword: 'Test1234!'
      })
    });
    assert.equal(reg.status, 201);
    customers.push(cookieFrom(reg));
  }

  // Both fire POST /api/tickets for the single remaining ticket at the exact same time
  const [r1, r2] = await Promise.all(customers.map((cookie) =>
    fetch(`${base}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        eventId,
        tickets: 1,
        method: 'instapay',
        transferImage: TINY_PNG
      })
    })
  ));

  const statuses = [r1.status, r2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [201, 400], `expected [201, 400], got ${JSON.stringify(statuses)}`);

  const held = await pool.query(
    "SELECT COALESCE(SUM(ticket_count), 0)::int AS total FROM bookings WHERE event_id = $1 AND booking_type = 'ticket'",
    [eventId]
  );
  assert.equal(held.rows[0].total, 1);
});
