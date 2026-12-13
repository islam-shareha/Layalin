'use strict';

/**
 * One place that turns a settled ticket payment into QR passes.
 *
 * Both settlement routes (the manager confirming from the pending list, and a
 * provider webhook) call this, and both check first that the booking has no pass
 * yet, so a payment that is confirmed twice can never issue a second set.
 */

const crypto = require('node:crypto');

async function issuePasses(db, options) {
  const opts = options || {};
  const passes = [];
  for (let index = 1; index <= opts.tickets; index += 1) {
    const qrToken = `LAYALI-${opts.bookingId}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const inserted = await db.query(
      `INSERT INTO guest_passes (booking_id, guest_name, qr_token, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id, guest_name, qr_token, is_active, scan_count, created_at`,
      [opts.bookingId, `${opts.customerName} - تذكرة ${index}`, qrToken, opts.actorId || null]
    );
    const row = inserted.rows[0];
    passes.push(Object.assign({}, row, { pdfUrl: `/api/passes/${row.id}/pdf` }));
  }
  return passes;
}

async function passesFor(db, bookingId) {
  const result = await db.query(
    `SELECT id, booking_id, guest_name, qr_token, is_active, scan_count, first_scanned_at, created_at
       FROM guest_passes WHERE booking_id = $1 ORDER BY id ASC`,
    [bookingId]
  );
  return result.rows.map((row) => Object.assign({}, row, {
    qrUrl: `/api/passes/${row.id}/qr.png`,
    pdfUrl: `/api/passes/${row.id}/pdf`
  }));
}

module.exports = { issuePasses, passesFor };
