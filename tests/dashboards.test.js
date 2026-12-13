'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

/**
 * The two sales dashboards: the manager's «لوحة المبيعات والأرباح» (company
 * totals, every staff member's sales against a target the manager sets) and the
 * staff member's own «لوحة أدائي». Every figure has to match the bookings and
 * payments tables exactly — no rounding drift, no invented numbers.
 */

const EXCLUDED = ['rejected', 'cancelled'];

function currentMonth() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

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

  const cleanups = [];

  t.after(async () => {
    for (const fn of cleanups) await fn();
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  return { pool, cleanups, base: `http://127.0.0.1:${server.address().port}` };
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

function jsonHeaders(cookie) {
  return { 'Content-Type': 'application/json', cookie };
}

async function userId(pool, username) {
  const res = await pool.query('SELECT id FROM users WHERE lower(username) = lower($1)', [username]);
  assert.equal(res.rowCount, 1);
  return String(res.rows[0].id);
}

async function createStaffBooking(base, cookie, title) {
  const res = await fetch(`${base}/api/staff/bookings`, {
    method: 'POST',
    headers: jsonHeaders(cookie),
    body: JSON.stringify({
      bookingType: 'custom',
      customVenue: 'Alegria',
      customDurationPackage: 'half_none',
      guestCount: 20,
      customerName: 'عميل اختبار اللوحة',
      partyTitle: title,
      requestedDate: '2027-05-04',
      wantsChairs: false,
      wantsSoundSystem: false,
      wantsPhotography: false
    })
  });
  assert.equal(res.status, 201);
  return (await res.json()).booking;
}

async function createManagerBookingWithDeposit(base, cookie, title, deposit) {
  const res = await fetch(`${base}/api/manager/bookings`, {
    method: 'POST',
    headers: jsonHeaders(cookie),
    body: JSON.stringify({
      bookingType: 'custom',
      customVenue: 'Alegria',
      customDurationPackage: 'half_none',
      guestCount: 30,
      customerName: 'عميل اختبار اللوحة ٢',
      partyTitle: title,
      requestedDate: '2027-05-05',
      depositAmount: deposit,
      depositMethod: 'cash',
      customTotalPrice: 12345,
      timeSlot: '8:00 م',
      customerNotes: 'ملاحظات اختبار',
      wantsChairs: false,
      wantsSoundSystem: false,
      wantsPhotography: false
    })
  });
  assert.equal(res.status, 201);
  return (await res.json()).booking;
}

async function expectedTotals(pool) {
  const bookings = await pool.query(
    `SELECT COALESCE(SUM(total_price), 0)::float8 AS sales, COUNT(*)::int AS bookings
       FROM bookings
      WHERE created_at >= date_trunc('month', now())
        AND status <> ALL ($1::text[])
        AND ((booking_type <> 'ticket') OR (booking_type='ticket' AND payment_status='paid'))`,
    [EXCLUDED]
  );
  const collected = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0)::float8 AS collected
       FROM payments p JOIN bookings b ON b.id=p.booking_id
      WHERE b.created_at >= date_trunc('month', now())
        AND b.status <> ALL ($1::text[])
        AND ((b.booking_type <> 'ticket') OR (b.booking_type='ticket' AND b.payment_status='paid'))`,
    [EXCLUDED]
  );
  return {
    sales: Number(bookings.rows[0].sales),
    bookings: Number(bookings.rows[0].bookings),
    collected: Number(collected.rows[0].collected)
  };
}

test('dashboards: the manager sees the month totals and sets each staff target', async (t) => {
  const { base, pool, cleanups } = await startServer(t);
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');
  const stf = await login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');
  const staffId = await userId(pool, process.env.STAFF_USERNAME || 'Alexander');
  const month = currentMonth();

  // A leftover row from an interrupted run must not decide this test.
  await pool.query('DELETE FROM staff_targets WHERE user_id = $1::bigint', [staffId]);

  const staffBooking = await createStaffBooking(base, stf, 'حفلة اختبار لوحة الموظف');
  const mgrBooking = await createManagerBookingWithDeposit(base, mgr, 'حفلة اختبار لوحة المدير', 500);
  assert.ok(Number(staffBooking.total_price) > 0);
  assert.ok(Number(mgrBooking.total_price) > 0);

  cleanups.push(async () => {
    await pool.query('DELETE FROM bookings WHERE id = ANY($1::bigint[])', [
      [staffBooking.id, mgrBooking.id]
    ]);
    await pool.query('DELETE FROM staff_targets WHERE user_id = $1::bigint', [staffId]);
  });

  const res = await fetch(`${base}/api/dashboard/sales?month=${month}`, { headers: { cookie: mgr } });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.month, month);

  const ticketRevenue = await pool.query(
    `SELECT COALESCE(SUM(total_price), 0)::float8 AS revenue FROM bookings
      WHERE booking_type = 'ticket' AND payment_status = 'paid'
        AND created_at >= date_trunc('month', now())`
  );
  assert.equal(data.totals.ticketRevenue, Number(ticketRevenue.rows[0].revenue));

  const expected = await expectedTotals(pool);
  assert.equal(data.totals.sales, Math.round(expected.sales * 100) / 100);
  assert.equal(data.totals.bookings, expected.bookings);
  assert.equal(data.totals.collected, Math.round(expected.collected * 100) / 100);
  assert.equal(
    data.totals.outstanding,
    Math.round((expected.sales - expected.collected) * 100) / 100
  );
  assert.ok(data.totals.collected >= 500);

  // The staff member is on the list with exactly their own sales.
  const row = data.staff.find((s) => s.userId === staffId);
  assert.ok(row, 'staff row missing');
  const staffSales = await pool.query(
    `SELECT COALESCE(SUM(total_price), 0)::float8 AS sales, COUNT(*)::int AS n
       FROM bookings
      WHERE user_id = $1::bigint
        AND created_at >= date_trunc('month', now())
        AND status <> ALL ($2::text[])`,
    [staffId, EXCLUDED]
  );
  assert.equal(row.sales, Math.round(Number(staffSales.rows[0].sales) * 100) / 100);
  assert.equal(row.bookings, Number(staffSales.rows[0].n));
  assert.equal(row.target, 0);
  assert.equal(row.percent, null);

  // The ranked view is sorted by sales, highest first.
  const salesOrder = data.staff.map((s) => s.sales);
  assert.deepEqual(salesOrder, [...salesOrder].sort((a, b) => b - a));

  // The manager sets a target from the dashboard.
  const putRes = await fetch(`${base}/api/staff-targets/${staffId}`, {
    method: 'PUT',
    headers: jsonHeaders(mgr),
    body: JSON.stringify({ month, target: 100000 })
  });
  assert.equal(putRes.status, 200);
  assert.equal((await putRes.json()).target, 100000);

  const after = await (await fetch(`${base}/api/dashboard/sales?month=${month}`, { headers: { cookie: mgr } })).json();
  const afterRow = after.staff.find((s) => s.userId === staffId);
  assert.equal(afterRow.target, 100000);
  assert.equal(afterRow.percent, Math.round((afterRow.sales / 100000) * 1000) / 10);
  assert.ok(after.totals.targetSum >= 100000);

  // Setting it again replaces the value instead of adding a second row.
  const again = await fetch(`${base}/api/staff-targets/${staffId}`, {
    method: 'PUT',
    headers: jsonHeaders(mgr),
    body: JSON.stringify({ month, target: 40000 })
  });
  assert.equal(again.status, 200);
  const rows = await pool.query('SELECT count(*)::int AS n FROM staff_targets WHERE user_id = $1::bigint', [staffId]);
  assert.equal(rows.rows[0].n, 1);
});

test('dashboards: the staff member sees only their own numbers', async (t) => {
  const { base, pool, cleanups } = await startServer(t);
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');
  const stf = await login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');
  const staffId = await userId(pool, process.env.STAFF_USERNAME || 'Alexander');
  const month = currentMonth();

  const staffBooking = await createStaffBooking(base, stf, 'حفلة اختبار لوحة الموظف ٢');
  const mgrBooking = await createManagerBookingWithDeposit(base, mgr, 'حفلة اختبار لوحة المدير ٢', 300);
  assert.equal(Number(mgrBooking.total_price), 12345, 'manual negotiated total overrides catalog estimate');
  const managerDeposit = await pool.query(
    `SELECT amount::float8 AS amount, method FROM payments WHERE booking_id = $1 AND kind = 'deposit'`,
    [mgrBooking.id]
  );
  assert.equal(managerDeposit.rowCount, 1);
  assert.equal(Number(managerDeposit.rows[0].amount), 300);
  assert.equal(managerDeposit.rows[0].method, 'cash');
  const savedCustom = await pool.query('SELECT customer_notes FROM bookings WHERE id = $1', [mgrBooking.id]);
  assert.ok(savedCustom.rows[0].customer_notes.startsWith('الوقت: 8:00 م'));
  assert.ok(savedCustom.rows[0].customer_notes.includes('الإجمالي المتفق عليه: 12345 ج.م'));
  assert.ok(savedCustom.rows[0].customer_notes.includes('تقدير القائمة:'));

  cleanups.push(async () => {
    await pool.query('DELETE FROM bookings WHERE id = ANY($1::bigint[])', [
      [staffBooking.id, mgrBooking.id]
    ]);
    await pool.query('DELETE FROM staff_targets WHERE user_id = $1::bigint', [staffId]);
  });

  await fetch(`${base}/api/staff-targets/${staffId}`, {
    method: 'PUT',
    headers: jsonHeaders(mgr),
    body: JSON.stringify({ month, target: 200000 })
  });

  const res = await fetch(`${base}/api/dashboard/me?month=${month}`, { headers: { cookie: stf } });
  assert.equal(res.status, 200);
  const data = await res.json();

  const mine = await pool.query(
    `SELECT COALESCE(SUM(total_price), 0)::float8 AS sales, COUNT(*)::int AS n
       FROM bookings
      WHERE user_id = $1::bigint
        AND created_at >= date_trunc('month', now())
        AND status <> ALL ($2::text[])
        AND ((booking_type <> 'ticket') OR (booking_type='ticket' AND payment_status='paid'))`,
    [staffId, EXCLUDED]
  );
  assert.equal(data.me.userId, staffId);
  assert.equal(data.me.sales, Math.round(Number(mine.rows[0].sales) * 100) / 100);
  assert.equal(data.me.bookings, Number(mine.rows[0].n));
  assert.equal(data.me.target, 200000);
  assert.equal(data.me.percent, Math.round((data.me.sales / 200000) * 1000) / 10);
  assert.ok(data.me.rank >= 1);
  assert.ok(data.me.staffCount >= 1);

  // Only their own bookings, and the manager's booking is not in there.
  assert.ok(data.bookings.some((b) => b.code === staffBooking.booking_code));
  assert.equal(data.bookings.some((b) => b.code === mgrBooking.booking_code), false);
  for (const b of data.bookings) {
    assert.ok(b.code && typeof b.total === 'number');
  }

  // A staff member cannot open the company dashboard or set anyone's target.
  const forbidden = await fetch(`${base}/api/dashboard/sales?month=${month}`, { headers: { cookie: stf } });
  assert.equal(forbidden.status, 403);
  const forbiddenTarget = await fetch(`${base}/api/staff-targets/${staffId}`, {
    method: 'PUT',
    headers: jsonHeaders(stf),
    body: JSON.stringify({ month, target: 999999 })
  });
  assert.equal(forbiddenTarget.status, 403);

  // Bad input and anonymous calls are refused.
  const anonymous = await fetch(`${base}/api/dashboard/me?month=${month}`);
  assert.equal(anonymous.status, 401);
  const negative = await fetch(`${base}/api/staff-targets/${staffId}`, {
    method: 'PUT',
    headers: jsonHeaders(mgr),
    body: JSON.stringify({ month, target: -5 })
  });
  assert.equal(negative.status, 400);
  const missingUser = await fetch(`${base}/api/staff-targets/99999999`, {
    method: 'PUT',
    headers: jsonHeaders(mgr),
    body: JSON.stringify({ month, target: 1000 })
  });
  assert.equal(missingUser.status, 404);
});

test('dashboards: paid ticket bookings join monthly revenue once, QR passes and quotes do not add revenue', async (t) => {
  const { base, pool, cleanups } = await startServer(t);
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');
  const stf = await login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');
  const staffId = await userId(pool, process.env.STAFF_USERNAME || 'Alexander');
  const month = currentMonth();
  const managerBefore = await (await fetch(`${base}/api/dashboard/sales?month=${month}`, { headers: { cookie: mgr } })).json();
  const staffBefore = await (await fetch(`${base}/api/dashboard/me?month=${month}`, { headers: { cookie: stf } })).json();
  const suffix = Date.now();
  const eventBooking = await pool.query(
    `INSERT INTO bookings(booking_code,user_id,booking_type,party_title,requested_date,guest_count,client_name,total_price,status,wants_photography,photography_price)
     VALUES($1,$2,'package','حجز مناسبات شامل التصوير',CURRENT_DATE,30,'عميل اختبار',12000,'approved',true,2000) RETURNING id`,
    [`DASH-EVENT-${suffix}`, staffId]
  );
  const eventBookingId = eventBooking.rows[0].id;
  await pool.query(`INSERT INTO payments(booking_id,amount,kind,method,recorded_by,note) VALUES($1,3000,'deposit','cash',$2,'event deposit')`, [eventBookingId, staffId]);
  const code = `DASH-TICKET-${suffix}`;
  const booking = await pool.query(
    `INSERT INTO bookings(booking_code,user_id,booking_type,party_title,requested_date,guest_count,client_name,total_price,status,ticket_count,payment_method,payment_status,settled_at,settlement_source)
     VALUES($1,$2,'ticket','تذاكر اختبار اللوحة',CURRENT_DATE,3,'عميل اختبار',2100,'approved',3,'instapay','paid',now(),'manager') RETURNING id`,
    [code, staffId]
  );
  const bookingId = booking.rows[0].id;
  await pool.query(`INSERT INTO payments(booking_id,amount,kind,method,recorded_by,note) VALUES($1,2100,'final','instapay',$2,'ticket test')`, [bookingId, staffId]);
  await pool.query(`INSERT INTO guest_passes(booking_id,guest_name,qr_token) VALUES($1,'اختبار ١',$2),($1,'اختبار ٢',$3),($1,'اختبار ٣',$4)`, [bookingId, `${code}-1`, `${code}-2`, `${code}-3`]);
  const quote = await pool.query(`INSERT INTO rg_quote_orders(user_id,created_by_name,request_snapshot,quote_snapshot) VALUES($1,'dashboard test','{}'::jsonb,$2::jsonb) RETURNING id`, [staffId, JSON.stringify({ total: 9999 })]);
  const quoteId = quote.rows[0].id;
  cleanups.push(async () => { await pool.query('DELETE FROM bookings WHERE id=ANY($1::bigint[])', [[eventBookingId,bookingId]]); await pool.query('DELETE FROM rg_quote_orders WHERE id=$1',[quoteId]); });

  const managerAfter = await (await fetch(`${base}/api/dashboard/sales?month=${month}`, { headers: { cookie: mgr } })).json();
  const staffAfter = await (await fetch(`${base}/api/dashboard/me?month=${month}`, { headers: { cookie: stf } })).json();
  const delta = (after, before, owner) => owner === 'manager' ? after.totals.sales - before.totals.sales : after.me.sales - before.me.sales;
  assert.equal(delta(managerAfter, managerBefore, 'manager'), 14100);
  assert.equal(delta(staffAfter, staffBefore, 'staff'), 14100);
  assert.equal(managerAfter.totals.collected-managerBefore.totals.collected, 5100);
  assert.equal(managerAfter.totals.outstanding-managerBefore.totals.outstanding, 9000);
  assert.equal(managerAfter.totals.revenueBreakdown.eventBookings.sales-managerBefore.totals.revenueBreakdown.eventBookings.sales, 12000);
  assert.equal(managerAfter.totals.revenueBreakdown.tickets.sales - managerBefore.totals.revenueBreakdown.tickets.sales, 2100);
  assert.equal(managerAfter.totals.revenueBreakdown.tickets.quantity - managerBefore.totals.revenueBreakdown.tickets.quantity, 3);
  assert.equal(managerAfter.totals.revenueBreakdown.royalGateQuotes.quoted - managerBefore.totals.revenueBreakdown.royalGateQuotes.quoted, 9999);
  assert.equal(managerAfter.totals.revenueBreakdown.total, managerAfter.totals.revenueBreakdown.eventBookings.sales + managerAfter.totals.revenueBreakdown.tickets.sales);
  assert.equal(managerAfter.totals.sales, managerAfter.totals.revenueBreakdown.total);
  assert.equal(managerAfter.totals.collected, managerAfter.totals.revenueBreakdown.eventBookings.collected + managerAfter.totals.revenueBreakdown.tickets.collected);
  assert.equal(managerAfter.totals.outstanding, managerAfter.totals.revenueBreakdown.eventBookings.sales + managerAfter.totals.revenueBreakdown.tickets.sales - managerAfter.totals.collected);
  assert.equal(staffAfter.me.revenueBreakdown.tickets.sales - staffBefore.me.revenueBreakdown.tickets.sales, 2100);
});
