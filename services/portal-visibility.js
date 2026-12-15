'use strict';

const PORTAL_VISIBILITY_KEY = 'portal_visibility';

const DEFAULT_VISIBILITY = Object.freeze({
  staff: Object.freeze({
    bookings: true,
    qr: true,
    offers: true,
    crm: true,
    quotes: true,
    quote_orders: true,
    reports: true,
    notifications: true,
    email: true,
    tickets: true
  }),
  client: Object.freeze({
    gallery: true,
    party_offers: true,
    booking: true,
    custom_booking: true,
    promo_code: true,
    my_bookings: true,
    reviews: true
  })
});

function validationError(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cloneDefaults() {
  return {
    staff: Object.assign({}, DEFAULT_VISIBILITY.staff),
    client: Object.assign({}, DEFAULT_VISIBILITY.client)
  };
}

/** Merge raw visibility flags over defaults, ignoring unknown keys or non-booleans. */
function mergeVisibility(raw, base) {
  const out = base
    ? { staff: Object.assign({}, base.staff), client: Object.assign({}, base.client) }
    : cloneDefaults();
  if (!isPlainObject(raw)) return out;

  for (const group of ['staff', 'client']) {
    if (!isPlainObject(raw[group])) continue;
    for (const key of Object.keys(DEFAULT_VISIBILITY[group])) {
      if (typeof raw[group][key] === 'boolean') {
        out[group][key] = raw[group][key];
      }
    }
  }
  return out;
}

/** Validate a manager patch payload ({ staff?: {...}, client?: {...} }). */
function validateVisibilityPatch(body) {
  if (!isPlainObject(body)) {
    throw validationError('بيانات إعدادات الظهور غير صالحة.');
  }

  const patch = {};
  const allowedGroups = ['staff', 'client'];
  for (const group of Object.keys(body)) {
    if (!allowedGroups.includes(group)) {
      throw validationError(`مجموعة غير معروفة: ${group}`);
    }
    const groupObj = body[group];
    if (!isPlainObject(groupObj)) {
      throw validationError(`قيم مجموعة ${group} يجب أن تكون كائناً.`);
    }
    patch[group] = {};
    for (const [key, val] of Object.entries(groupObj)) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_VISIBILITY[group], key)) {
        throw validationError(`مفتاح غير معروف في ${group}: ${key}`);
      }
      if (typeof val !== 'boolean') {
        throw validationError(`قيمة ${group}.${key} لازم تكون true أو false.`);
      }
      patch[group][key] = val;
    }
  }

  if (!patch.staff && !patch.client) {
    throw validationError('لا توجد إعدادات ظهور لتحديثها.');
  }
  return patch;
}

async function getPortalVisibility(db) {
  const res = await db.query(
    'SELECT value FROM app_settings WHERE key = $1 LIMIT 1',
    [PORTAL_VISIBILITY_KEY]
  );
  if (res.rowCount === 0 || !res.rows[0].value) {
    return cloneDefaults();
  }
  try {
    const parsed = JSON.parse(res.rows[0].value);
    return mergeVisibility(parsed);
  } catch (_err) {
    return cloneDefaults();
  }
}

async function savePortalVisibility(db, body) {
  const patch = validateVisibilityPatch(body);
  const current = await getPortalVisibility(db);
  const next = mergeVisibility(patch, current);

  await db.query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [PORTAL_VISIBILITY_KEY, JSON.stringify(next)]
  );
  return next;
}

module.exports = {
  PORTAL_VISIBILITY_KEY,
  DEFAULT_VISIBILITY,
  mergeVisibility,
  validateVisibilityPatch,
  getPortalVisibility,
  savePortalVisibility
};
