'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { getPgConfig, getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { hashPassword, verifyPassword } = require('../services/auth');
const {
  buildGuestPassPdf,
  buildBookingSummaryPdf,
  buildCrmTaskSummaryPdf,
  formatBookingSummaryEnglishData,
  formatCrmTaskEnglishData,
  shapeArabicForPdf
} = require('../services/pdf');
const { signCloudinaryParams } = require('../services/cloudinary');
const { createApp } = require('../server');
const { encodeCursor, decodeCursor } = require('../services/pagination');

test('hashPassword and verifyPassword validate matching and reject wrong passwords', () => {
  const hash = hashPassword('Layali@Secret123');
  assert.match(hash, /^\$2[aby]\$/);
  assert.equal(verifyPassword('Layali@Secret123', hash), true);
  assert.equal(verifyPassword('wrong-pass', hash), false);
  assert.equal(verifyPassword('anything', 'malformed'), false);
});

test('signCloudinaryParams generates expected SHA-1 signature', () => {
  const sig = signCloudinaryParams({ timestamp: 1700000000, folder: 'layali/venues' }, 'my_secret');
  assert.equal(sig.length, 40);
  assert.match(sig, /^[a-f0-9]{40}$/);
});

test('buildGuestPassPdf generates valid PDF buffer with Arabic shaping', async () => {
  const shaped = shapeArabicForPdf('أحمد محمود');
  assert.ok(shaped.length > 0);

  const pdfBuffer = await buildGuestPassPdf({
    guestName: 'أحمد محمود',
    qrToken: 'LAYALI-101-AABBCCDD',
    bookingCode: 'REQ-A1B2C3',
    partyTitle: 'حفل زفاف ليالي',
    requestedDate: '2026-12-20',
    customerName: 'سلمى محمد',
    venueName: 'قاعة اللؤلؤ الكبرى',
    timeSlot: 'ليلية (8:00 م - 1:00 ص)'
  });

  assert.ok(Buffer.isBuffer(pdfBuffer));
  assert.ok(pdfBuffer.length > 2000);
  assert.equal(pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');
});

test('buildBookingSummaryPdf generates English PDF with all selected package and custom items', async () => {
  const pkgSummary = formatBookingSummaryEnglishData({
    booking_code: 'REQ-PKG101',
    booking_type: 'package',
    party_title: 'Annual Tech Summit',
    customer_name: 'Omar Ali',
    customer_phone: '01012345678',
    venue_name: 'Royal Gate Conference Hall',
    requested_date: '2026-12-25',
    time_slot: 'Evening (5:00 PM - 10:00 PM)',
    guest_count: 150,
    total_price: 22000,
    status: 'approved',
    event_title: 'Royal Wedding Package',
    event_category: 'Conference',
    event_chairs_count: 150,
    wants_photography: true,
    photography_price: 2000,
    customer_notes: 'VIP front row seating'
  });

  assert.equal(pkgSummary.title, 'Layalin — Booking Summary');
  assert.ok(pkgSummary.rows.some(([k, v]) => k === 'Booking Type' && v.includes('Package Booking')));
  assert.ok(pkgSummary.selectedItems.some((line) => line.includes('Photography: Included (+2,000 EGP)')));
  assert.ok(pkgSummary.selectedItems.some((line) => line.includes('Included Chairs: 150 Chairs')));

  const pkgPdf = await buildBookingSummaryPdf({
    booking_code: 'REQ-PKG101',
    booking_type: 'package',
    party_title: 'Annual Tech Summit',
    customer_name: 'Omar Ali',
    venue_name: 'Royal Gate Conference Hall',
    requested_date: '2026-12-25',
    guest_count: 150,
    total_price: 22000,
    status: 'approved',
    event_title: 'Royal Wedding Package',
    wants_photography: true,
    photography_price: 2000
  });
  assert.ok(Buffer.isBuffer(pkgPdf));
  assert.equal(pkgPdf.subarray(0, 5).toString('ascii'), '%PDF-');

  const customSummary = formatBookingSummaryEnglishData({
    booking_code: 'REQ-CUS202',
    booking_type: 'custom',
    party_title: 'Nile Gala Night',
    customer_name: 'Sara Hassan',
    venue_name: 'Alegria',
    requested_date: '2026-12-30',
    guest_count: 80,
    total_price: 16500,
    status: 'pending_manager',
    wants_chairs: true,
    chair_style: 'كراسي شيفاري ذهبي',
    chairs_count: 80,
    wants_sound_system: true,
    sound_system_count: 2,
    wants_photography: true,
    photography_price: 2000,
    customer_notes: 'حجز خاص | المكان: Alegria (نصف يوم) | الضيافة: Coffee Break 1\nملاحظات العميل: Stage lighting warm'
  });
  assert.ok(customSummary.selectedItems.some((line) => line.includes('Gold Chiavari Chairs') && line.includes('80')));
  assert.ok(customSummary.selectedItems.some((line) => line.includes('Sound System: Yes (2 units)')));
  assert.ok(customSummary.selectedItems.some((line) => line.includes('Photography: Yes (+2,000 EGP)')));

  const customPdf = await buildBookingSummaryPdf({
    booking_code: 'REQ-CUS202',
    booking_type: 'custom',
    party_title: 'Nile Gala Night',
    customer_name: 'Sara Hassan',
    venue_name: 'Alegria',
    requested_date: '2026-12-30',
    guest_count: 80,
    total_price: 16500,
    status: 'pending_manager',
    wants_chairs: true,
    chair_style: 'كراسي شيفاري ذهبي',
    chairs_count: 80,
    wants_sound_system: true,
    sound_system_count: 2,
    wants_photography: true,
    photography_price: 2000
  });
  assert.ok(Buffer.isBuffer(customPdf));
  assert.equal(customPdf.subarray(0, 5).toString('ascii'), '%PDF-');
});

test('buildCrmTaskSummaryPdf generates English CRM PDF with task details and week schedule', async () => {
  const crmSummary = formatCrmTaskEnglishData({
    id: 42,
    customer_code: 'CRM-7788AA',
    customer_name: 'E& Egypt',
    contact_number: '01099887766',
    area: 'Asyut',
    workplace: 'Royal Gate Conference Hall',
    category: 'Conferences',
    assigned_staff_name: 'Karim Sales',
    manager_name: 'Islam Manager',
    scheduled_date: '2026-12-28',
    scheduled_time: 'نصف يوم صباحاً (9:00 ص - 2:00 م)',
    status: 'in_progress',
    priority: 'high',
    approved_by_management: true,
    meetings_count: 2,
    next_move: 'Send final conference proposal',
    last_comment: 'Client requested 2 microphones',
    partner_1: 'Sound System 2',
    partner_2: 'Coffee Break 1',
    week_schedule: { w1_S1: { time: '11:00 - 13:00', color: 'navy' } }
  });

  assert.equal(crmSummary.title, 'Layalin — CRM Task Report');
  assert.equal(crmSummary.subtitle, 'CRM Code: CRM-7788AA');
  assert.ok(crmSummary.rows.some(([k, v]) => k === 'Status & Priority' && v === 'In Progress (High)'));
  assert.ok(crmSummary.rows.some(([k, v]) => k === 'Management Approval' && v === 'Approved | Meetings: 2'));
  assert.ok(crmSummary.rows.some(([k, v]) => k === 'Scheduled Date & Time' && v.includes('Half Day Morning')));
  assert.ok(crmSummary.details.some((line) => line.includes('Week 1 (Sat): 11:00 - 13:00')));

  const crmPdf = await buildCrmTaskSummaryPdf({
    id: 42,
    customer_code: 'CRM-7788AA',
    customer_name: 'E& Egypt',
    area: 'Asyut',
    workplace: 'Royal Gate Conference Hall',
    category: 'Conferences',
    status: 'in_progress',
    priority: 'high',
    approved_by_management: true,
    next_move: 'Send final conference proposal'
  });
  assert.ok(Buffer.isBuffer(crmPdf));
  assert.equal(crmPdf.subarray(0, 5).toString('ascii'), '%PDF-');
});

test('Express app serves /, /staff, /manager, /vendor/jsQR.js and protects API routes', async (t) => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());

  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  const homeRes = await fetch(`${base}/`);
  assert.equal(homeRes.status, 200);
  const homeHtml = await homeRes.text();
  assert.ok(homeHtml.includes('Layalin'));
  assert.equal(homeHtml.includes('id="booking-event"'), false);
  assert.ok(homeHtml.includes('id="selected-event-box"'));
  assert.ok(homeHtml.includes('id="open-custom-booking-btn"'));
  assert.ok(homeHtml.includes('id="custom-venue"'));
  assert.ok(homeHtml.includes('Alegria'));
  assert.ok(homeHtml.includes('RoyalGate'));
  assert.ok(homeHtml.includes('Happy Dolphin'));
  assert.ok(homeHtml.includes('id="photos-gallery-grid"'));
  assert.ok(homeHtml.includes('id="custom-venue-name-overlay"'));
  assert.ok(homeHtml.includes('id="chair-style-img"'));
  assert.ok(homeHtml.includes('id="theme-toggle-btn"'));
  assert.ok(homeHtml.includes('id="lang-toggle-btn"'));
  assert.ok(homeHtml.includes('id="cust-custom-pdf-extras"'));
  assert.ok(homeHtml.includes('id="reg-email"'));
  assert.ok(homeHtml.includes('id="login-email"'));
  assert.equal(homeHtml.includes('id="reg-username"'), false);
  assert.equal(homeHtml.includes('id="login-username"'), false);
  assert.ok(homeHtml.includes('data-password-reset-open="client"'));
  assert.ok(homeHtml.includes('نسيت كلمة السر؟'));
  assert.ok(homeHtml.includes('كراسي حرف L'));
  assert.ok(homeHtml.includes('كراسي حرف V'));
  assert.ok(homeHtml.includes('كراسي حرف W'));
  assert.ok(homeHtml.includes('name="wantsPhotography"'));
  assert.ok(homeHtml.includes('id="events-pagination"'));
  assert.ok(homeHtml.includes('id="my-bookings-pagination"'));
  assert.ok(homeHtml.includes('id="notifications-pagination"'));
  assert.ok(homeHtml.includes('All rights reserved by ASCS Company'));
  // Ensure customer homepage does NOT expose QR camera scanner
  assert.equal(homeHtml.includes('id="camera-view"'), false);
  assert.equal(homeHtml.includes('id="nav-camera-btn"'), false);
  // Ensure homepage does NOT expose hidden staff/manager routes or credentials
  assert.equal(homeHtml.includes('/manager'), false);
  assert.equal(homeHtml.includes('/staff'), false);
  assert.equal(homeHtml.includes('Layali@Mgr2026'), false);
  assert.equal(homeHtml.includes('Layali@Stf2026'), false);

  const staffRes = await fetch(`${base}/staff`);
  assert.equal(staffRes.status, 200);
  const staffHtml = await staffRes.text();
  assert.ok(staffHtml.includes('تسجيل دخول الموظف'));
  assert.ok(staffHtml.includes('id="camera-view"'));
  assert.ok(staffHtml.includes('id="start-cam-btn"'));
  assert.ok(staffHtml.includes('id="staff-create-booking-form"'));
  assert.ok(staffHtml.includes('id="staff-mode-offer-btn"'));
  assert.ok(staffHtml.includes('id="staff-offer-form"'));
  assert.ok(staffHtml.includes('id="staff-offer-chairs"'));
  assert.ok(staffHtml.includes('id="staff-offer-image-file"'));
  assert.ok(staffHtml.includes('id="staff-edit-pkg-btn"'));
  assert.ok(staffHtml.includes('id="staff-offer-photo-price"'));
  assert.ok(staffHtml.includes('id="staff-chair-style-img"'));
  assert.ok(staffHtml.includes('id="staff-add-category-btn"'));
  assert.ok(staffHtml.includes('id="staff-edit-category-btn"'));
  assert.ok(staffHtml.includes('name="staffWantsPhotography"'));
  assert.ok(staffHtml.includes('id="staff-pdf-preset-builder"'));
  assert.ok(staffHtml.includes('id="staff-crm-section"'));
  assert.ok(staffHtml.includes('id="staff-operations-calendar"'));
  assert.ok(staffHtml.includes('id="staff-crm-table-wrap"'));
  assert.ok(staffHtml.includes('id="staff-custom-pdf-extras"'));
  assert.ok(staffHtml.includes('id="staff-email-section"'));
  assert.ok(staffHtml.includes('id="staff-bookings-pagination"'));
  assert.ok(staffHtml.includes('id="staff-crm-pagination"'));
  assert.ok(staffHtml.includes('id="theme-toggle-btn"'));
  assert.ok(staffHtml.includes('id="lang-toggle-btn"'));
  assert.ok(staffHtml.includes('All rights reserved by ASCS Company'));
  assert.equal(staffHtml.includes('Layali@Stf2026'), false);

  const managerRes = await fetch(`${base}/manager`);
  assert.equal(managerRes.status, 200);
  const managerHtml = await managerRes.text();
  assert.ok(managerHtml.includes('تسجيل دخول المدير'));
  assert.ok(managerHtml.includes('id="camera-view"'));
  assert.ok(managerHtml.includes('id="start-cam-btn"'));
  assert.ok(managerHtml.includes('id="mgr-create-booking-form"'));
  assert.ok(managerHtml.includes('id="mgr-mode-offer-btn"'));
  assert.ok(managerHtml.includes('id="mgr-offer-form"'));
  assert.ok(managerHtml.includes('id="mgr-offer-chairs"'));
  assert.ok(managerHtml.includes('id="mgr-offer-image-file"'));
  assert.ok(managerHtml.includes('id="mgr-edit-pkg-btn"'));
  assert.ok(managerHtml.includes('id="mgr-offer-photo-price"'));
  assert.ok(managerHtml.includes('id="mgr-chair-style-img"'));
  assert.ok(managerHtml.includes('id="mgr-add-category-btn"'));
  assert.ok(managerHtml.includes('id="mgr-edit-category-btn"'));
  assert.ok(managerHtml.includes('name="mgrWantsPhotography"'));
  assert.ok(managerHtml.includes('id="mgr-add-staff-form"'));
  assert.ok(managerHtml.includes('id="mgr-pdf-preset-builder"'));
  assert.ok(managerHtml.includes('id="mgr-crm-section"'));
  assert.ok(managerHtml.includes('id="mgr-crm-form"'));
  assert.ok(managerHtml.includes('id="mgr-crm-table-wrap"'));
  assert.ok(managerHtml.includes('id="mgr-crm-calendar"'));
  assert.ok(managerHtml.includes('id="mgr-custom-pdf-extras"'));
  assert.ok(managerHtml.includes('id="mgr-email-section"'));
  assert.ok(managerHtml.includes('id="mgr-bookings-pagination"'));
  assert.ok(managerHtml.includes('id="mgr-crm-pagination"'));
  assert.ok(managerHtml.includes('id="theme-toggle-btn"'));
  assert.ok(managerHtml.includes('id="lang-toggle-btn"'));
  assert.ok(managerHtml.includes('All rights reserved by ASCS Company'));
  assert.equal(managerHtml.includes('Layali@Mgr2026'), false);

  const jsqrRes = await fetch(`${base}/vendor/jsQR.js`);
  assert.equal(jsqrRes.status, 200);

  for (const imgName of [
    'pkg-royal-wedding.jpg',
    'pkg-garden-engagement.jpg',
    'pkg-graduation-stage.jpg',
    'pkg-nile-terrace.jpg'
  ]) {
    const imgRes = await fetch(`${base}/images/${imgName}`);
    assert.equal(imgRes.status, 200);
    assert.ok((imgRes.headers.get('content-type') || '').includes('image/jpeg'));
  }

  const photoRes = await fetch(`${base}/photos/HappyDolphen1.jpg`);
  assert.equal(photoRes.status, 200);
  assert.ok((photoRes.headers.get('content-type') || '').includes('image/jpeg'));

  const logoRes = await fetch(`${base}/images/ascs-logo.jpg`);
  assert.equal(logoRes.status, 200);
  assert.ok((logoRes.headers.get('content-type') || '').includes('image/jpeg'));

  // Unauthenticated protected endpoints must return 401
  const mgrApi = await fetch(`${base}/api/manager/bookings`);
  assert.equal(mgrApi.status, 401);

  const mgrStaffApi = await fetch(`${base}/api/manager/staff`);
  assert.equal(mgrStaffApi.status, 401);

  const staffApi = await fetch(`${base}/api/staff/bookings`);
  assert.equal(staffApi.status, 401);

  const verifyApi = await fetch(`${base}/api/passes/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qrToken: 'ANY' })
  });
  assert.equal(verifyApi.status, 401);

  const createOfferApi = await fetch(`${base}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Test Offer' })
  });
  assert.equal(createOfferApi.status, 401);

  const deleteOfferApi = await fetch(`${base}/api/events/1`, {
    method: 'DELETE'
  });
  assert.equal(deleteOfferApi.status, 401);

  const editOfferApi = await fetch(`${base}/api/events/1`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Updated Offer' })
  });
  assert.equal(editOfferApi.status, 401);

  const catalogRes = await fetch(`${base}/js/crm-catalog.js`);
  assert.equal(catalogRes.status, 200);
  const catalogJs = await catalogRes.text();
  assert.ok(catalogJs.includes('Royal Gate Conference Hall'));
  assert.ok(catalogJs.includes('Alegria Cafe'));
  assert.equal(catalogJs.includes('Hotel Rates Per Night'), false);

  const crmGetApi = await fetch(`${base}/api/crm/tasks`);
  assert.equal(crmGetApi.status, 401);

  const crmPostApi = await fetch(`${base}/api/crm/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customerName: 'Test' })
  });
  assert.equal(crmPostApi.status, 401);

  const i18nRes = await fetch(`${base}/js/i18n.js`);
  assert.equal(i18nRes.status, 200);

  const emailRecipApi = await fetch(`${base}/api/emails/recipients`);
  assert.equal(emailRecipApi.status, 401);

  const emailSendApi = await fetch(`${base}/api/emails/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipientEmail: 'a@b.com', subject: 'x', message: 'y' })
  });
  assert.equal(emailSendApi.status, 401);

  const bookingPdfApi = await fetch(`${base}/api/bookings/1/summary-pdf`);
  assert.equal(bookingPdfApi.status, 401);

  const offerPdfApi = await fetch(`${base}/api/events/1/summary-pdf`);
  assert.equal(offerPdfApi.status, 401);
});

test('getPgConfig sets statement_timeout and query_timeout; schema.sql defines cursor indexes', () => {
  const cfg = getPgConfig();
  assert.equal(cfg.statement_timeout, 15000);
  assert.equal(cfg.query_timeout, 15000);
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  for (const idx of [
    'events_active_id_idx',
    'bookings_user_cursor_idx',
    'bookings_status_created_idx',
    'bookings_decided_cursor_idx',
    'guest_passes_booking_id_desc_idx',
    'notifications_user_cursor_idx',
    'crm_tasks_cursor_idx',
    'sessions_expires_at_idx'
  ]) {
    assert.ok(schema.includes(idx), `Missing index ${idx}`);
  }
});

test('pagination helpers encode/decode cursors, validate limits, and slice keyset pages', () => {
  const { encodeCursor, decodeCursor, parseLimit, sliceCursorPage } = require('../services/pagination');

  assert.equal(decodeCursor(undefined, ['id']), null);
  assert.equal(decodeCursor('', ['id']), null);

  const token = encodeCursor({ id: 42, createdAt: '2026-12-09T00:00:00.000Z' });
  const decoded = decodeCursor(token, ['id', 'createdAt']);
  assert.deepEqual(decoded, { id: 42, createdAt: '2026-12-09T00:00:00.000Z' });

  assert.throws(() => decodeCursor('not-valid-cursor!!!', ['id']), (err) => err.status === 400);
  assert.throws(() => decodeCursor(encodeCursor({ onlyOne: 1 }), ['id']), (err) => err.status === 400);

  assert.equal(parseLimit(undefined, 12, 50), 12);
  assert.equal(parseLimit('100', 12, 50), 50);
  assert.equal(parseLimit('5', 12, 50), 5);
  assert.throws(() => parseLimit('0', 12, 50), (err) => err.status === 400);
  assert.throws(() => parseLimit('abc', 12, 50), (err) => err.status === 400);

  const pageWithMore = sliceCursorPage([{ id: 1 }, { id: 2 }, { id: 3 }], 2, (r) => ({ id: r.id }));
  assert.equal(pageWithMore.items.length, 2);
  assert.equal(pageWithMore.pagination.hasMore, true);
  assert.deepEqual(decodeCursor(pageWithMore.pagination.nextCursor, ['id']), { id: 2 });

  const lastPage = sliceCursorPage([{ id: 3 }], 2, (r) => ({ id: r.id }));
  assert.equal(lastPage.items.length, 1);
  assert.equal(lastPage.pagination.hasMore, false);
  assert.equal(lastPage.pagination.nextCursor, null);
});

test('API cursor pagination, filtering, summary KPIs, and malformed cursor handling on layali_test', async (t) => {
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

  const base = `http://127.0.0.1:${server.address().port}`;

  // 1. Events cursor pagination + server filtering + malformed cursor -> 400
  const evPage1Res = await fetch(`${base}/api/events?limit=2`);
  assert.equal(evPage1Res.status, 200);
  const evPage1 = await evPage1Res.json();
  assert.equal(evPage1.events.length, 2);
  assert.ok(evPage1.pagination);
  assert.equal(evPage1.pagination.limit, 2);
  assert.equal(evPage1.pagination.hasMore, true);
  assert.ok(evPage1.pagination.nextCursor);

  const recentPage1Res = await fetch(`${base}/api/events?limit=2&sort=recent`);
  assert.equal(recentPage1Res.status, 200);
  const recentPage1 = await recentPage1Res.json();
  assert.equal(recentPage1.events.length, 2);
  assert.ok(recentPage1.pagination.hasMore);
  const recentCursor = decodeCursor(recentPage1.pagination.nextCursor, ['id']);
  assert.equal(Number(recentCursor.id), Number(recentPage1.events[1].id));
  assert.ok(Number(recentPage1.events[0].id) > Number(recentPage1.events[1].id));
  const recentPage2Res = await fetch(`${base}/api/events?limit=2&sort=recent&cursor=${encodeURIComponent(recentPage1.pagination.nextCursor)}`);
  assert.equal(recentPage2Res.status, 200);
  const recentPage2 = await recentPage2Res.json();
  assert.ok(recentPage2.events.every((event) => Number(event.id) < Number(recentPage1.events[1].id)));

  const evPage2Res = await fetch(`${base}/api/events?limit=2&cursor=${encodeURIComponent(evPage1.pagination.nextCursor)}`);
  assert.equal(evPage2Res.status, 200);
  const evPage2 = await evPage2Res.json();
  assert.ok(evPage2.events.length >= 2);
  const page1Ids = new Set(evPage1.events.map((e) => e.id));
  for (const ev of evPage2.events) {
    assert.equal(page1Ids.has(ev.id), false, 'Duplicate event across cursor pages');
  }

  const badCursorRes = await fetch(`${base}/api/events?cursor=invalid_cursor_token`);
  assert.equal(badCursorRes.status, 400);

  for (const badPayload of [{ id: true }, { id: [1] }, { id: 1e20 }, { id: -5 }]) {
    const res = await fetch(`${base}/api/events?cursor=${encodeURIComponent(encodeCursor(badPayload))}`);
    assert.equal(res.status, 400, `Expected 400 on /api/events for ${JSON.stringify(badPayload)}`);
  }

  const filteredEvRes = await fetch(`${base}/api/events?category=${encodeURIComponent('زفاف')}`);
  assert.equal(filteredEvRes.status, 200);
  const filteredEv = await filteredEvRes.json();
  assert.ok(filteredEv.events.length >= 1);
  assert.ok(filteredEv.events.some((e) => `${e.title} ${e.category}`.includes('زفاف')));

  // 2. Register customer, create 2 bookings, verify /bookings/mine & /notifications cursor pagination
  const uniqueSuffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const regRes = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'اختبار عميل تجريبي كامل',
      phone: '01099988877',
      email: `cursor_${uniqueSuffix}@example.com`,
      password: 'Password123!'
    })
  });
  assert.equal(regRes.status, 201);
  const custCookie = regRes.headers.get('set-cookie').split(';')[0];

  for (let i = 1; i <= 2; i += 1) {
    const bkRes = await fetch(`${base}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: custCookie },
      body: JSON.stringify({
        bookingType: 'package',
        eventId: evPage1.events[0].id,
        partyTitle: `حفل اختبار ${i} ${uniqueSuffix}`,
        requestedDate: '2026-12-29',
        guestCount: 50
      })
    });
    assert.equal(bkRes.status, 201);
  }

  const mine1Res = await fetch(`${base}/api/bookings/mine?limit=1`, { headers: { Cookie: custCookie } });
  assert.equal(mine1Res.status, 200);
  const mine1 = await mine1Res.json();
  assert.equal(mine1.bookings.length, 1);
  assert.equal(mine1.pagination.hasMore, true);
  const mine2Res = await fetch(
    `${base}/api/bookings/mine?limit=1&cursor=${encodeURIComponent(mine1.pagination.nextCursor)}`,
    { headers: { Cookie: custCookie } }
  );
  const mine2 = await mine2Res.json();
  assert.equal(mine2.bookings.length, 1);
  assert.notEqual(mine2.bookings[0].id, mine1.bookings[0].id);

  const notifRes = await fetch(`${base}/api/notifications?limit=1`, { headers: { Cookie: custCookie } });
  assert.equal(notifRes.status, 200);
  const notifData = await notifRes.json();
  assert.ok(notifData.pagination);

  for (const badPayload of [
    { createdAt: 12345, id: 1 },
    { createdAt: '1', id: 1 },
    { createdAt: '2026-02-31T00:00:00Z', id: 1 },
    { createdAt: '2026-12-09T00:00:00Z', id: true }
  ]) {
    const rMine = await fetch(`${base}/api/bookings/mine?cursor=${encodeURIComponent(encodeCursor(badPayload))}`, {
      headers: { Cookie: custCookie }
    });
    assert.equal(rMine.status, 400, `Expected 400 on /api/bookings/mine for ${JSON.stringify(badPayload)}`);
    const rNotif = await fetch(`${base}/api/notifications?cursor=${encodeURIComponent(encodeCursor(badPayload))}`, {
      headers: { Cookie: custCookie }
    });
    assert.equal(rNotif.status, 400, `Expected 400 on /api/notifications for ${JSON.stringify(badPayload)}`);
  }

  // 3. Manager login: check /api/manager/bookings summary + cursor + /api/crm/tasks summary + calendarEvents
  const mgrLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.MANAGER_USERNAME || 'Shady',
      password: process.env.MANAGER_PASSWORD || '12345678',
      expectedRole: 'manager'
    })
  });
  assert.equal(mgrLogin.status, 200);
  const mgrCookie = mgrLogin.headers.get('set-cookie').split(';')[0];

  const mgrB1Res = await fetch(`${base}/api/manager/bookings?limit=1`, { headers: { Cookie: mgrCookie } });
  assert.equal(mgrB1Res.status, 200);
  const mgrB1 = await mgrB1Res.json();
  assert.equal(mgrB1.bookings.length, 1);
  assert.ok(mgrB1.summary && typeof mgrB1.summary.total === 'number' && mgrB1.summary.total >= 2);
  assert.equal(mgrB1.pagination.hasMore, true);

  const mgrB2Res = await fetch(
    `${base}/api/manager/bookings?limit=1&cursor=${encodeURIComponent(mgrB1.pagination.nextCursor)}`,
    { headers: { Cookie: mgrCookie } }
  );
  const mgrB2 = await mgrB2Res.json();
  assert.equal(mgrB2.bookings.length, 1);
  assert.notEqual(mgrB2.bookings[0].id, mgrB1.bookings[0].id);

  const crm1Res = await fetch(`${base}/api/crm/tasks?limit=1`, { headers: { Cookie: mgrCookie } });
  assert.equal(crm1Res.status, 200);
  const crm1 = await crm1Res.json();
  assert.equal(crm1.tasks.length, 1);
  assert.ok(crm1.summary && crm1.summary.total >= 3);
  assert.ok(Array.isArray(crm1.calendarEvents) && crm1.calendarEvents.length >= 3);
  assert.equal(crm1.pagination.hasMore, true);

  const crm2Res = await fetch(
    `${base}/api/crm/tasks?limit=1&cursor=${encodeURIComponent(crm1.pagination.nextCursor)}`,
    { headers: { Cookie: mgrCookie } }
  );
  const crm2 = await crm2Res.json();
  assert.equal(crm2.tasks.length, 1);
  assert.notEqual(crm2.tasks[0].id, crm1.tasks[0].id);

  for (const badMgr of [
    { rank: false, createdAt: '2026-12-09T00:00:00Z', id: 1 },
    { rank: 0, createdAt: '2026-02-30T00:00:00Z', id: 1 }
  ]) {
    const r = await fetch(`${base}/api/manager/bookings?cursor=${encodeURIComponent(encodeCursor(badMgr))}`, {
      headers: { Cookie: mgrCookie }
    });
    assert.equal(r.status, 400, `Expected 400 on /api/manager/bookings for ${JSON.stringify(badMgr)}`);
  }

  for (const badCrm of [
    { sortDate: '2026-99-99', id: 1 },
    { sortDate: '2026-02-30', id: 1 },
    { sortDate: 20261209, id: 1 }
  ]) {
    const r = await fetch(`${base}/api/crm/tasks?cursor=${encodeURIComponent(encodeCursor(badCrm))}`, {
      headers: { Cookie: mgrCookie }
    });
    assert.equal(r.status, 400, `Expected 400 on /api/crm/tasks for ${JSON.stringify(badCrm)}`);
  }

  // 4. Staff login: check /api/staff/bookings cursor pagination
  const stfLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.STAFF_USERNAME || 'Alexander',
      password: process.env.STAFF_PASSWORD || '12345678',
      expectedRole: 'staff'
    })
  });
  assert.equal(stfLogin.status, 200);
  const stfCookie = stfLogin.headers.get('set-cookie').split(';')[0];

  const stfB1Res = await fetch(`${base}/api/staff/bookings?limit=1`, { headers: { Cookie: stfCookie } });
  assert.equal(stfB1Res.status, 200);
  const stfB1 = await stfB1Res.json();
  assert.equal(stfB1.bookings.length, 1);
  assert.equal(stfB1.pagination.hasMore, true);

  const badStfRes = await fetch(
    `${base}/api/staff/bookings?cursor=${encodeURIComponent(encodeCursor({ rank: true, sortTs: '2026-12-09T00:00:00Z', id: 1 }))}`,
    { headers: { Cookie: stfCookie } }
  );
  assert.equal(badStfRes.status, 400);

  // 5. Sending to a new email saves it for reuse in GET /api/emails/recipients
  const customEmail = `saved_contact_${uniqueSuffix}@example.com`;
  const sendEmailRes = await fetch(`${base}/api/emails/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({
      recipientEmail: customEmail,
      recipientName: 'عميل مراسلة محفوظ',
      subject: 'اختبار حفظ البريد',
      message: 'مرحباً، هذا اختبار لحفظ الإيميل.'
    })
  });
  assert.equal(sendEmailRes.status, 201);

  const recipRes = await fetch(`${base}/api/emails/recipients`, { headers: { Cookie: mgrCookie } });
  assert.equal(recipRes.status, 200);
  const recipData = await recipRes.json();
  const savedMatch = (recipData.recipients || []).find((r) => String(r.email).toLowerCase() === customEmail);
  assert.ok(savedMatch, 'Expected custom emailed address to be saved and returned in /api/emails/recipients');
  assert.equal(savedMatch.full_name, 'عميل مراسلة محفوظ');

  // 6. Manager package booking -> English booking summary PDF endpoint returns valid PDF
  const mgrPkgRes = await fetch(`${base}/api/manager/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({
      bookingType: 'package',
      eventId: evPage1.events[0].id,
      wantsPhotography: true,
      customerName: 'Walk-in VIP',
      customerPhone: '01055566677',
      partyTitle: `English Summary Test ${uniqueSuffix}`,
      requestedDate: '2026-12-30',
      guestCount: 60,
      customerNotes: 'Include stage microphones'
    })
  });
  assert.equal(mgrPkgRes.status, 201);
  const mgrPkgData = await mgrPkgRes.json();
  const pdfSummaryRes = await fetch(`${base}/api/bookings/${mgrPkgData.booking.id}/summary-pdf`, {
    headers: { Cookie: mgrCookie }
  });
  assert.equal(pdfSummaryRes.status, 200);
  assert.ok((pdfSummaryRes.headers.get('content-type') || '').includes('application/pdf'));
  const pdfBytes = Buffer.from(await pdfSummaryRes.arrayBuffer());
  assert.ok(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');

  // 7. Manager page has add/edit buttons for both CRM workplace and category, and CRM English PDF endpoint works
  const mgrPageRes = await fetch(`${base}/manager`);
  assert.equal(mgrPageRes.status, 200);
  const mgrHtml = await mgrPageRes.text();
  assert.ok(mgrHtml.includes('id="mgr-crm-add-venue-btn"'));
  assert.ok(mgrHtml.includes('id="mgr-crm-edit-venue-btn"'));
  assert.ok(mgrHtml.includes('id="mgr-crm-add-category-btn"'));
  assert.ok(mgrHtml.includes('id="mgr-crm-edit-category-btn"'));

  const crmListRes = await fetch(`${base}/api/crm/tasks`, { headers: { Cookie: mgrCookie } });
  assert.equal(crmListRes.status, 200);
  const crmListData = await crmListRes.json();
  if (Array.isArray(crmListData.tasks) && crmListData.tasks.length > 0) {
    const firstTaskId = crmListData.tasks[0].id;
    const crmPdfRes = await fetch(`${base}/api/crm/tasks/${firstTaskId}/summary-pdf`, {
      headers: { Cookie: mgrCookie }
    });
    assert.equal(crmPdfRes.status, 200);
    assert.ok((crmPdfRes.headers.get('content-type') || '').includes('application/pdf'));
    const crmPdfBytes = Buffer.from(await crmPdfRes.arrayBuffer());
    assert.equal(crmPdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');
  }
  assert.ok(pool);
});
