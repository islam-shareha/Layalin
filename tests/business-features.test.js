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

test('business features: availability conflicts, promo codes, 30% deposit mode, and reviews', async (t) => {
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

  // Sign in as manager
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

  // Register customer
  const custEmail = `biz-${Date.now()}@example.com`;
  const custReg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل ميزات البيزنس اختبار',
      phone: `010${String(Date.now()).slice(-8)}`,
      email: custEmail,
      password: 'Test1234!',
      confirmPassword: 'Test1234!'
    })
  });
  assert.equal(custReg.status, 201);
  const custCookie = cookieFrom(custReg);

  // 1. Promo code creation + validation + booking discount + 30% deposit mode
  const promoCode = `LAYALI${String(Date.now()).slice(-4)}`;
  const createPromo = await fetch(`${base}/api/manager/promos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ code: promoCode, discountType: 'percent', discountValue: 20, maxUses: 5 })
  });
  assert.equal(createPromo.status, 201);

  const validatePromo = await fetch(`${base}/api/promos/validate?code=${promoCode}&amount=10000`, {
    headers: { Cookie: custCookie }
  });
  assert.equal(validatePromo.status, 200);
  const validateJson = await validatePromo.json();
  assert.equal(validateJson.discountAmount, 2000);
  assert.equal(validateJson.finalAmount, 8000);

  // Fetch active venues
  const venuesRes = await fetch(`${base}/api/venues`);
  assert.equal(venuesRes.status, 200);
  const venuesJson = await venuesRes.json();
  const venueName = venuesJson.venues[0].name;

  // Create two custom bookings on the same venue & date
  const targetDate = '2026-12-29';
  await getPool().query("DELETE FROM bookings WHERE requested_date = $1::date", [targetDate]);
  const bk1Res = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({
      bookingType: 'custom',
      customVenue: venueName,
      partyTitle: 'حفلة اختبار الخصم والعربون',
      requestedDate: targetDate,
      guestCount: 50,
      promoCode,
      paymentMode: 'deposit'
    })
  });
  assert.equal(bk1Res.status, 201);
  const bk1 = (await bk1Res.json()).booking;
  assert.equal(bk1.promo_code, promoCode);
  assert.equal(bk1.payment_mode, 'deposit');
  assert.equal(bk1.deposit_percent, 30);
  assert.ok(bk1.discount_amount > 0);

  // Paymob deposit endpoint computes 30% deposit even when Paymob credentials are absent
  const depositRes = await fetch(`${base}/api/bookings/${bk1.id}/paymob-deposit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ mode: 'deposit' })
  });
  assert.equal(depositRes.status, 503);
  const depositJson = await depositRes.json();
  assert.equal(depositJson.amountToPay, Math.round(bk1.total_price * 0.3 * 100) / 100);

  const bk2Res = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({
      bookingType: 'custom',
      customVenue: venueName,
      partyTitle: 'حفلة متعارضة في نفس اليوم',
      requestedDate: targetDate,
      guestCount: 40
    })
  });
  assert.equal(bk2Res.status, 201);
  const bk2 = (await bk2Res.json()).booking;

  // Approve first -> 200; approve second -> 409 conflict
  const approve1 = await fetch(`${base}/api/manager/bookings/${bk1.id}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ decision: 'approved', note: 'موافق' })
  });
  assert.equal(approve1.status, 200);

  const approve2 = await fetch(`${base}/api/manager/bookings/${bk2.id}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ decision: 'approved', note: 'موافق' })
  });
  assert.equal(approve2.status, 409);

  // Availability endpoint reports the booked date
  const availRes = await fetch(`${base}/api/venues/availability?venue=${encodeURIComponent(venueName)}&month=2026-12`);
  assert.equal(availRes.status, 200);
  const availJson = await availRes.json();
  assert.ok(availJson.bookedDates.some((d) => d.date === targetDate));

  // 2. Customer reviews & moderation
  const revPost = await fetch(`${base}/api/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ rating: 5, partyType: 'خطوبة', comment: 'تنظيم ممتاز جداً وخدمة راقية' })
  });
  assert.equal(revPost.status, 201);
  const createdRev = (await revPost.json()).review;

  const publicBefore = await (await fetch(`${base}/api/reviews`)).json();
  assert.equal(publicBefore.reviews.some((r) => r.id === createdRev.id), false);

  const approveRev = await fetch(`${base}/api/manager/reviews/${createdRev.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ isApproved: true })
  });
  assert.equal(approveRev.status, 200);

  const publicAfter = await (await fetch(`${base}/api/reviews`)).json();
  assert.equal(publicAfter.reviews.some((r) => r.id === createdRev.id), true);

  // 3. Ticket booking with promo code discount
  const eventsRes = await fetch(`${base}/api/tickets/upcoming`);
  assert.equal(eventsRes.status, 200);
  const eventsData = await eventsRes.json();
  const ticketEvent = (eventsData.events || []).find(
    (e) => Number(e.ticketPrice) > 0 && (e.remaining === null || e.remaining === undefined || Number(e.remaining) >= 2)
  );
  if (ticketEvent) {
    const tktRes = await fetch(`${base}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: custCookie },
      body: JSON.stringify({
        eventId: ticketEvent.id || undefined,
        offerId: ticketEvent.offerId || undefined,
        tickets: 2,
        method: 'instapay',
        transferImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        promoCode
      })
    });
    assert.equal(tktRes.status, 201);
    const tktBooking = (await tktRes.json()).booking;
    assert.equal(tktBooking.promo_code, promoCode);
    assert.equal(tktBooking.total_price, Math.round(Number(ticketEvent.ticketPrice) * 2 * 0.8 * 100) / 100);
  }
});
