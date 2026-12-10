'use strict';

/**
 * Manager management of customer accounts.
 *
 * Customers normally self-register. This router gives the manager the same
 * power over those accounts: list them, create one, deactivate/reactivate
 * (deactivation kills live sessions), and delete with an explicit guard so a
 * hard delete never silently destroys bookings and guest passes.
 */

const express = require('express');
const { getPool } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { hashPassword } = require('../services/auth');
const crm = require('../services/crm');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CUSTOMER_SELECT = `
  u.id, u.username, u.email, u.full_name, u.phone, u.role, u.is_active, u.created_at,
  c.id AS crm_customer_id,
  (SELECT COUNT(*)::int FROM bookings b WHERE b.user_id = u.id) AS bookings_count,
  (SELECT COUNT(*)::int
     FROM guest_passes gp
     JOIN bookings b ON b.id = gp.booking_id
    WHERE b.user_id = u.id) AS passes_count
`;

// ---------------------------------------------------------------------------
// List customer accounts
// ---------------------------------------------------------------------------
router.get('/manager/customers', requireRole('manager'), async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const pool = getPool();
    const params = [];
    let where = "u.role = 'customer'";
    if (q) {
      params.push(`%${q}%`);
      where += ` AND (u.full_name ILIKE $1 OR u.phone ILIKE $1 OR u.email ILIKE $1 OR u.username ILIKE $1)`;
    }

    const result = await pool.query(
      `SELECT ${CUSTOMER_SELECT}
         FROM users u
         LEFT JOIN customers c ON c.user_id = u.id
        WHERE ${where}
        ORDER BY u.id DESC
        LIMIT 200`,
      params
    );

    const totals = await pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE is_active)::int AS active,
              COUNT(*) FILTER (WHERE NOT is_active)::int AS inactive
         FROM users
        WHERE role = 'customer'`
    );

    return res.json({
      customers: result.rows,
      summary: totals.rows[0]
    });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// Create a customer account (same rules as /auth/register)
// ---------------------------------------------------------------------------
router.post('/manager/customers', requireRole('manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const body = req.body || {};
    const cleanName = String(body.fullName || '').trim();
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanPhone = String(body.phone || '').trim();
    const cleanPass = String(body.password || '');

    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'يرجى إدخال الاسم الكامل.' });
    }
    if (!cleanPhone || cleanPhone.length < 6) {
      return res.status(400).json({ error: 'يرجى إدخال رقم الموبايل.' });
    }
    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صالح.' });
    }
    if (cleanPass.length < 4) {
      return res.status(400).json({ error: 'كلمة المرور يجب أن لا تقل عن 4 أحرف.' });
    }

    const existing = await client.query(
      'SELECT id FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $1',
      [cleanEmail]
    );
    if (existing.rowCount > 0) {
      return res.status(409).json({ error: 'البريد الإلكتروني مسجل بالفعل. استخدم بريداً آخر أو عدّل الحساب الموجود.' });
    }

    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO users (username, email, password_hash, full_name, phone, role, is_active)
       VALUES ($1, $2, $3, $4, $5, 'customer', true)
       RETURNING id, username, email, full_name, phone, role, is_active, created_at`,
      [cleanEmail, cleanEmail, hashPassword(cleanPass), cleanName, cleanPhone]
    );
    const account = inserted.rows[0];

    // Give the new account a CRM customer file straight away.
    await crm.ensureCustomer(client, {
      fullName: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      userId: account.id
    });

    await client.query('COMMIT');
    return res.status(201).json({ customer: account });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------------
// Deactivate / reactivate. A deactivated account cannot sign in, and its live
// sessions are dropped immediately.
// ---------------------------------------------------------------------------
router.patch('/manager/customers/:id/status', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرف الحساب غير صالح.' });
    }
    const body = req.body || {};
    if (typeof body.active !== 'boolean') {
      return res.status(400).json({ error: 'يرجى تحديد الحالة المطلوبة (تفعيل أو تعطيل).' });
    }

    const pool = getPool();
    const found = await pool.query(
      "SELECT id, full_name, is_active FROM users WHERE id = $1 AND role = 'customer'",
      [id]
    );
    if (found.rowCount === 0) {
      return res.status(404).json({ error: 'حساب العميل غير موجود.' });
    }

    const updated = await pool.query(
      'UPDATE users SET is_active = $1 WHERE id = $2 RETURNING id, full_name, email, phone, is_active',
      [body.active, id]
    );

    if (!body.active) {
      await pool.query('DELETE FROM sessions WHERE user_id = $1', [id]);
    }

    return res.json({ customer: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// Delete. Refused while the account still owns bookings or guest passes,
// unless the manager explicitly forces it - and the counts are always reported
// so the cost of the delete is visible first.
// ---------------------------------------------------------------------------
router.delete('/manager/customers/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرف الحساب غير صالح.' });
    }
    const force = String(req.query.force || '').toLowerCase() === 'true'
      || Boolean((req.body || {}).force);

    const pool = getPool();
    const found = await pool.query(
      "SELECT id, full_name, email FROM users WHERE id = $1 AND role = 'customer'",
      [id]
    );
    if (found.rowCount === 0) {
      return res.status(404).json({ error: 'حساب العميل غير موجود.' });
    }

    const counts = await pool.query(
      `SELECT (SELECT COUNT(*)::int FROM bookings b WHERE b.user_id = $1) AS bookings_count,
              (SELECT COUNT(*)::int
                 FROM guest_passes gp
                 JOIN bookings b ON b.id = gp.booking_id
                WHERE b.user_id = $1) AS passes_count`,
      [id]
    );
    const bookingsCount = counts.rows[0].bookings_count;
    const passesCount = counts.rows[0].passes_count;

    if (!force && (bookingsCount > 0 || passesCount > 0)) {
      return res.status(409).json({
        error: `لا يمكن حذف الحساب: عليه ${bookingsCount} حجز و${passesCount} تذكرة QR. `
          + 'الحذف النهائي يمسحها كلها. عطّل الحساب بدلاً من ذلك، أو أكّد الحذف مع نقل الملكية.',
        bookings_count: bookingsCount,
        passes_count: passesCount,
        can_force: true
      });
    }

    await pool.query('DELETE FROM users WHERE id = $1', [id]);

    return res.json({
      deleted: true,
      id,
      full_name: found.rows[0].full_name,
      bookings_count: bookingsCount,
      passes_count: passesCount
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
