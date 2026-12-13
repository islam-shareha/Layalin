'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

/**
 * The LAYALIN mark in the generated PDFs.
 *
 * Every PDF draws public/images/layalin-logo.jpg in its header when that file
 * is on disk, so the file has to ship with the project and the image has to end
 * up inside the document. A JPEG logo shows up in the PDF as a DCTDecode image.
 */

const LOGO_PATH = path.join(__dirname, '..', 'public', 'images', 'layalin-logo.jpg');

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

  t.after(async () => {
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  return { pool, base: `http://127.0.0.1:${server.address().port}` };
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

function assertLogoEmbedded(buffer, label) {
  const raw = buffer.toString('latin1');
  assert.ok(raw.startsWith('%PDF'), `${label}: the response is not a PDF`);
  assert.ok(raw.includes('/Subtype /Image'), `${label}: no image object in the PDF`);
  assert.ok(raw.includes('/DCTDecode'), `${label}: the logo JPEG is not embedded in the PDF`);
}

test('the LAYALIN logo ships with the project and lands in every generated PDF', async (t) => {
  assert.ok(fs.existsSync(LOGO_PATH), 'public/images/layalin-logo.jpg is missing from the project');
  const logo = fs.readFileSync(LOGO_PATH);
  assert.equal(logo[0], 0xff, 'the logo is not a JPEG');
  assert.equal(logo[1], 0xd8, 'the logo is not a JPEG');

  const { base, pool } = await startServer(t);
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');
  const jsonHeaders = { 'Content-Type': 'application/json', cookie: mgr };

  // The draft preview the customer prints before saving.
  const draft = await fetch(`${base}/api/pdf/booking-draft`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      bookingType: 'package',
      partyTitle: 'حفلة اختبار الشعار',
      customerName: 'عميل اختبار',
      customerPhone: '01000000000',
      requestedDate: '2027-05-20',
      timeSlot: 'ليلية',
      guestCount: 50,
      depositAmount: 1000,
      depositMethod: 'cash'
    })
  });
  assert.equal(draft.status, 200);
  assertLogoEmbedded(Buffer.from(await draft.arrayBuffer()), 'booking draft');

  // The offer (package) sheet.
  const offer = await fetch(`${base}/api/pdf/offer-draft`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ partyTitle: 'عرض اختبار', venueName: 'قاعة اختبار', price: 5000 })
  });
  assert.equal(offer.status, 200);
  assertLogoEmbedded(Buffer.from(await offer.arrayBuffer()), 'offer draft');

  // The Royal Gate quote.
  const quote = await fetch(`${base}/api/rg/quote/pdf`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ venueId: 1, dayType: 'full', pax: 20, tier: 'pkg450', items: [] })
  });
  if (quote.status === 200) {
    const quoteBuffer = Buffer.from(await quote.arrayBuffer());
    assertLogoEmbedded(quoteBuffer, 'royal gate quote');
    // The manager's full name is Arabic. It has to be drawn with the embedded
    // Arabic font; Helvetica would print it as garbage.
    assert.ok(quoteBuffer.toString('latin1').includes('/FontFile2'),
      'royal gate quote: the Arabic "Prepared by" name is not drawn with an embedded font');
  }

  // A guest QR pass on a saved booking.
  const userRes = await pool.query(
    `INSERT INTO users (username, email, password_hash, full_name, phone, role, is_active)
     VALUES ($1, $1, 'x', 'عميل تذكرة', '01000000001', 'customer', true) RETURNING id`,
    [`pdfpass${Date.now()}@example.com`]
  );
  const userId = userRes.rows[0].id;
  const bookingRes = await pool.query(
    `INSERT INTO bookings (booking_code, user_id, party_title, requested_date, guest_count, client_name, total_price, status)
     VALUES ($1, $2, 'حفلة تذكرة', '2027-06-01', 10, 'عميل تذكرة', 1000, 'approved') RETURNING id`,
    [`PDFP${Date.now()}`.slice(0, 20), userId]
  );
  const bookingId = bookingRes.rows[0].id;
  const passRes = await pool.query(
    `INSERT INTO guest_passes (booking_id, guest_name, qr_token) VALUES ($1, 'ضيف اختبار', $2) RETURNING id`,
    [bookingId, `TOKEN${Date.now()}`]
  );

  const pass = await fetch(`${base}/api/passes/${passRes.rows[0].id}/pdf`, { headers: { cookie: mgr } });
  assert.equal(pass.status, 200);
  assertLogoEmbedded(Buffer.from(await pass.arrayBuffer()), 'guest pass');

  await pool.query('DELETE FROM guest_passes WHERE booking_id = $1', [bookingId]);
  await pool.query('DELETE FROM bookings WHERE id = $1', [bookingId]);
  await pool.query('DELETE FROM users WHERE id = $1', [userId]);
});
