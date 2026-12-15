'use strict';

const express = require('express');
const { getPool } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { requireVisibility, isClientViewer } = require('../middleware/visibility');
const { getPortalVisibility } = require('../services/portal-visibility');
const {
  decodeCursor,
  parseLimit,
  sliceCursorPage,
  parseCursorPositiveBigint
} = require('../services/pagination');

const router = express.Router();

function normalizePromoCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

async function evaluatePromoCode(db, { code, orderAmount }) {
  const cleanCode = normalizePromoCode(code);
  if (!cleanCode) return { ok: false, status: 400, error: 'أدخل كود الخصم.' };

  const amount = Number(orderAmount);
  if (!Number.isFinite(amount) || amount < 0) {
    return { ok: false, status: 400, error: 'قيمة الحجز غير صالحة.' };
  }

  const res = await db.query(
    `SELECT id, code, discount_type, discount_value::float8 AS discount_value,
            max_uses, used_count, min_order_amount::float8 AS min_order_amount,
            expires_at, is_active
       FROM promo_codes
      WHERE UPPER(code) = $1
      LIMIT 1`,
    [cleanCode]
  );

  if (!res.rowCount) {
    return { ok: false, status: 404, error: 'كود الخصم غير موجود.' };
  }

  const promo = res.rows[0];
  if (!promo.is_active) {
    return { ok: false, status: 400, error: 'كود الخصم غير مفعل حالياً.' };
  }
  if (promo.expires_at && new Date(promo.expires_at).getTime() <= Date.now()) {
    return { ok: false, status: 400, error: 'انتهت صلاحية كود الخصم.' };
  }
  if (promo.max_uses !== null && Number(promo.used_count) >= Number(promo.max_uses)) {
    return { ok: false, status: 400, error: 'تم استنفاد الحد الأقصى لاستخدام كود الخصم.' };
  }
  if (amount < Number(promo.min_order_amount || 0)) {
    return {
      ok: false,
      status: 400,
      error: `الحد الأدنى لاستخدام هذا الكود هو ${promo.min_order_amount} ج.م.`
    };
  }

  let discountAmount = promo.discount_type === 'percent'
    ? (amount * Number(promo.discount_value)) / 100
    : Number(promo.discount_value);
  discountAmount = Math.round(Math.min(amount, Math.max(0, discountAmount)) * 100) / 100;
  const finalAmount = Math.round(Math.max(0, amount - discountAmount) * 100) / 100;

  return {
    ok: true,
    promoId: promo.id,
    code: promo.code,
    discountType: promo.discount_type,
    discountValue: promo.discount_value,
    discountAmount,
    finalAmount
  };
}

// Validate a promo code before submitting a booking
router.get('/promos/validate', requireRole('customer', 'staff', 'manager'), requireVisibility('client', 'promo_code'), async (req, res, next) => {
  try {
    const check = await evaluatePromoCode(getPool(), {
      code: req.query.code,
      orderAmount: req.query.amount ?? 0
    });
    if (!check.ok) return res.status(check.status).json({ valid: false, error: check.error });
    return res.json({
      valid: true,
      code: check.code,
      discountType: check.discountType,
      discountValue: check.discountValue,
      discountAmount: check.discountAmount,
      finalAmount: check.finalAmount
    });
  } catch (err) {
    return next(err);
  }
});

// Manager promo management
router.get('/manager/promos', requireRole('manager'), async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit, 20, 50);
    const cursor = decodeCursor(req.query.cursor, ['id']);
    const cursorId = cursor ? parseCursorPositiveBigint(cursor.id) : null;
    const params = [];
    const where = cursorId ? (params.push(cursorId), `WHERE id < $${params.length}`) : '';
    params.push(limit + 1);
    const rows = await getPool().query(
      `SELECT id, code, discount_type, discount_value::float8 AS discount_value,
              max_uses, used_count, min_order_amount::float8 AS min_order_amount,
              expires_at, is_active, created_at
         FROM promo_codes
         ${where}
        ORDER BY id DESC
        LIMIT $${params.length}`,
      params
    );
    const page = sliceCursorPage(rows.rows, limit, (row) => ({ id: Number(row.id) }));
    return res.json({ promos: page.items, pagination: page.pagination });
  } catch (err) {
    return next(err);
  }
});

router.post('/manager/promos', requireRole('manager'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const code = normalizePromoCode(body.code);
    const discountType = body.discountType === 'fixed' ? 'fixed' : 'percent';
    const discountValue = Number(body.discountValue);
    const maxUses = body.maxUses === '' || body.maxUses == null ? null : Number(body.maxUses);
    const minOrderAmount = body.minOrderAmount === '' || body.minOrderAmount == null ? 0 : Number(body.minOrderAmount);
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;

    if (!code || code.length < 3 || code.length > 40) {
      return res.status(400).json({ error: 'أدخل كود خصم من 3 إلى 40 حرفاً.' });
    }
    if (!Number.isFinite(discountValue) || discountValue <= 0 || (discountType === 'percent' && discountValue > 100)) {
      return res.status(400).json({ error: 'قيمة الخصم غير صالحة.' });
    }
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses <= 0)) {
      return res.status(400).json({ error: 'الحد الأقصى للاستخدام يجب أن يكون رقماً صحيحاً أكبر من 0.' });
    }
    if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0) {
      return res.status(400).json({ error: 'الحد الأدنى للطلب غير صالح.' });
    }
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      return res.status(400).json({ error: 'تاريخ انتهاء الصلاحية غير صالح.' });
    }

    const inserted = await getPool().query(
      `INSERT INTO promo_codes (code, discount_type, discount_value, max_uses, min_order_amount, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, code, discount_type, discount_value::float8 AS discount_value,
                 max_uses, used_count, min_order_amount::float8 AS min_order_amount,
                 expires_at, is_active, created_at`,
      [code, discountType, discountValue, maxUses, minOrderAmount, expiresAt, req.user.id]
    );
    return res.status(201).json({ promo: inserted.rows[0] });
  } catch (err) {
    if (err && err.code === '23505') {
      return res.status(409).json({ error: 'كود الخصم مسجل بالفعل.' });
    }
    return next(err);
  }
});

router.patch('/manager/promos/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'معرف الكود غير صالح.' });
    const isActive = Boolean((req.body || {}).isActive);
    const updated = await getPool().query(
      `UPDATE promo_codes SET is_active = $1 WHERE id = $2
       RETURNING id, code, discount_type, discount_value::float8 AS discount_value,
                 max_uses, used_count, min_order_amount::float8 AS min_order_amount,
                 expires_at, is_active, created_at`,
      [isActive, id]
    );
    if (!updated.rowCount) return res.status(404).json({ error: 'كود الخصم غير موجود.' });
    return res.json({ promo: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.delete('/manager/promos/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'معرف الكود غير صالح.' });
    const deleted = await getPool().query('DELETE FROM promo_codes WHERE id = $1 RETURNING id', [id]);
    if (!deleted.rowCount) return res.status(404).json({ error: 'كود الخصم غير موجود.' });
    return res.json({ deleted: true, id });
  } catch (err) {
    return next(err);
  }
});

// Public approved customer reviews
router.get('/reviews', async (req, res, next) => {
  try {
    const pool = getPool();
    if (isClientViewer(req)) {
      const vis = await getPortalVisibility(pool);
      if (!vis.client.reviews) {
        return res.json({
          reviews: [],
          averageRating: 0,
          count: 0,
          pagination: { nextCursor: null, hasMore: false }
        });
      }
    }
    const limit = parseLimit(req.query.limit, 20, 50);
    const cursor = decodeCursor(req.query.cursor, ['id']);
    const cursorId = cursor ? parseCursorPositiveBigint(cursor.id) : null;
    const params = [];
    const cursorWhere = cursorId ? (params.push(cursorId), `AND id < $${params.length}`) : '';
    params.push(limit + 1);

    const [rows, stats] = await Promise.all([
      getPool().query(
        `SELECT id, customer_name, rating, comment, party_type, created_at
           FROM customer_reviews
          WHERE is_approved = true ${cursorWhere}
          ORDER BY id DESC
          LIMIT $${params.length}`,
        params
      ),
      getPool().query(
        `SELECT COUNT(*)::int AS count,
                COALESCE(ROUND(AVG(rating)::numeric, 1), 0)::float8 AS avg_rating
           FROM customer_reviews
          WHERE is_approved = true`
      )
    ]);
    const page = sliceCursorPage(rows.rows, limit, (row) => ({ id: Number(row.id) }));
    return res.json({
      reviews: page.items,
      averageRating: Number((stats.rows[0] && stats.rows[0].avg_rating) || 0),
      count: Number((stats.rows[0] && stats.rows[0].count) || 0),
      pagination: page.pagination
    });
  } catch (err) {
    return next(err);
  }
});

// Customer submits a review (pending manager approval)
router.post('/reviews', requireRole('customer'), requireVisibility('client', 'reviews'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const rating = Number(body.rating);
    const comment = String(body.comment || '').trim();
    const partyType = String(body.partyType || '').trim().slice(0, 80);

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'اختر تقييماً من 1 إلى 5 نجوم.' });
    }
    if (!comment || comment.length < 4 || comment.length > 600) {
      return res.status(400).json({ error: 'اكتب تعليقك (من 4 إلى 600 حرف).' });
    }

    const customerName = String(req.user.full_name || req.user.username || 'عميل ليالي').trim();
    const inserted = await getPool().query(
      `INSERT INTO customer_reviews (user_id, customer_name, rating, comment, party_type, is_approved)
       VALUES ($1, $2, $3, $4, $5, false)
       RETURNING id, customer_name, rating, comment, party_type, is_approved, created_at`,
      [req.user.id, customerName, rating, comment, partyType]
    );
    return res.status(201).json({
      review: inserted.rows[0],
      message: 'شكراً لتقييمك! سيتم نشره بعد مراجعة الإدارة.'
    });
  } catch (err) {
    return next(err);
  }
});

// Manager review moderation
router.get('/manager/reviews', requireRole('manager'), async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit, 20, 50);
    const cursor = decodeCursor(req.query.cursor, ['id']);
    const cursorId = cursor ? parseCursorPositiveBigint(cursor.id) : null;
    const params = [];
    const where = cursorId ? (params.push(cursorId), `WHERE id < $${params.length}`) : '';
    params.push(limit + 1);
    const rows = await getPool().query(
      `SELECT id, user_id, customer_name, rating, comment, party_type, is_approved, created_at
         FROM customer_reviews
         ${where}
        ORDER BY id DESC
        LIMIT $${params.length}`,
      params
    );
    const page = sliceCursorPage(rows.rows, limit, (row) => ({ id: Number(row.id) }));
    return res.json({ reviews: page.items, pagination: page.pagination });
  } catch (err) {
    return next(err);
  }
});

router.patch('/manager/reviews/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'معرف التقييم غير صالح.' });
    const isApproved = Boolean((req.body || {}).isApproved);
    const updated = await getPool().query(
      `UPDATE customer_reviews SET is_approved = $1 WHERE id = $2
       RETURNING id, user_id, customer_name, rating, comment, party_type, is_approved, created_at`,
      [isApproved, id]
    );
    if (!updated.rowCount) return res.status(404).json({ error: 'التقييم غير موجود.' });
    return res.json({ review: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.delete('/manager/reviews/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'معرف التقييم غير صالح.' });
    const deleted = await getPool().query('DELETE FROM customer_reviews WHERE id = $1 RETURNING id', [id]);
    if (!deleted.rowCount) return res.status(404).json({ error: 'التقييم غير موجود.' });
    return res.json({ deleted: true, id });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
module.exports.evaluatePromoCode = evaluatePromoCode;
module.exports.normalizePromoCode = normalizePromoCode;
