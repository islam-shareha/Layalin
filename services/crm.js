'use strict';

/**
 * CRM core for the Layalin party-booking system.
 *
 * The CRM used to be a free-standing spreadsheet of tasks (crm_tasks) with the
 * customer name typed by hand. This module ties a CRM record to the real
 * booking, keeps an append-only follow-up log, tracks deposits and the
 * remaining balance, and generates the reminders that used to be missing
 * (the day before an event, a week after it, and a deposit chase).
 *
 * Every function takes an open `pg` client or pool so callers can run the work
 * inside their own transaction.
 */

const EG_COUNTRY_CODE = '20';
const CAIRO_TZ = 'Africa/Cairo';
const DEFAULT_DEPOSIT_RATIO = 0.25;
const REMINDER_HORIZON_DAYS = 90;

// Compare Egyptian phone numbers across old local, international, and raw forms.
// Keep this expression in step with normalizePhone(): some historical CRM rows
// predate the international-format storage and still contain local digits.
function normalizedPhoneSql(valueSql) {
  const digits = `regexp_replace(COALESCE(${valueSql}, ''), '[^0-9]', '', 'g')`;
  return `(CASE
    WHEN ${digits} LIKE '0020%' AND length(${digits}) = 14 THEN '0' || substring(${digits} from 5)
    WHEN ${digits} LIKE '20%' AND length(${digits}) = 12 THEN '0' || substring(${digits} from 3)
    WHEN ${digits} LIKE '1%' AND length(${digits}) = 10 THEN '0' || ${digits}
    ELSE ${digits}
  END)`;
}

function customerAccountMatchSql(customerAlias = 'c', userAlias = 'u') {
  const customerPhone = normalizedPhoneSql(`${customerAlias}.phone`);
  const customerRawPhone = normalizedPhoneSql(`${customerAlias}.phone_raw`);
  const userPhone = normalizedPhoneSql(`${userAlias}.phone`);
  return `(${customerAlias}.user_id = ${userAlias}.id
    OR (${customerPhone} <> '' AND ${userPhone} <> '' AND ${customerPhone} = ${userPhone})
    OR (${customerRawPhone} <> '' AND ${userPhone} <> '' AND ${customerRawPhone} = ${userPhone})
    OR (LOWER(BTRIM(COALESCE(${customerAlias}.email, ''))) <> ''
        AND LOWER(BTRIM(COALESCE(${customerAlias}.email, ''))) = LOWER(BTRIM(COALESCE(${userAlias}.email, '')))))`;
}

// Event categories in the booking flow mapped onto the CRM sheet's categories.
const CRM_CATEGORY_BY_EVENT = {
  'زفاف': 'Weddings',
  'خطوبة': 'Weddings',
  'عيد ميلاد': 'Parties',
  'تخرج': 'Parties',
  'حفلات': 'Parties',
  'مؤتمرات': 'Conferences',
  'كافيه': 'Cafes',
  'شركات': 'Corporate Events'
};

/**
 * Reduce any Egyptian number to one comparable form: 201012345678.
 * Handles "01012345678", "+20 101 234 5678", "00201012345678", "1012345678".
 */
function normalizePhone(raw) {
  const digits = String(raw == null ? '' : raw).replace(/\D/g, '');
  if (!digits) return '';
  let d = digits;
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith(EG_COUNTRY_CODE) && d.length >= 12) return d;
  if (d.startsWith('0') && d.length === 11) return EG_COUNTRY_CODE + d.slice(1);
  if (d.length === 10 && d.startsWith('1')) return EG_COUNTRY_CODE + d;
  return d;
}

function displayPhone(raw) {
  return String(raw == null ? '' : raw).trim().slice(0, 40);
}

function crmCategoryForEvent(eventCategory) {
  const key = String(eventCategory || '').trim();
  return CRM_CATEGORY_BY_EVENT[key] || 'Other';
}

/**
 * Find or create the customer record for this person. The normalized phone is
 * the identity: the same person booking twice, or arriving through the CRM
 * sheet, lands on one record. Records with no phone fall back to the name.
 */
async function ensureCustomer(db, input) {
  const data = input || {};
  const name = String(data.fullName || '').trim() || 'عميل غير مسمى';
  const norm = normalizePhone(data.phone);
  const raw = displayPhone(data.phone);

  if (norm) {
    const found = await db.query(
      `SELECT * FROM customers c
        WHERE ${normalizedPhoneSql('c.phone')} = ${normalizedPhoneSql('$1')}
           OR ${normalizedPhoneSql('c.phone_raw')} = ${normalizedPhoneSql('$1')}
           OR ($2::bigint IS NOT NULL AND c.user_id=$2)
           OR ($3::text <> '' AND LOWER(BTRIM(COALESCE(c.email,'')))=LOWER(BTRIM($3)))
        ORDER BY (c.user_id=$2) DESC NULLS LAST,
                 (LOWER(BTRIM(COALESCE(c.email,'')))=LOWER(BTRIM($3))) DESC,
                 (${normalizedPhoneSql('c.phone')} = ${normalizedPhoneSql('$1')}) DESC,
                 c.id DESC
        LIMIT 1`,
      [data.phone, data.userId || null, String(data.email || '').trim()]
    );
    if (found.rowCount > 0) {
      const updated = await db.query(
        `UPDATE customers
            SET full_name = CASE WHEN $2 <> '' THEN $2 ELSE full_name END,
                phone_raw = CASE WHEN $3 <> '' THEN $3 ELSE phone_raw END,
                alt_phone = COALESCE(NULLIF($4, ''), alt_phone),
                email = COALESCE(NULLIF($5, ''), email),
                area = COALESCE(NULLIF($6, ''), area),
                workplace = COALESCE(NULLIF($7, ''), workplace),
                user_id = COALESCE(user_id, $8),
                updated_at = now()
          WHERE id = $1
          RETURNING *`,
        [
          found.rows[0].id, name, raw,
          String(data.altPhone || '').trim(),
          String(data.email || '').trim(),
          String(data.area || '').trim(),
          String(data.workplace || '').trim(),
          data.userId || null
        ]
      );
      return updated.rows[0];
    }
  } else {
    const found = await db.query(
      `SELECT * FROM customers
        WHERE phone = '' AND lower(full_name) = lower($1)
        LIMIT 1`,
      [name]
    );
    if (found.rowCount > 0) {
      if (data.userId && !found.rows[0].user_id) {
        const linked = await db.query(
          'UPDATE customers SET user_id = $1, updated_at = now() WHERE id = $2 RETURNING *',
          [data.userId, found.rows[0].id]
        );
        return linked.rows[0];
      }
      return found.rows[0];
    }
  }

  const inserted = await db.query(
    `INSERT INTO customers (full_name, phone, phone_raw, alt_phone, email, area, workplace, user_id, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [
      name, norm, raw,
      String(data.altPhone || '').trim(),
      String(data.email || '').trim(),
      String(data.area || '').trim(),
      String(data.workplace || '').trim(),
      data.userId || null,
      String(data.notes || '').trim()
    ]
  );
  return inserted.rows[0];
}

/** Append-only follow-up log. Nothing here is ever overwritten. */
async function logInteraction(db, entry) {
  const data = entry || {};
  if (!data.customerId) return null;
  const res = await db.query(
    `INSERT INTO customer_interactions
       (customer_id, booking_id, crm_task_id, kind, summary, outcome, next_action, next_action_date, occurred_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, now()), $10)
     RETURNING *`,
    [
      data.customerId,
      data.bookingId || null,
      data.crmTaskId || null,
      data.kind || 'note',
      String(data.summary || '').trim() || 'متابعة',
      String(data.outcome || '').trim(),
      String(data.nextAction || '').trim(),
      data.nextActionDate || null,
      data.occurredAt || null,
      data.createdBy || null
    ]
  );
  return res.rows[0];
}

/**
 * Money on one booking. Refunds are stored as positive amounts with kind
 * 'refund' and subtracted here, so `paid` is always what the hall actually kept.
 */
async function bookingMoney(db, bookingIds) {
  const ids = (Array.isArray(bookingIds) ? bookingIds : [bookingIds])
    .map((v) => Number(v))
    .filter((v) => Number.isInteger(v) && v > 0);
  const map = new Map();
  if (ids.length === 0) return map;
  const res = await db.query(
    `SELECT b.id,
            b.total_price::float8 AS total_price,
            b.deposit_required::float8 AS deposit_required,
            COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0)::float8 AS paid
       FROM bookings b
       LEFT JOIN payments p ON p.booking_id = b.id
      WHERE b.id = ANY($1::bigint[])
      GROUP BY b.id`,
    [ids]
  );
  for (const row of res.rows) {
    const total = Number(row.total_price) || 0;
    const paid = Number(row.paid) || 0;
    map.set(String(row.id), {
      total,
      deposit_required: Number(row.deposit_required) || 0,
      paid,
      remaining: Math.round((total - paid) * 100) / 100
    });
  }
  return map;
}

/**
 * Record a deposit / installment / final payment against a booking.
 * Returns the payment plus the fresh balance.
 */
async function recordPayment(db, input) {
  const data = input || {};
  const bookingId = Number(data.bookingId);
  if (!Number.isInteger(bookingId) || bookingId <= 0) {
    const err = new Error('معرف الحجز غير صالح.');
    err.status = 400;
    throw err;
  }
  const amount = Math.round((Number(data.amount) || 0) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    const err = new Error('قيمة الدفعة يجب أن تكون أكبر من صفر.');
    err.status = 400;
    throw err;
  }
  const kind = ['deposit', 'installment', 'final', 'refund'].includes(data.kind) ? data.kind : 'deposit';
  const method = ['cash', 'instapay', 'vodafone_cash', 'bank_transfer', 'card', 'other'].includes(data.method)
    ? data.method
    : 'cash';

  const bookingRes = await db.query(
    'SELECT id, customer_id, party_title, total_price::float8 AS total_price FROM bookings WHERE id = $1',
    [bookingId]
  );
  if (bookingRes.rowCount === 0) {
    const err = new Error('الحجز غير موجود.');
    err.status = 404;
    throw err;
  }
  const booking = bookingRes.rows[0];
  const money = await bookingMoney(db, bookingId);
  const current = money.get(String(bookingId)) || { paid: 0, total: Number(booking.total_price) || 0, remaining: 0 };

  if (kind === 'refund') {
    if (amount > current.paid) {
      const err = new Error(`قيمة الاسترداد أكبر من المدفوع (${current.paid} ج.م).`);
      err.status = 400;
      throw err;
    }
  } else if (amount > current.remaining + 0.01) {
    const err = new Error(`المبلغ أكبر من المتبقي على الحجز (${current.remaining} ج.م).`);
    err.status = 400;
    throw err;
  }

  const inserted = await db.query(
    `INSERT INTO payments (booking_id, customer_id, amount, kind, method, reference, note, paid_at, recorded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, now()), $9)
     RETURNING *`,
    [
      bookingId,
      booking.customer_id || null,
      amount, kind, method,
      String(data.reference || '').trim().slice(0, 120),
      String(data.note || '').trim().slice(0, 500),
      data.paidAt || null,
      data.recordedBy || null
    ]
  );

  const after = await bookingMoney(db, bookingId);
  const balance = after.get(String(bookingId)) || current;

  if (booking.customer_id) {
    const kindLabel = { deposit: 'عربون', installment: 'قسط', final: 'دفعة أخيرة', refund: 'استرداد' }[kind];
    await logInteraction(db, {
      customerId: booking.customer_id,
      bookingId,
      kind: 'payment',
      summary: `${kindLabel}: ${amount} ج.م على حجز (${booking.party_title})`,
      outcome: `المتبقي ${balance.remaining} ج.م`,
      createdBy: data.recordedBy || null
    });
  }

  // The deposit chase reminder is done once the required deposit is covered.
  if (kind !== 'refund' && balance.deposit_required > 0 && balance.paid + 0.01 >= balance.deposit_required) {
    await db.query(
      `UPDATE crm_reminders
          SET status = 'done', completed_at = now(), completed_by = $2, updated_at = now()
        WHERE dedupe_key = $1 AND status = 'pending'`,
      [`deposit_due:${bookingId}`, data.recordedBy || null]
    );
  }

  return { payment: inserted.rows[0], balance };
}

/**
 * Link one booking to a customer record, and (when the booking is approved)
 * create the CRM task, the deposit requirement and the follow-up reminders.
 * Safe to call more than once: every step is idempotent.
 */
async function linkBooking(db, bookingId, options) {
  const opts = options || {};
  const id = Number(bookingId);
  if (!Number.isInteger(id) || id <= 0) return null;

  const res = await db.query(
    `SELECT b.*, u.full_name AS user_full_name, u.phone AS user_phone, u.email AS user_email,
            COALESCE(e.category, '') AS event_category,
            COALESCE(e.venue_name, '') AS event_venue,
            COALESCE(e.title, '') AS event_title,
            COALESCE(e.time_slot, '') AS event_time_slot,
            to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date_str,
            to_char(b.requested_date - 7, 'YYYY-MM-DD') AS follow_up_date_str
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       LEFT JOIN events e ON e.id = b.event_id
      WHERE b.id = $1`,
    [id]
  );
  if (res.rowCount === 0) return null;
  const booking = res.rows[0];

  const customer = await ensureCustomer(db, {
    fullName: String(booking.client_name || '').trim() || booking.user_full_name,
    phone: String(booking.client_phone || '').trim() || booking.user_phone,
    email: booking.user_email,
    area: booking.area || '',
    workplace: String(booking.custom_venue || '').trim() || booking.event_venue,
    userId: booking.user_id
  });

  await db.query(
    'UPDATE bookings SET customer_id = $1 WHERE id = $2 AND customer_id IS DISTINCT FROM $1',
    [customer.id, id]
  );

  let task = null;
  if (booking.status === 'approved') {
    const staffRes = await db.query(
      `SELECT id FROM users
        WHERE role = 'staff'
        ORDER BY (id = $1) DESC, id ASC
        LIMIT 1`,
      [booking.assigned_staff_id || 0]
    );
    const staffId = booking.assigned_staff_id || (staffRes.rows[0] ? staffRes.rows[0].id : null);

    await db.query(
      `UPDATE bookings
          SET deposit_required = CASE
                WHEN deposit_required > 0 THEN deposit_required
                ELSE ROUND(total_price * $2, 2)
              END,
              assigned_staff_id = COALESCE(assigned_staff_id, $3)
        WHERE id = $1`,
      [id, DEFAULT_DEPOSIT_RATIO, staffId]
    );

    const existingTask = await db.query('SELECT id FROM crm_tasks WHERE booking_id = $1 LIMIT 1', [id]);
    if (existingTask.rowCount > 0) {
      task = { id: existingTask.rows[0].id };
    } else {
      const inserted = await db.query(
        `INSERT INTO crm_tasks (
           customer_code, customer_name, contact_number, area, workplace, category,
           last_comment, next_move, assigned_staff_id, created_by, approved_by_management,
           meetings_count, status, priority, scheduled_date, scheduled_time, customer_id, booking_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true, 0, 'pending', 'high', $11, $12, $13, $14)
         ON CONFLICT (booking_id) DO NOTHING
         RETURNING id`,
        [
          `CRM-B${booking.booking_code}`.slice(0, 40),
          customer.full_name,
          customer.phone_raw || customer.phone,
          String(booking.area || '').trim() || 'Asyut',
          String(booking.custom_venue || '').trim() || booking.event_venue,
          crmCategoryForEvent(booking.event_category),
          `حجز معتمد (${booking.booking_code}) — ${booking.party_title}`,
          'تأكيد العربون وتجهيز الحفلة',
          staffId,
          opts.actorId || null,
          booking.follow_up_date_str,
          booking.event_time_slot || '',
          customer.id,
          id
        ]
      );
      task = inserted.rows[0] || null;
    }

    if (task && task.id) {
      await db.query('UPDATE crm_tasks SET customer_id = $1 WHERE id = $2 AND customer_id IS NULL', [customer.id, task.id]);
    }

    await logInteraction(db, {
      customerId: customer.id,
      bookingId: id,
      crmTaskId: task ? task.id : null,
      kind: 'status',
      summary: `تم اعتماد الحجز (${booking.booking_code}) — ${booking.party_title}`,
      outcome: `العربون المطلوب ${Math.round(Number(booking.total_price) * DEFAULT_DEPOSIT_RATIO * 100) / 100} ج.م`,
      nextAction: 'تأكيد العربون وتجهيز الحفلة',
      createdBy: opts.actorId || null
    });
  }

  await generateReminders(db, { bookingId: id });
  return { customer, task };
}

/**
 * Create/refresh the reminder rows. Every reminder has a dedupe key so this can
 * run on every page load (or from a cron job) without duplicating anything.
 *
 *  pre_event   - day before the event, 09:00 Cairo, to the assigned staff
 *  post_event  - one week after the event, 10:00 Cairo, follow-up + review ask
 *  deposit_due - three days after approval when the deposit is still unpaid
 *  follow_up   - the scheduled_date of a CRM task
 */
async function generateReminders(db, options) {
  const opts = options || {};
  const horizon = Number(opts.horizonDays) || REMINDER_HORIZON_DAYS;
  const onlyBooking = Number(opts.bookingId) || null;
  const bookingFilter = onlyBooking ? 'AND b.id = $2' : '';
  const bookingParams = onlyBooking ? [horizon, onlyBooking] : [horizon];
  // The deposit query filters on the booking id alone, so it needs its own params.
  const depositFilter = onlyBooking ? 'AND b.id = $1' : '';
  const depositParams = onlyBooking ? [onlyBooking] : [];

  await db.query(
    `INSERT INTO crm_reminders (booking_id, customer_id, kind, audience, due_at, title, body, dedupe_key)
     SELECT b.id, b.customer_id, 'pre_event', 'staff',
            ((b.requested_date - INTERVAL '1 day') + TIME '09:00') AT TIME ZONE '${CAIRO_TZ}',
            'تذكير: حفلة غداً — ' || b.party_title,
            'العميل: ' || COALESCE(NULLIF(b.client_name, ''), u.full_name)
              || ' · ' || COALESCE(NULLIF(b.client_phone, ''), u.phone, 'بدون رقم')
              || ' · عدد الضيوف: ' || b.guest_count
              || ' · الحجز: ' || b.booking_code,
            'pre_event:' || b.id
       FROM bookings b
       JOIN users u ON u.id = b.user_id
      WHERE b.status IN ('approved', 'completed')
        AND b.requested_date >= CURRENT_DATE - INTERVAL '1 day'
        AND b.requested_date <= CURRENT_DATE + ($1 || ' days')::interval
        ${bookingFilter}
     ON CONFLICT (dedupe_key) DO UPDATE
       SET due_at = EXCLUDED.due_at, title = EXCLUDED.title, body = EXCLUDED.body, updated_at = now()
       WHERE crm_reminders.status = 'pending'`,
    bookingParams
  );

  await db.query(
    `INSERT INTO crm_reminders (booking_id, customer_id, kind, audience, due_at, title, body, dedupe_key)
     SELECT b.id, b.customer_id, 'post_event', 'staff',
            ((b.requested_date + INTERVAL '7 days') + TIME '10:00') AT TIME ZONE '${CAIRO_TZ}',
            'متابعة بعد الحفلة — ' || b.party_title,
            'اتصل بالعميل ' || COALESCE(NULLIF(b.client_name, ''), u.full_name)
              || '، اشكره على الحفلة، واطلب تقييم + عرض الباقة القادمة.',
            'post_event:' || b.id
       FROM bookings b
       JOIN users u ON u.id = b.user_id
      WHERE b.status IN ('approved', 'completed')
        AND b.requested_date >= CURRENT_DATE - INTERVAL '30 days'
        AND b.requested_date <= CURRENT_DATE + ($1 || ' days')::interval
        ${bookingFilter}
     ON CONFLICT (dedupe_key) DO UPDATE
       SET due_at = EXCLUDED.due_at, title = EXCLUDED.title, body = EXCLUDED.body, updated_at = now()
       WHERE crm_reminders.status = 'pending'`,
    bookingParams
  );

  await db.query(
    `INSERT INTO crm_reminders (booking_id, customer_id, kind, audience, due_at, title, body, dedupe_key)
     SELECT b.id, b.customer_id, 'deposit_due', 'manager',
            COALESCE(b.decided_at, b.created_at) + INTERVAL '3 days',
            'تحصيل العربون — ' || b.party_title,
            'المطلوب: ' || b.deposit_required || ' ج.م · المدفوع: ' || COALESCE(pay.paid, 0) || ' ج.م'
              || ' · العميل: ' || COALESCE(NULLIF(b.client_name, ''), u.full_name),
            'deposit_due:' || b.id
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       LEFT JOIN (
         SELECT booking_id, SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) AS paid
           FROM payments GROUP BY booking_id
       ) pay ON pay.booking_id = b.id
      WHERE b.status = 'approved'
        AND b.deposit_required > 0
        AND COALESCE(pay.paid, 0) < b.deposit_required
        ${depositFilter}
     ON CONFLICT (dedupe_key) DO UPDATE
       SET due_at = EXCLUDED.due_at, title = EXCLUDED.title, body = EXCLUDED.body, updated_at = now()
       WHERE crm_reminders.status = 'pending'`,
    depositParams
  );

  await db.query(
    `INSERT INTO crm_reminders (crm_task_id, customer_id, kind, audience, due_at, title, body, dedupe_key)
     SELECT t.id, t.customer_id, 'follow_up', 'staff',
            (t.scheduled_date + TIME '09:00') AT TIME ZONE '${CAIRO_TZ}',
            'متابعة: ' || t.customer_name,
            COALESCE(NULLIF(t.next_move, ''), 'تنفيذ الخطوة القادمة') || ' · ' || COALESCE(t.customer_code, ''),
            'follow_up:' || t.id
       FROM crm_tasks t
      WHERE t.status IN ('pending', 'in_progress')
        AND t.scheduled_date IS NOT NULL
        AND t.scheduled_date >= CURRENT_DATE - INTERVAL '60 days'
        AND t.scheduled_date <= CURRENT_DATE + ($1 || ' days')::interval
        AND ($2::bigint IS NULL OR t.booking_id = $2::bigint)
     ON CONFLICT (dedupe_key) DO UPDATE
       SET due_at = EXCLUDED.due_at, title = EXCLUDED.title, body = EXCLUDED.body, updated_at = now()
       WHERE crm_reminders.status = 'pending'`,
    [horizon, onlyBooking]
  );
}

/** Everything the customer file needs in one round trip. */
async function customerProfile(db, customerId) {
  const id = Number(customerId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const customerRes = await db.query(
    `SELECT c.*, (u.id IS NOT NULL) AS has_account
       FROM customers c
       LEFT JOIN LATERAL (
         SELECT u.id FROM users u
          WHERE u.role='customer' AND ${customerAccountMatchSql('c', 'u')}
          ORDER BY (c.user_id=u.id) DESC,
                   (${normalizedPhoneSql('c.phone')}=${normalizedPhoneSql('u.phone')}) DESC,
                   u.is_active DESC, u.id DESC
          LIMIT 1
       ) u ON true
      WHERE c.id=$1`,
    [id]
  );
  if (customerRes.rowCount === 0) return null;
  const customer = customerRes.rows[0];

  const [bookingsRes, paymentsRes, interactionsRes, tasksRes, remindersRes] = await Promise.all([
    db.query(
      `SELECT b.id, b.booking_code, b.party_title, b.status,
              to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date,
              b.guest_count, b.total_price::float8 AS total_price,
              b.deposit_required::float8 AS deposit_required,
              b.assigned_staff_id,
              COALESCE(s.full_name, s.username) AS assigned_staff_name,
              COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0)::float8 AS paid
         FROM bookings b
         LEFT JOIN users s ON s.id = b.assigned_staff_id
         LEFT JOIN payments p ON p.booking_id = b.id
        WHERE b.customer_id = $1
        GROUP BY b.id, s.full_name, s.username
        ORDER BY b.requested_date DESC, b.id DESC
        LIMIT 100`,
      [id]
    ),
    db.query(
      `SELECT p.id, p.booking_id, p.amount::float8 AS amount, p.kind, p.method, p.reference, p.note,
              p.paid_at, COALESCE(u.full_name, u.username, '—') AS recorded_by_name
         FROM payments p
         LEFT JOIN users u ON u.id = p.recorded_by
        WHERE p.customer_id = $1 OR p.booking_id IN (SELECT id FROM bookings WHERE customer_id = $1)
        ORDER BY p.paid_at DESC, p.id DESC
        LIMIT 200`,
      [id]
    ),
    db.query(
      `SELECT i.id, i.booking_id, i.crm_task_id, i.kind, i.summary, i.outcome, i.next_action,
              to_char(i.next_action_date, 'YYYY-MM-DD') AS next_action_date,
              i.occurred_at, COALESCE(u.full_name, u.username, '—') AS created_by_name
         FROM customer_interactions i
         LEFT JOIN users u ON u.id = i.created_by
        WHERE i.customer_id = $1
        ORDER BY i.occurred_at DESC, i.id DESC
        LIMIT 200`,
      [id]
    ),
    db.query(
      `SELECT t.id, t.customer_code, t.next_move, t.status, t.priority, t.last_comment,
              to_char(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date, t.scheduled_time,
              t.booking_id, COALESCE(s.full_name, s.username) AS assigned_staff_name
         FROM crm_tasks t
         LEFT JOIN users s ON s.id = t.assigned_staff_id
        WHERE t.customer_id = $1 OR t.booking_id IN (SELECT id FROM bookings WHERE customer_id = $1)
        ORDER BY COALESCE(t.scheduled_date, DATE '9999-12-31') ASC, t.id DESC
        LIMIT 100`,
      [id]
    ),
    db.query(
      `SELECT r.id, r.kind, r.due_at, r.status, r.title, r.body, r.booking_id, r.crm_task_id
         FROM crm_reminders r
        WHERE (r.customer_id = $1 OR r.booking_id IN (SELECT id FROM bookings WHERE customer_id = $1))
          AND r.status = 'pending'
        ORDER BY r.due_at ASC
        LIMIT 50`,
      [id]
    )
  ]);

  const bookings = bookingsRes.rows.map((b) => ({
    ...b,
    remaining: Math.round((Number(b.total_price) - Number(b.paid)) * 100) / 100
  }));
  const totals = bookings.reduce((acc, b) => {
    if (b.status !== 'rejected') {
      acc.total += Number(b.total_price) || 0;
      acc.paid += Number(b.paid) || 0;
    }
    return acc;
  }, { total: 0, paid: 0 });

  return {
    customer,
    bookings,
    payments: paymentsRes.rows,
    interactions: interactionsRes.rows,
    tasks: tasksRes.rows,
    reminders: remindersRes.rows,
    totals: {
      bookings: bookings.length,
      total_value: Math.round(totals.total * 100) / 100,
      paid: Math.round(totals.paid * 100) / 100,
      remaining: Math.round((totals.total - totals.paid) * 100) / 100
    }
  };
}

/** Customer list with booking count and money totals, newest first. */
async function listCustomers(db, options) {
  const opts = options || {};
  const limit = Math.min(Math.max(Number(opts.limit) || 20, 1), 100);
  const q = String(opts.q || '').trim();
  const cursorId = Number(opts.cursorId) || null;
  const normPhone = normalizePhone(q);
  const params = [];
  const where = [];

  if (q) {
    params.push(`%${q}%`);
    const nameP = params.length;
    params.push(`%${normPhone || q}%`);
    const phoneP = params.length;
    where.push(`(c.full_name ILIKE $${nameP} OR c.phone LIKE $${phoneP} OR c.phone_raw ILIKE $${nameP} OR ${normalizedPhoneSql('c.phone')} LIKE ${normalizedPhoneSql('$' + phoneP)} || '%' OR ${normalizedPhoneSql('c.phone_raw')} LIKE ${normalizedPhoneSql('$' + phoneP)} || '%')`);
  }
  if (cursorId) {
    params.push(cursorId);
    where.push(`c.id < $${params.length}`);
  }
  params.push(limit + 1);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const orphanMode = String(opts.orphansOnly || '').toLowerCase() === 'true';
  const res = await db.query(
    `SELECT c.id, c.full_name, c.phone, c.phone_raw, c.email, c.area, c.workplace, c.user_id,
            (u.id IS NOT NULL) AS has_account,
            c.created_at, c.updated_at,
            COALESCE(agg.bookings_count, 0)::int AS bookings_count,
            COALESCE(agg.total_value, 0)::float8 AS total_value,
            COALESCE(agg.paid_value, 0)::float8 AS paid_value
       FROM customers c
       LEFT JOIN LATERAL (
         SELECT u.id
           FROM users u
          WHERE u.role='customer' AND ${customerAccountMatchSql('c', 'u')}
          ORDER BY (c.user_id=u.id) DESC,
                   (${normalizedPhoneSql('c.phone')} = ${normalizedPhoneSql('u.phone')}) DESC,
                   u.is_active DESC, u.id DESC
          LIMIT 1
       ) u ON true
       LEFT JOIN (
         SELECT b.customer_id,
                COUNT(*)::int AS bookings_count,
                SUM(b.total_price) AS total_value,
                SUM(COALESCE(pay.paid, 0)) AS paid_value
           FROM bookings b
           LEFT JOIN (
             SELECT booking_id, SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) AS paid
               FROM payments GROUP BY booking_id
           ) pay ON pay.booking_id = b.id
          WHERE b.customer_id IS NOT NULL AND b.status <> 'rejected'
          GROUP BY b.customer_id
       ) agg ON agg.customer_id = c.id
       ${whereSql}${whereSql ? ' AND' : ' WHERE'} ${orphanMode ? 'u.id IS NULL' : 'true'}
      ORDER BY c.id DESC
      LIMIT $${params.length}`,
    params
  );

  const hasMore = res.rows.length > limit;
  const rows = hasMore ? res.rows.slice(0, limit) : res.rows;
  return {
    customers: rows.map((row) => ({
      ...row,
      remaining_value: Math.round((Number(row.total_value) - Number(row.paid_value)) * 100) / 100
    })),
    pagination: {
      limit,
      hasMore,
      nextCursor: hasMore && rows.length ? String(rows[rows.length - 1].id) : null
    }
  };
}

/**
 * One-off catch-up for a database that already has bookings and CRM rows:
 * link every booking and every typed CRM row to a customer record, and create
 * the CRM tasks for bookings that were approved before this feature existed.
 */
async function syncAll(db) {
  const bookings = await db.query('SELECT id FROM bookings ORDER BY id ASC LIMIT 5000');
  let linked = 0;
  for (const row of bookings.rows) {
    const result = await linkBooking(db, row.id);
    if (result) linked += 1;
  }

  const tasks = await db.query('SELECT id, customer_name, contact_number, workplace, area FROM crm_tasks WHERE customer_id IS NULL LIMIT 5000');
  let tasksLinked = 0;
  for (const row of tasks.rows) {
    const customer = await ensureCustomer(db, {
      fullName: row.customer_name,
      phone: row.contact_number,
      area: row.area,
      workplace: row.workplace
    });
    await db.query('UPDATE crm_tasks SET customer_id = $1 WHERE id = $2', [customer.id, row.id]);
    tasksLinked += 1;
  }

  await generateReminders(db, {});
  return { bookings_linked: linked, tasks_linked: tasksLinked };
}

module.exports = {
  normalizePhone,
  normalizedPhoneSql,
  customerAccountMatchSql,
  ensureCustomer,
  logInteraction,
  bookingMoney,
  recordPayment,
  linkBooking,
  generateReminders,
  customerProfile,
  listCustomers,
  syncAll,
  DEFAULT_DEPOSIT_RATIO
};
