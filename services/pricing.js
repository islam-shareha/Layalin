'use strict';

/**
 * Manager-editable prices for the extras a booking can add.
 *
 * The customer form shows these numbers and the server-side total uses the same
 * rows, so the price on screen is always the price charged. Existing bookings
 * keep the amounts stored on the booking row; only new bookings read this table.
 */

const CHAIR_STYLES = [
  'كراسي شيفاري ذهبي',
  'كراسي أبيض مبطن',
  'كراسي VIP لاونج',
  'كراسي مسرح / مؤتمرات',
  'كراسي حرف L',
  'كراسي حرف V',
  'كراسي حرف W'
];

const DEFAULT_PRICES = {
  photography: 2000,
  soundSystem: 2500,
  chairs: {
    'كراسي شيفاري ذهبي': 60,
    'كراسي أبيض مبطن': 50,
    'كراسي VIP لاونج': 85,
    'كراسي مسرح / مؤتمرات': 40,
    'كراسي حرف L': 65,
    'كراسي حرف V': 65,
    'كراسي حرف W': 70
  }
};

const KEY_PHOTOGRAPHY = 'photography';
const KEY_SOUND_SYSTEM = 'sound_system';
const CHAIR_KEY_PREFIX = 'chair:';
const MAX_PRICE = 1000000;

function chairKey(style) {
  return `${CHAIR_KEY_PREFIX}${style}`;
}

function defaultPriceSettings() {
  return {
    photography: DEFAULT_PRICES.photography,
    soundSystem: DEFAULT_PRICES.soundSystem,
    chairs: Object.assign({}, DEFAULT_PRICES.chairs)
  };
}

function shapeSettings(settings) {
  return {
    photography: settings.photography,
    soundSystem: settings.soundSystem,
    chairs: Object.keys(settings.chairs).map((style) => ({ style, price: settings.chairs[style] }))
  };
}

/**
 * Chair types are rows in price_settings (key `chair:<name>`), so the manager
 * owns the list: a rename is a key change and a new type is a new row. Bookings
 * keep the chair name they were saved with, so old rows never change.
 */
function normalizeChairStyle(raw, label = 'اسم نوع الكراسي') {
  const name = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!name) throw badPrice(`يرجى إدخال ${label}.`);
  if (name.length > 80) throw badPrice(`${label} طويل جداً.`);
  if (name.includes(':')) throw badPrice(`${label} لا يمكن أن يحتوي على النقطتين.`);
  return name;
}

async function getPriceSettings(db) {
  const settings = defaultPriceSettings();
  const chairsFromDb = {};
  const res = await db.query('SELECT key, amount::float8 AS amount FROM price_settings');
  for (const row of res.rows) {
    const amount = Number(row.amount);
    if (!Number.isFinite(amount)) continue;
    if (row.key === KEY_PHOTOGRAPHY) {
      settings.photography = amount;
    } else if (row.key === KEY_SOUND_SYSTEM) {
      settings.soundSystem = amount;
    } else if (row.key.startsWith(CHAIR_KEY_PREFIX)) {
      const style = row.key.slice(CHAIR_KEY_PREFIX.length).trim();
      if (style) chairsFromDb[style] = amount;
    }
  }
  // Once the manager has chair rows, those are the list; the built-in names are
  // only the seed used before the first save.
  if (Object.keys(chairsFromDb).length > 0) settings.chairs = chairsFromDb;
  return settings;
}

function badPrice(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function parsePrice(raw, label) {
  if (raw === undefined) return null;
  if (raw === null || String(raw).trim() === '') {
    throw badPrice(`يرجى إدخال ${label}.`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw badPrice(`سعر ${label} يجب أن يكون رقماً صحيحاً غير سالب.`);
  }
  if (value > MAX_PRICE) {
    throw badPrice(`سعر ${label} أكبر من الحد المسموح.`);
  }
  const rounded = Math.round(value * 100) / 100;
  if (Math.abs(value - rounded) > 1e-9) {
    throw badPrice(`سعر ${label} يجب ألا يزيد عن رقمين عشريين.`);
  }
  return rounded;
}

/**
 * Turns a PUT body into the rows to upsert. Unknown chair styles are rejected so
 * a typo cannot create a price row nothing ever reads.
 */
function parsePriceSettingsPayload(body) {
  const payload = body || {};
  const updates = [];

  const photography = parsePrice(payload.photography, 'خدمة التصوير');
  if (photography !== null) updates.push({ key: KEY_PHOTOGRAPHY, amount: photography });

  const soundSystem = parsePrice(payload.soundSystem, 'الساوند سيستيم');
  if (soundSystem !== null) updates.push({ key: KEY_SOUND_SYSTEM, amount: soundSystem });

  const chairs = payload.chairs;
  if (chairs !== undefined && chairs !== null) {
    if (typeof chairs !== 'object' || Array.isArray(chairs)) {
      throw badPrice('صيغة أسعار الكراسي غير صحيحة.');
    }
    for (const [rawStyle, raw] of Object.entries(chairs)) {
      const style = normalizeChairStyle(rawStyle);
      const amount = parsePrice(raw, `الكراسي (${style})`);
      if (amount !== null) updates.push({ key: chairKey(style), amount });
    }
  }

  if (updates.length === 0) {
    throw badPrice('لا توجد أسعار للتحديث.');
  }
  return updates;
}

async function savePriceSettings(db, body, userId = null) {
  const updates = parsePriceSettingsPayload(body);
  for (const update of updates) {
    await db.query(
      `INSERT INTO price_settings (key, amount, updated_at, updated_by)
       VALUES ($1, $2, now(), $3)
       ON CONFLICT (key) DO UPDATE
         SET amount = EXCLUDED.amount, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [update.key, update.amount, userId]
    );
  }
  return getPriceSettings(db);
}

async function renameChairStyle(db, from, to) {
  const oldName = normalizeChairStyle(from, 'اسم نوع الكراسي الحالي');
  const newName = normalizeChairStyle(to, 'اسم نوع الكراسي الجديد');
  if (oldName === newName) return getPriceSettings(db);
  const existing = await db.query('SELECT key FROM price_settings WHERE key = $1', [chairKey(newName)]);
  if (existing.rowCount > 0) throw badPrice('فيه نوع كراسي بنفس الاسم بالفعل.');
  const res = await db.query('UPDATE price_settings SET key = $1 WHERE key = $2', [chairKey(newName), chairKey(oldName)]);
  if (res.rowCount === 0) throw badPrice('نوع الكراسي اللي بتحاول تعدله مش موجود.');
  return getPriceSettings(db);
}

module.exports = {
  CHAIR_STYLES,
  DEFAULT_PRICES,
  MAX_PRICE,
  chairKey,
  normalizeChairStyle,
  renameChairStyle,
  defaultPriceSettings,
  shapeSettings,
  getPriceSettings,
  parsePriceSettingsPayload,
  savePriceSettings
};
