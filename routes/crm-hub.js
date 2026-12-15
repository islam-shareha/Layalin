'use strict';

/**
 * CRM hub: the endpoints that tie the CRM to real bookings.
 *
 * Kept in its own router so the existing routes in routes/api.js stay untouched
 * except for the small hook that links a booking when it is approved.
 */

const express = require('express');
const { getPool } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { requireVisibility } = require('../middleware/visibility');
const crm = require('../services/crm');

const router = express.Router();

const REMINDER_SELECT = `
  r.id, r.kind, r.audience, r.due_at, r.status, r.title, r.body,
  r.booking_id, r.crm_task_id, r.customer_id,
  b.booking_code, b.party_title, to_char(b.requested_date, 'YYYY-MM-DD') AS event_date,
  COALESCE(NULLIF(b.client_name, ''), c.full_name) AS customer_name,
  COALESCE(NULLIF(b.client_phone, ''), c.phone_raw, c.phone) AS customer_phone,
  COALESCE(s.full_name, s.username) AS assigned_staff_name
`;

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

router.get('/crm/customers', requireRole('manager', 'staff'), requireVisibility('staff', 'crm'), async (req, res, next) => {
  try {
    const pool = getPool();
    const result = await crm.listCustomers(pool, {
      q: req.query.q,
      limit: req.query.limit,
      cursorId: req.query.cursor,
      orphansOnly: req.query.orphansOnly
    });
    return res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.get('/crm/customers/:id', requireRole('manager', 'staff'), requireVisibility('staff', 'crm'), async (req, res, next) => {
  try {
    const pool = getPool();
    const profile = await crm.customerProfile(pool, req.params.id);
    if (!profile) return res.status(404).json({ error: 'ملف العميل غير موجود.' });
    return res.json(profile);
  } catch (err) {
    return next(err);
  }
});

router.post('/crm/customers', requireRole('manager', 'staff'), requireVisibility('staff', 'crm'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const fullName = String(body.fullName || '').trim();
    if (!fullName) return res.status(400).json({ error: 'يرجى إدخال اسم العميل.' });
    const pool = getPool();
    const customer = await crm.ensureCustomer(pool, {
      fullName,
      phone: body.phone,
      altPhone: body.altPhone,
      email: body.email,
      area: body.area,
      workplace: body.workplace,
      notes: body.notes
    });
    return res.status(201).json({ customer });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.post('/crm/customers/:id/interactions', requireRole('manager', 'staff'), requireVisibility('staff', 'crm'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const customerId = Number(req.params.id);
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return res.status(400).json({ error: 'معرف العميل غير صالح.' });
    }
    const body = req.body || {};
    const summary = String(body.summary || '').trim();
    if (!summary) return res.status(400).json({ error: 'يرجى كتابة ملخص المتابعة.' });

    const exists = await client.query('SELECT id FROM customers WHERE id = $1', [customerId]);
    if (exists.rowCount === 0) return res.status(404).json({ error: 'ملف العميل غير موجود.' });

    await client.query('BEGIN');
    const interaction = await crm.logInteraction(client, {
      customerId,
      bookingId: Number(body.bookingId) || null,
      crmTaskId: Number(body.crmTaskId) || null,
      kind: body.kind,
      summary,
      outcome: body.outcome,
      nextAction: body.nextAction,
      nextActionDate: body.nextActionDate || null,
      occurredAt: body.occurredAt || null,
      createdBy: req.user.id
    });

    // A follow-up with a date becomes the next move on the linked CRM task.
    const taskId = Number(body.crmTaskId) || null;
    if (taskId && (body.nextAction || body.nextActionDate)) {
      await client.query(
        `UPDATE crm_tasks
            SET next_move = COALESCE(NULLIF($1, ''), next_move),
                scheduled_date = COALESCE($2::date, scheduled_date),
                updated_at = now()
          WHERE id = $3`,
        [String(body.nextAction || '').trim(), body.nextActionDate || null, taskId]
      );
    }
    await crm.generateReminders(client, {});
    await client.query('COMMIT');
    return res.status(201).json({ interaction });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------------
// Payments (deposit, installments, final payment, refunds)
// ---------------------------------------------------------------------------

router.get('/bookings/:id/payments', requireRole('manager', 'staff'), requireVisibility('staff', 'crm'), async (req, res, next) => {
  try {
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ error: 'معرف الحجز غير صالح.' });
    }
    const pool = getPool();
    const bookingRes = await pool.query(
      'SELECT id, booking_code, party_title FROM bookings WHERE id = $1',
      [bookingId]
    );
    if (bookingRes.rowCount === 0) return res.status(404).json({ error: 'الحجز غير موجود.' });

    const [paymentsRes, money] = await Promise.all([
      pool.query(
        `SELECT p.id, p.amount::float8 AS amount, p.kind, p.method, p.reference, p.note, p.paid_at,
                COALESCE(u.full_name, u.username, '—') AS recorded_by_name
           FROM payments p
           LEFT JOIN users u ON u.id = p.recorded_by
          WHERE p.booking_id = $1
          ORDER BY p.paid_at DESC, p.id DESC`,
        [bookingId]
      ),
      crm.bookingMoney(pool, bookingId)
    ]);

    return res.json({
      booking: bookingRes.rows[0],
      balance: money.get(String(bookingId)) || { total: 0, paid: 0, remaining: 0, deposit_required: 0 },
      payments: paymentsRes.rows
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/bookings/:id/payments', requireRole('manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const bookingId = Number(req.params.id);
    const body = req.body || {};
    await client.query('BEGIN');
    const result = await crm.recordPayment(client, {
      bookingId,
      amount: body.amount,
      kind: body.kind,
      method: body.method,
      reference: body.reference,
      note: body.note,
      paidAt: body.paidAt,
      recordedBy: req.user.id
    });
    await client.query('COMMIT');
    return res.status(201).json(result);
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------------
// Booking assignment and lifecycle
// ---------------------------------------------------------------------------

router.post('/manager/bookings/:id/assign-staff', requireRole('manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const bookingId = Number(req.params.id);
    const staffId = Number((req.body || {}).staffId);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ error: 'معرف الحجز غير صالح.' });
    }
    if (!Number.isInteger(staffId) || staffId <= 0) {
      return res.status(400).json({ error: 'يرجى تحديد الموظف المسؤول.' });
    }

    const staffRes = await client.query(
      "SELECT id, full_name, username FROM users WHERE id = $1 AND role = 'staff'",
      [staffId]
    );
    if (staffRes.rowCount === 0) return res.status(404).json({ error: 'الموظف المحدد غير موجود.' });

    const bookingRes = await client.query(
      `SELECT b.id, b.booking_code, b.party_title, b.customer_id, b.status,
              COALESCE(NULLIF(b.client_name, ''), u.full_name) AS customer_name
         FROM bookings b JOIN users u ON u.id = b.user_id
        WHERE b.id = $1`,
      [bookingId]
    );
    if (bookingRes.rowCount === 0) return res.status(404).json({ error: 'الحجز غير موجود.' });
    const booking = bookingRes.rows[0];

    await client.query('BEGIN');
    await client.query('UPDATE bookings SET assigned_staff_id = $1 WHERE id = $2', [staffId, bookingId]);
    await client.query(
      `UPDATE crm_tasks SET assigned_staff_id = $1, updated_at = now() WHERE booking_id = $2`,
      [staffId, bookingId]
    );
    await client.query(
      'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, $2, $3, $4)',
      [
        staffId,
        bookingId,
        'تم إسناد حجز إليك',
        `أسند إليك المدير حجز (${booking.booking_code} — ${booking.party_title}) للعميل ${booking.customer_name}.`
      ]
    );
    if (booking.customer_id) {
      await crm.logInteraction(client, {
        customerId: booking.customer_id,
        bookingId,
        kind: 'note',
        summary: `تم إسناد متابعة الحجز إلى ${staffRes.rows[0].full_name || staffRes.rows[0].username}`,
        createdBy: req.user.id
      });
    }
    await client.query('COMMIT');
    return res.json({ ok: true, booking_id: bookingId, assigned_staff_id: staffId });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    client.release();
  }
});

router.patch('/manager/bookings/:id/status', requireRole('manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const bookingId = Number(req.params.id);
    const status = String((req.body || {}).status || '').trim();
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ error: 'معرف الحجز غير صالح.' });
    }
    if (!['completed', 'cancelled', 'approved'].includes(status)) {
      return res.status(400).json({ error: 'حالة الحجز غير صالحة.' });
    }

    const bookingRes = await client.query(
      'SELECT id, booking_code, party_title, customer_id, status FROM bookings WHERE id = $1',
      [bookingId]
    );
    if (bookingRes.rowCount === 0) return res.status(404).json({ error: 'الحجز غير موجود.' });
    const booking = bookingRes.rows[0];

    await client.query('BEGIN');
    await client.query('UPDATE bookings SET status = $1, decided_by = $2, decided_at = now() WHERE id = $3', [
      status, req.user.id, bookingId
    ]);
    if (status === 'completed' || status === 'cancelled') {
      await client.query(
        `UPDATE crm_reminders SET status = 'dismissed', updated_at = now()
          WHERE booking_id = $1 AND kind = 'deposit_due' AND status = 'pending'`,
        [bookingId]
      );
    }
    if (booking.customer_id) {
      const label = { completed: 'تم تنفيذ الحفلة', cancelled: 'تم إلغاء الحجز', approved: 'تم تأكيد الحجز' }[status];
      await crm.logInteraction(client, {
        customerId: booking.customer_id,
        bookingId,
        kind: 'status',
        summary: `${label} (${booking.booking_code} — ${booking.party_title})`,
        createdBy: req.user.id
      });
    }
    await client.query('COMMIT');
    return res.json({ ok: true, booking_id: bookingId, status });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------------
// Reminders queue
// ---------------------------------------------------------------------------

router.get('/crm/reminders', requireRole('manager', 'staff'), requireVisibility('staff', 'crm'), async (req, res, next) => {
  try {
    const pool = getPool();
    await crm.generateReminders(pool, {});

    const staffOnly = req.user.role === 'staff';
    const params = [];
    let scopeSql = '';
    if (staffOnly) {
      params.push(req.user.id);
      scopeSql = `AND (r.audience = 'staff' AND (r.booking_id IS NULL OR b.assigned_staff_id IS NULL OR b.assigned_staff_id = $${params.length})
                   OR t.assigned_staff_id = $${params.length})`;
    }

    const dueRes = await pool.query(
      `SELECT ${REMINDER_SELECT}
         FROM crm_reminders r
         LEFT JOIN bookings b ON b.id = r.booking_id
         LEFT JOIN customers c ON c.id = r.customer_id
         LEFT JOIN crm_tasks t ON t.id = r.crm_task_id
         LEFT JOIN users s ON s.id = COALESCE(b.assigned_staff_id, t.assigned_staff_id)
        WHERE r.status = 'pending' AND r.due_at <= now()
        ${scopeSql}
        ORDER BY r.due_at ASC
        LIMIT 100`,
      params
    );

    const upcomingRes = await pool.query(
      `SELECT ${REMINDER_SELECT}
         FROM crm_reminders r
         LEFT JOIN bookings b ON b.id = r.booking_id
         LEFT JOIN customers c ON c.id = r.customer_id
         LEFT JOIN crm_tasks t ON t.id = r.crm_task_id
         LEFT JOIN users s ON s.id = COALESCE(b.assigned_staff_id, t.assigned_staff_id)
        WHERE r.status = 'pending' AND r.due_at > now()
        ${scopeSql}
        ORDER BY r.due_at ASC
        LIMIT 100`,
      params
    );

    return res.json({
      due: dueRes.rows,
      upcoming: upcomingRes.rows,
      counts: { due: dueRes.rowCount, upcoming: upcomingRes.rowCount }
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/crm/reminders/:id', requireRole('manager', 'staff'), requireVisibility('staff', 'crm'), async (req, res, next) => {
  try {
    const reminderId = Number(req.params.id);
    const status = String((req.body || {}).status || 'done').trim();
    if (!Number.isInteger(reminderId) || reminderId <= 0) {
      return res.status(400).json({ error: 'معرف التذكير غير صالح.' });
    }
    if (!['done', 'dismissed', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'حالة التذكير غير صالحة.' });
    }
    const pool = getPool();
    const updated = await pool.query(
      `UPDATE crm_reminders
          SET status = $1::text,
              completed_at = CASE WHEN $1::text = 'pending' THEN NULL::timestamptz ELSE now() END,
              completed_by = CASE WHEN $1::text = 'pending' THEN NULL::bigint ELSE $2::bigint END,
              updated_at = now()
        WHERE id = $3
        RETURNING id, status`,
      [status, req.user.id, reminderId]
    );
    if (updated.rowCount === 0) return res.status(404).json({ error: 'التذكير غير موجود.' });
    return res.json({ reminder: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.post('/crm/reminders/run', requireRole('manager'), async (req, res, next) => {
  try {
    const pool = getPool();
    await crm.generateReminders(pool, { horizonDays: Number((req.body || {}).horizonDays) || undefined });
    const counts = await pool.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'pending' AND due_at <= now())::int AS due,
              COUNT(*) FILTER (WHERE status = 'pending' AND due_at > now())::int AS upcoming
         FROM crm_reminders`
    );
    return res.json({ ok: true, ...counts.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// One-off catch-up for data that predates the CRM link
// ---------------------------------------------------------------------------

router.post('/crm/sync', requireRole('manager'), async (_req, res, next) => {
  try {
    const pool = getPool();
    const result = await crm.syncAll(pool);
    return res.json({ ok: true, ...result });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
