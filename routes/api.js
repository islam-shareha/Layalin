'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const QRCode = require('qrcode');
const { loginLimiter, registerLimiter } = require('../middleware/rate-limit');
const { getPool } = require('../db/pool');
const {
  hashPassword,
  verifyPassword,
  needsRehash,
  isPasswordValid,
  PASSWORD_ERROR,
  generateToken
} = require('../services/auth');
const {
  MESSAGES: FIELD_MESSAGES,
  normalizePhone,
  isValidPhone,
  isValidEmail,
  isValidFullName
} = require('../services/validation');
const {
  decodeCursor,
  parseLimit,
  sliceCursorPage,
  parseCursorPositiveBigint,
  parseCursorRank,
  parseCursorDate,
  parseCursorIsoTimestamp
} = require('../services/pagination');
const {
  buildGuestPassPdf,
  buildBookingSummaryPdf,
  buildOfferSummaryPdf,
  buildCrmTaskSummaryPdf
} = require('../services/pdf');
const { sendEmail, getSmtpConfig, getDeliveryStatus, getResendConfig, verifySmtp, notConfiguredMessage } = require('../services/mailer');
const { getCloudinaryConfig, uploadImageToCloudinary, deleteImageFromCloudinary } = require('../services/cloudinary');
const { notifyWaitlistForParty } = require('../services/waitlist');
const cancellation = require('../services/cancellation');
const loyalty = require('../services/loyalty');
const { COOKIE_NAME, requireRole } = require('../middleware/auth');
const crm = require('../services/crm');
const pricing = require('../services/pricing');
const paymob = require('../services/paymob');
const { recordAudit, listAuditLogs } = require('../services/audit');
const { validateImageDataUrl } = require('../services/upload-validation');
const { evaluatePromoCode } = require('./promos-reviews');
const { getPortalVisibility, savePortalVisibility } = require('../services/portal-visibility');
const { requireVisibility, isClientViewer, isCustomerRole, isStaffRole, VISIBILITY_BLOCKED_MSG } = require('../middleware/visibility');

const router = express.Router();

const MONEY_MAX = 10000000;
const RESET_CODE_TTL_MINUTES = 10;
const RESET_CODE_MAX_ATTEMPTS = 5;
const RESET_REQUEST_PER_IDENTIFIER_PER_HOUR = 3;
const RESET_REQUESTS_PER_IP_PER_HOUR = 10;
const RESET_UNREGISTERED_MESSAGE = 'الإيميل غير مسجل في قاعدة البيانات.';
function resetDevCodeEnabled() {
  return ['development', 'test'].includes(String(process.env.NODE_ENV || '').toLowerCase())
    && String(process.env.PASSWORD_RESET_DEV_CODE || '').toLowerCase() === 'true';
}

function normalizedLoginIdentifier(value) {
  const raw = String(value || '').trim();
  const phone = normalizePhone(raw);
  const validPhone = /^01[0125]\d{8}$/.test(phone) ? phone : null;
  return { text: raw.toLowerCase(), phone: validPhone, lookupText: validPhone || raw.toLowerCase() };
}

function resetBucketHash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

async function consumeResetRateLimit(pool, bucket, limit) {
  const result = await pool.query(
    `INSERT INTO password_reset_rate_limits (bucket_hash, window_started_at, request_count)
     VALUES ($1, now(), 1)
     ON CONFLICT (bucket_hash) DO UPDATE SET
       request_count = CASE WHEN password_reset_rate_limits.window_started_at <= now() - interval '1 hour' THEN 1 ELSE password_reset_rate_limits.request_count + 1 END,
       window_started_at = CASE WHEN password_reset_rate_limits.window_started_at <= now() - interval '1 hour' THEN now() ELSE password_reset_rate_limits.window_started_at END
     RETURNING request_count`,
    [resetBucketHash(bucket)]
  );
  return Number(result.rows[0].request_count) <= limit;
}

async function findUserByLoginIdentifier(pool, identifier) {
  const normalized = normalizedLoginIdentifier(identifier);
  if (!normalized.text) return null;
  const result = await pool.query(
    `SELECT id, username, email, phone, password_hash, full_name, role, is_active
       FROM users
      WHERE LOWER(username) = $1 OR LOWER(email) = $1
         OR ($2::text IS NOT NULL AND regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') = $2::text)
      ORDER BY id ASC LIMIT 2`,
    [normalized.lookupText, normalized.phone]
  );
  return result.rowCount === 1 ? result.rows[0] : null;
}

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
  const { raw, ext, buffer } = validateImageDataUrl(
    imageData,
    'صيغة الصورة غير صالحة. يرجى رفع صورة بصيغة JPG أو PNG أو WEBP.'
  );

  if (getCloudinaryConfig().enabled) {
    return uploadImageToCloudinary(raw);
  }

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const filename = `venue-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
  return `/photos/uploads/${filename}`;
}

const EVENT_AUDIENCES = ['mixed', 'girls', 'boys', 'families'];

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
  const rawAudience = String((body && body.audience) || 'mixed').trim();
  const cleanAudience = EVENT_AUDIENCES.includes(rawAudience) ? rawAudience : 'mixed';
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
    audience: cleanAudience,
    presetImageUrl: hasSafePresetImage ? cleanPresetImage : ''
  };
}

const EVENT_RETURNING_COLS = `id, title, category, venue_name, capacity, chairs_count,
  photography_price::float8 AS photography_price,
  to_char(event_date, 'YYYY-MM-DD') AS event_date,
  time_slot, price::float8 AS price, description, image_url, audience`;

router.get('/events', async (req, res, next) => {
  try {
    const pool = getPool();
    if (isClientViewer(req)) {
      const vis = await getPortalVisibility(pool);
      if (!vis.client.booking) {
        return res.json({ events: [], pagination: { nextCursor: null, hasMore: false } });
      }
    }
    const limit = parseLimit(req.query.limit, 12, 50);
    const cursor = decodeCursor(req.query.cursor, ['id']);
    const cursorId = cursor ? parsePositiveInt(cursor.id, 'رمز الترقيم (cursor) غير صالح.') : null;
    const searchQ = String(req.query.q || '').trim();
    const category = String(req.query.category || 'all').trim();
    const recentFirst = String(req.query.sort || '').trim() === 'recent';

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

    // A customer only sees the parties that are for them: a male account never
    // sees a girls-only party and a female account never sees a boys-only one.
    const viewerGender = req.user && req.user.gender;
    if (viewerGender === 'male') where.push(`audience <> 'girls'`);
    if (viewerGender === 'female') where.push(`audience <> 'boys'`);

    if (cursorId !== null) {
      params.push(cursorId);
      where.push(`id ${recentFirst ? '<' : '>'} $${params.length}`);
    }

    params.push(limit + 1);
    const result = await pool.query(
      `SELECT ${EVENT_RETURNING_COLS}
       FROM events
       WHERE ${where.join(' AND ')}
       ORDER BY id ${recentFirst ? 'DESC' : 'ASC'}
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

router.post('/events', requireRole('manager', 'staff'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
  try {
    const parsed = parseEventPayload(req.body, { requireImage: true });
    const imageUrl = parsed.imageData
      ? await saveUploadedVenueImage(parsed.imageData)
      : parsed.presetImageUrl;

    const pool = getPool();
    const inserted = await pool.query(
      `INSERT INTO events (title, category, venue_name, capacity, chairs_count, photography_price, event_date, time_slot, price, description, image_url, audience)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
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
        parsed.audience
      ]
    );

    return res.status(201).json({ event: inserted.rows[0] });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.put('/events/:id', requireRole('manager', 'staff'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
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
           photography_price = $6, event_date = $7, time_slot = $8, price = $9, description = $10, image_url = $11,
           audience = $12
       WHERE id = $13 AND is_active = true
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
        parsed.audience,
        eventId
      ]
    );

    return res.json({ event: updated.rows[0] });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.delete('/events/:id', requireRole('manager', 'staff'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
  try {
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return res.status(400).json({ error: 'معرف الباقة غير صالح.' });
    }
    const pool = getPool();
    const updated = await pool.query(
      'UPDATE events SET is_active = false WHERE id = $1 AND is_active = true RETURNING id, image_url',
      [eventId]
    );
    if (updated.rowCount === 0) {
      return res.status(404).json({ error: 'الباقة غير موجودة.' });
    }
    await deleteImageFromCloudinary(updated.rows[0].image_url);
    return res.json({ ok: true, id: eventId });
  } catch (err) {
    return next(err);
  }
});

// Extras prices: the booking form reads them without signing in, only a manager
// can change them. Both the form and the booking total read the same rows.
router.get('/price-settings', async (_req, res, next) => {
  try {
    const settings = await pricing.getPriceSettings(getPool());
    return res.json({ settings: pricing.shapeSettings(settings) });
  } catch (err) {
    return next(err);
  }
});

router.put('/price-settings', requireRole('manager'), async (req, res, next) => {
  try {
    const settings = await pricing.savePriceSettings(getPool(), req.body, req.user.id);
    return res.json({ settings: pricing.shapeSettings(settings) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

// Rename a chair type (or any row keyed by chair:<name>). Past bookings keep the
// name they were saved with, so this only changes what the forms offer next.
router.post('/chair-styles/rename', requireRole('manager'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const settings = await pricing.renameChairStyle(getPool(), body.from, body.to);
    return res.json({ settings: pricing.shapeSettings(settings) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.get('/portal-visibility', async (_req, res, next) => {
  try {
    const visibility = await getPortalVisibility(getPool());
    return res.json({ visibility });
  } catch (err) {
    return next(err);
  }
});

router.get('/manager/portal-visibility', requireRole('manager'), async (_req, res, next) => {
  try {
    const visibility = await getPortalVisibility(getPool());
    return res.json({ visibility });
  } catch (err) {
    return next(err);
  }
});

router.put('/manager/portal-visibility', requireRole('manager'), async (req, res, next) => {
  try {
    const pool = getPool();
    const visibility = await savePortalVisibility(pool, req.body);
    await recordAudit(pool, {
      actor: req.user,
      action: 'portal_visibility.update',
      targetType: 'app_settings',
      targetId: 'portal_visibility',
      details: visibility,
      ipAddress: req.ip
    });
    return res.json({ visibility });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

// SMTP health for the manager email panel: config only, no network call.
router.get('/email/smtp-status', requireRole('manager'), async (_req, res) => {
  const cfg = getSmtpConfig();
  const resend = getResendConfig();
  const delivery = getDeliveryStatus();
  return res.json({
    transport: delivery.transport,
    delivery,
    resend: {
      active: resend.active,
      configured: resend.enabled,
      from: resend.from,
      problem: resend.enabled ? null : resend.problem
    },
    configured: cfg.enabled,
    host: cfg.host || null,
    port: cfg.port,
    secure: cfg.secure,
    from: cfg.from,
    user: cfg.user || null,
    missing: cfg.missing,
    placeholders: cfg.placeholders,
    problem: cfg.enabled ? null : notConfiguredMessage(cfg)
  });
});

// «تجربة إرسال»: verify the connection and send one real test message.
router.post('/email/smtp-test', requireRole('manager'), async (req, res, next) => {
  try {
    const to = String((req.body && req.body.to) || '').trim().toLowerCase();
    const verify = await verifySmtp();
    let send = null;
    if (verify.ok) {
      if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        return res.status(400).json({ error: 'اكتب بريد صالح للاختبار.', verify });
      }
      try {
        const out = await sendEmail({
          to,
          subject: 'رسالة تجربة من Layalin',
          text: 'دي رسالة تجربة من نظام Layalin. لو وصلتك، إعدادات البريد شغالة.'
        });
        send = { sent: out.sent, info: out.info };
      } catch (err) {
        send = { sent: false, info: err.message, detail: err.smtpDetail || null, code: err.smtpCode || null };
      }
    }
    return res.json({ verify, send });
  } catch (err) {
    return next(err);
  }
});

router.get('/auth/me', (req, res) => {
  res.json({ user: req.user || null });
});

// A profile photo each account uploads for itself: the manager, the staff
// member and the customer all use the same endpoint on their own row.
router.put('/me/avatar', async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'سجّل الدخول أولاً.' });
    const imageData = String((req.body && req.body.imageData) || '').trim();
    if (!imageData) return res.status(400).json({ error: 'اختر صورة أولاً.' });
    const url = await saveUploadedVenueImage(imageData);
    const pool = getPool();
    const updated = await pool.query(
      'UPDATE users SET avatar_url = $1 WHERE id = $2 RETURNING id, avatar_url',
      [url, req.user.id]
    );
    return res.json({ user: updated.rows[0] });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.delete('/me/avatar', async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'سجّل الدخول أولاً.' });
    const pool = getPool();
    await pool.query("UPDATE users SET avatar_url = '' WHERE id = $1", [req.user.id]);
    return res.json({ user: { id: String(req.user.id), avatar_url: '' } });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/register', registerLimiter, async (req, res, next) => {
  try {
    const { username, email, password, fullName, phone, gender, avatarData } = req.body || {};
    const cleanGender = String(gender || '').trim().toLowerCase();
    if (cleanGender && !['male', 'female'].includes(cleanGender)) {
      return res.status(400).json({ error: 'يرجى اختيار النوع (ذكر أو أنثى).' });
    }
    const cleanEmail = String(email || (String(username || '').includes('@') ? username : '')).trim().toLowerCase();
    const cleanUser = cleanEmail || String(username || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    const cleanName = String(fullName || '').trim().replace(/\s+/g, ' ');
    // Stored in the eleven local digits, so "+20 100 123 4567" and
    // "01001234567" are the same number everywhere in the app.
    const cleanPhone = normalizePhone(phone);

    if (!isValidFullName(cleanName)) {
      return res.status(400).json({ error: FIELD_MESSAGES.name });
    }
    if (!isValidPhone(cleanPhone)) {
      return res.status(400).json({ error: FIELD_MESSAGES.phone });
    }
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ error: FIELD_MESSAGES.email });
    }
    if (!isPasswordValid(cleanPass)) {
      return res.status(400).json({ error: PASSWORD_ERROR });
    }

    const pool = getPool();
    const existing = await pool.query(
      'SELECT id FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $2',
      [cleanEmail, cleanUser]
    );
    if (existing.rowCount > 0) {
      return res.status(409).json({ error: 'البريد الإلكتروني مسجل بالفعل. جرب تسجيل الدخول.' });
    }

    // One account per mobile number, compared on digits so "0100 123 4567"
    // and "01001234567" count as the same number.
    const phoneTaken = await pool.query(
      `SELECT id FROM users
        WHERE phone IS NOT NULL
          AND regexp_replace(phone, '\\D', '', 'g') = regexp_replace($1, '\\D', '', 'g')
        LIMIT 1`,
      [cleanPhone]
    );
    if (phoneTaken.rowCount > 0) {
      return res.status(409).json({ error: 'رقم الموبايل مسجل بالفعل على حساب تاني. جرب رقماً غيره أو سجل الدخول.' });
    }

    // The photo is chosen on the sign-up form, so it is saved with the account.
    let avatarUrl = '';
    if (avatarData) {
      try {
        avatarUrl = await saveUploadedVenueImage(avatarData);
      } catch (err) {
        return res.status(err.status || 400).json({ error: err.message });
      }
    }

    const client = await pool.connect();
    let user = null;
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO users (username, email, password_hash, full_name, phone, role, is_active, gender, avatar_url)
         VALUES ($1, $2, $3, $4, $5, 'customer', true, $6, $7)
         RETURNING id, username, email, full_name, phone, role, gender, avatar_url`,
        [cleanUser, cleanEmail, hashPassword(cleanPass), cleanName, cleanPhone, cleanGender || 'unspecified', avatarUrl]
      );
      user = inserted.rows[0];

      // Same as a manager-created customer: the account gets a CRM file at once.
      await crm.ensureCustomer(client, {
        fullName: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        userId: user.id
      });
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    await createSession(pool, res, user.id);
    return res.status(201).json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/login', loginLimiter, async (req, res, next) => {
  try {
    const { username, email, identifier: suppliedIdentifier, mobile, phone, login, usernameOrEmail, password, expectedRole } = req.body || {};
    const identifier = String(suppliedIdentifier || username || email || mobile || phone || login || usernameOrEmail || '').trim().toLowerCase();
    const cleanPass = String(password || '');

    if (!identifier || !cleanPass) {
      return res.status(400).json({ error: 'أدخل اسم المستخدم أو البريد الإلكتروني أو رقم الموبايل وكلمة السر.' });
    }

    const pool = getPool();
    const result = await pool.query(
      `SELECT id, username, email, password_hash, full_name, phone, role, is_active
       FROM users
       WHERE LOWER(email) = $1 OR LOWER(username) = $1
          OR ($2::text IS NOT NULL AND regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') = $2::text)
       LIMIT 1`,
      [identifier, normalizedLoginIdentifier(identifier).phone]
    );

    if (result.rowCount !== 1) {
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

    if (needsRehash(row.password_hash)) {
      await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(cleanPass), row.id]);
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

router.post('/auth/password-reset/request', async (req, res, next) => {
  try {
    const email = String((req.body && req.body.identifier) || '').trim().toLowerCase();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'أدخل بريد إلكتروني صحيح.' });
    }

    const pool = getPool();
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const userResult = await pool.query(
      `SELECT id, email FROM users WHERE LOWER(email) = $1 LIMIT 1`,
      [email]
    );
    const user = userResult.rowCount === 1 ? userResult.rows[0] : null;
    const targetAllowed = await consumeResetRateLimit(pool, `identifier:${user ? `user:${user.id}` : email}`, RESET_REQUEST_PER_IDENTIFIER_PER_HOUR);
    const ipAllowed = await consumeResetRateLimit(pool, `ip:${ip}`, RESET_REQUESTS_PER_IP_PER_HOUR);
    if (!targetAllowed || !ipAllowed) return res.status(429).json({ error: 'طلبات كثيرة. حاول مرة أخرى بعد ساعة.' });
    if (!user) return res.status(404).json({ error: RESET_UNREGISTERED_MESSAGE });

    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const codeHash = require('bcryptjs').hashSync(code, 10);
    const inserted = await pool.query(
      `INSERT INTO password_reset_tokens (user_id, code_hash, expires_at, attempts)
       VALUES ($1, $2, now() + ($3 * interval '1 minute'), 0)
       RETURNING id`,
      [user.id, codeHash, RESET_CODE_TTL_MINUTES]
    );

    if (resetDevCodeEnabled()) {
      return res.json({ ok: true, message: `رمز الاختبار: ${code} (صالح لمدة ${RESET_CODE_TTL_MINUTES} دقائق، لمرة واحدة).`, devCode: code, expiresInMinutes: RESET_CODE_TTL_MINUTES });
    }

    const mailer = require('../services/mailer');
    let delivery;
    try {
      delivery = await mailer.sendEmail({
        to: email,
        subject: 'رمز إعادة تعيين كلمة المرور - Layalin',
        text: `رمز التحقق لإعادة تعيين كلمة المرور هو: ${code}\nصلاحية الرمز ${RESET_CODE_TTL_MINUTES} دقائق، ويستخدم مرة واحدة. إذا لم تطلب ذلك فتجاهل هذه الرسالة.`,
        html: `<div dir="rtl" style="font-family:Arial,sans-serif"><h2>إعادة تعيين كلمة المرور</h2><p>رمز التحقق:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>الرمز صالح لمدة ${RESET_CODE_TTL_MINUTES} دقائق ويستخدم مرة واحدة.</p><p>إذا لم تطلب ذلك فتجاهل هذه الرسالة.</p></div>`
      });
    } catch (_deliveryError) {
      delivery = { sent: false };
    }
    if (!delivery || delivery.sent !== true) {
      await pool.query('UPDATE password_reset_tokens SET used_at = now() WHERE id = $1', [inserted.rows[0].id]);
      return res.status(503).json({ error: 'تعذر إرسال رمز التحقق حالياً. إعدادات البريد غير متاحة؛ فعّل وضع الاختبار المحلي أو اضبط البريد.' });
    }
    return res.json({ ok: true, message: 'تم إرسال رمز التحقق إلى البريد الإلكتروني المسجل. صلاحيته 10 دقائق ويستخدم مرة واحدة.' });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/password-reset/complete', async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const body = req.body || {};
    const identifier = String(body.identifier || '').trim();
    const code = String(body.code || '').trim();
    const newPassword = String(body.newPassword || '');
    if (!identifier || !/^\d{6}$/.test(code) || !isPasswordValid(newPassword)) {
      return res.status(400).json({ error: !isPasswordValid(newPassword) ? PASSWORD_ERROR : 'بيانات التحقق غير صحيحة أو انتهت صلاحيتها.' });
    }

    await client.query('BEGIN');
    const user = await findUserByLoginIdentifier(client, identifier);
    if (!user) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'بيانات التحقق غير صحيحة أو انتهت صلاحيتها.' });
    }
    const tokenResult = await client.query(
      `SELECT id, code_hash, expires_at, attempts, used_at
         FROM password_reset_tokens
        WHERE user_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT 1 FOR UPDATE`,
      [user.id]
    );
    if (!tokenResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'بيانات التحقق غير صحيحة أو انتهت صلاحيتها.' });
    }
    const token = tokenResult.rows[0];
    if (token.used_at || new Date(token.expires_at).getTime() <= Date.now() || Number(token.attempts) >= RESET_CODE_MAX_ATTEMPTS) {
      await client.query('UPDATE password_reset_tokens SET used_at = COALESCE(used_at, now()) WHERE id = $1', [token.id]);
      await client.query('COMMIT');
      return res.status(400).json({ error: 'بيانات التحقق غير صحيحة أو انتهت صلاحيتها.' });
    }
    const bcrypt = require('bcryptjs');
    if (!bcrypt.compareSync(code, token.code_hash)) {
      const attempts = Number(token.attempts) + 1;
      await client.query(
        'UPDATE password_reset_tokens SET attempts = $2::integer, used_at = CASE WHEN $2::integer >= $3::integer THEN now() ELSE used_at END WHERE id = $1',
        [token.id, attempts, RESET_CODE_MAX_ATTEMPTS]
      );
      await client.query('COMMIT');
      return res.status(400).json({ error: 'بيانات التحقق غير صحيحة أو انتهت صلاحيتها.' });
    }

    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(newPassword), user.id]);
    await client.query('UPDATE password_reset_tokens SET used_at = now() WHERE id = $1', [token.id]);
    await client.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
    await client.query('COMMIT');
    return res.json({ ok: true, message: 'تم تغيير كلمة المرور. سجل الدخول بكلمة المرور الجديدة.' });
  } catch (err) {
    console.error('[Password reset completion]', err.message);
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.get('/manager/account', requireRole('manager'), async (req, res, next) => {
  try {
    const result = await getPool().query(
      "SELECT id, username, email, phone, full_name FROM users WHERE id = $1 AND role = 'manager'",
      [req.user.id]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'حساب المدير غير موجود.' });
    return res.json({ account: result.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.patch('/manager/account', requireRole('manager'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const currentPassword = String(body.currentPassword || '');
    if (!currentPassword) return res.status(400).json({ error: 'أدخل كلمة السر الحالية لتأكيد التعديل.' });
    const pool = getPool();
    const current = await pool.query("SELECT id, password_hash FROM users WHERE id = $1 AND role = 'manager'", [req.user.id]);
    if (!current.rowCount || !verifyPassword(currentPassword, current.rows[0].password_hash)) {
      return res.status(403).json({ error: 'كلمة السر الحالية غير صحيحة.' });
    }

    const username = body.username === undefined ? undefined : String(body.username || '').trim();
    const email = body.email === undefined ? undefined : String(body.email || '').trim().toLowerCase();
    const phone = body.phone === undefined ? undefined : normalizePhone(body.phone);
    const newPassword = body.newPassword === undefined || body.newPassword === '' ? undefined : String(body.newPassword);
    if (username !== undefined && !/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
      return res.status(400).json({ error: 'اسم المستخدم لازم يكون من 3 إلى 40 حرفاً أو رقماً، ويسمح بالنقطة والشرطة.' });
    }
    if (email !== undefined && email && !isValidEmail(email)) return res.status(400).json({ error: FIELD_MESSAGES.email });
    if (phone !== undefined && !isValidPhone(phone)) return res.status(400).json({ error: FIELD_MESSAGES.phone });
    if (newPassword !== undefined && !isPasswordValid(newPassword)) return res.status(400).json({ error: PASSWORD_ERROR });
    if (username === undefined && email === undefined && phone === undefined && newPassword === undefined) {
      return res.status(400).json({ error: 'لا توجد تغييرات لحفظها.' });
    }

    const conflicts = await pool.query(
      `SELECT id, username, email, phone FROM users WHERE id <> $1 AND (
         ($2::text IS NOT NULL AND LOWER(username) = LOWER($2)) OR
         ($3::text IS NOT NULL AND $3 <> '' AND LOWER(email) = LOWER($3)) OR
         ($4::text IS NOT NULL AND regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') = $4)
       ) LIMIT 1`,
      [req.user.id, username === undefined ? null : username, email === undefined ? null : email, phone === undefined ? null : phone]
    );
    if (conflicts.rowCount) {
      const conflict = conflicts.rows[0];
      if (username !== undefined && String(conflict.username).toLowerCase() === username.toLowerCase()) return res.status(409).json({ error: 'اسم المستخدم مستخدم بالفعل.' });
      if (email !== undefined && email && String(conflict.email || '').toLowerCase() === email) return res.status(409).json({ error: 'البريد الإلكتروني مستخدم بالفعل.' });
      return res.status(409).json({ error: 'رقم الموبايل مستخدم بالفعل.' });
    }

    const set = [];
    const values = [];
    const add = (column, value) => { values.push(value); set.push(`${column} = $${values.length}`); };
    if (username !== undefined) add('username', username);
    if (email !== undefined) add('email', email);
    if (phone !== undefined) add('phone', phone);
    if (newPassword !== undefined) add('password_hash', hashPassword(newPassword));
    values.push(req.user.id);
    const updated = await pool.query(
      `UPDATE users SET ${set.join(', ')} WHERE id = $${values.length} AND role = 'manager' RETURNING id, username, email, phone, full_name`,
      values
    );
    return res.json({ account: updated.rows[0] });
  } catch (err) {
    if (err && err.code === '23505') return res.status(409).json({ error: 'اسم المستخدم أو البريد الإلكتروني مستخدم بالفعل.' });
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

router.get('/bookings/mine', requireRole('customer'), requireVisibility('client', 'my_bookings'), async (req, res, next) => {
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

/**
 * Keep the charge table above in step with the equipment list the manager and
 * the staff edit on the booking form. Rows are keyed by slug, which is the id the
 * form sends back as customEquipmentIds, so an added or re-priced item is charged
 * exactly what the form shows.
 */
function registerEquipmentPrices(rows) {
  for (const row of rows || []) {
    const slug = String((row && (row.slug || row.id)) || '').trim();
    if (!slug) continue;
    PDF_EQUIPMENT_PRICES[slug] = { name: String(row.name || ''), price: Number(row.price) || 0 };
  }
}

async function loadEquipmentPrices(pool) {
  const rows = await pool.query('SELECT slug, name, price FROM pdf_equipment_items');
  registerEquipmentPrices(rows.rows);
  return rows.rowCount;
}

/**
 * The same trick for the venues the manager edits: the charge table above is
 * keyed by the venue name a booking carries, so a renamed, re-priced or brand
 * new venue is charged what the manager set, and the seeded rows keep the
 * numbers from the printed Royal Gate price list.
 */
function registerVenuePrices(rows) {
  for (const row of rows || []) {
    const name = String((row && row.name) || '').trim();
    if (!name) continue;
    const half = Number(row.price_half) || 0;
    const full = Number(row.price_full) || 0;
    const pick = (value, fallback) => (value === null || value === undefined ? fallback : Number(value) || 0);
    CUSTOM_VENUE_PRICES[name] = {
      half_none: half,
      full_none: full,
      half_450: pick(row.pkg450_half, half),
      full_450: pick(row.pkg450_full, full),
      half_650: pick(row.pkg650_half, half),
      full_650: pick(row.pkg650_full, full)
    };
  }
}

async function loadVenuePrices(pool) {
  const rows = await pool.query(
    'SELECT name, price_half, price_full, pkg450_half, pkg450_full, pkg650_half, pkg650_full, is_active FROM venues'
  );
  registerVenuePrices(rows.rows);
  return rows.rows;
}

/**
 * The venues a new booking may name: active rows only, so a deleted venue stops
 * being bookable while the records that already mention it keep their text.
 */
async function activeVenueNames(pool) {
  const rows = await pool.query('SELECT name FROM venues WHERE is_active');
  return new Set(rows.rows.map((r) => String(r.name)));
}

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

// One place for the custom-request money math. The saved booking and the draft PDF
// both go through it, so the file he downloads can never disagree with the total
// that actually gets charged.
function computeCustomBookingTotals({
  venue,
  durationPackage,
  guests,
  coffeeBreakId,
  mealId,
  equipmentIds,
  needChairs,
  chairStyle,
  chairsCount,
  needSound,
  soundCount,
  needPhotography,
  priceSettings,
  mergedNotes
}) {
  const durKey = String(durationPackage || 'half_none').trim();
  const venueEntry = CUSTOM_VENUE_PRICES[venue];
  const baseVenuePrice = venueEntry == null
    ? 0
    : (typeof venueEntry === 'number' ? venueEntry : (venueEntry[durKey] ?? venueEntry.half_none));
  const pkgRate = durKey.endsWith('_450') ? 450 : durKey.endsWith('_650') ? 650 : 0;
  const guestCount = Number.isFinite(Number(guests)) && Number(guests) > 0 ? Number(guests) : 0;
  const pkgCost = pkgRate * guestCount;

  const cbEntry = PDF_COFFEE_BREAK_PRICES[String(coffeeBreakId || 'none')] || PDF_COFFEE_BREAK_PRICES.none;
  const cbCost = cbEntry.price * guestCount;
  const mealEntry = PDF_MEAL_PRICES[String(mealId || 'none')] || PDF_MEAL_PRICES.none;
  const mealCost = mealEntry.price * guestCount;
  const equipIds = Array.isArray(equipmentIds) ? equipmentIds : [];
  const selectedEquip = equipIds
    .map((id) => PDF_EQUIPMENT_PRICES[String(id)])
    .filter(Boolean);
  const equipCost = selectedEquip.reduce((sum, item) => sum + item.price, 0);

  const cleanChairStyle = needChairs ? String(chairStyle || '').trim() : '';
  const numChairs = needChairs ? (Number(chairsCount) || 0) : 0;
  const numSound = needSound ? (Number(soundCount) || 0) : 0;
  const chairUnitPrice = priceSettings.chairs[cleanChairStyle] != null
    ? priceSettings.chairs[cleanChairStyle]
    : (CHAIR_STYLE_PRICES[cleanChairStyle] || 50);
  const photoPrice = needPhotography ? priceSettings.photography : 0;

  const totalPrice =
    baseVenuePrice +
    pkgCost +
    cbCost +
    mealCost +
    equipCost +
    (needChairs ? numChairs * chairUnitPrice : 0) +
    (needSound ? numSound * priceSettings.soundSystem : 0) +
    photoPrice;

  const durLabel = durKey.startsWith('full_') ? 'يوم كامل' : 'نصف يوم';
  const customSummaryParts = [
    `حجز خاص | المكان: ${venue || 'غير محدد'} (${durLabel})`,
    pkgRate > 0 ? `باقة المؤتمر: ${pkgRate} ج.م/فرد` : null,
    cbEntry.price > 0 ? `الضيافة: ${cbEntry.name}` : null,
    mealEntry.price > 0 ? `الوجبات: ${mealEntry.name}` : null,
    selectedEquip.length > 0 ? `معدات PDF: ${selectedEquip.map((e) => e.name).join(' + ')}` : null,
    needChairs ? `الكراسي: نعم (${cleanChairStyle} × ${numChairs})` : 'الكراسي: لا',
    needSound ? `الساوند سيستيم: نعم (العدد: ${numSound})` : 'الساوند سيستيم: لا',
    needPhotography ? `التصوير: نعم (+${photoPrice} ج.م)` : 'التصوير: لا'
  ].filter(Boolean);
  const cleanMergedNotes = String(mergedNotes || '').trim();
  const combinedNotes = cleanMergedNotes
    ? `${customSummaryParts.join(' | ')}\nملاحظات العميل: ${cleanMergedNotes}`
    : customSummaryParts.join(' | ');

  return {
    totalPrice,
    combinedNotes,
    baseVenuePrice,
    pkgRate,
    cbEntry,
    mealEntry,
    selectedEquip,
    chairUnitPrice,
    photoPrice,
    numChairs,
    numSound,
    cleanChairStyle,
    durKey,
    durLabel
  };
}

async function notifyRole(client, role, bookingId, title, message) {
  const usersRes = await client.query('SELECT id FROM users WHERE role = $1', [role]);
  for (const row of usersRes.rows) {
    await client.query(
      'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, $2, $3, $4)',
      [row.id, bookingId, title, message]
    );
  }
}

const DEPOSIT_METHODS = ['cash', 'instapay', 'vodafone_cash', 'bank_transfer', 'card', 'other'];

function parseDepositAmount(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    const err = new Error('يرجى إدخال مبلغ عربون صحيح.');
    err.status = 400;
    throw err;
  }
  return Math.round(value * 100) / 100;
}

// The deposit the customer paid with the request becomes a real payment row, so
// it shows up next to the manager's own recorded payments instead of a separate
// number that has to be reconciled later.
async function recordBookingDeposit(client, { bookingId, userId, depositAmount, depositMethod, totalPrice }) {
  if (depositAmount === null || depositAmount === 0) return null;
  if (depositAmount > Number(totalPrice)) {
    const err = new Error(`مبلغ العربون أكبر من إجمالي الحجز (${Number(totalPrice)} ج.م).`);
    err.status = 400;
    throw err;
  }
  const method = String(depositMethod || '').trim();
  if (!DEPOSIT_METHODS.includes(method)) {
    const err = new Error('يرجى اختيار نوع الدفع للعربون.');
    err.status = 400;
    throw err;
  }
  let customerId = null;
  if (userId) {
    const customerRes = await client.query('SELECT id FROM customers WHERE user_id = $1', [userId]);
    if (customerRes.rowCount > 0) customerId = customerRes.rows[0].id;
  }
  const inserted = await client.query(
    `INSERT INTO payments (booking_id, customer_id, amount, kind, method, note, recorded_by)
     VALUES ($1, $2, $3, 'deposit', $4, 'عربون عند الحجز', $5)
     RETURNING id, amount::float8 AS amount, kind, method`,
    [bookingId, customerId, depositAmount, method, userId || null]
  );
  return inserted.rows[0];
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
    customerPhone,
    customerEmail
  } = body || {};

  const mode = bookingType === 'custom' ? 'custom' : 'package';
  const evId = Number(eventId);
  const guests = Number(guestCount);
  const cleanTitle = String(partyTitle || '').trim();
  const cleanDate = String(requestedDate || '').trim();
  const cleanNotes = String(customerNotes || '').trim();
  const walkInName = String(customerName || '').trim();
  const walkInPhone = String(customerPhone || '').trim();
  const walkInEmail = String(customerEmail || '').trim();
  const depositAmount = parseDepositAmount(body ? body.depositAmount : undefined);
  const depositMethod = String((body && body.depositMethod) || '').trim();
  const rawPromoCode = String((body && body.promoCode) || '').trim();
  const paymentMode = body && body.paymentMode === 'deposit' ? 'deposit' : 'full';
  const depositPercent = paymentMode === 'deposit' ? 30 : 0;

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
    ? `العميل: ${walkInName}${walkInPhone ? ` (${walkInPhone})` : ''}${walkInEmail ? ` — ${walkInEmail}` : ''}`
    : '';
  const mergedNotes = [walkInPrefix, cleanNotes].filter(Boolean).join(' | ');
  const randomCode = `REQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const decidedAtSql = initialStatus === 'approved' ? 'now()' : 'NULL';

  if (mode === 'custom') {
    const venue = String(customVenue || '').trim();
    // The list is the manager's: read it fresh so a venue added or deleted a
    // moment ago is honoured on the very next booking.
    await loadVenuePrices(getPool());
    const bookableVenues = await activeVenueNames(getPool());
    if (!venue || !bookableVenues.has(venue)) {
      const err = new Error('يرجى اختيار المكان أو القاعة من القائمة.');
      err.status = 400;
      throw err;
    }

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
    const priceSettings = await pricing.getPriceSettings(client);
    const timeSlot = String(body.timeSlot || '').trim();
    const timePrefix = timeSlot ? `الوقت: ${timeSlot}` : '';
    const notesWithoutTime = timePrefix && cleanNotes.startsWith(`${timePrefix} | `)
      ? cleanNotes.slice(timePrefix.length + 3).trim()
      : timePrefix && cleanNotes === timePrefix ? '' : cleanNotes;
    const customMergedNotes = [walkInPrefix, notesWithoutTime].filter(Boolean).join(' | ');
    const computed = computeCustomBookingTotals({
      venue,
      durationPackage: body.customDurationPackage,
      guests,
      coffeeBreakId: body.customCoffeeBreakId,
      mealId: body.customMealId,
      equipmentIds: body.customEquipmentIds,
      needChairs,
      chairStyle: cleanChairStyle,
      chairsCount: numChairs,
      needSound,
      soundCount: numSound,
      needPhotography,
      priceSettings,
      mergedNotes: customMergedNotes
    });
    const photoPrice = computed.photoPrice;
    const estimate = computed.totalPrice;
    const manualTotal = body.customTotalPrice === undefined || body.customTotalPrice === null || String(body.customTotalPrice).trim() === '' ? null : Number(body.customTotalPrice);
    if (manualTotal !== null && (!Number.isFinite(manualTotal) || manualTotal < 0 || manualTotal > MONEY_MAX)) {
      const err = new Error('السعر الإجمالي غير صالح.'); err.status = 400; throw err;
    }
    const baseTotalPrice = manualTotal === null ? estimate : Math.round(manualTotal * 100) / 100;
    let appliedPromo = null;
    if (rawPromoCode) {
      const promoCheck = await evaluatePromoCode(client, { code: rawPromoCode, orderAmount: baseTotalPrice });
      if (!promoCheck.ok) {
        const err = new Error(promoCheck.error);
        err.status = promoCheck.status || 400;
        throw err;
      }
      appliedPromo = promoCheck;
      await client.query('UPDATE promo_codes SET used_count = used_count + 1 WHERE id = $1', [promoCheck.promoId]);
    }
    const totalPrice = appliedPromo ? appliedPromo.finalAmount : baseTotalPrice;
    const discountAmount = appliedPromo ? appliedPromo.discountAmount : 0;
    const promoCodeApplied = appliedPromo ? appliedPromo.code : '';
    const combinedNotes = [
      timePrefix,
      computed.combinedNotes,
      appliedPromo ? `كود خصم: ${promoCodeApplied} (-${discountAmount} ج.م)` : '',
      manualTotal !== null ? `الإجمالي المتفق عليه: ${totalPrice} ج.م (تقدير القائمة: ${estimate} ج.م)` : ''
    ].filter(Boolean).join(' | ');

    const inserted = await client.query(
      `INSERT INTO bookings (
         booking_code, user_id, event_id, booking_type, custom_venue,
         wants_chairs, chair_style, chairs_count,
         wants_sound_system, sound_system_count,
         wants_photography, photography_price,
         party_title, requested_date, guest_count, client_name, client_phone, client_email, customer_notes, total_price,
         promo_code, discount_amount, payment_mode, deposit_percent,
         status, manager_note, decided_by, decided_at
       )
       VALUES ($1, $2, NULL, 'custom', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, ${decidedAtSql})
       RETURNING id, booking_code, party_title, to_char(requested_date, 'YYYY-MM-DD') AS requested_date,
                 guest_count, total_price::float8 AS total_price, promo_code, discount_amount::float8 AS discount_amount,
                 payment_mode, deposit_percent::float8 AS deposit_percent, status, created_at`,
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
        walkInEmail,
        combinedNotes,
        totalPrice,
        promoCodeApplied,
        discountAmount,
        paymentMode,
        depositPercent,
        initialStatus,
        managerNote,
        decidedBy
      ]
    );
    const booking = inserted.rows[0];
    await recordBookingDeposit(client, {
      bookingId: booking.id,
      userId,
      depositAmount,
      depositMethod,
      totalPrice
    });
    return booking;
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

  const isRgPackage = String(ev.category || '') === 'باقات رويال جيت';
  const needPhotography = !isRgPackage && Boolean(wantsPhotography);
  const photoPrice = needPhotography ? Number(ev.photography_price ?? PHOTOGRAPHY_DEFAULT_PRICE) : 0;
  const baseFinalPrice = Number(ev.price) + photoPrice;
  let appliedPromo = null;
  if (rawPromoCode) {
    const promoCheck = await evaluatePromoCode(client, { code: rawPromoCode, orderAmount: baseFinalPrice });
    if (!promoCheck.ok) {
      const err = new Error(promoCheck.error);
      err.status = promoCheck.status || 400;
      throw err;
    }
    appliedPromo = promoCheck;
    await client.query('UPDATE promo_codes SET used_count = used_count + 1 WHERE id = $1', [promoCheck.promoId]);
  }
  const finalPrice = appliedPromo ? appliedPromo.finalAmount : baseFinalPrice;
  const discountAmount = appliedPromo ? appliedPromo.discountAmount : 0;
  const promoCodeApplied = appliedPromo ? appliedPromo.code : '';
  const pkgPhotoNote = needPhotography ? `خدمة التصوير: نعم (+${photoPrice} ج.م)` : '';
  const pkgPromoNote = appliedPromo ? `كود خصم: ${promoCodeApplied} (-${discountAmount} ج.م)` : '';
  const pkgNotes = [pkgPhotoNote, pkgPromoNote, mergedNotes].filter(Boolean).join(' | ');

  const inserted = await client.query(
    `INSERT INTO bookings (
       booking_code, user_id, event_id, booking_type, wants_photography, photography_price,
       party_title, requested_date, guest_count, client_name, client_phone, client_email, customer_notes, total_price,
       promo_code, discount_amount, payment_mode, deposit_percent,
       status, manager_note, decided_by, decided_at
     )
     VALUES ($1, $2, $3, 'package', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, ${decidedAtSql})
     RETURNING id, booking_code, party_title, to_char(requested_date, 'YYYY-MM-DD') AS requested_date,
               guest_count, total_price::float8 AS total_price, promo_code, discount_amount::float8 AS discount_amount,
               payment_mode, deposit_percent::float8 AS deposit_percent, status, created_at`,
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
      walkInEmail,
      pkgNotes,
      finalPrice,
      promoCodeApplied,
      discountAmount,
      paymentMode,
      depositPercent,
      initialStatus,
      managerNote,
      decidedBy
    ]
  );
  const booking = inserted.rows[0];
  await recordBookingDeposit(client, {
    bookingId: booking.id,
    userId,
    depositAmount,
    depositMethod,
    totalPrice: finalPrice
  });
  return booking;
}

router.post('/bookings', requireRole('customer'), requireVisibility('client', 'booking'), async (req, res, next) => {
  const pool = getPool();
  let client = null;
  try {
    const vis = await getPortalVisibility(pool);
    const body = req.body || {};
    if (body.bookingType === 'custom' && !vis.client.custom_booking) {
      return res.status(403).json({ error: VISIBILITY_BLOCKED_MSG });
    }
    if (String(body.promoCode || '').trim() && !vis.client.promo_code) {
      return res.status(403).json({ error: VISIBILITY_BLOCKED_MSG });
    }
    client = await pool.connect();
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
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    if (client) client.release();
  }
});

router.get('/notifications', requireRole('customer', 'staff', 'manager'), requireVisibility('staff', 'notifications'), requireVisibility('client', 'my_bookings'), async (req, res, next) => {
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

router.post('/notifications/:id/read', requireRole('customer', 'staff', 'manager'), requireVisibility('staff', 'notifications'), requireVisibility('client', 'my_bookings'), async (req, res, next) => {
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

router.post('/notifications/read-all', requireRole('customer', 'staff', 'manager'), requireVisibility('staff', 'notifications'), requireVisibility('client', 'my_bookings'), async (req, res, next) => {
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

    if (decision === 'approved' && !(req.body && req.body.allowConflict === true)) {
      const targetRow = await client.query(
        `SELECT booking_type, custom_venue, to_char(requested_date, 'YYYY-MM-DD') AS requested_date
           FROM bookings WHERE id = $1`,
        [bookingId]
      );
      if (targetRow.rowCount && targetRow.rows[0].booking_type === 'custom' && targetRow.rows[0].custom_venue) {
        const { findVenueDateConflict } = require('./venues');
        const conflict = await findVenueDateConflict(client, {
          venueName: targetRow.rows[0].custom_venue,
          requestedDate: targetRow.rows[0].requested_date,
          excludeBookingId: bookingId
        });
        if (conflict) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            error: `هذا التاريخ (${targetRow.rows[0].requested_date}) محجوز بالفعل للقاعة (${targetRow.rows[0].custom_venue}) بالحجز ${conflict.booking_code}.`
          });
        }
      }
    }

    const updatedRes = await client.query(
      `UPDATE bookings
       SET status = $1, manager_note = $2, decided_by = $3, decided_at = now()
       WHERE id = $4
       RETURNING id, booking_code, user_id, party_title, booking_type, event_id, offer_id, status, manager_note`,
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

    if (decision === 'rejected' && booking.booking_type === 'ticket' && (booking.event_id || booking.offer_id)) {
      await notifyWaitlistForParty(client, {
        eventId: booking.event_id,
        offerId: booking.offer_id,
        partyTitle: booking.party_title
      });
    }

    await client.query('COMMIT');
    await recordAudit(pool, {
      actor: req.user,
      action: `booking.${decision}`,
      targetType: 'booking',
      targetId: booking.id,
      details: { bookingCode: booking.booking_code, note: cleanNote },
      ipAddress: req.ip
    });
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
    const managerRow = await pool.query(
      `SELECT id, username, full_name
       FROM users
       WHERE role = 'manager'
       ORDER BY id ASC
       LIMIT 1`
    );
    res.json({ staff: result.rows, manager: managerRow.rows[0] || null });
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
    if (!isPasswordValid(cleanPass)) {
      return res.status(400).json({ error: PASSWORD_ERROR });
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
    if (!isPasswordValid(cleanPass)) {
      return res.status(400).json({ error: PASSWORD_ERROR });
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

router.patch('/manager/staff/:id/name', requireRole('manager'), async (req, res, next) => {
  try {
    const staffId = Number(req.params.id);
    const cleanName = String((req.body && req.body.fullName) || '').trim();
    if (cleanName.length < 2 || cleanName.length > 60) {
      return res.status(400).json({ error: 'الاسم يجب أن يكون بين حرفين و60 حرفاً.' });
    }

    const pool = getPool();
    const updated = await pool.query(
      `UPDATE users
       SET full_name = $1
       WHERE id = $2 AND role = 'staff'
       RETURNING id, username, full_name`,
      [cleanName, staffId]
    );

    if (updated.rowCount === 0) {
      return res.status(404).json({ error: 'الموظف غير موجود.' });
    }

    return res.json({ staff: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.patch('/manager/profile/name', requireRole('manager'), async (req, res, next) => {
  try {
    const cleanName = String((req.body && req.body.fullName) || '').trim();
    if (cleanName.length < 2 || cleanName.length > 60) {
      return res.status(400).json({ error: 'الاسم يجب أن يكون بين حرفين و60 حرفاً.' });
    }

    const pool = getPool();
    const updated = await pool.query(
      `UPDATE users
       SET full_name = $1
       WHERE id = $2 AND role = 'manager'
       RETURNING id, username, full_name`,
      [cleanName, req.user.id]
    );

    if (updated.rowCount === 0) {
      return res.status(404).json({ error: 'حساب المدير غير موجود.' });
    }

    return res.json({ manager: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// Staff APIs
router.get('/staff/bookings', requireRole('staff', 'manager'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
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
router.post('/staff/bookings', requireRole('staff', 'manager'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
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
router.post('/staff/bookings/:id/decision', requireRole('staff', 'manager'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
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
    if (decision === 'approved' && !(req.body && req.body.allowConflict === true)) {
      const targetRow = await client.query(
        `SELECT booking_type, custom_venue, to_char(requested_date, 'YYYY-MM-DD') AS requested_date
           FROM bookings WHERE id = $1`,
        [bookingId]
      );
      if (targetRow.rowCount && targetRow.rows[0].booking_type === 'custom' && targetRow.rows[0].custom_venue) {
        const { findVenueDateConflict } = require('./venues');
        const conflict = await findVenueDateConflict(client, {
          venueName: targetRow.rows[0].custom_venue,
          requestedDate: targetRow.rows[0].requested_date,
          excludeBookingId: bookingId
        });
        if (conflict) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            error: `هذا التاريخ (${targetRow.rows[0].requested_date}) محجوز بالفعل للقاعة (${targetRow.rows[0].custom_venue}) بالحجز ${conflict.booking_code}.`
          });
        }
      }
    }
    const updatedRes = await client.query(
      `UPDATE bookings
       SET status = $1, manager_note = $2, decided_by = $3, decided_at = now()
       WHERE id = $4
       RETURNING id, booking_code, user_id, party_title, booking_type, event_id, offer_id, status, manager_note`,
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
    await recordAudit(pool, {
      actor: req.user,
      action: `booking.${decision}`,
      targetType: 'booking',
      targetId: booking.id,
      details: { bookingCode: booking.booking_code, note: cleanNote },
      ipAddress: req.ip
    });
    return res.json({ booking });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.post('/staff/bookings/:id/passes', requireRole('staff', 'manager'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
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
router.get('/passes/:id/qr.png', requireRole('customer', 'staff', 'manager'), requireVisibility('staff', 'qr', { anyOf: [['staff', 'qr'], ['staff', 'bookings']] }), requireVisibility('client', 'my_bookings'), async (req, res, next) => {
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

router.get('/passes/:id/pdf', requireRole('customer', 'staff', 'manager'), requireVisibility('staff', 'qr', { anyOf: [['staff', 'qr'], ['staff', 'bookings']] }), requireVisibility('client', 'my_bookings'), async (req, res, next) => {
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
router.post('/passes/verify', requireRole('staff', 'manager'), requireVisibility('staff', 'qr'), async (req, res, next) => {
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

router.get('/crm/tasks', requireRole('manager', 'staff'), requireVisibility('staff', 'crm'), async (req, res, next) => {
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

router.patch('/crm/tasks/:id/staff-update', requireRole('staff', 'manager'), requireVisibility('staff', 'crm'), async (req, res, next) => {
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
// The CRM sheet's row button ("تحميل PDF") links here: an English one-page
// summary of one CRM task. Managers may download any task; a staff member only
// a task assigned to them.
router.get('/crm/tasks/:id/summary-pdf', requireRole('manager', 'staff'), requireVisibility('staff', 'crm'), async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId) || taskId <= 0) {
      return res.status(400).json({ error: 'معرف المهمة غير صالح.' });
    }
    const pool = getPool();
    const result = await pool.query(
      `SELECT ${CRM_SELECT_COLS}
       FROM crm_tasks t
       LEFT JOIN users s ON s.id = t.assigned_staff_id
       LEFT JOIN users m ON m.id = t.created_by
       WHERE t.id = $1`,
      [taskId]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'المهمة غير موجودة.' });
    }
    const row = result.rows[0];
    if (req.user.role === 'staff' && String(row.assigned_staff_id) !== String(req.user.id)) {
      return res.status(403).json({ error: 'غير مصرح لك بتحميل مهمة مسندة لموظف آخر.' });
    }
    const pdfBuffer = await buildCrmTaskSummaryPdf(row);
    const fileCode = String(row.customer_code || row.id).replace(/[^A-Za-z0-9_-]+/g, '-');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="layalin-crm-${fileCode}.pdf"`);
    return res.send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
});

router.get('/bookings/:id/summary-pdf', requireRole('customer', 'staff', 'manager'), requireVisibility('client', 'my_bookings'), async (req, res, next) => {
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

router.get('/events/:id/summary-pdf', requireRole('manager', 'staff'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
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
// Draft PDFs — the request being typed, before anything is saved
// ============================================================================
// Both routes below only read (price settings, the chosen package) and answer with
// a PDF buffer. No booking, event or payment row is written.

function draftDepositFields(body) {
  const raw = body ? body.depositAmount : undefined;
  let amount = 0;
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const value = Number(raw);
    if (Number.isFinite(value) && value > 0) amount = Math.round(value * 100) / 100;
  }
  const method = DEPOSIT_METHODS.includes(String((body && body.depositMethod) || '').trim())
    ? String(body.depositMethod).trim()
    : '';
  return { depositAmount: amount, depositMethod: amount > 0 ? method : '' };
}

router.post('/pdf/booking-draft', async (req, res, next) => {
  try {
    const body = req.body || {};
    const mode = body.bookingType === 'custom' ? 'custom' : 'package';
    const pool = getPool();
    const priceSettings = await pricing.getPriceSettings(pool);
    const guests = Number(body.guestCount) || 0;
    const wantChairs = Boolean(body.wantsChairs);
    const wantSound = Boolean(body.wantsSoundSystem);
    const wantPhoto = Boolean(body.wantsPhotography);
    const { depositAmount, depositMethod } = draftDepositFields(body);

    const base = {
      booking_code: 'DRAFT',
      status: 'draft',
      party_title: String(body.partyTitle || '').trim(),
      customer_name: String(body.customerName || '').trim(),
      customer_phone: String(body.customerPhone || '').trim(),
      requested_date: String(body.requestedDate || '').trim(),
      time_slot: String(body.timeSlot || '').trim(),
      guest_count: guests,
      deposit_amount: depositAmount,
      deposit_method: depositMethod
    };

    let draft;
    if (mode === 'custom') {
      const venue = String(body.customVenue || '').trim();
      await loadVenuePrices(getPool());
      const mergedNotes = [String(body.customerName || '').trim()
        ? `العميل: ${String(body.customerName).trim()}${body.customerPhone ? ` (${String(body.customerPhone).trim()})` : ''}`
        : '', String(body.customerNotes || '').trim()].filter(Boolean).join(' | ');
      const computed = computeCustomBookingTotals({
        venue,
        durationPackage: body.customDurationPackage,
        guests,
        coffeeBreakId: body.customCoffeeBreakId,
        mealId: body.customMealId,
        equipmentIds: body.customEquipmentIds,
        needChairs: wantChairs,
        chairStyle: body.chairStyle,
        chairsCount: body.chairsCount,
        needSound: wantSound,
        soundCount: body.soundSystemCount,
        needPhotography: wantPhoto,
        priceSettings,
        mergedNotes
      });
      draft = Object.assign({}, base, {
        booking_type: 'custom',
        custom_venue: venue || 'غير محدد',
        wants_chairs: wantChairs,
        chair_style: computed.cleanChairStyle,
        chairs_count: computed.numChairs,
        wants_sound_system: wantSound,
        sound_system_count: computed.numSound,
        wants_photography: wantPhoto,
        photography_price: computed.photoPrice,
        total_price: computed.totalPrice,
        customer_notes: computed.combinedNotes
      });
    } else {
      const eventId = Number(body.eventId);
      let ev = null;
      if (Number.isInteger(eventId) && eventId > 0) {
        const result = await pool.query(
          `SELECT id, title, category, venue_name, capacity, chairs_count, price::float8 AS price,
                  photography_price::float8 AS photography_price, description, time_slot
           FROM events WHERE id = $1`,
          [eventId]
        );
        ev = result.rows[0] || null;
      }
      const isRgPackage = String((ev && ev.category) || '') === 'باقات رويال جيت';
      const photoPrice = !isRgPackage && wantPhoto
        ? Number(ev && ev.photography_price != null ? ev.photography_price : priceSettings.photography)
        : 0;
      draft = Object.assign({}, base, {
        booking_type: 'package',
        event_title: ev ? ev.title : 'باقة',
        event_category: ev ? ev.category : '',
        event_chairs_count: ev ? ev.chairs_count : 0,
        event_description: ev ? ev.description : '',
        venue_name: ev ? ev.venue_name : '',
        time_slot: base.time_slot || (ev && ev.time_slot ? ev.time_slot : ''),
        wants_photography: !isRgPackage && wantPhoto,
        photography_price: photoPrice,
        total_price: Number(ev ? ev.price : 0) + photoPrice,
        customer_notes: String(body.customerNotes || '').trim()
      });
    }

    const pdfBuffer = await buildBookingSummaryPdf(draft);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="layalin-request-draft.pdf"');
    return res.send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
});

router.post('/pdf/offer-draft', requireRole('manager', 'staff'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const draftOffer = {
      title: String(body.title || '').trim() || 'عرض باقة جديد',
      venue_name: String(body.venueName || '').trim(),
      category: String(body.category || '').trim(),
      capacity: Number(body.capacity) || 0,
      chairs_count: Number(body.chairsCount) || 0,
      time_slot: String(body.timeSlot || '').trim() || 'حسب الاتفاق',
      photography_price: Number(body.photographyPrice) || 0,
      price: Number(body.price) || 0,
      description: String(body.description || '').trim()
    };
    const pdfBuffer = await buildOfferSummaryPdf(draftOffer, { draft: true });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="layalin-offer-draft.pdf"');
    return res.send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
});

// Periods already used by a saved package feed the time picker in the request forms.
router.get('/time-slots', async (_req, res, next) => {
  try {
    const pool = getPool();
    const result = await pool.query(
      `SELECT DISTINCT btrim(time_slot) AS slot
       FROM events
       WHERE time_slot IS NOT NULL AND btrim(time_slot) <> ''
       ORDER BY slot
       LIMIT 40`
    );
    return res.json({ slots: result.rows.map((row) => row.slot) });
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// Email Center (Manager & Staff can send to Registered Users OR New Email)
// ============================================================================
router.get('/emails/recipients', requireRole('manager', 'staff'), requireVisibility('staff', 'email'), async (_req, res, next) => {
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

router.post('/emails/send', requireRole('manager', 'staff'), requireVisibility('staff', 'email'), async (req, res, next) => {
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
    } catch (deliveryErr) {
      delivery = {
        sent: false,
        status: 'failed',
        transport: deliveryErr.transport || null,
        info: deliveryErr.message || 'فشل الإرسال عبر خادم SMTP',
        providerDetail: deliveryErr.providerDetail || deliveryErr.smtpDetail || null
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

    const smtpCfg = getSmtpConfig();
    const activeDelivery = getDeliveryStatus();
    return res.status(201).json({
      email: saved.rows[0],
      transport: delivery.transport || activeDelivery.transport,
      delivery: {
        transport: delivery.transport || activeDelivery.transport,
        configured: activeDelivery.configured,
        from: activeDelivery.from || null,
        problem: activeDelivery.problem,
        providerDetail: delivery.providerDetail || null
      },
      smtpConfigured: smtpCfg.enabled,
      smtp: {
        configured: smtpCfg.enabled,
        host: smtpCfg.host || null,
        port: smtpCfg.port,
        from: smtpCfg.from,
        missing: smtpCfg.missing,
        placeholders: smtpCfg.placeholders,
        problem: smtpCfg.enabled ? null : notConfiguredMessage(smtpCfg)
      },
      sent: delivery.sent,
      info: delivery.info
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/bookings/:id/paymob-deposit', requireRole('customer'), requireVisibility('client', 'booking'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ error: 'معرف الحجز غير صالح.' });
    }
    const pool = getPool();
    const resBooking = await pool.query(
      `SELECT id, booking_code, user_id, party_title, total_price::float8 AS total_price,
              payment_mode, deposit_percent::float8 AS deposit_percent, status
         FROM bookings
        WHERE id = $1 AND user_id = $2`,
      [bookingId, req.user.id]
    );
    if (!resBooking.rowCount) return res.status(404).json({ error: 'الحجز غير موجود.' });
    const booking = resBooking.rows[0];
    if (booking.status === 'rejected') {
      return res.status(400).json({ error: 'لا يمكن الدفع لحجز مرفوض.' });
    }

    const paidRes = await pool.query(
      `SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END), 0)::float8 AS paid
         FROM payments WHERE booking_id = $1`,
      [booking.id]
    );
    const alreadyPaid = Number((paidRes.rows[0] && paidRes.rows[0].paid) || 0);
    const remaining = Math.max(0, Math.round((Number(booking.total_price) - alreadyPaid) * 100) / 100);
    if (remaining <= 0) {
      return res.status(400).json({ error: 'الحجز مسدد بالكامل بالفعل.' });
    }

    const mode = (req.body && req.body.mode) || booking.payment_mode || 'deposit';
    const pct = Number(booking.deposit_percent || 30);
    const amountToPay = mode === 'deposit' && alreadyPaid === 0
      ? Math.max(1, Math.round(((Number(booking.total_price) * pct) / 100) * 100) / 100)
      : remaining;

    if (!paymob.isConfigured()) {
      return res.status(503).json({
        error: 'بوابة الدفع الإلكتروني Paymob غير مفعلة حالياً.',
        amountToPay,
        remaining,
        provider: paymob.providerStatus()
      });
    }

    const baseUrl = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
    const intention = await paymob.createIntention({
      amountEgp: amountToPay,
      merchantOrderId: `BK-${booking.booking_code}-${Date.now()}`,
      itemName: mode === 'deposit' ? `عربون حجز ${booking.party_title}` : `سداد حجز ${booking.party_title}`,
      customer: {
        fullName: req.user.full_name || req.user.username,
        email: req.user.email || 'guest@layalin.local',
        phone: req.user.phone || '01000000000'
      },
      notificationUrl: `${baseUrl}/api/webhooks/paymob`,
      redirectionUrl: `${baseUrl}/?bookingPaid=${encodeURIComponent(booking.booking_code)}`
    });

    return res.json({
      ok: true,
      amountToPay,
      remainingAfterPayment: Math.max(0, Math.round((remaining - amountToPay) * 100) / 100),
      checkoutUrl: intention.checkoutUrl,
      intentionId: intention.intentionId
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/manager/audit-logs', requireRole('manager'), async (req, res, next) => {
  try {
    const page = await listAuditLogs(getPool(), {
      limit: req.query.limit,
      action: req.query.action,
      cursor: req.query.cursor
    });
    return res.json({ logs: page.items, pagination: page.pagination });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// Cancellation & Refund Policy
// ---------------------------------------------------------------------------
router.get('/cancellation-policy', async (_req, res, next) => {
  try {
    const policy = await cancellation.getCancellationPolicy(getPool());
    return res.json({ policy });
  } catch (err) {
    return next(err);
  }
});

router.put('/manager/cancellation-policy', requireRole('manager'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const policy = await cancellation.updateCancellationPolicy(getPool(), {
      deadlineHours: body.deadlineHours,
      refundPercent: body.refundPercent,
      lateRefundPercent: body.lateRefundPercent
    });
    await recordAudit(getPool(), {
      actor: req.user,
      action: 'cancellation_policy.update',
      targetType: 'app_settings',
      targetId: null,
      details: policy,
      ipAddress: req.ip
    });
    return res.json({ policy });
  } catch (err) {
    return next(err);
  }
});

router.post('/bookings/:id/cancel', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await cancellation.cancelBookingWithPolicy(client, {
      bookingId: req.params.id,
      actor: req.user,
      reason: req.body && req.body.reason
    });
    await recordAudit(client, {
      actor: req.user,
      action: 'booking.cancel',
      targetType: 'booking',
      targetId: result.bookingId,
      details: {
        bookingCode: result.bookingCode,
        refundPercent: result.refund.refundPercent,
        refundAmount: result.refund.refundAmount,
        deactivatedPasses: result.deactivatedPasses
      },
      ipAddress: req.ip
    });
    await client.query('COMMIT');
    return res.json(result);
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------------
// Referral & Loyalty Points
// ---------------------------------------------------------------------------
router.get('/loyalty/me', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  try {
    const profile = await loyalty.getLoyaltyProfile(getPool(), req.user.id);
    return res.json(profile);
  } catch (err) {
    return next(err);
  }
});

router.post('/loyalty/validate-referral', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const result = await loyalty.validateReferralCode(getPool(), {
      code: body.code,
      currentUserId: req.user.id,
      orderAmount: body.orderAmount
    });
    return res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

// Exposed for the tests so they can prove the draft PDF and the saved booking use
// the same money math.
router.computeCustomBookingTotals = computeCustomBookingTotals;
router.registerEquipmentPrices = registerEquipmentPrices;
router.registerVenuePrices = registerVenuePrices;
router.loadVenuePrices = loadVenuePrices;
router.loadEquipmentPrices = loadEquipmentPrices;

module.exports = router;
module.exports.computeCustomBookingTotals = computeCustomBookingTotals;
module.exports.registerEquipmentPrices = registerEquipmentPrices;
module.exports.loadEquipmentPrices = loadEquipmentPrices;
module.exports.registerVenuePrices = registerVenuePrices;
module.exports.loadVenuePrices = loadVenuePrices;
module.exports.activeVenueNames = activeVenueNames;
