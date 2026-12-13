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
const { recordAudit } = require('../services/audit');
const { hashPassword, isPasswordValid, PASSWORD_ERROR } = require('../services/auth');
const crm = require('../services/crm');
const {
  MESSAGES: FIELD_MESSAGES,
  isValidFullName,
  isValidPhone,
  isValidEmail,
  normalizePhone
} = require('../services/validation');

const router = express.Router();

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
         LEFT JOIN LATERAL (
           SELECT c.id
             FROM customers c
            WHERE ${crm.customerAccountMatchSql('c', 'u')}
            ORDER BY (c.user_id=u.id) DESC,
                     (LOWER(BTRIM(COALESCE(c.email,'')))=LOWER(BTRIM(COALESCE(u.email,'')))) DESC,
                     (${crm.normalizedPhoneSql('c.phone')}=${crm.normalizedPhoneSql('u.phone')}) DESC,
                     c.id DESC
            LIMIT 1
         ) c ON true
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
    const cleanName = String(body.fullName || '').trim().replace(/\s+/g, ' ');
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    // Stored in the eleven local digits, exactly like /auth/register.
    const cleanPhone = normalizePhone(body.phone);
    const cleanPass = String(body.password || '');

    // Same rules as /auth/register (services/validation.js), so a customer the
    // manager types in is held to the same phone, email and four-part name.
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

    const existing = await client.query(
      'SELECT id FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $1',
      [cleanEmail]
    );
    if (existing.rowCount > 0) {
      return res.status(409).json({ error: 'البريد الإلكتروني مسجل بالفعل. استخدم بريداً آخر أو عدّل الحساب الموجود.' });
    }

    // One account per mobile number, the same guard /auth/register applies.
    const phoneTaken = await client.query(
      `SELECT id FROM users
        WHERE phone IS NOT NULL
          AND regexp_replace(phone, '\\D', '', 'g') = regexp_replace($1, '\\D', '', 'g')
        LIMIT 1`,
      [cleanPhone]
    );
    if (phoneTaken.rowCount > 0) {
      return res.status(409).json({ error: 'رقم الموبايل مسجل بالفعل على حساب تاني. جرب رقماً غيره أو سجل الدخول.' });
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

    await recordAudit(pool, {
      actor: req.user,
      action: 'customer_account.status',
      targetType: 'user',
      targetId: id,
      details: { active: body.active, fullName: updated.rows[0].full_name },
      ipAddress: req.ip
    });

    return res.json({ customer: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// Delete an account and all of its linked CRM/customer data atomically.
async function collectAndDeleteOwnedData(client, { userId = null, customerIds }) {
  const user = userId ? (await client.query('SELECT id, email FROM users WHERE id=$1', [userId])).rows[0] : null;
  const customerIdList = (customerIds || []).map((row) => typeof row === 'object' ? row.id : row);
  const bookingRows = await client.query(
    'SELECT id, transfer_image FROM bookings WHERE customer_id = ANY($1::bigint[]) OR ($2::bigint IS NOT NULL AND user_id=$2)',
    [customerIdList, userId]
  );
  const bookingIdList = bookingRows.rows.map((row) => row.id);
  const taskRows = await client.query(
    'SELECT id FROM crm_tasks WHERE customer_id=ANY($1::bigint[]) OR booking_id=ANY($2::bigint[])',
    [customerIdList, bookingIdList]
  );
  const taskIdList = taskRows.rows.map((row) => row.id);
  const passRows = await client.query('SELECT id FROM guest_passes WHERE booking_id=ANY($1::bigint[])', [bookingIdList]);
  const passIdList = passRows.rows.map((row) => row.id);
  const countQuery = await client.query(
    `SELECT
       (SELECT COUNT(*)::int FROM bookings WHERE id=ANY($2::bigint[])) AS bookings_count,
       (SELECT COUNT(*)::int FROM bookings WHERE id=ANY($2::bigint[]) AND booking_type='ticket') AS ticket_orders_count,
       (SELECT COUNT(*)::int FROM payments WHERE booking_id=ANY($2::bigint[]) OR customer_id=ANY($1::bigint[])) AS payments_count,
       (SELECT COUNT(*)::int FROM guest_passes WHERE id=ANY($4::bigint[])) AS passes_count,
       (SELECT COUNT(*)::int FROM customer_interactions WHERE customer_id=ANY($1::bigint[]) OR booking_id=ANY($2::bigint[])) AS interactions_count,
       (SELECT COUNT(*)::int FROM crm_tasks WHERE id=ANY($3::bigint[])) AS crm_tasks_count,
       (SELECT COUNT(*)::int FROM crm_reminders WHERE customer_id=ANY($1::bigint[]) OR booking_id=ANY($2::bigint[]) OR crm_task_id=ANY($3::bigint[])) AS reminders_count,
       (SELECT COUNT(*)::int FROM scan_logs WHERE pass_id=ANY($4::bigint[])) AS scan_logs_count,
       (SELECT COUNT(*)::int FROM notifications WHERE booking_id=ANY($2::bigint[]) OR ($5::bigint IS NOT NULL AND user_id=$5)) AS notifications_count,
       (SELECT COUNT(*)::int FROM payment_webhook_events WHERE booking_id=ANY($2::bigint[])) AS webhook_events_count,
       (SELECT COUNT(*)::int FROM password_reset_tokens WHERE user_id=$5) AS reset_tokens_count,
       (SELECT COUNT(*)::int FROM rg_quote_orders WHERE user_id=$5) AS quote_orders_count,
       (SELECT COUNT(*)::int FROM sent_emails WHERE sender_id=$5 OR ($6::text IS NOT NULL AND LOWER(recipient_email)=LOWER($6))) AS sent_emails_count`,
    [customerIdList, bookingIdList, taskIdList, passIdList, userId, user?.email || null]
  );
  const result = Object.fromEntries(Object.entries(countQuery.rows[0]).map(([key, value]) => [key, Number(value)]));

  await client.query('DELETE FROM payment_webhook_events WHERE booking_id=ANY($1::bigint[])', [bookingIdList]);
  await client.query('DELETE FROM scan_logs WHERE pass_id=ANY($1::bigint[])', [passIdList]);
  await client.query('DELETE FROM crm_reminders WHERE customer_id=ANY($1::bigint[]) OR booking_id=ANY($2::bigint[]) OR crm_task_id=ANY($3::bigint[])', [customerIdList, bookingIdList, taskIdList]);
  await client.query('DELETE FROM customer_interactions WHERE customer_id=ANY($1::bigint[]) OR booking_id=ANY($2::bigint[])', [customerIdList, bookingIdList]);
  await client.query('DELETE FROM crm_tasks WHERE id=ANY($1::bigint[])', [taskIdList]);
  await client.query('DELETE FROM payments WHERE booking_id=ANY($1::bigint[]) OR customer_id=ANY($2::bigint[])', [bookingIdList, customerIdList]);
  await client.query('DELETE FROM guest_passes WHERE id=ANY($1::bigint[])', [passIdList]);
  await client.query('DELETE FROM notifications WHERE booking_id=ANY($1::bigint[]) OR ($2::bigint IS NOT NULL AND user_id=$2)', [bookingIdList, userId]);
  if (userId) {
    await client.query('DELETE FROM password_reset_tokens WHERE user_id=$1', [userId]);
    await client.query('DELETE FROM rg_quote_orders WHERE user_id=$1', [userId]);
    await client.query('DELETE FROM sent_emails WHERE sender_id=$1 OR LOWER(recipient_email)=LOWER($2)', [userId, user?.email || '']);
    await client.query('DELETE FROM sessions WHERE user_id=$1', [userId]);
  }
  await client.query('DELETE FROM bookings WHERE id=ANY($1::bigint[])', [bookingIdList]);
  await client.query('DELETE FROM customers WHERE id=ANY($1::bigint[])', [customerIdList]);

  const fs = require('node:fs');
  const path = require('node:path');
  for (const image of bookingRows.rows.map((row) => row.transfer_image).filter((value) => String(value || '').startsWith('/photos/uploads/'))) {
    const filename = path.basename(String(image));
    const filePath = path.join(__dirname, '..', 'photos', 'uploads', filename);
    const stillReferenced = await client.query('SELECT 1 FROM bookings WHERE transfer_image=$1 LIMIT 1', [image]);
    if (!stillReferenced.rowCount && filename.startsWith('transfer-') && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  return result;
}

async function removeCustomerAccount(pool, id, force = false) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query("SELECT id, full_name FROM users WHERE id=$1 AND role='customer' FOR UPDATE", [id]);
    if (!found.rowCount) {
      await client.query('ROLLBACK');
      return { missing: true };
    }
    const customerIds = await findCustomerFilesForAccount(client, id);
    const result = await collectAndDeleteOwnedData(client, { userId: id, customerIds: customerIds.rows });
    if (!force && (result.bookings_count > 0 || result.passes_count > 0)) {
      await client.query('ROLLBACK');
      return { needsConfirmation: true, ...result };
    }
    await client.query("DELETE FROM users WHERE id=$1 AND role='customer'", [id]);
    await client.query('COMMIT');
    return { deleted: true, id, full_name: found.rows[0].full_name, ...result };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function findLinkedAccountForCustomer(db, customerId, lock = false) {
  const lockClause = lock ? 'FOR UPDATE OF u' : '';
  return db.query(
    `SELECT u.id, u.is_active, u.phone, u.email
       FROM customers c
       JOIN users u ON u.role='customer' AND ${crm.customerAccountMatchSql('c', 'u')}
      WHERE c.id=$1
      ORDER BY (c.user_id=u.id) DESC,
               (LOWER(BTRIM(COALESCE(c.email,'')))=LOWER(BTRIM(COALESCE(u.email,'')))) DESC,
               (${crm.normalizedPhoneSql('c.phone')}=${crm.normalizedPhoneSql('u.phone')}) DESC,
               u.id DESC
      LIMIT 2 ${lockClause}`,
    [customerId]
  );
}

async function findCustomerFilesForAccount(db, userId) {
  return db.query(
    `SELECT c.id FROM customers c
       JOIN users u ON u.id=$1 AND u.role='customer'
      WHERE ${crm.customerAccountMatchSql('c', 'u')}
      ORDER BY c.id`,
    [userId]
  );
}

async function removeCustomerFile(pool, id, orphanOnly = false) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const customer = await client.query('SELECT id,user_id,full_name FROM customers WHERE id=$1 FOR UPDATE', [id]);
    if (!customer.rowCount) {
      await client.query('ROLLBACK');
      return { missing: true };
    }
    const row = customer.rows[0];
    const userId = row.user_id ? Number(row.user_id) : null;
    const linked = await findLinkedAccountForCustomer(client, id, true);
    if (orphanOnly && linked.rowCount) {
      await client.query('ROLLBACK');
      return { skippedLinked: true };
    }
    if (linked.rowCount > 1) {
      await client.query('ROLLBACK');
      return { ambiguous: true };
    }
    const linkedUser = linked.rows[0] || null;
    if (linkedUser) {
      const allFiles = await findCustomerFilesForAccount(client, Number(linkedUser.id));
      const customerIds = allFiles.rows.map((file) => file.id);
      const result = await collectAndDeleteOwnedData(client, { userId: Number(linkedUser.id), customerIds });
      await client.query("DELETE FROM users WHERE id=$1 AND role='customer'", [linkedUser.id]);
      await client.query('COMMIT');
      return { deleted: true, customer_id: id, user_id: Number(linkedUser.id), full_name: row.full_name, ...result };
    }
    const result = await collectAndDeleteOwnedData(client, { customerIds: [id] });
    await client.query('COMMIT');
    return { deleted: true, customer_id: id, user_id: userId, full_name: row.full_name, ...result };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Accounts list: existing confirmation remains the user's explicit approval.
router.delete('/manager/customers/:id', requireRole('manager'), async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'معرف الحساب غير صالح.' });
  try {
    const force = String(req.query.force || '').toLowerCase() === 'true' || Boolean((req.body || {}).force);
    const result = await removeCustomerAccount(getPool(), id, force);
    if (result.missing) return res.status(404).json({ error: 'حساب العميل غير موجود.' });
    if (result.needsConfirmation) return res.status(409).json({
      error: `لا يمكن حذف الحساب: عليه ${result.bookings_count} حجز و${result.passes_count} تذكرة QR. الحذف النهائي يمسح كل بياناته.`,
      can_force: true, ...result
    });
    await recordAudit(getPool(), {
      actor: req.user,
      action: 'customer_account.delete',
      targetType: 'user',
      targetId: id,
      details: { fullName: result.full_name, force, bookingsCount: result.bookings_count },
      ipAddress: req.ip
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

// Delete a CRM file directly; linked accounts are removed with all their data.
router.delete('/crm/customers/:id', requireRole('manager'), async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'معرف ملف العميل غير صالح.' });
  try {
    const result = await removeCustomerFile(getPool(), id);
    if (result.missing) return res.status(404).json({ error: 'ملف العميل غير موجود.' });
    if (result.ambiguous) return res.status(409).json({ error: 'تعذر الحذف: بيانات ملف العميل تطابق أكثر من حساب. راجع رقم الموبايل والبريد قبل الحذف.' });
    await recordAudit(getPool(), {
      actor: req.user,
      action: 'customer_file.delete',
      targetType: 'customer',
      targetId: id,
      details: { fullName: result.full_name, bookingsCount: result.bookings_count },
      ipAddress: req.ip
    });
    return res.json(result);
  } catch (err) {
    console.error('[CRM] Customer file deletion failed.');
    return res.status(500).json({ error: 'تعذر حذف ملف العميل بسبب فشل الخادم أثناء تنفيذ الحذف. لم يتم تأكيد الحذف.' });
  }
});

// Bulk orphan cleanup is deliberately restricted to files whose user_id does
// not resolve to a customer login. Active or disabled existing accounts remain.
router.delete('/crm/orphans', requireRole('manager'), async (req, res, next) => {
  try {
    const orphans = await getPool().query(
      `SELECT c.id FROM customers c
        LEFT JOIN LATERAL (
          SELECT u.id FROM users u
           WHERE u.role='customer' AND ${crm.customerAccountMatchSql('c', 'u')}
           ORDER BY (c.user_id=u.id) DESC,
                    (LOWER(BTRIM(COALESCE(c.email,'')))=LOWER(BTRIM(COALESCE(u.email,'')))) DESC,
                    (${crm.normalizedPhoneSql('c.phone')}=${crm.normalizedPhoneSql('u.phone')}) DESC,
                    u.is_active DESC, u.id DESC
           LIMIT 1
        ) u ON true
       WHERE u.id IS NULL ORDER BY c.id`
    );
    const removed = [];
    for (const row of orphans.rows) {
      const result = await removeCustomerFile(getPool(), Number(row.id), true);
      if (result.deleted) removed.push(result);
    }
    return res.json({ deleted: removed.length, customers: removed });
  } catch (err) {
    console.error('[CRM] Bulk orphan cleanup failed.');
    return res.status(500).json({ error: 'تعذر حذف ملفات العملاء بدون حساب بسبب فشل الخادم أثناء تنفيذ العملية. لم يتم تأكيد حذف كل الملفات.' });
  }
});

module.exports = router;
