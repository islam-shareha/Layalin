'use strict';

/**
 * Waitlist for sold-out parties (events or party_offers).
 * When a ticket booking is cancelled or rejected, waiting users receive a notification.
 */

function parsePositiveId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function notifyWaitlistForParty(db, { eventId = null, offerId = null, partyTitle = '' } = {}) {
  const eId = parsePositiveId(eventId);
  const oId = parsePositiveId(offerId);
  if (!eId && !oId) return { notifiedCount: 0 };

  const where = eId ? 'event_id = $1' : 'offer_id = $1';
  const targetId = eId || oId;

  const waiting = await db.query(
    `SELECT id, user_id
       FROM party_waitlist
      WHERE ${where} AND status = 'waiting'
      ORDER BY created_at ASC`,
    [targetId]
  );
  if (!waiting.rowCount) return { notifiedCount: 0 };

  const label = String(partyTitle || '').trim() || 'الحفلة';
  const title = 'تذاكر متاحة الآن!';
  const message = `أصبحت تذاكر «${label}» متاحة الآن بعد إلغاء حجز آخر — بادر بالحجز قبل نفادها!`;

  for (const row of waiting.rows) {
    await db.query(
      `INSERT INTO notifications (user_id, title, message)
       VALUES ($1, $2, $3)`,
      [row.user_id, title, message]
    );
  }

  const ids = waiting.rows.map((r) => r.id);
  await db.query(
    `UPDATE party_waitlist
        SET status = 'notified', notified_at = now()
      WHERE id = ANY($1::bigint[])`,
    [ids]
  );

  return { notifiedCount: ids.length };
}

async function joinWaitlist(db, { userId, eventId = null, offerId = null, ticketsWanted = 1 }) {
  const eId = parsePositiveId(eventId);
  const oId = parsePositiveId(offerId);
  if ((!eId && !oId) || (eId && oId)) {
    const err = new Error('اختر الحفلة أو العرض المطلوب لقائمة الانتظار.');
    err.status = 400;
    throw err;
  }

  const count = Math.max(1, Math.min(20, Number(ticketsWanted) || 1));

  // Verify the party/offer exists
  if (eId) {
    const ev = await db.query('SELECT id, title, tickets_enabled FROM events WHERE id = $1 AND is_active = true', [eId]);
    if (!ev.rowCount) {
      const err = new Error('الحفلة غير موجودة.');
      err.status = 404;
      throw err;
    }
    if (!ev.rows[0].tickets_enabled) {
      const err = new Error('بيع التذاكر مقفول للحفلة دي.');
      err.status = 400;
      throw err;
    }
  } else {
    const off = await db.query('SELECT id, venue_name FROM party_offers WHERE id = $1 AND is_active = true', [oId]);
    if (!off.rowCount) {
      const err = new Error('العرض غير موجود.');
      err.status = 404;
      throw err;
    }
  }

  const existing = await db.query(
    `SELECT id, tickets_wanted, status, created_at
       FROM party_waitlist
      WHERE user_id = $1 AND ${eId ? 'event_id = $2' : 'offer_id = $2'} AND status = 'waiting'`,
    [userId, eId || oId]
  );
  if (existing.rowCount) {
    return { entry: existing.rows[0], alreadyWaiting: true };
  }

  const inserted = await db.query(
    `INSERT INTO party_waitlist (event_id, offer_id, user_id, tickets_wanted)
     VALUES ($1, $2, $3, $4)
     RETURNING id, event_id, offer_id, user_id, tickets_wanted, status, created_at`,
    [eId, oId, userId, count]
  );
  return { entry: inserted.rows[0], alreadyWaiting: false };
}

async function leaveWaitlist(db, { userId, waitlistId }) {
  const id = parsePositiveId(waitlistId);
  if (!id) {
    const err = new Error('معرف قائمة الانتظار غير صالح.');
    err.status = 400;
    throw err;
  }
  const updated = await db.query(
    `UPDATE party_waitlist
        SET status = 'cancelled'
      WHERE id = $1 AND user_id = $2 AND status = 'waiting'
      RETURNING id`,
    [id, userId]
  );
  if (!updated.rowCount) {
    const err = new Error('الطلب غير موجود في قائمة الانتظار.');
    err.status = 404;
    throw err;
  }
  return { cancelled: true, id };
}

async function listUserWaitlist(db, userId) {
  const result = await db.query(
    `SELECT w.id, w.event_id, w.offer_id, w.tickets_wanted, w.status, w.notified_at, w.created_at,
            COALESCE(e.title, po.venue_name, '') AS party_title,
            to_char(COALESCE(e.event_date, po.event_date), 'YYYY-MM-DD') AS event_date
       FROM party_waitlist w
       LEFT JOIN events e ON e.id = w.event_id
       LEFT JOIN party_offers po ON po.id = w.offer_id
      WHERE w.user_id = $1 AND w.status IN ('waiting', 'notified')
      ORDER BY w.created_at DESC
      LIMIT 30`,
    [userId]
  );
  return result.rows;
}

async function listManagerWaitlist(db) {
  const result = await db.query(
    `SELECT w.id, w.event_id, w.offer_id, w.tickets_wanted, w.status, w.notified_at, w.created_at,
            u.full_name AS customer_name, u.phone AS customer_phone,
            COALESCE(e.title, po.venue_name, '') AS party_title,
            to_char(COALESCE(e.event_date, po.event_date), 'YYYY-MM-DD') AS event_date
       FROM party_waitlist w
       JOIN users u ON u.id = w.user_id
       LEFT JOIN events e ON e.id = w.event_id
       LEFT JOIN party_offers po ON po.id = w.offer_id
      ORDER BY w.created_at DESC
      LIMIT 100`
  );
  return result.rows;
}

module.exports = {
  notifyWaitlistForParty,
  joinWaitlist,
  leaveWaitlist,
  listUserWaitlist,
  listManagerWaitlist
};
