'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const QRCode = require('qrcode');
const { getPool } = require('../db/pool');
const { hashPassword, verifyPassword, generateToken } = require('../services/auth');
const {
  decodeCursor,
  parseLimit,
  sliceCursorPage,
  parseCursorPositiveBigint,
  parseCursorRank,
  parseCursorDate,
  parseCursorIsoTimestamp
} = require('../services/pagination');
const { buildGuestPassPdf, buildBookingSummaryPdf, buildOfferSummaryPdf } = require('../services/pdf');
const { sendEmail, getSmtpConfig } = require('../services/mailer');
const { getCloudinaryConfig, uploadImageToCloudinary } = require('../services/cloudinary');
const { COOKIE_NAME, requireRole } = require('../middleware/auth');
const crm = require('../services/crm');

const router = express.Router();

const SESSION_DAYS = 7;
const SESSION_CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
let lastSessionCleanupAt = 0;

async function cleanupExpiredSessionsIfDue(pool) {
  const now = Date.now();
  if (now - lastSessionCleanupAt < SESSION_CLEANUP_INTERVAL_MS) return;
  lastSessionCleanupAt = now;
  try {
    await pool.query('DELETE FROM sessions WHERE expires_at <= now()');
  } catch (_err) {
    // Non-blocking cleanup
  }
}

function parsePositiveInt(val, errorMsg) {
  return parseCursorPositiveBigint(val, errorMsg);
}

function parseIsoTimestamp(val, errorMsg) {
  return parseCursorIsoTimestamp(val, errorMsg);
}

async function createSession(pool, res, userId) {
  await cleanupExpiredSessionsIfDue(pool);
  const token = generateToken(24);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400 * 1000);
  await pool.query(
    'INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
    [token, userId, expiresAt]
  );
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    expires: expiresAt
  });
}

router.get('/health', async (_req, res) => {
  try {
    const pool = getPool();
    await pool.query('SELECT 1');
    res.json({ ok: true, database: process.env.PGDATABASE || 'ليالي' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

const UPLOAD_DIR = path.join(__dirname, '..', 'photos', 'uploads');
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const ALLOWED_IMAGE_EXTS = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
};

async function saveUploadedVenueImage(imageData) {
  const raw = String(imageData || '').trim();
  const match = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    const err = new Error('صيغة الصورة غير صالحة. يرجى رفع صورة بصيغة JPG أو PNG أو WEBP.');
    err.status = 400;
    throw err;
  }

  const mime = match[1].toLowerCase();
  const ext = ALLOWED_IMAGE_EXTS[mime] || 'jpg';
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
    const err = new Error('حجم الصورة يجب أن لا يتجاوز 6 ميجابايت.');
    err.status = 400;
    throw err;
  }

  if (getCloudinaryConfig().enabled) {
    return uploadImageToCloudinary(raw);
  }

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const filename = `venue-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
  return `/photos/uploads/${filename}`;
}

function parseEventPayload(body, { requireImage = true } = {}) {
  const {
    title,
    category,
    venueName,
    price,
    capacity,
    chairsCount,
    photographyPrice,
    description,
    imageData,
    presetImageUrl,
    eventDate,
    timeSlot
  } = body || {};

  const cleanTitle = String(title || '').trim();
  const cleanCategory = String(category || 'عرض خاص').trim() || 'عرض خاص';
  const cleanVenue = String(venueName || '').trim();
  const cleanTimeSlot = String(timeSlot || 'حسب الاتفاق').trim() || 'حسب الاتفاق';
  const cleanDate = String(eventDate || new Date().toISOString().slice(0, 10)).trim();
  const numericPrice = Number(price);
  const numCapacity = Number(capacity);
  const numChairs = Number(chairsCount);
  const numPhotoPrice = photographyPrice === undefined || photographyPrice === '' ? 2000 : Number(photographyPrice);

  if (!cleanTitle) {
    const err = new Error('يرجى إدخال اسم الباقة / العرض.');
    err.status = 400;
    throw err;
  }
  if (!cleanVenue) {
    const err = new Error('يرجى إدخال اسم المكان أو القاعة.');
    err.status = 400;
    throw err;
  }
  if (!Number.isFinite(numericPrice) || numericPrice < 0) {
    const err = new Error('يرجى إدخال سعر صحيح للباقة.');
    err.status = 400;
    throw err;
  }
  if (!Number.isInteger(numCapacity) || numCapacity <= 0) {
    const err = new Error('يرجى إدخال عدد أفراد صحيح (أكبر من 0).');
    err.status = 400;
    throw err;
  }
  if (!Number.isInteger(numChairs) || numChairs < 0) {
    const err = new Error('يرجى إدخال عدد كراسي صحيح.');
    err.status = 400;
    throw err;
  }
  if (!Number.isFinite(numPhotoPrice) || numPhotoPrice < 0) {
    const err = new Error('يرجى إدخال سعر تصوير صحيح.');
    err.status = 400;
    throw err;
  }
  const cleanPresetImage = String(presetImageUrl || '').trim();
  const hasSafePresetImage = /^\/(photos|images)\/[a-zA-Z0-9._\-\s/]+$/.test(cleanPresetImage) && !cleanPresetImage.includes('..');

  if (requireImage && !imageData && !hasSafePresetImage) {
    const err = new Error('يرجى رفع صورة للمكان أو اختيار قاعة من القائمة.');
    err.status = 400;
    throw err;
  }

  const cleanDescription =
    String(description || '').trim() ||
    `تشمل ${numChairs} كرسي · تسع حتى ${numCapacity} فرد في ${cleanVenue}`;

  return {
    cleanTitle,
    cleanCategory,
    cleanVenue,
    cleanTimeSlot,
    cleanDate,
    numericPrice,
    numCapacity,
    numChairs,
    numPhotoPrice,
    cleanDescription,
    imageData,
    presetImageUrl: hasSafePresetImage ? cleanPresetImage : ''
  };
}

const EVENT_RETURNING_COLS = `id, title, category, venue_name, capacity, chairs_count,
  photography_price::float8 AS photography_price,
  to_char(event_date, 'YYYY-MM-DD') AS event_date,
  time_slot, price::float8 AS price, description, image_url`;

router.get('/events', async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit, 12, 50);
    const cursor = decodeCursor(req.query.cursor, ['id']);
    const cursorId = cursor ? parsePositiveInt(cursor.id, 'رمز الترقيم (cursor) غير صالح.') : null;
    const searchQ = String(req.query.q || '').trim();
    const category = String(req.query.category || 'all').trim();

    const params = [];
    const where = ['is_active = true'];

    if (searchQ) {
      params.push(`%${searchQ}%`);
      where.push(`(title ILIKE $${params.length} OR category ILIKE $${params.length} OR venue_name ILIKE $${params.length} OR description ILIKE $${params.length})`);
    }

    if (category && category !== 'all') {
      const catHay = `(title || ' ' || category || ' ' || venue_name || ' ' || description)`;
      if (category === 'مؤتمرات') {
        where.push(`${catHay} ~* '(مؤتمر|اجتماع|conference)'`);
      } else if (category === 'كافيه') {
        where.push(`${catHay} ~* '(كافيه|لاونج|aligria|alegria|dolphin|cafe)'`);
      } else if (category === 'زفاف') {
        where.push(`${catHay} ~* '(زفاف|خطوب)'`);
      } else if (category === 'تخرج') {
        where.push(`${catHay} ~* '(تخرج|حفل)'`);
      } else if (category === 'vip') {
        where.push(`${catHay} ~* '(vip|سهرة|عيد)'`);
      } else {
        params.push(`%${category}%`);
        where.push(`${catHay} ILIKE $${params.length}`);
      }
    }

    if (cursorId !== null) {
      params.push(cursorId);
      where.push(`id > $${params.length}`);
    }

    params.push(limit + 1);
    const pool = getPool();
    const result = await pool.query(
      `SELECT ${EVENT_RETURNING_COLS}
       FROM events
       WHERE ${where.join(' AND ')}
       ORDER BY id ASC
       LIMIT $${params.length}`,
      params
    );
    const page = sliceCursorPage(result.rows, limit, (row) => ({ id: Number(row.id) }));
    res.json({ events: page.items, pagination: page.pagination });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.post('/events', requireRole('manager', 'staff'), async (req, res, next) => {
  try {
    const parsed = parseEventPayload(req.body, { requireImage: true });
    const imageUrl = parsed.imageData
      ? await saveUploadedVenueImage(parsed.imageData)
      : parsed.presetImageUrl;

    const pool = getPool();
    const inserted = await pool.query(
      `INSERT INTO events (title, category, venue_name, capacity, chairs_count, photography_price, event_date, time_slot, price, description, image_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING ${EVENT_RETURNING_COLS}`,
      [
        parsed.cleanTitle,
        parsed.cleanCategory,
        parsed.cleanVenue,
        parsed.numCapacity,
        parsed.numChairs,
        parsed.numPhotoPrice,
        parsed.cleanDate,
        parsed.cleanTimeSlot,
        parsed.numericPrice,
        parsed.cleanDescription,
        imageUrl
      ]
    );

    return res.status(201).json({ event: inserted.rows[0] });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.put('/events/:id', requireRole('manager', 'staff'), async (req, res, next) => {
  try {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return res.status(400).json({ error: 'معرف الباقة غير صالح.' });
    }

    const pool = getPool();
    const existingRes = await pool.query(
      'SELECT id, image_url FROM events WHERE id = $1 AND is_active = true',
      [eventId]
    );
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: 'الباقة غير موجودة.' });
    }

    const parsed = parseEventPayload(req.body, { requireImage: false });
    const imageUrl = parsed.imageData
      ? await saveUploadedVenueImage(parsed.imageData)
      : (parsed.presetImageUrl || existingRes.rows[0].image_url);

    const updated = await pool.query(
      `UPDATE events
       SET title = $1, category = $2, venue_name = $3, capacity = $4, chairs_count = $5,
           photography_price = $6, event_date = $7, time_slot = $8, price = $9, description = $10, image_url = $11
       WHERE id = $12 AND is_active = true
       RETURNING ${EVENT_RETURNING_COLS}`,
      [
        parsed.cleanTitle,
        parsed.cleanCategory,
        parsed.cleanVenue,
        parsed.numCapacity,
        parsed.numChairs,
        parsed.numPhotoPrice,
        parsed.cleanDate,
        parsed.cleanTimeSlot,
        parsed.numericPrice,
        parsed.cleanDescription,
        imageUrl,
        eventId
      ]
    );

    return res.json({ event: updated.rows[0] });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.delete('/events/:id', requireRole('manager', 'staff'), async (req, res, next) => {
  try {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return res.status(400).json({ error: 'معرف الباقة غير صالح.' });
    }
    const pool = getPool();
    const updated = await pool.query(
      'UPDATE events SET is_active = false WHERE id = $1 AND is_active = true RETURNING id',
      [eventId]
    );
    if (updated.rowCount === 0) {
      return res.status(404).json({ error: 'الباقة غير موجودة.' });
    }
    return res.json({ ok: true, id: eventId });
  } catch (err) {
    return next(err);
  }
});

router.get('/auth/me', (req, res) => {
  res.json({ user: req.user || null });
});

router.post('/auth/register', async (req, res, next) => {
  try {
    const { username, email, password, fullName, phone } = req.body || {};
    const cleanEmail = String(email || (String(username || '').includes('@') ? username : '')).trim().toLowerCase();
    const cleanUser = cleanEmail || String(username || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    const cleanName = String(fullName || '').trim();
    const cleanPhone = String(phone || '').trim();

    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'يرجى إدخال الاسم الكامل.' });
    }
    if (!cleanPhone || cleanPhone.length < 6) {
      return res.status(400).json({ error: 'يرجى إدخال رقم الموبايل.' });
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صالح.' });
    }
    if (cleanPass.length < 4) {
      return res.status(400).json({ error: 'كلمة المرور يجب أن لا تقل عن 4 أحرف.' });
    }

    const pool = getPool();
    const existing = await pool.query(
      'SELECT id FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $2',
      [cleanEmail, cleanUser]
    );
    if (existing.rowCount > 0) {
      return res.status(409).json({ error: 'البريد الإلكتروني مسجل بالفعل. جرب تسجيل الدخول.' });
    }

    const inserted = await pool.query(
      `INSERT INTO users (username, email, password_hash, full_name, phone, role)
       VALUES ($1, $2, $3, $4, $5, 'customer')
       RETURNING id, username, email, full_name, phone, role`,
      [cleanUser, cleanEmail, hashPassword(cleanPass), cleanName, cleanPhone]
    );

    const user = inserted.rows[0];
    await createSession(pool, res, user.id);
    return res.status(201).json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/login', async (req, res, next) => {
  try {
    const { username, email, password, expectedRole } = req.body || {};
    const identifier = String(email || username || '').trim().toLowerCase();
    const cleanPass = String(password || '');

    if (!identifier || !cleanPass) {
      return res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني وكلمة المرور.' });
    }

    const pool = getPool();
    const result = await pool.query(
      `SELECT id, username, email, password_hash, full_name, phone, role, is_active
       FROM users
       WHERE LOWER(email) = $1 OR LOWER(username) = $1
       LIMIT 1`,
      [identifier]
    );

    if (result.rowCount === 0) {
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    }

    const row = result.rows[0];
    if (!verifyPassword(cleanPass, row.password_hash)) {
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    }

    if (row.is_active === false) {
      return res.status(403).json({ error: 'هذا الحساب موقوف من الإدارة. تواصل مع القاعة لإعادة تفعيله.' });
    }

    if (expectedRole && row.role !== expectedRole) {
      return res.status(403).json({ error: 'هذا الحساب غير مخصص لتسجيل الدخول من هذه البوابة.' });
    }

    await createSession(pool, res, row.id);
    const user = {
      id: row.id,
      username: row.username,
      email: row.email || '',
      full_name: row.full_name,
      phone: row.phone,
      role: row.role
    };
    return res.json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/logout', async (req, res, next) => {
  try {
    if (req.sessionToken) {
      const pool = getPool();
      await pool.query('DELETE FROM sessions WHERE token = $1', [req.sessionToken]);
    }
    res.clearCookie(COOKIE_NAME);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/bookings/mine', requireRole('customer'), async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit, 10, 50);
    const cursor = decodeCursor(req.query.cursor, ['createdAt', 'id']);
    const params = [req.user.id];
    const where = ['b.user_id = $1'];

    if (cursor) {
      const cTime = parseIsoTimestamp(cursor.createdAt, 'رمز الترقيم (cursor) غير صالح.');
      const cId = parsePositiveInt(cursor.id, 'رمز الترقيم (cursor) غير صالح.');
      params.push(cTime, cId);
      where.push(`(b.created_at, b.id) < ($${params.length - 1}::timestamptz, $${params.length}::bigint)`);
    }

    params.push(limit + 1);
    const pool = getPool();
    const bookingsRes = await pool.query(
      `SELECT b.id, b.booking_code, b.party_title,
              to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date,
              b.guest_count, b.customer_notes, b.total_price::float8 AS total_price,
              b.status, b.manager_note, b.created_at,
              to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS _cursor_ts,
              b.booking_type, b.custom_venue, b.wants_chairs, b.chair_style, b.chairs_count,
              b.wants_sound_system, b.sound_system_count,
              COALESCE(e.title, 'حجز خاص') AS event_title,
              COALESCE(NULLIF(b.custom_venue, ''), e.venue_name, 'غير محدد') AS venue_name,
              COALESCE(e.time_slot, 'حسب الاتفاق') AS time_slot
       FROM bookings b
       LEFT JOIN events e ON e.id = b.event_id
       WHERE ${where.join(' AND ')}
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT $${params.length}`,
      params
    );

    const page = sliceCursorPage(bookingsRes.rows, limit, (row) => ({
      createdAt: row._cursor_ts,
      id: Number(row.id)
    }));

    const bookingIds = page.items.map((b) => b.id);
    const passesByBooking = new Map();

    if (bookingIds.length > 0) {
      const passesRes = await pool.query(
        `SELECT id, booking_id, guest_name, qr_token, is_active, scan_count, first_scanned_at, created_at
         FROM guest_passes
         WHERE booking_id = ANY($1::bigint[])
         ORDER BY id ASC`,
        [bookingIds]
      );
      for (const p of passesRes.rows) {
        const list = passesByBooking.get(p.booking_id) || [];
        list.push({
          ...p,
          pdfUrl: `/api/passes/${p.id}/pdf`
        });
        passesByBooking.set(p.booking_id, list);
      }
    }

    const bookings = page.items.map(({ _cursor_ts, ...b }) => ({
      ...b,
      passes: passesByBooking.get(b.id) || []
    }));

    return res.json({ bookings, pagination: page.pagination });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

const CUSTOM_VENUE_PRICES = {
  Alegria: 8000,
  RoyalGate: 10000,
  'Happy Dolphin': 9000,
  'Royal Gate Conference Hall': { half_none: 6800, full_none: 10000, half_450: 3400, full_450: 5000, half_650: 0, full_650: 0 },
  'Royal Gate — Rooftop': { half_none: 3500, full_none: 6000, half_450: 0, full_450: 0, half_650: 0, full_650: 0 },
  'Royal Gate — Meeting Office': { half_none: 2800, full_none: 2800, half_450: 1700, full_450: 1700, half_650: 0, full_650: 0 },
  'Royal Gate — Main Garden': { half_none: 5000, full_none: 5600, half_450: 3000, full_450: 3000, half_650: 0, full_650: 0 },
  'Royal Gate — Upper Garden': { half_none: 3000, full_none: 3000, half_450: 0, full_450: 0, half_650: 0, full_650: 0 },
  'Royal Gate — Exterior Nile Area': { half_none: 6000, full_none: 6000, half_450: 3000, full_450: 3000, half_650: 0, full_650: 0 },
  'Royal Gate — Lounge': { half_none: 4000, full_none: 4000, half_450: 2800, full_450: 2800, half_650: 0, full_650: 0 },
  'Royal Gate — Small Meeting Roof': { half_none: 600, full_none: 600, half_450: 0, full_450: 0, half_650: 0, full_650: 0 },
  'Royal Gate — The Horizon': { half_none: 5000, full_none: 5000, half_450: 3000, full_450: 3000, half_650: 1000, full_650: 1000 },
  'Royal Gate — Indoor Hall': { half_none: 4000, full_none: 4000, half_450: 2500, full_450: 2500, half_650: 0, full_650: 0 },
  'Alegria Cafe — أسيوط': { half_none: 8000, full_none: 8000, half_450: 8000, full_450: 8000, half_650: 8000, full_650: 8000 },
  'Happy Dolphin — أسيوط': { half_none: 9000, full_none: 9000, half_450: 9000, full_450: 9000, half_650: 9000, full_650: 9000 }
};

const PDF_EQUIPMENT_PRICES = {
  sound1: { name: 'Sound System 1', price: 1950 },
  sound2: { name: 'Sound System 2', price: 2950 },
  datashow: { name: 'Data Show', price: 1250 },
  internet: { name: 'Direct Internet', price: 1500 },
  lcd: { name: 'LCD Screen 4K 50"', price: 1000 },
  led: { name: 'LED Screen IP 3.19/m', price: 500 },
  podium: { name: 'Podium 150cm', price: 1200 },
  flipstand: { name: 'Flip Chart Stand', price: 250 },
  flippaper: { name: 'Flip Chart Paper', price: 300 },
  walls: { name: 'Covering Walls', price: 500 },
  outdoor18: { name: 'Outdoor Screen 18m²', price: 6000 },
  parking: { name: 'Private Parking', price: 2750 },
  dispenser: { name: 'Water Dispenser', price: 700 }
};

const PDF_COFFEE_BREAK_PRICES = {
  none: { name: 'بدون Coffee Break', price: 0 },
  cb1: { name: 'Coffee Break 1', price: 155 },
  ongoing: { name: 'Ongoing Beverages', price: 180 },
  cb3: { name: 'Coffee Break 3', price: 185 },
  cb2: { name: 'Coffee Break 2', price: 280 },
  water: { name: 'Small Mineral Water 600ML', price: 12 }
};

const PDF_MEAL_PRICES = {
  none: { name: 'بدون وجبات', price: 0 },
  'quarter-chicken': { name: '¼ Grilled Chicken', price: 247 },
  fillet: { name: 'Fillet Meal', price: 300 },
  kofta: { name: 'Kofta Meal', price: 315 },
  shish: { name: 'Shish Tawouk Meal', price: 325 },
  veg1: { name: 'Vegetarian Meal 1', price: 330 },
  'quarter-kofta': { name: '¼ Chicken & Kofta', price: 330 },
  veg2: { name: 'Vegetarian Meal 2', price: 399 },
  mix2: { name: 'Mix Grill 2', price: 405 },
  'half-kofta': { name: '½ Chicken & Kofta', price: 460 },
  pigeon: { name: 'Stuffed Pigeon Meal', price: 485 },
  mix1: { name: 'Mix Grill 1', price: 520 },
  mix3: { name: 'Mix Grill 3', price: 640 },
  mix4: { name: 'Mix Grill 4', price: 800 },
  mix5: { name: 'Mix Grill 5', price: 835 },
  mix6: { name: 'Mix Grill 6', price: 860 },
  mix7: { name: 'Mix Grill 7', price: 899 },
  seafood: { name: 'Mix Seafood', price: 915 },
  'royal-guest': { name: 'Royal Guest Meal', price: 1800 }
};

const CHAIR_STYLE_PRICES = {
  'كراسي شيفاري ذهبي': 60,
  'كراسي أبيض مبطن': 50,
  'كراسي VIP لاونج': 85,
  'كراسي مسرح / مؤتمرات': 40,
  'كراسي حرف L': 65,
  'كراسي حرف V': 65,
  'كراسي حرف W': 70
};

const SOUND_SYSTEM_UNIT_PRICE = 2500;
const PHOTOGRAPHY_DEFAULT_PRICE = 2000;

async function notifyRole(client, role, bookingId, title, message) {
  const usersRes = await client.query('SELECT id FROM users WHERE role = $1', [role]);
  for (const row of usersRes.rows) {
    await client.query(
      'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, $2, $3, $4)',
      [row.id, bookingId, title, message]
    );
  }
}

async function createBookingRecord(client, { userId, body, initialStatus = 'pending_manager', decidedBy = null, managerNote = '' }) {
  const {
    eventId,
    bookingType,
    customVenue,
    wantsChairs,
    chairStyle,
    chairsCount,
    wantsSoundSystem,
    soundSystemCount,
    wantsPhotography,
    partyTitle,
    requestedDate,
    guestCount,
    customerNotes,
    customerName,
    customerPhone
  } = body || {};

  const mode = bookingType === 'custom' ? 'custom' : 'package';
  const evId = Number(eventId);
  const guests = Number(guestCount);
  const cleanTitle = String(partyTitle || '').trim();
  const cleanDate = String(requestedDate || '').trim();
  const cleanNotes = String(customerNotes || '').trim();
  const walkInName = String(customerName || '').trim();
  const walkInPhone = String(customerPhone || '').trim();

  if (!cleanTitle || !cleanDate) {
    const err = new Error('يرجى إدخال عنوان الحفلة والتاريخ المطلوب.');
    err.status = 400;
    throw err;
  }
  if (!Number.isInteger(guests) || guests <= 0) {
    const err = new Error('يرجى إدخال عدد مدعوين صحيح.');
    err.status = 400;
    throw err;
  }

  const walkInPrefix = walkInName
    ? `العميل: ${walkInName}${walkInPhone ? ` (${walkInPhone})` : ''}`
    : '';
  const mergedNotes = [walkInPrefix, cleanNotes].filter(Boolean).join(' | ');
  const randomCode = `REQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const decidedAtSql = initialStatus === 'approved' ? 'now()' : 'NULL';

  if (mode === 'custom') {
    const venue = String(customVenue || '').trim();
    if (!Object.prototype.hasOwnProperty.call(CUSTOM_VENUE_PRICES, venue)) {
      const err = new Error('يرجى اختيار المكان أو القاعة من القائمة.');
      err.status = 400;
      throw err;
    }

    const durKey = String(body.customDurationPackage || 'half_none').trim();
    const venueEntry = CUSTOM_VENUE_PRICES[venue];
    const baseVenuePrice = typeof venueEntry === 'number'
      ? venueEntry
      : (venueEntry[durKey] ?? venueEntry.half_none);
    const pkgRate = durKey.endsWith('_450') ? 450 : durKey.endsWith('_650') ? 650 : 0;
    const pkgCost = pkgRate * guests;

    const cbEntry = PDF_COFFEE_BREAK_PRICES[String(body.customCoffeeBreakId || 'none')] || PDF_COFFEE_BREAK_PRICES.none;
    const cbCost = cbEntry.price * guests;

    const mealEntry = PDF_MEAL_PRICES[String(body.customMealId || 'none')] || PDF_MEAL_PRICES.none;
    const mealCost = mealEntry.price * guests;

    const equipIds = Array.isArray(body.customEquipmentIds) ? body.customEquipmentIds : [];
    const selectedEquip = equipIds
      .map((id) => PDF_EQUIPMENT_PRICES[String(id)])
      .filter(Boolean);
    const equipCost = selectedEquip.reduce((sum, item) => sum + item.price, 0);

    const needChairs = Boolean(wantsChairs);
    const cleanChairStyle = needChairs ? String(chairStyle || '').trim() : '';
    const numChairs = needChairs ? Number(chairsCount) : 0;
    if (needChairs) {
      if (!cleanChairStyle) {
        const err = new Error('يرجى اختيار شكل الكراسي.');
        err.status = 400;
        throw err;
      }
      if (!Number.isInteger(numChairs) || numChairs <= 0 || numChairs > 2000) {
        const err = new Error('يرجى إدخال عدد كراسي صحيح (من 1 إلى 2000).');
        err.status = 400;
        throw err;
      }
    }

    const needSound = Boolean(wantsSoundSystem);
    const numSound = needSound ? Number(soundSystemCount) : 0;
    if (needSound && (!Number.isInteger(numSound) || numSound <= 0 || numSound > 50)) {
      const err = new Error('يرجى إدخال عدد ساوند سيستيم صحيح (من 1 إلى 50).');
      err.status = 400;
      throw err;
    }

    const needPhotography = Boolean(wantsPhotography);
    const photoPrice = needPhotography ? PHOTOGRAPHY_DEFAULT_PRICE : 0;

    const chairUnitPrice = CHAIR_STYLE_PRICES[cleanChairStyle] || 50;
    const totalPrice =
      baseVenuePrice +
      pkgCost +
      cbCost +
      mealCost +
      equipCost +
      (needChairs ? numChairs * chairUnitPrice : 0) +
      (needSound ? numSound * SOUND_SYSTEM_UNIT_PRICE : 0) +
      photoPrice;

    const durLabel = durKey.startsWith('full_') ? 'يوم كامل' : 'نصف يوم';
    const customSummaryParts = [
      `حجز خاص | المكان: ${venue} (${durLabel})`,
      pkgRate > 0 ? `باقة المؤتمر: ${pkgRate} ج.م/فرد` : null,
      cbEntry.price > 0 ? `الضيافة: ${cbEntry.name}` : null,
      mealEntry.price > 0 ? `الوجبات: ${mealEntry.name}` : null,
      selectedEquip.length > 0 ? `معدات PDF: ${selectedEquip.map((e) => e.name).join(' + ')}` : null,
      needChairs ? `الكراسي: نعم (${cleanChairStyle} × ${numChairs})` : 'الكراسي: لا',
      needSound ? `الساوند سيستيم: نعم (العدد: ${numSound})` : 'الساوند سيستيم: لا',
      needPhotography ? `التصوير: نعم (+${photoPrice} ج.م)` : 'التصوير: لا'
    ].filter(Boolean);
    const combinedNotes = mergedNotes
      ? `${customSummaryParts.join(' | ')}\nملاحظات العميل: ${mergedNotes}`
      : customSummaryParts.join(' | ');

    const inserted = await client.query(
      `INSERT INTO bookings (
         booking_code, user_id, event_id, booking_type, custom_venue,
         wants_chairs, chair_style, chairs_count,
         wants_sound_system, sound_system_count,
         wants_photography, photography_price,
         party_title, requested_date, guest_count, client_name, client_phone, customer_notes, total_price,
         status, manager_note, decided_by, decided_at
       )
       VALUES ($1, $2, NULL, 'custom', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, ${decidedAtSql})
       RETURNING id, booking_code, party_title, to_char(requested_date, 'YYYY-MM-DD') AS requested_date,
                 guest_count, total_price::float8 AS total_price, status, created_at`,
      [
        randomCode,
        userId,
        venue,
        needChairs,
        cleanChairStyle,
        numChairs,
        needSound,
        numSound,
        needPhotography,
        photoPrice,
        cleanTitle,
        cleanDate,
        guests,
        walkInName,
        walkInPhone,
        combinedNotes,
        totalPrice,
        initialStatus,
        managerNote,
        decidedBy
      ]
    );
    return inserted.rows[0];
  }

  if (!Number.isInteger(evId) || evId <= 0) {
    const err = new Error('يرجى اختيار الباقة أو الإيفينت.');
    err.status = 400;
    throw err;
  }

  const eventRes = await client.query(
    'SELECT id, title, capacity, price::float8 AS price, photography_price::float8 AS photography_price FROM events WHERE id = $1 AND is_active = true',
    [evId]
  );
  if (eventRes.rowCount === 0) {
    const err = new Error('الإيفينت المختار غير موجود.');
    err.status = 404;
    throw err;
  }

  const ev = eventRes.rows[0];
  if (guests > ev.capacity) {
    const err = new Error(`عدد المدعوين (${guests}) يتجاوز السعة القصوى للقاعة (${ev.capacity} ضيف).`);
    err.status = 400;
    throw err;
  }

  const needPhotography = Boolean(wantsPhotography);
  const photoPrice = needPhotography ? Number(ev.photography_price ?? PHOTOGRAPHY_DEFAULT_PRICE) : 0;
  const finalPrice = Number(ev.price) + photoPrice;
  const pkgPhotoNote = needPhotography ? `خدمة التصوير: نعم (+${photoPrice} ج.م)` : '';
  const pkgNotes = [pkgPhotoNote, mergedNotes].filter(Boolean).join(' | ');

  const inserted = await client.query(
    `INSERT INTO bookings (
       booking_code, user_id, event_id, booking_type, wants_photography, photography_price,
       party_title, requested_date, guest_count, client_name, client_phone, customer_notes, total_price,
       status, manager_note, decided_by, decided_at
     )
     VALUES ($1, $2, $3, 'package', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, ${decidedAtSql})
     RETURNING id, booking_code, party_title, to_char(requested_date, 'YYYY-MM-DD') AS requested_date,
               guest_count, total_price::float8 AS total_price, status, created_at`,
    [
      randomCode,
      userId,
      ev.id,
      needPhotography,
      photoPrice,
      cleanTitle,
      cleanDate,
      guests,
      walkInName,
      walkInPhone,
      pkgNotes,
      finalPrice,
      initialStatus,
      managerNote,
      decidedBy
    ]
  );
  return inserted.rows[0];
}

router.post('/bookings', requireRole('customer'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const booking = await createBookingRecord(client, {
      userId: req.user.id,
      body: req.body,
      initialStatus: 'pending_manager'
    });
    await notifyRole(
      client,
      'manager',
      booking.id,
      'طلب حجز جديد من عميل',
      `أرسل العميل (${req.user.full_name || req.user.username}) طلب حجز جديد (${booking.booking_code} — ${booking.party_title}).`
    );
    await client.query('COMMIT');
    return res.status(201).json({ booking });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    client.release();
  }
});

router.get('/notifications', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit, 15, 50);
    const cursor = decodeCursor(req.query.cursor, ['createdAt', 'id']);
    const params = [req.user.id];
    const where = ['user_id = $1'];

    if (cursor) {
      const cTime = parseIsoTimestamp(cursor.createdAt, 'رمز الترقيم (cursor) غير صالح.');
      const cId = parsePositiveInt(cursor.id, 'رمز الترقيم (cursor) غير صالح.');
      params.push(cTime, cId);
      where.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::bigint)`);
    }

    params.push(limit + 1);
    const pool = getPool();
    const [result, unreadRes] = await Promise.all([
      pool.query(
        `SELECT id, booking_id, title, message, is_read, created_at,
                to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS _cursor_ts
         FROM notifications
         WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC, id DESC
         LIMIT $${params.length}`,
        params
      ),
      pool.query(
        'SELECT COUNT(*)::int AS cnt FROM notifications WHERE user_id = $1 AND is_read = false',
        [req.user.id]
      )
    ]);

    const page = sliceCursorPage(result.rows, limit, (row) => ({
      createdAt: row._cursor_ts,
      id: Number(row.id)
    }));
    const notifications = page.items.map(({ _cursor_ts, ...n }) => n);
    const unreadCount = unreadRes.rows[0] ? unreadRes.rows[0].cnt : 0;

    return res.json({ notifications, unreadCount, pagination: page.pagination });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.post('/notifications/:id/read', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  try {
    const notifId = Number(req.params.id);
    const pool = getPool();
    await pool.query(
      'UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2',
      [notifId, req.user.id]
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/notifications/read-all', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  try {
    const pool = getPool();
    await pool.query('UPDATE notifications SET is_read = true WHERE user_id = $1 AND is_read = false', [req.user.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Manager APIs
router.get('/manager/bookings', requireRole('manager'), async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit, 12, 50);
    const cursor = decodeCursor(req.query.cursor, ['rank', 'createdAt', 'id']);
    const statusFilter = String(req.query.status || '').trim();
    const params = [];
    const where = [];

    if (statusFilter && statusFilter !== 'all') {
      if (!['pending_manager', 'approved', 'rejected', 'completed', 'cancelled'].includes(statusFilter)) {
        return res.status(400).json({ error: 'حالة التصفية غير صالحة.' });
      }
      params.push(statusFilter);
      where.push(`b.status = $${params.length}`);
    }

    const rankExpr = `CASE b.status WHEN 'pending_manager' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END`;
    if (cursor) {
      const rank = parseCursorRank(cursor.rank, 'رمز الترقيم (cursor) غير صالح.');
      const cTime = parseIsoTimestamp(cursor.createdAt, 'رمز الترقيم (cursor) غير صالح.');
      const cId = parsePositiveInt(cursor.id, 'رمز الترقيم (cursor) غير صالح.');
      params.push(rank, cTime, cId);
      const rP = params.length - 2;
      const tP = params.length - 1;
      const iP = params.length;
      where.push(`(${rankExpr} > $${rP} OR (${rankExpr} = $${rP} AND (b.created_at, b.id) < ($${tP}::timestamptz, $${iP}::bigint)))`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    params.push(limit + 1);

    const pool = getPool();
    const result = await pool.query(
      `SELECT b.id, b.booking_code, b.party_title,
              to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date,
              b.guest_count, b.customer_notes, b.total_price::float8 AS total_price,
              b.status, b.manager_note, b.decided_at, b.created_at,
              ${rankExpr} AS _status_rank,
              to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS _cursor_ts,
              COALESCE(NULLIF(b.client_name, ''), u.full_name) AS customer_name, u.username AS customer_username, COALESCE(NULLIF(b.client_phone, ''), u.phone) AS customer_phone,
              COALESCE(e.title, 'حجز خاص') AS event_title,
              COALESCE(NULLIF(b.custom_venue, ''), e.venue_name, 'غير محدد') AS venue_name,
              COALESCE(e.time_slot, 'حسب الاتفاق') AS time_slot,
              b.customer_id, b.assigned_staff_id,
              b.deposit_required::float8 AS deposit_required,
              COALESCE(s.full_name, s.username) AS assigned_staff_name,
              COALESCE(pay.paid, 0)::float8 AS paid_amount
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       LEFT JOIN events e ON e.id = b.event_id
       LEFT JOIN users s ON s.id = b.assigned_staff_id
       LEFT JOIN (
         SELECT booking_id, SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) AS paid
           FROM payments
          GROUP BY booking_id
       ) pay ON pay.booking_id = b.id
       ${whereSql}
       ORDER BY _status_rank ASC, b.created_at DESC, b.id DESC
       LIMIT $${params.length}`,
      params
    );

    const page = sliceCursorPage(result.rows, limit, (row) => ({
      rank: Number(row._status_rank),
      createdAt: row._cursor_ts,
      id: Number(row.id)
    }));

    const bookingIds = page.items.map((b) => b.id);
    const countsMap = new Map();
    if (bookingIds.length > 0) {
      const countsRes = await pool.query(
        `SELECT booking_id, COUNT(*)::int AS cnt
         FROM guest_passes
         WHERE booking_id = ANY($1::bigint[])
         GROUP BY booking_id`,
        [bookingIds]
      );
      for (const row of countsRes.rows) {
        countsMap.set(String(row.booking_id), row.cnt);
      }
    }

    const bookings = page.items.map(({ _status_rank, _cursor_ts, ...b }) => ({
      ...b,
      passes_count: countsMap.get(String(b.id)) || 0,
      remaining_amount: Math.round(((Number(b.total_price) || 0) - (Number(b.paid_amount) || 0)) * 100) / 100
    }));

    let summary;
    if (!cursor) {
      const sumRes = await pool.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'pending_manager')::int AS pending_manager,
                COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
                COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected,
                COALESCE(SUM(total_price) FILTER (WHERE status = 'approved'), 0)::float8 AS approved_revenue,
                (SELECT COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0)::float8 FROM payments p) AS collected_revenue,
                (SELECT COALESCE(SUM(b2.total_price), 0)::float8 FROM bookings b2 WHERE b2.status = 'approved')
                  - (SELECT COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0)::float8 FROM payments p) AS remaining_revenue
         FROM bookings`
      );
      summary = sumRes.rows[0];
    }

    return res.json({
      bookings,
      pagination: page.pagination,
      ...(summary ? { summary } : {})
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.post('/manager/bookings/:id/decision', requireRole('manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const bookingId = Number(req.params.id);
    const { decision, note } = req.body || {};
    const cleanNote = String(note || '').trim();

    if (decision !== 'approved' && decision !== 'rejected') {
      return res.status(400).json({ error: 'القرار يجب أن يكون موافقة أو رفضاً.' });
    }
    if (decision === 'rejected' && !cleanNote) {
      return res.status(400).json({ error: 'يرجى كتابة سبب الرفض ليصل للعميل.' });
    }

    await client.query('BEGIN');

    const updatedRes = await client.query(
      `UPDATE bookings
       SET status = $1, manager_note = $2, decided_by = $3, decided_at = now()
       WHERE id = $4
       RETURNING id, booking_code, user_id, party_title, status, manager_note`,
      [decision, cleanNote, req.user.id, bookingId]
    );

    if (updatedRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'طلب الحجز غير موجود.' });
    }

    const booking = updatedRes.rows[0];

    // Notification for the Customer
    const customerTitle = decision === 'approved' ? 'تم تأكيد حجزك!' : 'تم رفض طلب الحجز';
    const customerMsg =
      decision === 'approved'
        ? `وافق المدير على حجزك (${booking.booking_code} — ${booking.party_title}). سيقوم الموظف بإصدار تذاكر الـ QR بصيغة PDF قريباً.`
        : `تم رفض حجزك (${booking.booking_code} — ${booking.party_title}). السبب: ${cleanNote}`;

    await client.query(
      'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, $2, $3, $4)',
      [booking.user_id, booking.id, customerTitle, customerMsg]
    );

    // If approved, also notify all Staff users
    if (decision === 'approved') {
      await notifyRole(
        client,
        'staff',
        booking.id,
        'حجز جديد معتمد بانتظار إصدار الـ QR',
        `وافق المدير على الحجز (${booking.booking_code} — ${booking.party_title}). يرجى توليد تذاكر الـ QR بصيغة PDF للعميل.`
      );
      // Tie the approved booking to a CRM customer record + task + reminders.
      await crm.linkBooking(client, booking.id, { actorId: req.user.id });
    }

    await client.query('COMMIT');
    return res.json({ booking });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// Manager creates a booking (package or custom) -> auto-approved & notifies Staff
router.post('/manager/bookings', requireRole('manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const booking = await createBookingRecord(client, {
      userId: req.user.id,
      body: req.body,
      initialStatus: 'approved',
      decidedBy: req.user.id,
      managerNote: 'تم الحجز مباشرة بواسطة المدير'
    });

    await notifyRole(
      client,
      'staff',
      booking.id,
      'حجز جديد من المدير بانتظار إصدار الـ QR',
      `أضاف المدير حجزاً جديداً (${booking.booking_code} — ${booking.party_title}). يرجى توليد تذاكر الـ QR بصيغة PDF.`
    );

    // Manager-created bookings are approved on the spot: create the CRM record.
    await crm.linkBooking(client, booking.id, { actorId: req.user.id });

    await client.query('COMMIT');
    return res.status(201).json({ booking });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    client.release();
  }
});

// Manager Staff Management (list, add staff, change staff password)
router.get('/manager/staff', requireRole('manager'), async (_req, res, next) => {
  try {
    const pool = getPool();
    const result = await pool.query(
      `SELECT id, username, full_name, phone, created_at
       FROM users
       WHERE role = 'staff'
       ORDER BY id ASC`
    );
    res.json({ staff: result.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/manager/staff', requireRole('manager'), async (req, res, next) => {
  try {
    const { username, password, fullName, phone } = req.body || {};
    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    const cleanName = String(fullName || cleanUser).trim();
    const cleanPhone = String(phone || '').trim();

    if (cleanUser.length < 3) {
      return res.status(400).json({ error: 'اسم المستخدم للموظف يجب أن لا يقل عن 3 أحرف.' });
    }
    if (cleanPass.length < 4) {
      return res.status(400).json({ error: 'كلمة مرور الموظف يجب أن لا تقل عن 4 أحرف.' });
    }

    const pool = getPool();
    const existing = await pool.query('SELECT id FROM users WHERE LOWER(username) = $1', [cleanUser]);
    if (existing.rowCount > 0) {
      return res.status(409).json({ error: 'اسم المستخدم مسجل بالفعل.' });
    }

    const inserted = await pool.query(
      `INSERT INTO users (username, password_hash, full_name, phone, role)
       VALUES ($1, $2, $3, $4, 'staff')
       RETURNING id, username, full_name, phone, role, created_at`,
      [cleanUser, hashPassword(cleanPass), cleanName, cleanPhone]
    );
    return res.status(201).json({ staff: inserted.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.post('/manager/staff/:id/password', requireRole('manager'), async (req, res, next) => {
  try {
    const staffId = Number(req.params.id);
    const cleanPass = String((req.body && req.body.password) || '');
    if (cleanPass.length < 4) {
      return res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن لا تقل عن 4 أحرف.' });
    }

    const pool = getPool();
    const updated = await pool.query(
      `UPDATE users
       SET password_hash = $1
       WHERE id = $2 AND role = 'staff'
       RETURNING id, username, full_name`,
      [hashPassword(cleanPass), staffId]
    );

    if (updated.rowCount === 0) {
      return res.status(404).json({ error: 'الموظف غير موجود.' });
    }

    await pool.query('DELETE FROM sessions WHERE user_id = $1', [staffId]);
    return res.json({ staff: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// Staff APIs
router.get('/staff/bookings', requireRole('staff', 'manager'), async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit, 12, 50);
    const cursor = decodeCursor(req.query.cursor, ['rank', 'sortTs', 'id']);
    const statusFilter = String(req.query.status || '').trim();
    const params = [];
    const where = [];

    if (statusFilter && statusFilter !== 'all') {
      if (!['pending_manager', 'approved', 'rejected', 'completed', 'cancelled'].includes(statusFilter)) {
        return res.status(400).json({ error: 'حالة التصفية غير صالحة.' });
      }
      params.push(statusFilter);
      where.push(`b.status = $${params.length}`);
    }

    const rankExpr = `CASE b.status WHEN 'pending_manager' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END`;
    const sortTsExpr = `COALESCE(b.decided_at, '1970-01-01T00:00:00Z'::timestamptz)`;
    if (cursor) {
      const rank = parseCursorRank(cursor.rank, 'رمز الترقيم (cursor) غير صالح.');
      const cTime = parseIsoTimestamp(cursor.sortTs, 'رمز الترقيم (cursor) غير صالح.');
      const cId = parsePositiveInt(cursor.id, 'رمز الترقيم (cursor) غير صالح.');
      params.push(rank, cTime, cId);
      const rP = params.length - 2;
      const tP = params.length - 1;
      const iP = params.length;
      where.push(`(${rankExpr} > $${rP} OR (${rankExpr} = $${rP} AND (${sortTsExpr}, b.id) < ($${tP}::timestamptz, $${iP}::bigint)))`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    params.push(limit + 1);

    const pool = getPool();
    const bookingsRes = await pool.query(
      `SELECT b.id, b.booking_code, b.party_title,
              to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date,
              b.guest_count, b.customer_notes, b.total_price::float8 AS total_price,
              b.status, b.manager_note, b.decided_at, b.created_at,
              ${rankExpr} AS _status_rank,
              to_char(${sortTsExpr} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS _cursor_ts,
              COALESCE(NULLIF(b.client_name, ''), u.full_name) AS customer_name, COALESCE(NULLIF(b.client_phone, ''), u.phone) AS customer_phone,
              COALESCE(e.title, 'حجز خاص') AS event_title,
              COALESCE(NULLIF(b.custom_venue, ''), e.venue_name, 'غير محدد') AS venue_name,
              COALESCE(e.time_slot, 'حسب الاتفاق') AS time_slot,
              b.customer_id, b.assigned_staff_id,
              b.deposit_required::float8 AS deposit_required,
              COALESCE(s.full_name, s.username) AS assigned_staff_name,
              COALESCE(pay.paid, 0)::float8 AS paid_amount
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       LEFT JOIN events e ON e.id = b.event_id
       LEFT JOIN users s ON s.id = b.assigned_staff_id
       LEFT JOIN (
         SELECT booking_id, SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) AS paid
           FROM payments
          GROUP BY booking_id
       ) pay ON pay.booking_id = b.id
       ${whereSql}
       ORDER BY _status_rank ASC, ${sortTsExpr} DESC, b.id DESC
       LIMIT $${params.length}`,
      params
    );

    const page = sliceCursorPage(bookingsRes.rows, limit, (row) => ({
      rank: Number(row._status_rank),
      sortTs: row._cursor_ts,
      id: Number(row.id)
    }));

    const ids = page.items.map((b) => b.id);
    const passesByBooking = new Map();

    if (ids.length > 0) {
      const passesRes = await pool.query(
        `SELECT id, booking_id, guest_name, qr_token, is_active, scan_count, first_scanned_at, created_at
         FROM guest_passes
         WHERE booking_id = ANY($1::bigint[])
         ORDER BY id DESC`,
        [ids]
      );
      for (const p of passesRes.rows) {
        const list = passesByBooking.get(p.booking_id) || [];
        list.push({
          ...p,
          pdfUrl: `/api/passes/${p.id}/pdf`
        });
        passesByBooking.set(p.booking_id, list);
      }
    }

    const bookings = page.items.map(({ _status_rank, _cursor_ts, ...b }) => ({
      ...b,
      passes: passesByBooking.get(b.id) || [],
      remaining_amount: Math.round(((Number(b.total_price) || 0) - (Number(b.paid_amount) || 0)) * 100) / 100
    }));

    return res.json({ bookings, pagination: page.pagination });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

// Staff creates a booking (package or custom) -> notifies Manager
router.post('/staff/bookings', requireRole('staff', 'manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const booking = await createBookingRecord(client, {
      userId: req.user.id,
      body: req.body,
      initialStatus: 'pending_manager'
    });

    await notifyRole(
      client,
      'manager',
      booking.id,
      'طلب حجز جديد من الموظف',
      `أضاف الموظف (${req.user.full_name}) طلب حجز جديد (${booking.booking_code} — ${booking.party_title}). يرجى المراجعة واتخاذ القرار.`
    );

    await client.query('COMMIT');
    return res.status(201).json({ booking });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    client.release();
  }
});

// Staff can accept or reject a booking request -> notifies Customer & Manager
router.post('/staff/bookings/:id/decision', requireRole('staff', 'manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const bookingId = Number(req.params.id);
    const { decision, note } = req.body || {};
    const cleanNote = String(note || '').trim();

    if (decision !== 'approved' && decision !== 'rejected') {
      return res.status(400).json({ error: 'القرار يجب أن يكون موافقة أو رفضاً.' });
    }
    if (decision === 'rejected' && !cleanNote) {
      return res.status(400).json({ error: 'يرجى كتابة سبب الرفض ليصل للعميل.' });
    }

    await client.query('BEGIN');
    const updatedRes = await client.query(
      `UPDATE bookings
       SET status = $1, manager_note = $2, decided_by = $3, decided_at = now()
       WHERE id = $4
       RETURNING id, booking_code, user_id, party_title, status, manager_note`,
      [decision, cleanNote, req.user.id, bookingId]
    );

    if (updatedRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'طلب الحجز غير موجود.' });
    }

    const booking = updatedRes.rows[0];

    // Notify Customer
    const customerTitle = decision === 'approved' ? 'تم تأكيد حجزك!' : 'تم رفض طلب الحجز';
    const customerMsg =
      decision === 'approved'
        ? `وافق الموظف (${req.user.full_name}) على حجزك (${booking.booking_code} — ${booking.party_title}). سيتم إصدار تذاكر الـ QR بصيغة PDF قريباً.`
        : `تم رفض حجزك (${booking.booking_code} — ${booking.party_title}) بواسطة الموظف. السبب: ${cleanNote}`;

    await client.query(
      'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, $2, $3, $4)',
      [booking.user_id, booking.id, customerTitle, customerMsg]
    );

    // Notify Manager
    await notifyRole(
      client,
      'manager',
      booking.id,
      decision === 'approved' ? 'قام الموظف بقبول حجز' : 'قام الموظف برفض حجز',
      `${decision === 'approved' ? 'وافق' : 'رفض'} الموظف (${req.user.full_name}) على الحجز (${booking.booking_code} — ${booking.party_title}).`
    );

    if (decision === 'approved') {
      await crm.linkBooking(client, booking.id, { actorId: req.user.id });
    }

    await client.query('COMMIT');
    return res.json({ booking });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.post('/staff/bookings/:id/passes', requireRole('staff', 'manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const bookingId = Number(req.params.id);
    const rawNames = Array.isArray(req.body && req.body.guestNames)
      ? req.body.guestNames
      : [req.body && req.body.guestName];
    const guestNames = rawNames
      .map((n) => String(n || '').trim())
      .filter((n) => n.length > 0);

    if (guestNames.length === 0) {
      return res.status(400).json({ error: 'يرجى إدخال اسم مدعو واحد على الأقل.' });
    }
    if (guestNames.length > 50) {
      return res.status(400).json({ error: 'الحد الأقصى للإصدار في المرة الواحدة 50 تذكرة.' });
    }

    await client.query('BEGIN');

    const bookingRes = await client.query(
      'SELECT id, booking_code, user_id, party_title, status FROM bookings WHERE id = $1',
      [bookingId]
    );
    if (bookingRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'الحجز غير موجود.' });
    }

    const booking = bookingRes.rows[0];
    if (booking.status !== 'approved') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'لا يمكن توليد QR إلا بعد موافقة المدير على الحجز.' });
    }

    const createdPasses = [];
    for (const guestName of guestNames) {
      const qrToken = `LAYALI-${booking.id}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const inserted = await client.query(
        `INSERT INTO guest_passes (booking_id, guest_name, qr_token, created_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id, booking_id, guest_name, qr_token, is_active, scan_count, created_at`,
        [booking.id, guestName, qrToken, req.user.id]
      );
      const row = inserted.rows[0];
      createdPasses.push({
        ...row,
        pdfUrl: `/api/passes/${row.id}/pdf`
      });
    }

    await client.query(
      'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, $2, $3, $4)',
      [
        booking.user_id,
        booking.id,
        'تذاكر الـ QR (PDF) جاهزة!',
        `أصدر الموظف ${createdPasses.length} تذكرة QR بصيغة PDF لحفلتك (${booking.party_title}). يمكنك تحميلها وإرسالها للمدعوين من صفحة حجوزاتك.`
      ]
    );

    await client.query('COMMIT');
    return res.status(201).json({ passes: createdPasses });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// QR Image Preview & PDF Download
router.get('/passes/:id/qr.png', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  try {
    const passId = Number(req.params.id);
    const pool = getPool();
    const result = await pool.query(
      `SELECT gp.qr_token, b.user_id
       FROM guest_passes gp
       JOIN bookings b ON b.id = gp.booking_id
       WHERE gp.id = $1`,
      [passId]
    );
    if (result.rowCount === 0) return res.status(404).end();
    const row = result.rows[0];
    if (req.user.role === 'customer' && row.user_id !== req.user.id) {
      return res.status(403).end();
    }
    const png = await QRCode.toBuffer(row.qr_token, { width: 240, margin: 2 });
    res.setHeader('Content-Type', 'image/png');
    return res.send(png);
  } catch (err) {
    return next(err);
  }
});

router.get('/passes/:id/pdf', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  try {
    const passId = Number(req.params.id);
    const pool = getPool();
    const result = await pool.query(
      `SELECT gp.id, gp.guest_name, gp.qr_token,
              b.user_id, b.booking_code, b.party_title,
              to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date,
              u.full_name AS customer_name,
              COALESCE(NULLIF(b.custom_venue, ''), e.venue_name, 'غير محدد') AS venue_name,
              COALESCE(e.time_slot, 'حسب الاتفاق') AS time_slot
       FROM guest_passes gp
       JOIN bookings b ON b.id = gp.booking_id
       JOIN users u ON u.id = b.user_id
       LEFT JOIN events e ON e.id = b.event_id
       WHERE gp.id = $1`,
      [passId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'التذكرة غير موجودة.' });
    }

    const row = result.rows[0];
    if (req.user.role === 'customer' && row.user_id !== req.user.id) {
      return res.status(403).json({ error: 'غير مصرح بتحميل هذه التذكرة.' });
    }

    const pdfBuffer = await buildGuestPassPdf({
      guestName: row.guest_name,
      qrToken: row.qr_token,
      bookingCode: row.booking_code,
      partyTitle: row.party_title,
      requestedDate: row.requested_date,
      customerName: row.customer_name,
      venueName: row.venue_name,
      timeSlot: row.time_slot
    });

    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="layali-pass-${row.id}.pdf"`);
    return res.send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
});

// Staff & Manager Camera QR Verification
router.post('/passes/verify', requireRole('staff', 'manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const rawToken = String((req.body && req.body.qrToken) || '').trim();
    if (!rawToken) {
      return res.status(400).json({ verdict: 'rejected', reason: 'لم يتم إرسال رمز QR للفحص.' });
    }

    await client.query('BEGIN');

    const passRes = await client.query(
      `SELECT gp.id, gp.booking_id, gp.guest_name, gp.qr_token, gp.is_active, gp.scan_count,
              b.booking_code, b.party_title, b.status AS booking_status, b.user_id,
              COALESCE(NULLIF(b.custom_venue, ''), e.venue_name, 'غير محدد') AS venue_name,
              to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date
       FROM guest_passes gp
       JOIN bookings b ON b.id = gp.booking_id
       LEFT JOIN events e ON e.id = b.event_id
       WHERE UPPER(gp.qr_token) = UPPER($1)`,
      [rawToken]
    );

    if (passRes.rowCount === 0) {
      await client.query(
        `INSERT INTO scan_logs (pass_id, scanned_by, scanned_token, verdict, reason)
         VALUES (NULL, $1, $2, 'rejected', 'المستخدم غير موجود في قاعدة البيانات')`,
        [req.user.id, rawToken]
      );
      await client.query('COMMIT');
      return res.json({
        verdict: 'rejected',
        statusLabel: 'REJECTED',
        reason: 'المستخدم غير موجود في قاعدة البيانات.'
      });
    }

    const pass = passRes.rows[0];
    if (!pass.is_active || pass.booking_status !== 'approved') {
      await client.query(
        `INSERT INTO scan_logs (pass_id, scanned_by, scanned_token, verdict, reason)
         VALUES ($1, $2, $3, 'rejected', 'التذكرة غير مفعلة أو الحجز غير معتمد')`,
        [pass.id, req.user.id, rawToken]
      );
      await client.query('COMMIT');
      return res.json({
        verdict: 'rejected',
        statusLabel: 'REJECTED',
        reason: 'التذكرة غير مفعلة أو الحجز غير معتمد.'
      });
    }

    const updatedPass = await client.query(
      `UPDATE guest_passes
       SET scan_count = scan_count + 1,
           first_scanned_at = COALESCE(first_scanned_at, now())
       WHERE id = $1
       RETURNING scan_count, first_scanned_at`,
      [pass.id]
    );

    await client.query(
      `INSERT INTO scan_logs (pass_id, scanned_by, scanned_token, verdict, reason)
       VALUES ($1, $2, $3, 'accepted', 'تم التحقق من وجود المدعو في قاعدة البيانات')`,
      [pass.id, req.user.id, rawToken]
    );

    await client.query('COMMIT');

    return res.json({
      verdict: 'accepted',
      statusLabel: 'ACCEPTED',
      guestName: pass.guest_name,
      partyTitle: pass.party_title,
      venueName: pass.venue_name,
      bookingCode: pass.booking_code,
      requestedDate: pass.requested_date,
      qrToken: pass.qr_token,
      scanCount: updatedPass.rows[0].scan_count
    });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// ============================================================================
// CRM & Task Management APIs (Manager assigns tasks to Staff; Staff executes)
// ============================================================================
const CRM_STATUSES = ['pending', 'in_progress', 'completed', 'cancelled'];
const CRM_PRIORITIES = ['low', 'normal', 'high', 'urgent'];

function sanitizeWeekSchedule(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const allowedColors = new Set(['navy', 'green', 'red', 'blue', 'amber']);
  const out = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!/^w[1-6]_[SMTRWF][12]?$/.test(key)) continue;
    if (!val || typeof val !== 'object') continue;
    const time = String(val.time || '').trim().slice(0, 32);
    const color = allowedColors.has(val.color) ? val.color : 'navy';
    if (time) {
      out[key] = { time, color };
    }
  }
  return out;
}

const CRM_SELECT_COLS = `
  t.id, t.customer_code, t.customer_name, t.contact_number, t.area,
  t.workplace, t.category, t.last_comment, t.next_move, t.partner_1, t.partner_2,
  t.assigned_staff_id,
  COALESCE(s.full_name, s.username, 'غير محدد') AS assigned_staff_name,
  t.created_by,
  COALESCE(m.full_name, m.username, 'الإدارة') AS manager_name,
  t.approved_by_management, t.meetings_count, t.status, t.priority,
  to_char(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
  t.scheduled_time, t.week_schedule, t.customer_id, t.booking_id, t.created_at, t.updated_at
`;

router.get('/crm/tasks', requireRole('manager', 'staff'), async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit, 20, 100);
    const cursor = decodeCursor(req.query.cursor, ['sortDate', 'id']);
    const pool = getPool();
    const filterParams = [];
    const filterWhere = [];

    if (req.user.role === 'staff') {
      filterParams.push(req.user.id);
      filterWhere.push(`t.assigned_staff_id = $${filterParams.length}`);
    } else if (req.query.staffId) {
      const staffFilter = Number(req.query.staffId);
      if (Number.isInteger(staffFilter) && staffFilter > 0) {
        filterParams.push(staffFilter);
        filterWhere.push(`t.assigned_staff_id = $${filterParams.length}`);
      }
    }

    if (req.query.status && CRM_STATUSES.includes(req.query.status)) {
      filterParams.push(req.query.status);
      filterWhere.push(`t.status = $${filterParams.length}`);
    }

    const baseWhereSql = filterWhere.length > 0 ? `WHERE ${filterWhere.join(' AND ')}` : '';
    const pageParams = [...filterParams];
    const pageWhere = [...filterWhere];

    if (cursor) {
      const cDate = parseCursorDate(cursor.sortDate, 'رمز الترقيم (cursor) غير صالح.');
      const cId = parsePositiveInt(cursor.id, 'رمز الترقيم (cursor) غير صالح.');
      pageParams.push(cDate, cId);
      const dP = pageParams.length - 1;
      const iP = pageParams.length;
      pageWhere.push(
        `(COALESCE(t.scheduled_date, DATE '9999-12-31') > $${dP}::date OR (COALESCE(t.scheduled_date, DATE '9999-12-31') = $${dP}::date AND t.id < $${iP}::bigint))`
      );
    }

    const pageWhereSql = pageWhere.length > 0 ? `WHERE ${pageWhere.join(' AND ')}` : '';
    pageParams.push(limit + 1);

    const tasksRes = await pool.query(
      `SELECT ${CRM_SELECT_COLS},
              to_char(COALESCE(t.scheduled_date, DATE '9999-12-31'), 'YYYY-MM-DD') AS _sort_date
       FROM crm_tasks t
       LEFT JOIN users s ON s.id = t.assigned_staff_id
       LEFT JOIN users m ON m.id = t.created_by
       ${pageWhereSql}
       ORDER BY COALESCE(t.scheduled_date, DATE '9999-12-31') ASC, t.id DESC
       LIMIT $${pageParams.length}`,
      pageParams
    );

    const page = sliceCursorPage(tasksRes.rows, limit, (row) => ({
      sortDate: row._sort_date,
      id: Number(row.id)
    }));
    const tasks = page.items.map(({ _sort_date, ...t }) => t);

    let summary;
    let calendarEvents;
    let staff = [];
    let manager = null;

    if (!cursor) {
      const [sumRes, calRes, staffRes, mgrRes] = await Promise.all([
        pool.query(
          `SELECT COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE t.status IN ('pending', 'in_progress'))::int AS active,
                  COUNT(*) FILTER (WHERE t.status = 'completed')::int AS completed,
                  COUNT(*) FILTER (WHERE t.approved_by_management = true)::int AS approved
           FROM crm_tasks t
           ${baseWhereSql}`,
          filterParams
        ),
        pool.query(
          `SELECT t.id, t.customer_code, t.customer_name, t.contact_number, t.area,
                  t.workplace, t.category, t.last_comment, t.next_move, t.partner_1, t.partner_2,
                  t.assigned_staff_id, COALESCE(s.full_name, s.username, 'غير محدد') AS assigned_staff_name,
                  t.approved_by_management, t.meetings_count, t.status, t.priority,
                  to_char(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
                  t.scheduled_time, t.week_schedule
           FROM crm_tasks t
           LEFT JOIN users s ON s.id = t.assigned_staff_id
           ${baseWhereSql}
           ORDER BY COALESCE(t.scheduled_date, DATE '9999-12-31') ASC, t.id DESC
           LIMIT 500`,
          filterParams
        ),
        pool.query(
          `SELECT id, username, full_name, phone
           FROM users
           WHERE role = 'staff'
           ORDER BY id ASC`
        ),
        pool.query(
          `SELECT id, username, full_name
           FROM users
           WHERE role = 'manager'
           ORDER BY id ASC
           LIMIT 1`
        )
      ]);
      summary = sumRes.rows[0];
      calendarEvents = calRes.rows;
      staff = staffRes.rows;
      manager = mgrRes.rows[0] || null;
    }

    return res.json({
      tasks,
      pagination: page.pagination,
      ...(cursor ? {} : { staff, manager, summary, calendarEvents })
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.post('/crm/tasks', requireRole('manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const body = req.body || {};
    const customerName = String(body.customerName || '').trim();
    const contactNumber = String(body.contactNumber || '').trim();
    const area = String(body.area || 'Asyut').trim() || 'Asyut';
    const workplace = String(body.workplace || '').trim();
    const category = String(body.category || 'Conferences').trim() || 'Conferences';
    const lastComment = String(body.lastComment || '').trim();
    const nextMove = String(body.nextMove || '').trim();
    const partner1 = String(body.partner1 || '').trim();
    const partner2 = String(body.partner2 || '').trim();
    const assignedStaffId = Number(body.assignedStaffId);
    const approvedByManagement = Boolean(body.approvedByManagement);
    const meetingsCount = Math.max(0, Number.parseInt(body.meetingsCount || 0, 10) || 0);
    const status = CRM_STATUSES.includes(body.status) ? body.status : 'pending';
    const priority = CRM_PRIORITIES.includes(body.priority) ? body.priority : 'normal';
    const scheduledDate = String(body.scheduledDate || '').trim() || null;
    const scheduledTime = String(body.scheduledTime || '').trim();
    const weekSchedule = sanitizeWeekSchedule(body.weekSchedule);

    if (!customerName) {
      return res.status(400).json({ error: 'يرجى إدخال اسم العميل أو الجهة.' });
    }
    if (!Number.isInteger(assignedStaffId) || assignedStaffId <= 0) {
      return res.status(400).json({ error: 'يرجى تحديد الموظف المسؤول عن المهمة.' });
    }
    if (!nextMove) {
      return res.status(400).json({ error: 'يرجى تحديد المهمة / الخطوة القادمة (Next Move).' });
    }
    if (!scheduledDate) {
      return res.status(400).json({ error: 'يرجى تحديد تاريخ المهمة ليظهر في تقويم الموظف.' });
    }

    const staffCheck = await client.query(
      "SELECT id, full_name, username FROM users WHERE id = $1 AND role = 'staff'",
      [assignedStaffId]
    );
    if (staffCheck.rowCount === 0) {
      return res.status(404).json({ error: 'الموظف المحدد غير موجود.' });
    }

    const code = `CRM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO crm_tasks (
         customer_code, customer_name, contact_number, area, workplace, category,
         last_comment, next_move, partner_1, partner_2,
         assigned_staff_id, created_by, approved_by_management, meetings_count,
         status, priority, scheduled_date, scheduled_time, week_schedule
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb)
       RETURNING id`,
      [
        code, customerName, contactNumber, area, workplace, category,
        lastComment, nextMove, partner1, partner2,
        assignedStaffId, req.user.id, approvedByManagement, meetingsCount,
        status, priority, scheduledDate, scheduledTime, JSON.stringify(weekSchedule)
      ]
    );

    const taskId = inserted.rows[0].id;
    const fullRow = await client.query(
      `SELECT ${CRM_SELECT_COLS}
       FROM crm_tasks t
       LEFT JOIN users s ON s.id = t.assigned_staff_id
       LEFT JOIN users m ON m.id = t.created_by
       WHERE t.id = $1`,
      [taskId]
    );

    await client.query(
      'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, NULL, $2, $3)',
      [
        assignedStaffId,
        'مهمة CRM جديدة من المدير',
        `كلفك المدير بمهمة مع العميل (${customerName}) يوم ${scheduledDate}${scheduledTime ? ` (${scheduledTime})` : ''}: ${nextMove}`
      ]
    );

    await client.query('COMMIT');
    return res.status(201).json({ task: fullRow.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.put('/crm/tasks/:id', requireRole('manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId) || taskId <= 0) {
      return res.status(400).json({ error: 'معرف المهمة غير صالح.' });
    }

    const body = req.body || {};
    const existingRes = await client.query('SELECT * FROM crm_tasks WHERE id = $1', [taskId]);
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: 'المهمة غير موجودة.' });
    }
    const prev = existingRes.rows[0];

    const customerName = String(body.customerName ?? prev.customer_name).trim();
    const contactNumber = String(body.contactNumber ?? prev.contact_number).trim();
    const area = String(body.area ?? prev.area).trim() || 'Asyut';
    const workplace = String(body.workplace ?? prev.workplace).trim();
    const category = String(body.category ?? prev.category).trim() || 'Conferences';
    const lastComment = String(body.lastComment ?? prev.last_comment).trim();
    const nextMove = String(body.nextMove ?? prev.next_move).trim();
    const partner1 = String(body.partner1 ?? prev.partner_1).trim();
    const partner2 = String(body.partner2 ?? prev.partner_2).trim();
    const assignedStaffId = Number(body.assignedStaffId ?? prev.assigned_staff_id);
    const approvedByManagement = body.approvedByManagement !== undefined ? Boolean(body.approvedByManagement) : prev.approved_by_management;
    const meetingsCount = Math.max(0, Number.parseInt(body.meetingsCount ?? prev.meetings_count, 10) || 0);
    const status = CRM_STATUSES.includes(body.status) ? body.status : prev.status;
    const priority = CRM_PRIORITIES.includes(body.priority) ? body.priority : prev.priority;
    const scheduledDate = body.scheduledDate !== undefined ? (String(body.scheduledDate || '').trim() || null) : prev.scheduled_date;
    const scheduledTime = String(body.scheduledTime ?? prev.scheduled_time).trim();
    const weekSchedule = body.weekSchedule !== undefined ? sanitizeWeekSchedule(body.weekSchedule) : prev.week_schedule;

    if (!customerName || !nextMove) {
      return res.status(400).json({ error: 'يرجى إدخال اسم العميل والخطوة القادمة.' });
    }

    await client.query('BEGIN');
    await client.query(
      `UPDATE crm_tasks
       SET customer_name = $1, contact_number = $2, area = $3, workplace = $4, category = $5,
           last_comment = $6, next_move = $7, partner_1 = $8, partner_2 = $9,
           assigned_staff_id = $10, approved_by_management = $11, meetings_count = $12,
           status = $13, priority = $14, scheduled_date = $15, scheduled_time = $16,
           week_schedule = $17::jsonb, updated_at = now()
       WHERE id = $18`,
      [
        customerName, contactNumber, area, workplace, category,
        lastComment, nextMove, partner1, partner2,
        assignedStaffId, approvedByManagement, meetingsCount,
        status, priority, scheduledDate, scheduledTime,
        JSON.stringify(weekSchedule), taskId
      ]
    );

    if (assignedStaffId && String(assignedStaffId) !== String(prev.assigned_staff_id)) {
      await client.query(
        'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, NULL, $2, $3)',
        [
          assignedStaffId,
          'تم إسناد مهمة CRM إليك',
          `أسند إليك المدير متابعة العميل (${customerName}): ${nextMove}`
        ]
      );
    }

    const fullRow = await client.query(
      `SELECT ${CRM_SELECT_COLS}
       FROM crm_tasks t
       LEFT JOIN users s ON s.id = t.assigned_staff_id
       LEFT JOIN users m ON m.id = t.created_by
       WHERE t.id = $1`,
      [taskId]
    );

    await client.query('COMMIT');
    return res.json({ task: fullRow.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.patch('/crm/tasks/:id/staff-update', requireRole('staff', 'manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId) || taskId <= 0) {
      return res.status(400).json({ error: 'معرف المهمة غير صالح.' });
    }

    const existingRes = await client.query('SELECT * FROM crm_tasks WHERE id = $1', [taskId]);
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: 'المهمة غير موجودة.' });
    }
    const prev = existingRes.rows[0];

    if (req.user.role === 'staff' && String(prev.assigned_staff_id) !== String(req.user.id)) {
      return res.status(403).json({ error: 'غير مصرح لك بتعديل مهمة مسندة لموظف آخر.' });
    }

    const body = req.body || {};
    const lastComment = body.lastComment !== undefined ? String(body.lastComment).trim() : prev.last_comment;
    const status = CRM_STATUSES.includes(body.status) ? body.status : prev.status;
    const meetingsCount = body.meetingsCount !== undefined
      ? Math.max(0, Number.parseInt(body.meetingsCount, 10) || 0)
      : prev.meetings_count;
    const weekSchedule = body.weekSchedule !== undefined
      ? sanitizeWeekSchedule(body.weekSchedule)
      : prev.week_schedule;

    await client.query('BEGIN');
    await client.query(
      `UPDATE crm_tasks
       SET last_comment = $1, status = $2, meetings_count = $3, week_schedule = $4::jsonb, updated_at = now()
       WHERE id = $5`,
      [lastComment, status, meetingsCount, JSON.stringify(weekSchedule), taskId]
    );

    await notifyRole(
      client,
      'manager',
      null,
      'تحديث مهمة CRM من الموظف',
      `حدّث ${req.user.full_name || req.user.username} حالة العميل (${prev.customer_name}) إلى (${status})${lastComment ? `: ${lastComment}` : ''}.`
    );

    const fullRow = await client.query(
      `SELECT ${CRM_SELECT_COLS}
       FROM crm_tasks t
       LEFT JOIN users s ON s.id = t.assigned_staff_id
       LEFT JOIN users m ON m.id = t.created_by
       WHERE t.id = $1`,
      [taskId]
    );

    await client.query('COMMIT');
    return res.json({ task: fullRow.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.delete('/crm/tasks/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId) || taskId <= 0) {
      return res.status(400).json({ error: 'معرف المهمة غير صالح.' });
    }
    const pool = getPool();
    const deleted = await pool.query('DELETE FROM crm_tasks WHERE id = $1 RETURNING id', [taskId]);
    if (deleted.rowCount === 0) {
      return res.status(404).json({ error: 'المهمة غير موجودة.' });
    }
    return res.json({ ok: true, id: taskId });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// Booking & Offer PDF Summary Downloads
// ============================================================================
router.get('/bookings/:id/summary-pdf', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ error: 'معرف الحجز غير صالح.' });
    }
    const pool = getPool();
    const result = await pool.query(
      `SELECT b.id, b.user_id, b.booking_code, b.booking_type, b.custom_venue, b.party_title,
              to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date,
              b.guest_count, b.customer_notes, b.total_price::float8 AS total_price, b.status,
              b.wants_chairs, b.chair_style, b.chairs_count,
              b.wants_sound_system, b.sound_system_count,
              b.wants_photography, b.photography_price::float8 AS photography_price,
              COALESCE(NULLIF(b.client_name, ''), u.full_name) AS customer_name,
              COALESCE(NULLIF(b.client_phone, ''), u.phone) AS customer_phone,
              COALESCE(NULLIF(b.custom_venue, ''), e.venue_name, 'Not Specified') AS venue_name,
              e.title AS event_title,
              e.category AS event_category,
              e.time_slot AS time_slot,
              e.chairs_count AS event_chairs_count,
              e.description AS event_description
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       LEFT JOIN events e ON e.id = b.event_id
       WHERE b.id = $1`,
      [bookingId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'الطلب غير موجود.' });
    }
    const row = result.rows[0];
    if (req.user.role === 'customer' && String(row.user_id) !== String(req.user.id)) {
      return res.status(403).json({ error: 'غير مصرح بتحميل هذا الطلب.' });
    }
    const pdfBuffer = await buildBookingSummaryPdf(row);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="layalin-booking-${row.booking_code}.pdf"`);
    return res.send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
});

router.get('/events/:id/summary-pdf', requireRole('manager', 'staff'), async (req, res, next) => {
  try {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return res.status(400).json({ error: 'معرف الباقة غير صالح.' });
    }
    const pool = getPool();
    const result = await pool.query(
      `SELECT ${EVENT_RETURNING_COLS}
       FROM events
       WHERE id = $1 AND is_active = true`,
      [eventId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'الباقة غير موجودة.' });
    }
    const row = result.rows[0];
    const pdfBuffer = await buildOfferSummaryPdf(row);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="layalin-offer-${row.id}.pdf"`);
    return res.send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// Email Center (Manager & Staff can send to Registered Users OR New Email)
// ============================================================================
router.get('/emails/recipients', requireRole('manager', 'staff'), async (_req, res, next) => {
  try {
    const pool = getPool();
    const [usersRes, savedContactsRes, logsRes] = await Promise.all([
      pool.query(
        `SELECT id, full_name, LOWER(TRIM(email)) AS email, phone, role
         FROM users
         WHERE email IS NOT NULL AND TRIM(email) <> ''
         ORDER BY id DESC`
      ),
      pool.query(
        `SELECT id, contact_name, email, last_sent_at
         FROM saved_email_contacts
         ORDER BY last_sent_at DESC`
      ),
      pool.query(
        `SELECT se.id, se.recipient_email, se.recipient_name, se.subject, se.body,
                se.delivery_status, se.delivery_info, se.created_at,
                COALESCE(u.full_name, u.username, 'الإدارة') AS sender_name
         FROM sent_emails se
         LEFT JOIN users u ON u.id = se.sender_id
         ORDER BY se.created_at DESC
         LIMIT 20`
      )
    ]);

    const byEmail = new Map();
    for (const u of usersRes.rows) {
      byEmail.set(u.email, {
        id: u.id,
        full_name: u.full_name,
        email: u.email,
        phone: u.phone || '',
        role: u.role,
        source: 'user'
      });
    }
    for (const c of savedContactsRes.rows) {
      const existing = byEmail.get(c.email);
      if (existing) {
        if (!existing.full_name && c.contact_name) existing.full_name = c.contact_name;
      } else {
        byEmail.set(c.email, {
          id: `saved-${c.id}`,
          full_name: c.contact_name || c.email,
          email: c.email,
          phone: '',
          role: 'saved',
          source: 'saved_contact'
        });
      }
    }

    return res.json({
      recipients: Array.from(byEmail.values()),
      history: logsRes.rows,
      smtpConfigured: getSmtpConfig().enabled
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/emails/send', requireRole('manager', 'staff'), async (req, res, next) => {
  try {
    const { recipientEmail, recipientName, subject, message } = req.body || {};
    const cleanEmail = String(recipientEmail || '').trim().toLowerCase();
    const cleanName = String(recipientName || '').trim();
    const cleanSubject = String(subject || '').trim();
    const cleanMessage = String(message || '').trim();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صالح للمستلم.' });
    }
    if (!cleanSubject) {
      return res.status(400).json({ error: 'يرجى إدخال عنوان الرسالة.' });
    }
    if (!cleanMessage) {
      return res.status(400).json({ error: 'يرجى كتابة نص الرسالة.' });
    }

    let delivery;
    try {
      delivery = await sendEmail({
        to: cleanEmail,
        subject: cleanSubject,
        text: cleanMessage
      });
    } catch (smtpErr) {
      delivery = {
        sent: false,
        status: 'failed',
        info: smtpErr.message || 'فشل الإرسال عبر خادم SMTP'
      };
    }

    const pool = getPool();
    const [saved] = await Promise.all([
      pool.query(
        `INSERT INTO sent_emails (sender_id, recipient_email, recipient_name, subject, body, delivery_status, delivery_info)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, recipient_email, recipient_name, subject, body, delivery_status, delivery_info, created_at`,
        [req.user.id, cleanEmail, cleanName, cleanSubject, cleanMessage, delivery.status, delivery.info]
      ),
      pool.query(
        `INSERT INTO saved_email_contacts (email, contact_name, last_sent_at)
         VALUES ($1, $2, now())
         ON CONFLICT (email) DO UPDATE
         SET contact_name = COALESCE(NULLIF(EXCLUDED.contact_name, ''), saved_email_contacts.contact_name),
             last_sent_at = now()`,
        [cleanEmail, cleanName]
      )
    ]);

    return res.status(201).json({
      email: saved.rows[0],
      smtpConfigured: getSmtpConfig().enabled,
      sent: delivery.sent,
      info: delivery.info
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
