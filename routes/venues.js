'use strict';

/**
 * The venue / hall options behind every «القاعة / الكافيه» dropdown.
 *
 * The list used to be hardcoded in the home page, the staff page, the manager
 * page and the Royal Gate quote builder. It now lives in the venues table: the
 * manager adds, renames and deletes rows here, and the booking forms, the
 * offers and the quote builder all read the same list.
 *
 * A delete only flips is_active: the venue leaves every dropdown, but the
 * bookings, offers and PDFs that already name it keep their text, and the
 * quote math keeps its prices.
 */

const express = require('express');
const { getPool } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { recordAudit } = require('../services/audit');
const { registerVenuePrices } = require('./api');

const router = express.Router();

const VENUE_SELECT = `
  id, name, capacity, price_half, price_full,
  pkg450_half, pkg450_full, pkg650_half, pkg650_full,
  sort_order, is_active
`;

function cleanName(value) {
  return String(value == null ? '' : value).trim().replace(/\s+/g, ' ');
}

function parseCapacity(value) {
  if (value === null || value === undefined || String(value).trim() === '') return { ok: true, value: null };
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 100000) return { ok: false };
  return { ok: true, value: n };
}

function parsePrice(value) {
  if (value === null || value === undefined || String(value).trim() === '') return { ok: true, value: 0 };
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 10000000) return { ok: false };
  return { ok: true, value: Math.round(n * 100) / 100 };
}

async function loadAll(pool) {
  const rows = await pool.query(`SELECT ${VENUE_SELECT} FROM venues ORDER BY sort_order, id`);
  registerVenuePrices(rows.rows);
  return rows.rows;
}

// ---------------------------------------------------------------------------
// The list every dropdown reads. Public: customers book from the home page.
// ---------------------------------------------------------------------------
router.get('/venues', async (req, res, next) => {
  try {
    const rows = await getPool().query(
      `SELECT ${VENUE_SELECT} FROM venues WHERE is_active ORDER BY sort_order, id`
    );
    registerVenuePrices(rows.rows);
    return res.json({ venues: rows.rows });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// The manager's own view: inactive rows included, so a deleted venue can come
// back instead of being retyped.
// ---------------------------------------------------------------------------
router.get('/manager/venues', requireRole('manager'), async (req, res, next) => {
  try {
    const venues = await loadAll(getPool());
    return res.json({ venues });
  } catch (err) {
    return next(err);
  }
});

router.post('/manager/venues', requireRole('manager'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = cleanName(body.name);
    if (!name || name.length < 2 || name.length > 120) {
      return res.status(400).json({ error: 'اكتب اسم المكان أو القاعة (حرفين على الأقل).' });
    }
    const capacity = parseCapacity(body.capacity);
    if (!capacity.ok) {
      return res.status(400).json({ error: 'سعة المكان لازم تكون رقم صحيح (أو تسيبها فاضية).' });
    }
    const priceHalf = parsePrice(body.priceHalf);
    const priceFull = parsePrice(body.priceFull);
    if (!priceHalf.ok || !priceFull.ok) {
      return res.status(400).json({ error: 'سعر القاعة لازم يكون رقم صحيح (أو تسيبه فاضي).' });
    }

    const pool = getPool();
    const taken = await pool.query('SELECT id FROM venues WHERE LOWER(name) = LOWER($1)', [name]);
    if (taken.rowCount > 0) {
      return res.status(409).json({ error: 'الاسم ده موجود بالفعل في القائمة. عدّل الموجود بدل ما تضيفه تاني.' });
    }
    const nextSort = await pool.query('SELECT COALESCE(MAX(sort_order), 0) + 10 AS next FROM venues');

    // A brand new venue has no separate package rate, so the package quotes fall
    // back to its own half/full day price instead of charging nothing.
    const inserted = await pool.query(
      `INSERT INTO venues (name, capacity, price_half, price_full, pkg450_half, pkg450_full, pkg650_half, pkg650_full, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $3, $4, $3, $4, $5, true)
       RETURNING ${VENUE_SELECT}`,
      [name, capacity.value, priceHalf.value, priceFull.value, Number(nextSort.rows[0].next)]
    );
    registerVenuePrices([inserted.rows[0]]);
    await recordAudit(pool, {
      actor: req.user,
      action: 'venue.create',
      targetType: 'venue',
      targetId: inserted.rows[0].id,
      details: { name: inserted.rows[0].name, priceHalf: priceHalf.value, priceFull: priceFull.value },
      ipAddress: req.ip
    });
    return res.status(201).json({ venue: inserted.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.patch('/manager/venues/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'المكان غير موجود.' });

    const body = req.body || {};
    const sets = [];
    const params = [];

    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if (!name || name.length < 2 || name.length > 120) {
        return res.status(400).json({ error: 'اكتب اسم المكان أو القاعة (حرفين على الأقل).' });
      }
      const taken = await getPool().query('SELECT id FROM venues WHERE LOWER(name) = LOWER($1) AND id <> $2', [name, id]);
      if (taken.rowCount > 0) {
        return res.status(409).json({ error: 'الاسم ده موجود بالفعل في القائمة.' });
      }
      params.push(name);
      sets.push(`name = $${params.length}`);
    }
    if (body.capacity !== undefined) {
      const capacity = parseCapacity(body.capacity);
      if (!capacity.ok) {
        return res.status(400).json({ error: 'سعة المكان لازم تكون رقم صحيح (أو تسيبها فاضية).' });
      }
      params.push(capacity.value);
      sets.push(`capacity = $${params.length}`);
    }
    for (const [key, column] of [['priceHalf', 'price_half'], ['priceFull', 'price_full']]) {
      if (body[key] !== undefined) {
        const price = parsePrice(body[key]);
        if (!price.ok) {
          return res.status(400).json({ error: 'سعر القاعة لازم يكون رقم صحيح (أو تسيبه فاضي).' });
        }
        params.push(price.value);
        sets.push(`${column} = $${params.length}`);
      }
    }
    if (body.isActive !== undefined) {
      params.push(Boolean(body.isActive));
      sets.push(`is_active = $${params.length}`);
    }
    if (!sets.length) return res.status(400).json({ error: 'مفيش أي تعديل في الطلب.' });

    sets.push('updated_at = now()');
    params.push(id);
    const updated = await getPool().query(
      `UPDATE venues SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${VENUE_SELECT}`,
      params
    );
    if (!updated.rowCount) return res.status(404).json({ error: 'المكان غير موجود.' });
    registerVenuePrices([updated.rows[0]]);
    await recordAudit(getPool(), {
      actor: req.user,
      action: 'venue.update',
      targetType: 'venue',
      targetId: updated.rows[0].id,
      details: { name: updated.rows[0].name, priceHalf: updated.rows[0].price_half, priceFull: updated.rows[0].price_full },
      ipAddress: req.ip
    });
    return res.json({ venue: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// Delete deactivates: the venue leaves every dropdown, old records keep the text.
router.delete('/manager/venues/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'المكان غير موجود.' });
    const updated = await getPool().query(
      `UPDATE venues SET is_active = false, updated_at = now() WHERE id = $1 RETURNING ${VENUE_SELECT}`,
      [id]
    );
    if (!updated.rowCount) return res.status(404).json({ error: 'المكان غير موجود.' });
    await recordAudit(getPool(), {
      actor: req.user,
      action: 'venue.delete',
      targetType: 'venue',
      targetId: id,
      details: { name: updated.rows[0].name },
      ipAddress: req.ip
    });
    return res.json({ venue: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// Venue availability calendar: returns approved booking dates for a venue
// in a given month (YYYY-MM), used to show busy dates and prevent conflicts.
// ---------------------------------------------------------------------------
async function findVenueDateConflict(db, { venueName, requestedDate, excludeBookingId = null }) {
  const venue = cleanName(venueName);
  const dateStr = String(requestedDate || '').trim();
  if (!venue || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const result = await db.query(
    `SELECT b.id, b.booking_code, b.party_title
       FROM bookings b
       LEFT JOIN events e ON e.id = b.event_id
      WHERE b.status = 'approved'
        AND b.requested_date = $1::date
        AND LOWER(BTRIM(COALESCE(NULLIF(b.custom_venue, ''), e.venue_name, ''))) = LOWER(BTRIM($2))
        AND ($3::bigint IS NULL OR b.id <> $3)
      LIMIT 1`,
    [dateStr, venue, excludeBookingId]
  );
  return result.rowCount > 0 ? result.rows[0] : null;
}

router.get('/venues/availability', async (req, res, next) => {
  try {
    const venue = cleanName(req.query.venue);
    const monthParam = String(req.query.month || '').trim();
    const now = new Date();
    const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const month = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : defaultMonth;
    const startDate = `${month}-01`;

    const params = [startDate];
    let venueFilter = '';
    if (venue) {
      params.push(venue);
      venueFilter = `AND LOWER(BTRIM(COALESCE(NULLIF(b.custom_venue, ''), e.venue_name, ''))) = LOWER(BTRIM($${params.length}))`;
    }

    const rows = await getPool().query(
      `SELECT to_char(b.requested_date, 'YYYY-MM-DD') AS date,
              COALESCE(NULLIF(b.custom_venue, ''), e.venue_name, '') AS venue_name,
              COUNT(*)::int AS bookings_count
         FROM bookings b
         LEFT JOIN events e ON e.id = b.event_id
        WHERE b.status = 'approved'
          AND b.requested_date >= $1::date
          AND b.requested_date < ($1::date + interval '1 month')
          ${venueFilter}
        GROUP BY 1, 2
        ORDER BY 1 ASC`,
      params
    );

    return res.json({
      venue: venue || null,
      month,
      bookedDates: rows.rows
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
module.exports.VENUE_SELECT = VENUE_SELECT;
module.exports.findVenueDateConflict = findVenueDateConflict;
