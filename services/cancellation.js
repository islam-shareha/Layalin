'use strict';

const { notifyWaitlistForParty } = require('./waitlist');

const DEFAULT_POLICY = {
  deadlineHours: 48,
  refundPercent: 100,
  lateRefundPercent: 50
};

function clampPercent(val, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
}

function clampHours(val, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(720, Math.round(n));
}

async function getCancellationPolicy(db) {
  const res = await db.query(
    `SELECT key, value
       FROM app_settings
      WHERE key IN ('cancellation_deadline_hours', 'cancellation_refund_percent', 'cancellation_late_refund_percent')`
  );
  const map = {};
  for (const row of res.rows) {
    map[row.key] = row.value;
  }
  return {
    deadlineHours: clampHours(map.cancellation_deadline_hours, DEFAULT_POLICY.deadlineHours),
    refundPercent: clampPercent(map.cancellation_refund_percent, DEFAULT_POLICY.refundPercent),
    lateRefundPercent: clampPercent(map.cancellation_late_refund_percent, DEFAULT_POLICY.lateRefundPercent)
  };
}

async function updateCancellationPolicy(db, { deadlineHours, refundPercent, lateRefundPercent }) {
  const clean = {
    deadlineHours: clampHours(deadlineHours, DEFAULT_POLICY.deadlineHours),
    refundPercent: clampPercent(refundPercent, DEFAULT_POLICY.refundPercent),
    lateRefundPercent: clampPercent(lateRefundPercent, DEFAULT_POLICY.lateRefundPercent)
  };

  const pairs = [
    ['cancellation_deadline_hours', String(clean.deadlineHours)],
    ['cancellation_refund_percent', String(clean.refundPercent)],
    ['cancellation_late_refund_percent', String(clean.lateRefundPercent)]
  ];

  for (const [k, v] of pairs) {
    await db.query(
      `INSERT INTO app_settings (key, value)
       VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [k, v]
    );
  }
  return clean;
}

function parseEventDateTime(requestedDate, timeSlot) {
  const dateStr = String(requestedDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const timeMatch = String(timeSlot || '').match(/(\d{1,2}):(\d{2})/);
  const hh = timeMatch ? String(timeMatch[1]).padStart(2, '0') : '18';
  const mm = timeMatch ? String(timeMatch[2]).padStart(2, '0') : '00';
  const d = new Date(`${dateStr}T${hh}:${mm}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function calculateRefund({ requestedDate, timeSlot = '', paidAmount = 0, policy = DEFAULT_POLICY, now = new Date() }) {
  const paid = Math.max(0, Number(paidAmount) || 0);
  const eventAt = parseEventDateTime(requestedDate, timeSlot);
  if (!eventAt) {
    const pct = clampPercent(policy.refundPercent, 100);
    return {
      hoursRemaining: null,
      isBeforeDeadline: true,
      refundPercent: pct,
      refundAmount: Math.round(paid * (pct / 100) * 100) / 100
    };
  }

  const hoursRemaining = (eventAt.getTime() - now.getTime()) / (1000 * 60 * 60);
  const isBeforeDeadline = hoursRemaining >= policy.deadlineHours;
  const refundPercent = isBeforeDeadline
    ? clampPercent(policy.refundPercent, 100)
    : clampPercent(policy.lateRefundPercent, 0);
  const refundAmount = Math.round(paid * (refundPercent / 100) * 100) / 100;

  return {
    hoursRemaining: Math.round(hoursRemaining * 10) / 10,
    isBeforeDeadline,
    refundPercent,
    refundAmount
  };
}

async function cancelBookingWithPolicy(db, { bookingId, actor, reason = '' }) {
  const id = Number(bookingId);
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error('معرف الحجز غير صالح.');
    err.status = 400;
    throw err;
  }

  const found = await db.query(
    `SELECT b.id, b.booking_code, b.user_id, b.event_id, b.offer_id, b.booking_type,
            b.party_title, b.status, b.payment_status, b.total_price::float8 AS total_price,
            COALESCE((
              SELECT SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END)
                FROM payments p
               WHERE p.booking_id = b.id
            ), 0)::float8 AS paid_amount,
            to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date,
            COALESCE(e.time_slot, '') AS time_slot
       FROM bookings b
       LEFT JOIN events e ON e.id = b.event_id
      WHERE b.id = $1
      FOR UPDATE OF b`,
    [id]
  );

  if (!found.rowCount) {
    const err = new Error('الحجز غير موجود.');
    err.status = 404;
    throw err;
  }

  const booking = found.rows[0];
  const isManagerOrStaff = actor && (actor.role === 'manager' || actor.role === 'staff');
  if (!isManagerOrStaff && Number(booking.user_id) !== Number(actor && actor.id)) {
    const err = new Error('غير مسموح لك بإلغاء هذا الحجز.');
    err.status = 403;
    throw err;
  }

  if (booking.status === 'cancelled') {
    const err = new Error('هذا الحجز ملغي بالفعل.');
    err.status = 400;
    throw err;
  }
  if (booking.status === 'rejected' || booking.status === 'completed') {
    const err = new Error('لا يمكن إلغاء حجز مرفوض أو مكتمل.');
    err.status = 400;
    throw err;
  }

  const policy = await getCancellationPolicy(db);
  const effectivePaid = booking.payment_status === 'paid'
    ? Math.max(Number(booking.paid_amount) || 0, Number(booking.total_price) || 0)
    : Math.max(0, Number(booking.paid_amount) || 0);

  const refund = calculateRefund({
    requestedDate: booking.requested_date,
    timeSlot: booking.time_slot,
    paidAmount: effectivePaid,
    policy
  });

  const cleanReason = String(reason || '').trim().slice(0, 300);

  await db.query(
    `UPDATE bookings
        SET status = 'cancelled',
            cancelled_at = now(),
            cancellation_reason = $2,
            refund_percent = $3,
            refund_amount = $4
      WHERE id = $1`,
    [id, cleanReason, refund.refundPercent, refund.refundAmount]
  );

  // Deactivate all QR passes linked to this booking
  const deactivated = await db.query(
    `UPDATE guest_passes
        SET is_active = false
      WHERE booking_id = $1 AND is_active = true
      RETURNING id`,
    [id]
  );

  // Notify the customer
  if (booking.user_id) {
    const refundNote = effectivePaid > 0
      ? ` نسبة الاسترجاع: ${refund.refundPercent}% (${refund.refundAmount} ج.م).`
      : '';
    await db.query(
      `INSERT INTO notifications (user_id, booking_id, title, message)
       VALUES ($1, $2, $3, $4)`,
      [
        booking.user_id,
        id,
        'تم إلغاء الحجز',
        `تم إلغاء الحجز (${booking.booking_code}) وإبطال تذاكر الـ QR المرتبطة به.${refundNote}`
      ]
    );
  }

  let waitlistNotified = 0;
  if (booking.booking_type === 'ticket' && (booking.event_id || booking.offer_id)) {
    const wRes = await notifyWaitlistForParty(db, {
      eventId: booking.event_id,
      offerId: booking.offer_id,
      partyTitle: booking.party_title
    });
    waitlistNotified = wRes.notifiedCount;
  }

  return {
    bookingId: id,
    bookingCode: booking.booking_code,
    status: 'cancelled',
    deactivatedPasses: deactivated.rowCount,
    waitlistNotified,
    policy,
    refund
  };
}

module.exports = {
  DEFAULT_POLICY,
  getCancellationPolicy,
  updateCancellationPolicy,
  calculateRefund,
  cancelBookingWithPolicy
};
