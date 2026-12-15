'use strict';

/**
 * Conference equipment list shown on the booking form
 * («معدات وتجهيزات المؤتمر / الإيفينت — حسب قائمة الأسعار»).
 *
 * The manager and the staff both keep this list current: they add an item and
 * edit any existing one from the form itself. Retiring an item stays with the
 * manager, like every other destructive action in the catalogue routes.
 *
 * The list is public to read because the customer booking page renders the same
 * chips. The prices that actually get charged are kept in step through
 * registerEquipmentPrices in routes/api.js, so a new item is priced in the total
 * and in the PDF the moment it is saved.
 */

const express = require('express');
const { getPool } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { requireVisibility } = require('../middleware/visibility');
const { registerEquipmentPrices, loadEquipmentPrices } = require('./api');

const router = express.Router();

const PRICE_MAX = 10000000;

function shapeItem(row) {
  return {
    id: row.slug,
    slug: row.slug,
    name: row.name,
    price: Number(row.price)
  };
}

function readName(value) {
  const name = String(value || '').trim();
  return name.length >= 2 ? name.slice(0, 200) : null;
}

function readPrice(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= PRICE_MAX ? n : null;
}

router.get('/event-equipment', async (_req, res, next) => {
  try {
    const rows = await getPool().query(
      'SELECT slug, name, price FROM pdf_equipment_items WHERE is_active ORDER BY sort_order, id'
    );
    return res.json({ items: rows.rows.map(shapeItem) });
  } catch (err) {
    return next(err);
  }
});

router.post('/event-equipment', requireRole('manager', 'staff'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = readName(body.name);
    const price = readPrice(body.price === undefined ? 0 : body.price);
    if (!name) return res.status(400).json({ error: 'اكتب اسم البند.' });
    if (price === null) return res.status(400).json({ error: 'سعر غير صالح.' });

    const pool = getPool();
    const next_ = await pool.query(
      'SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM pdf_equipment_items'
    );
    const slug = `eq-custom-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const inserted = await pool.query(
      `INSERT INTO pdf_equipment_items (slug, name, price, sort_order)
       VALUES ($1, $2, $3, $4)
       RETURNING slug, name, price`,
      [slug, name, price, Number(next_.rows[0].next) || 1]
    );
    const item = shapeItem(inserted.rows[0]);
    registerEquipmentPrices([item]);
    return res.status(201).json({ item });
  } catch (err) {
    return next(err);
  }
});

router.patch('/event-equipment/:slug', requireRole('manager', 'staff'), requireVisibility('staff', 'bookings'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const fields = [];
    const values = [];
    if (body.name !== undefined) {
      const name = readName(body.name);
      if (!name) return res.status(400).json({ error: 'اكتب اسم البند.' });
      values.push(name);
      fields.push(`name = $${values.length}`);
    }
    if (body.price !== undefined) {
      const price = readPrice(body.price);
      if (price === null) return res.status(400).json({ error: 'سعر غير صالح.' });
      values.push(price);
      fields.push(`price = $${values.length}`);
    }
    if (fields.length === 0) {
      return res.status(400).json({ error: 'مفيش أي تعديل في الطلب.' });
    }
    values.push(String(req.params.slug));
    const updated = await getPool().query(
      `UPDATE pdf_equipment_items SET ${fields.join(', ')}, updated_at = now()
        WHERE slug = $${values.length} AND is_active
        RETURNING slug, name, price`,
      values
    );
    if (updated.rowCount === 0) return res.status(404).json({ error: 'البند غير موجود.' });
    const item = shapeItem(updated.rows[0]);
    registerEquipmentPrices([item]);
    return res.json({ item });
  } catch (err) {
    return next(err);
  }
});

router.delete('/event-equipment/:slug', requireRole('manager'), async (req, res, next) => {
  try {
    const slug = String(req.params.slug);
    const updated = await getPool().query(
      'UPDATE pdf_equipment_items SET is_active = false, updated_at = now() WHERE slug = $1 AND is_active RETURNING slug',
      [slug]
    );
    if (updated.rowCount === 0) return res.status(404).json({ error: 'البند غير موجود.' });
    return res.json({ deleted: true, id: slug });
  } catch (err) {
    return next(err);
  }
});

// Warm the charge table once at boot so a saved item is priced even before the
// form has loaded the list.
router.loadEquipmentPrices = loadEquipmentPrices;

module.exports = router;
module.exports.loadEquipmentPrices = loadEquipmentPrices;
