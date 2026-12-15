'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');
const { extractCloudinaryPublicId } = require('../services/cloudinary');
const { toCsv } = require('../services/csv');
const { calculateRefund } = require('../services/cancellation');

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(Boolean).map((value) => String(value).split(';')[0]).join('; ');
}

test('unit: extractCloudinaryPublicId, toCsv, and calculateRefund', () => {
  assert.equal(
    extractCloudinaryPublicId('https://res.cloudinary.com/demo/image/upload/v1712345/layali/venues/abc123.jpg'),
    'layali/venues/abc123'
  );
  assert.equal(
    extractCloudinaryPublicId('https://res.cloudinary.com/demo/image/upload/layali/venues/no-ver.png'),
    'layali/venues/no-ver'
  );
  assert.equal(extractCloudinaryPublicId('/photos/uploads/local.png'), null);

  const csv = toCsv(['الاسم', 'المبلغ'], [['أحمد, علي', 150], ['=SUM(A1)', 200]]);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV should start with UTF-8 BOM');
  assert.ok(csv.includes('"أحمد, علي",150'));
  assert.ok(csv.includes("'=SUM(A1),200"));

  const now = new Date('2026-12-01T12:00:00');
  const early = calculateRefund({
    requestedDate: '2026-12-05',
    timeSlot: '18:00',
    paidAmount: 400,
    policy: { deadlineHours: 48, refundPercent: 100, lateRefundPercent: 50 },
    now
  });
  assert.equal(early.isBeforeDeadline, true);
  assert.equal(early.refundPercent, 100);
  assert.equal(early.refundAmount, 400);

  const late = calculateRefund({
    requestedDate: '2026-12-02',
    timeSlot: '18:00',
    paidAmount: 400,
    policy: { deadlineHours: 48, refundPercent: 100, lateRefundPercent: 50 },
    now
  });
  assert.equal(late.isBeforeDeadline, false);
  assert.equal(late.refundPercent, 50);
  assert.equal(late.refundAmount, 200);
});

test('integration: waitlist, CSV export, cancellation policy, and referral/loyalty', async (t) => {
  const prevDb = process.env.PGDATABASE;
  const prevCloud = process.env.CLOUDINARY_CLOUD_NAME;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  delete process.env.CLOUDINARY_CLOUD_NAME;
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
    if (prevCloud !== undefined) process.env.CLOUDINARY_CLOUD_NAME = prevCloud;
  });

  const base = `http://127.0.0.1:${server.address().port}`;
  const pool = getPool();

  // Manager login
  const mgrLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: process.env.MANAGER_USERNAME || 'Shady',
      password: process.env.MANAGER_PASSWORD || '12345678',
      expectedRole: 'manager'
    })
  });
  assert.equal(mgrLogin.status, 200);
  const mgrCookie = cookieFrom(mgrLogin);

  // Register Customer A & Customer B
  const tag = Date.now().toString().slice(-6);
  const custAReg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'أحمد محمد علي حسن',
      email: `alpha-${tag}@example.com`,
      phone: `01099${tag}`,
      password: 'Password123!'
    })
  });
  assert.equal(custAReg.status, 201);
  const custACookie = cookieFrom(custAReg);

  const custBReg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'كريم محمود حسن إبراهيم',
      email: `beta-${tag}@example.com`,
      phone: `01199${tag}`,
      password: 'Password123!'
    })
  });
  assert.equal(custBReg.status, 201);
  const custBCookie = cookieFrom(custBReg);

  // 1. Loyalty & Referral: Customer A gets referral code
  const loyA = await fetch(`${base}/api/loyalty/me`, { headers: { Cookie: custACookie } });
  assert.equal(loyA.status, 200);
  const loyAData = await loyA.json();
  assert.ok(loyAData.referralCode.startsWith('LAYALI-'));
  assert.equal(loyAData.loyaltyPoints, 0);

  // Customer B validates A's referral code
  const valRef = await fetch(`${base}/api/loyalty/validate-referral`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custBCookie },
    body: JSON.stringify({ code: loyAData.referralCode, orderAmount: 200 })
  });
  assert.equal(valRef.status, 200);
  const valRefData = await valRef.json();
  assert.equal(valRefData.valid, true);
  assert.equal(valRefData.discountAmount, 50);

  // Create a ticket-enabled future event
  const futureDate = '2027-06-15';
  const evRes = await pool.query(
    `INSERT INTO events (title, description, category, venue_name, event_date, time_slot, capacity, price, tickets_enabled, ticket_price, ticket_limit, is_active)
     VALUES ('حفلة الولاء والانتظار', 'وصف الحفلة', 'party', 'Grand Hall', $1, '20:00', 100, 200, true, 200, 1, true)
     RETURNING id`,
    [futureDate]
  );
  const eventId = evRes.rows[0].id;

  // Customer B books the only ticket using A's referral code
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const bookB = await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custBCookie },
    body: JSON.stringify({
      eventId,
      tickets: 1,
      method: 'instapay',
      transferImage: tinyPng,
      referralCode: loyAData.referralCode
    })
  });
  assert.equal(bookB.status, 201);
  const bookBData = await bookB.json();
  assert.equal(bookBData.booking.total_price, 150);
  assert.equal(bookBData.booking.referral_code_used, loyAData.referralCode);

  // Check points awarded to Customer A (50) and Customer B (25)
  const loyAAfter = await (await fetch(`${base}/api/loyalty/me`, { headers: { Cookie: custACookie } })).json();
  const loyBAfter = await (await fetch(`${base}/api/loyalty/me`, { headers: { Cookie: custBCookie } })).json();
  assert.equal(loyAAfter.loyaltyPoints, 50);
  assert.equal(loyBAfter.loyaltyPoints, 25);

  // Manager confirms Customer B's ticket so QR pass is issued
  const settleRes = await fetch(`${base}/api/tickets/${bookBData.booking.id}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ reference: `REF-ADV-${tag}` })
  });
  assert.equal(settleRes.status, 200);

  // 2. Waitlist: Customer A joins waitlist for this sold-out party
  const wlRes = await fetch(`${base}/api/tickets/waitlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custACookie },
    body: JSON.stringify({ eventId, ticketsWanted: 1 })
  });
  assert.equal(wlRes.status, 201);

  // 3. Cancellation Policy: Manager updates policy, Customer B cancels booking
  const polPut = await fetch(`${base}/api/manager/cancellation-policy`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ deadlineHours: 24, refundPercent: 100, lateRefundPercent: 40 })
  });
  assert.equal(polPut.status, 200);

  const cancelRes = await fetch(`${base}/api/bookings/${bookBData.booking.id}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custBCookie },
    body: JSON.stringify({ reason: 'تغيير الموعد' })
  });
  assert.equal(cancelRes.status, 200);
  const cancelData = await cancelRes.json();
  assert.equal(cancelData.status, 'cancelled');
  assert.equal(cancelData.deactivatedPasses, 1);
  assert.equal(cancelData.waitlistNotified, 1);
  assert.equal(cancelData.refund.refundPercent, 100);
  assert.equal(cancelData.refund.refundAmount, 150);

  // Verify Customer A received the waitlist notification
  const notifA = await (await fetch(`${base}/api/notifications`, { headers: { Cookie: custACookie } })).json();
  assert.ok((notifA.notifications || []).some((n) => n.title.includes('تذاكر متاحة')));

  // 4. Excel (.xlsx) & PDF Export
  const salesXlsRes = await fetch(`${base}/api/dashboard/export/sales?format=excel`, { headers: { Cookie: mgrCookie } });
  assert.equal(salesXlsRes.status, 200);
  assert.ok(salesXlsRes.headers.get('content-type').includes('spreadsheetml.sheet'));
  const salesXlsBuf = Buffer.from(await salesXlsRes.arrayBuffer());
  assert.equal(salesXlsBuf.toString('ascii', 0, 2), 'PK');
  assert.ok(salesXlsBuf.includes(Buffer.from('xl/media/image1.jpg')));

  const salesPdfRes = await fetch(`${base}/api/dashboard/export/sales?format=pdf`, { headers: { Cookie: mgrCookie } });
  assert.equal(salesPdfRes.status, 200);
  assert.ok(salesPdfRes.headers.get('content-type').includes('application/pdf'));
  const salesPdfBuf = Buffer.from(await salesPdfRes.arrayBuffer());
  assert.ok(salesPdfBuf.toString('ascii', 0, 5) === '%PDF-');

  const attXlsRes = await fetch(`${base}/api/dashboard/export/attendance?format=excel`, { headers: { Cookie: mgrCookie } });
  assert.equal(attXlsRes.status, 200);
  assert.ok(attXlsRes.headers.get('content-type').includes('spreadsheetml.sheet'));
  const attXlsBuf = Buffer.from(await attXlsRes.arrayBuffer());
  assert.equal(attXlsBuf.toString('ascii', 0, 2), 'PK');

  const attPdfRes = await fetch(`${base}/api/dashboard/export/attendance?format=pdf`, { headers: { Cookie: mgrCookie } });
  assert.equal(attPdfRes.status, 200);
  assert.ok(attPdfRes.headers.get('content-type').includes('application/pdf'));
});
