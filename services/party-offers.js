'use strict';

/**
 * Party offers: a ticketed party with a venue, a date and time, the audience it
 * is open to, a ticket price and a photo.
 *
 * The photo follows the same path as the rest of the app: a base64 data URL is
 * validated here and written to photos/uploads (served at /photos/...), or sent
 * to Cloudinary when it is configured. Either way the URL survives a restart.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { getCloudinaryConfig, uploadImageToCloudinary, deleteImageFromCloudinary } = require('./cloudinary');

const UPLOAD_DIR = path.join(__dirname, '..', 'photos', 'uploads');
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;

const ALLOWED_IMAGE_EXTS = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
};

const AUDIENCES = ['mixed', 'girls', 'boys', 'families'];

const AUDIENCE_LABELS = {
  mixed: { ar: 'للأولاد والبنات', en: 'Boys and girls' },
  girls: { ar: 'بنات بس', en: 'Girls only' },
  boys: { ar: 'أولاد بس', en: 'Boys only' },
  families: { ar: 'عائلات بس', en: 'Families only' }
};

const MAX_TICKET_PRICE = 10000000;

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

// One place that turns a base64 data URL into a stored image, so the party
// offers and the home-page gallery share the same size and type checks.
async function saveImageDataUrl(imageData, prefix) {
  const raw = String(imageData || '').trim();
  const match = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw badRequest('صيغة الصورة غير صالحة. ارفع صورة بصيغة JPG أو PNG أو WEBP.');
  }

  const mime = match[1].toLowerCase();
  const ext = ALLOWED_IMAGE_EXTS[mime] || 'jpg';
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
    throw badRequest('حجم الصورة يجب أن لا يتجاوز 6 ميجابايت.');
  }

  if (getCloudinaryConfig().enabled) {
    return uploadImageToCloudinary(raw);
  }

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const filename = `${prefix || 'img'}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
  return `/photos/uploads/${filename}`;
}

function saveOfferImage(imageData) {
  return saveImageDataUrl(imageData, 'party');
}

function normalizeDate(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw badRequest('اختر تاريخ الحفلة.');
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) {
    throw badRequest('تاريخ الحفلة غير صالح.');
  }
  return iso;
}

function normalizeTime(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) throw badRequest('اختر ميعاد الحفلة.');
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) throw badRequest('ميعاد الحفلة غير صالح.');
  return `${match[1]}:${match[2]}:00`;
}

/**
 * Validate what the form sent. `partial` skips the fields the caller did not
 * include, so a manager can change just the ticket price.
 */
function validateOfferInput(body, { partial = false } = {}) {
  const data = body || {};
  const out = {};

  if (!partial || data.venueName !== undefined) {
    const venueName = String(data.venueName || '').trim();
    if (venueName.length < 2) throw badRequest('اكتب اسم المكان.');
    out.venueName = venueName.slice(0, 160);
  }

  if (!partial || data.eventDate !== undefined) {
    out.eventDate = normalizeDate(data.eventDate);
  }

  if (!partial || data.eventTime !== undefined) {
    out.eventTime = normalizeTime(data.eventTime);
  }

  if (!partial || data.audience !== undefined) {
    const audience = String(data.audience || '').trim();
    if (!AUDIENCES.includes(audience)) {
      throw badRequest('اختر نوع الجمهور: للأولاد والبنات، بنات بس، أولاد بس، أو عائلات بس.');
    }
    out.audience = audience;
  }

  if (!partial || data.ticketPrice !== undefined) {
    const price = Number(data.ticketPrice);
    if (!Number.isFinite(price) || price < 0 || price > MAX_TICKET_PRICE) {
      throw badRequest('سعر التذكرة غير صالح.');
    }
    out.ticketPrice = Math.round(price * 100) / 100;
  }

  // The manager's ceiling on how many tickets this party may sell. Empty or 0
  // means "no extra ceiling"; a party offer has no capacity of its own, so that
  // leaves it open, and an events row still cannot pass its capacity.
  if (!partial || data.ticketLimit !== undefined) {
    const raw = data.ticketLimit;
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      out.ticketLimit = 0;
    } else {
      const limit = Number(raw);
      if (!Number.isInteger(limit) || limit < 0) {
        throw badRequest('الحد الأقصى للتذاكر لازم يكون رقم صحيح (سيبه فاضي أو 0 يعني بدون حد إضافي).');
      }
      out.ticketLimit = limit;
    }
  }

  if (data.imageData) out.imageData = data.imageData;
  else if (data.imageUrl) {
    const imageUrl = String(data.imageUrl).trim();
    if (!/^\/(photos|images)\/[a-zA-Z0-9._\-\s/]+$/.test(imageUrl) || imageUrl.includes('..')) {
      throw badRequest('رابط الصورة غير صالح.');
    }
    out.imageUrl = imageUrl;
  }

  if (!partial && !out.imageData && !out.imageUrl) {
    throw badRequest('ارفع صورة للحفلة.');
  }

  return out;
}

function shapeOffer(row) {
  if (!row) return null;
  const audience = AUDIENCE_LABELS[row.audience] || { ar: row.audience, en: row.audience };
  const date = String(row.event_date).slice(0, 10);
  const time = String(row.event_time).slice(0, 5);
  return {
    id: Number(row.id),
    venueName: row.venue_name,
    eventDate: date,
    eventTime: time,
    eventAt: `${date}T${time}`,
    audience: row.audience,
    audienceAr: audience.ar,
    audienceEn: audience.en,
    ticketPrice: Number(row.ticket_price),
    ticketLimit: Number(row.ticket_limit) || 0,
    // sold is only present on the list query; on a single row it is unknown.
    sold: row.sold === undefined ? null : Number(row.sold) || 0,
    remaining: row.sold === undefined
      ? null
      : (Number(row.ticket_limit) > 0
        ? Math.max(0, Number(row.ticket_limit) - (Number(row.sold) || 0))
        : null),
    imageUrl: row.image_url || '',
    isActive: row.is_active,
    createdBy: row.created_by === null ? null : Number(row.created_by),
    createdAt: row.created_at
  };
}

const OFFER_COLUMNS = `id, venue_name, to_char(event_date, 'YYYY-MM-DD') AS event_date,
  event_time, audience, ticket_price::float8 AS ticket_price, ticket_limit, image_url, is_active,
  created_by, created_at`;

async function removeOfferImage(imageUrl) {
  const url = String(imageUrl || '');
  if (!url) return;
  if (/^https?:\/\/res\.cloudinary\.com\//i.test(url)) {
    await deleteImageFromCloudinary(url);
    return;
  }
  if (!url.startsWith('/photos/uploads/')) return;
  const name = path.basename(url);
  if (!/^offer-[A-Za-z0-9.\-]+$/.test(name)) return;
  try {
    fs.unlinkSync(path.join(UPLOAD_DIR, name));
  } catch (_err) {
    // Already gone.
  }
}

module.exports = {
  AUDIENCES,
  AUDIENCE_LABELS,
  MAX_UPLOAD_BYTES,
  OFFER_COLUMNS,
  saveImageDataUrl,
  saveOfferImage,
  removeOfferImage,
  validateOfferInput,
  shapeOffer
};
