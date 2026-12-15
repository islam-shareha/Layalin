'use strict';

/**
 * Ticket booking for upcoming parties.
 *
 * A «حفلة» with a future date is an events row (event_date, time_slot, capacity,
 * price, image_url). Ticket selling is switched on per event with
 * events.tickets_enabled and priced with events.ticket_price, both editable by
 * the manager.
 *
 * A ticket booking is a normal bookings row with booking_type = 'ticket': the
 * ticket count is guest_count/ticket_count, the money is recorded in payments,
 * and every ticket becomes a guest_passes row, which is the same QR token the
 * door scanner already verifies. Nothing here is a second QR implementation.
 *
 * Payment goes through services/ticket-payments.js. Two paths:
 *  - InstaPay: the customer must attach a screenshot of the transfer; the order
 *    is only recorded with that image, and the manager confirms it from the
 *    pending list before any pass is issued.
 *  - Fawry: the provider returns a reference code (a local FR- code until real
 *    merchant credentials are set) and the payment is confirmed either by the
 *    manager or by Fawry's own confirmation.
 * An unpaid ticket never gets a pass.
 */

const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { getPool } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { requireVisibility, isCustomerRole, isClientViewer, VISIBILITY_BLOCKED_MSG } = require('../middleware/visibility');
const { getPortalVisibility } = require('../services/portal-visibility');
const ticketPayments = require('../services/ticket-payments');
const { issuePasses, passesFor } = require('../services/ticket-passes');
const { settledByLabel } = require('../services/ticket-settlement');
const paymob = require('../services/paymob');
const {
  decodeCursor,
  parseLimit,
  sliceCursorPage,
  parseCursorPositiveBigint
} = require('../services/pagination');
const { evaluatePromoCode } = require('./promos-reviews');
const { validateImageDataUrl } = require('../services/upload-validation');
const { getCloudinaryConfig, uploadImageToCloudinary } = require('../services/cloudinary');
const waitlist = require('../services/waitlist');
const loyalty = require('../services/loyalty');
const { processPaymobTransaction } = require('./ticket-webhooks');

const router = express.Router();

const MAX_TICKETS = 20;

// Tickets that hold a place in a party. A pending order counts from the moment it
// is placed, so two customers can never both buy the last ticket and both get
// confirmed; a rejected or cancelled order releases its place again.
const HELD_TICKET_STATUSES = "('pending_manager', 'approved', 'completed')";
const HELD_TICKETS_SQL = `COALESCE(SUM(
  CASE WHEN b.booking_type = 'ticket' AND b.status IN ${HELD_TICKET_STATUSES}
       THEN b.ticket_count ELSE 0 END
), 0)::int`;

// The ceiling a party may sell: its capacity, the manager's ticket limit, or the
// smaller of the two. null means the party has no ceiling of its own.
function partyCeiling(row) {
  const caps = [];
  const capacity = Number(row && row.capacity);
  const limit = Number(row && row.ticket_limit) || 0;
  if (Number.isFinite(capacity) && capacity > 0) caps.push(capacity);
  if (limit > 0) caps.push(limit);
  if (caps.length === 0) return null;
  return Math.min.apply(null, caps);
}

// One calculation for what the card says and what the server enforces.
function partyRemaining(row) {
  const ceiling = partyCeiling(row);
  if (ceiling === null) return null;
  return Math.max(0, ceiling - (Number(row && row.sold) || 0));
}

function remainingMessage(remaining, wanted) {
  if (remaining <= 0) return 'الحفلة دي مفيش تذاكر فاضلة فيها.';
  return `فاضل ${remaining} تذكرة بس للحفلة دي، والمطلوب ${wanted}. قلل عدد التذاكر أو اختار حفلة تانية.`;
}

const UPLOAD_DIR = path.join(__dirname, '..', 'photos', 'uploads');
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const ALLOWED_IMAGE_EXTS = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
};

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function cleanMethod(value) {
  const method = String(value || '').trim().toLowerCase();
  return method === 'fawry' || method === 'instapay' || method === 'paymob' ? method : '';
}

// Same validation the other uploads use: a data URL, JPG/PNG/WEBP/GIF, up to 6MB + magic bytes.
async function saveTransferImage(imageData) {
  const { raw, ext, buffer } = validateImageDataUrl(imageData, 'ارفع صورة التحويل بصيغة JPG أو PNG أو WEBP.');
  if (getCloudinaryConfig().enabled) {
    return uploadImageToCloudinary(raw);
  }
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const filename = `transfer-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
  return `/photos/uploads/${filename}`;
}

async function readSettings(db) {
  const result = await db.query(
    "SELECT key, value FROM app_settings WHERE key IN ('instapay_number', 'fawry_code')"
  );
  const settings = { instapayNumber: '', fawryCode: '' };
  result.rows.forEach((row) => {
    if (row.key === 'instapay_number') settings.instapayNumber = row.value || '';
    if (row.key === 'fawry_code') settings.fawryCode = row.value || '';
  });
  return settings;
}

const UPCOMING_SQL = `
  SELECT e.id, e.title, e.category, e.venue_name, e.event_date, e.time_slot, e.capacity,
         e.image_url, e.ticket_price::float8 AS ticket_price, e.ticket_limit,
         ${HELD_TICKETS_SQL} AS sold
    FROM events e
    LEFT JOIN bookings b ON b.event_id = e.id
   WHERE e.is_active = true
     AND e.tickets_enabled = true
     AND e.event_date >= CURRENT_DATE
   GROUP BY e.id
   ORDER BY e.event_date ASC, e.id ASC
`;

router.get('/tickets/upcoming', async (req, res, next) => {
  try {
    const pool = getPool();
    if (isClientViewer(req)) {
      const vis = await getPortalVisibility(pool);
      if (!vis.client.gallery && !vis.client.party_offers) {
        const settings = await readSettings(pool);
        const providers = ticketPayments.providerStatus();
        const paymobStatus = paymob.providerStatus();
        return res.json({
          events: [],
          settings,
          providers: Object.assign({}, providers, { paymob: paymobStatus }),
          payableMethods: {
            instapay: true,
            fawry: Boolean(providers.fawry.live),
            paymob: paymobStatus.configured
          }
        });
      }
    }
    const [list, settings] = await Promise.all([pool.query(UPCOMING_SQL), readSettings(pool)]);
    const events = list.rows.map((row) => ({
      id: Number(row.id),
      title: row.title,
      category: row.category,
      venueName: row.venue_name,
      eventDate: row.event_date,
      timeSlot: row.time_slot,
      capacity: row.capacity,
      imageUrl: row.image_url,
      ticketPrice: row.ticket_price,
      ticketLimit: Number(row.ticket_limit) || 0,
      sold: row.sold,
      remaining: partyRemaining(row)
    }));
    const providers = ticketPayments.providerStatus();
    const paymobStatus = paymob.providerStatus();
    return res.json({
      events,
      settings,
      providers: Object.assign({}, providers, { paymob: paymobStatus }),
      payableMethods: {
        instapay: true,
        fawry: Boolean(providers.fawry.live),
        paymob: paymobStatus.configured
      }
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/tickets/settings', async (req, res, next) => {
  try {
    const settings = await readSettings(getPool());
    return res.json(Object.assign({}, settings, { providers: ticketPayments.providerStatus() }));
  } catch (err) {
    return next(err);
  }
});

router.patch('/tickets/settings', requireRole('manager'), async (req, res, next) => {
  try {
    const pool = getPool();
    const body = req.body || {};
    const updates = [];
    if (body.instapayNumber !== undefined) updates.push(['instapay_number', String(body.instapayNumber || '').trim()]);
    if (body.fawryCode !== undefined) updates.push(['fawry_code', String(body.fawryCode || '').trim()]);
    if (updates.length === 0) throw httpError(400, 'مفيش أي إعداد لتحديثه.');
    for (const [key, value] of updates) {
      await pool.query(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [key, value]
      );
    }
    return res.json(await readSettings(pool));
  } catch (err) {
    return next(err);
  }
});

router.patch('/tickets/events/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const pool = getPool();
    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) throw httpError(400, 'الحفلة غير موجودة.');
    const body = req.body || {};
    const sets = [];
    const params = [];
    if (body.ticketPrice !== undefined) {
      const price = Number(body.ticketPrice);
      if (!Number.isFinite(price) || price < 0) throw httpError(400, 'سعر التذكرة لازم يكون رقم موجب.');
      params.push(price);
      sets.push(`ticket_price = $${params.length}`);
    }
    if (body.ticketsEnabled !== undefined) {
      params.push(Boolean(body.ticketsEnabled));
      sets.push(`tickets_enabled = $${params.length}`);
    }
    if (body.ticketLimit !== undefined) {
      const raw = body.ticketLimit;
      const limit = raw === '' || raw === null ? 0 : Number(raw);
      if (!Number.isInteger(limit) || limit < 0) {
        throw httpError(400, 'الحد الأقصى للتذاكر لازم يكون رقم صحيح (سيبه فاضي أو 0 يعني بدون حد إضافي).');
      }
      const capacityRow = await pool.query('SELECT capacity FROM events WHERE id = $1', [eventId]);
      if (capacityRow.rowCount === 0) throw httpError(404, 'الحفلة غير موجودة.');
      const capacity = Number(capacityRow.rows[0].capacity);
      if (limit > 0 && capacity > 0 && limit > capacity) {
        throw httpError(400, `الحد الأقصى للتذاكر (${limit}) أكبر من سعة الحفلة (${capacity}).`);
      }
      params.push(limit);
      sets.push(`ticket_limit = $${params.length}`);
    }
    if (sets.length === 0) throw httpError(400, 'مفيش أي تعديل.');
    params.push(eventId);
    const result = await pool.query(
      `UPDATE events SET ${sets.join(', ')} WHERE id = $${params.length}
       RETURNING id, title, ticket_price::float8 AS ticket_price, tickets_enabled, ticket_limit`,
      params
    );
    if (result.rowCount === 0) throw httpError(404, 'الحفلة غير موجودة.');
    return res.json({ event: result.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.get('/tickets/customers', requireRole('manager', 'staff'), requireVisibility('staff', 'tickets'), async (req, res, next) => {
  try {
    const pool = getPool();
    const term = String(req.query.q || '').trim();
    const params = [];
    let where = 'WHERE c.user_id IS NOT NULL';
    if (term) {
      params.push(`%${term.toLowerCase()}%`);
      where += ` AND (lower(c.full_name) LIKE $${params.length} OR c.phone LIKE $${params.length} OR lower(c.email) LIKE $${params.length})`;
    }
    const result = await pool.query(
      `SELECT c.id, c.full_name, c.phone, c.email, c.user_id
         FROM customers c
         ${where}
        ORDER BY c.full_name ASC
        LIMIT 20`,
      params
    );
    return res.json({
      customers: result.rows.map((row) => ({
        id: Number(row.id),
        name: row.full_name,
        phone: row.phone,
        email: row.email,
        userId: row.user_id ? Number(row.user_id) : null
      }))
    });
  } catch (err) {
    return next(err);
  }
});

async function loadTicketEvent(db, eventId) {
  const result = await db.query(
    `SELECT e.id, e.title, e.venue_name, e.event_date, e.time_slot, e.capacity,
            e.ticket_price::float8 AS ticket_price, e.tickets_enabled, e.ticket_limit,
            ${HELD_TICKETS_SQL} AS sold
       FROM events e
       LEFT JOIN bookings b ON b.event_id = e.id
      WHERE e.id = $1 AND e.is_active = true
      GROUP BY e.id`,
    [eventId]
  );
  return result.rows[0] || null;
}


async function loadOfferItem(db, offerId) {
  const result = await db.query(
    `SELECT o.id, o.venue_name, o.event_date, o.event_time, o.audience,
            o.ticket_price::float8 AS ticket_price, o.image_url, o.is_active, o.ticket_limit,
            COALESCE((
              SELECT SUM(b.ticket_count) FROM bookings b
               WHERE b.offer_id = o.id AND b.booking_type = 'ticket'
                 AND b.status IN ${HELD_TICKET_STATUSES}
            ), 0)::int AS sold
       FROM party_offers o WHERE o.id = $1`,
    [offerId]
  );
  return result.rows[0] || null;
}

async function createTicketBooking(db, options) {
  const opts = options || {};
  const offerId = Number(opts.offerId);
  const hasOffer = Number.isInteger(offerId) && offerId > 0;
  const eventId = Number(opts.eventId);
  if (!hasOffer && (!Number.isInteger(eventId) || eventId <= 0)) throw httpError(400, 'اختر الحفلة الأول.');
  const tickets = Number(opts.tickets);
  if (!Number.isInteger(tickets) || tickets <= 0) throw httpError(400, 'عدد التذاكر لازم يكون رقم صحيح أكبر من صفر.');
  if (tickets > MAX_TICKETS) throw httpError(400, `أقصى عدد تذاكر في الطلب ${MAX_TICKETS}.`);
  const method = cleanMethod(opts.method);
  if (!method) throw httpError(400, 'اختر طريقة الدفع (انستا باي أو فوري).');
  // Fawry is only offered to customers when real merchant credentials exist; the
  // desk may still record a demo order, clearly labelled, with a local code.
  if (method === 'fawry' && !ticketPayments.isLive('fawry') && !opts.allowManualFawry) {
    throw httpError(400, 'الدفع بفوري مش متاح دلوقتي. اختار انستا باي، أو تواصل معانا لحين تفعيل فوري.');
  }
  if (method === 'paymob' && !paymob.isConfigured()) {
    throw httpError(400, 'الدفع بباي موب مش متاح دلوقتي. اختار انستا باي أو تواصل مع الإدارة.');
  }
  // A party offer is itself the ticket item when it is not tied to an events row:
  // its own ticket_price is what the customer pays, and the same QR pass is issued.
  // Lock the parent event/offer row for the duration of this transaction so two
  // concurrent requests for the last ticket serialize instead of overselling.
  let event = null;
  if (hasOffer) {
    await db.query('SELECT id FROM party_offers WHERE id = $1 FOR UPDATE', [offerId]);
    const offer = await loadOfferItem(db, offerId);
    if (!offer || !offer.is_active) throw httpError(404, 'العرض غير موجود.');
    if (Number(offer.ticket_price) <= 0) throw httpError(400, 'سعر التذكرة للعرض ده لسه مش متحدد.');
    event = {
      id: null,
      offer_id: Number(offer.id),
      title: offer.venue_name,
      venue_name: offer.venue_name,
      event_date: offer.event_date,
      time_slot: offer.event_time ? String(offer.event_time).slice(0, 5) : '',
      capacity: null,
      sold: Number(offer.sold) || 0,
      ticket_limit: Number(offer.ticket_limit) || 0,
      ticket_price: Number(offer.ticket_price),
      tickets_enabled: true
    };
    // An offer has no capacity of its own, so only a limit the manager set can cap it.
    const offerRemaining = partyRemaining(event);
    if (offerRemaining !== null && tickets > offerRemaining) {
      throw httpError(400, remainingMessage(offerRemaining, tickets));
    }
  } else {
    await db.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [eventId]);
    event = await loadTicketEvent(db, eventId);
    if (!event) throw httpError(404, 'الحفلة غير موجودة.');
    if (!event.tickets_enabled) throw httpError(400, 'بيع التذاكر مقفول للحفلة دي.');
    if (Number(event.ticket_price) <= 0) throw httpError(400, 'سعر التذكرة للحفلة دي لسه مش متحدد.');
    // Capacity and the manager's limit both hold; whichever is lower is the ceiling.
    const remaining = partyRemaining(event);
    if (remaining !== null && tickets > remaining) {
      throw httpError(400, remainingMessage(remaining, tickets));
    }
  }

  let transferImage = '';
  if (method === 'instapay') {
    if (ticketPayments.isLive('instapay')) {
      // The gateway confirms through its webhook, so no screenshot is required;
      // one is still stored if the customer happened to attach it.
      if (String(opts.transferImage || '').trim()) transferImage = await saveTransferImage(opts.transferImage);
    } else {
      if (!String(opts.transferImage || '').trim()) {
        throw httpError(400, 'ارفع صورة تحويل انستا باي الأول عشان الطلب يتسجل.');
      }
      transferImage = await saveTransferImage(opts.transferImage);
    }
  }

  const baseAmount = Number(event.ticket_price) * tickets;
  let amount = baseAmount;
  let promoCodeApplied = '';
  let discountAmount = 0;
  const rawPromoCode = String(opts.promoCode || '').trim();
  if (rawPromoCode) {
    const promoCheck = await evaluatePromoCode(db, { code: rawPromoCode, orderAmount: baseAmount });
    if (!promoCheck.ok) {
      throw httpError(promoCheck.status || 400, promoCheck.error);
    }
    amount = promoCheck.finalAmount;
    promoCodeApplied = promoCheck.code;
    discountAmount = promoCheck.discountAmount;
    await db.query('UPDATE promo_codes SET used_count = used_count + 1 WHERE id = $1', [promoCheck.promoId]);
  }

  const loyaltyResult = await loyalty.applyLoyaltyAndReferral(db, {
    userId: opts.userId || null,
    orderAmount: amount,
    referralCode: opts.referralCode,
    redeemPoints: opts.redeemPoints
  });
  amount = loyaltyResult.finalAmount;

  const bookingCode = `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const customerName = String(opts.customerName || '').trim() || 'عميل';
  const customerPhone = String(opts.customerPhone || '').trim();

  const inserted = await db.query(
    `INSERT INTO bookings (
       booking_code, user_id, event_id, booking_type, party_title, requested_date,
       guest_count, client_name, client_phone, customer_notes, total_price, promo_code, discount_amount, status,
       ticket_count, payment_method, payment_status, payment_reference, transfer_image, offer_id,
       referral_code_used, loyalty_points_used, loyalty_discount_amount
     )
     VALUES ($1, $2, $3, 'ticket', $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending_manager', $6, $13, 'pending', $14, $15, $16, $17, $18, $19)
     RETURNING id, booking_code, party_title, to_char(requested_date, 'YYYY-MM-DD') AS requested_date,
               guest_count, ticket_count, total_price::float8 AS total_price, promo_code, discount_amount::float8 AS discount_amount,
               referral_code_used, loyalty_points_used, loyalty_discount_amount::float8 AS loyalty_discount_amount, status,
               payment_method, payment_status, payment_reference, transfer_image, created_at`,
    [
      bookingCode,
      opts.userId || null,
      event.id,
      event.title,
      event.event_date,
      tickets,
      customerName,
      customerPhone,
      String(opts.notes || '').trim(),
      amount,
      promoCodeApplied,
      discountAmount,
      method,
      '',
      transferImage,
      event.offer_id || null,
      loyaltyResult.referralCodeUsed,
      loyaltyResult.pointsUsed,
      loyaltyResult.totalLoyaltyDiscount
    ]
  );
  const booking = inserted.rows[0];
  await loyalty.commitLoyaltyAndReferral(db, {
    userId: opts.userId || null,
    bookingId: booking.id,
    referralCodeUsed: loyaltyResult.referralCodeUsed,
    referrerId: loyaltyResult.referrerId,
    pointsUsed: loyaltyResult.pointsUsed
  });

  const settings = await readSettings(db);
  const base = String(opts.publicBaseUrl || process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  const intent = method === 'paymob'
    ? await paymob.createIntent({
      amount,
      currency: 'EGP',
      bookingCode: booking.booking_code,
      description: `${event.title} - ${tickets} تذكرة`,
      customer: {
        id: opts.customerId || opts.userId || '',
        name: customerName,
        phone: customerPhone,
        email: String(opts.customerEmail || '')
      },
      notificationUrl: `${base}/api/tickets/webhooks/paymob`,
      redirectionUrl: `${base}/api/tickets/webhooks/paymob/response`
    })
    : await ticketPayments.createIntent({
      provider: method,
      amount,
      currency: 'EGP',
      bookingCode: booking.booking_code,
      description: `${event.title} - ${tickets} تذكرة`,
      settings,
      customer: {
        id: opts.customerId || opts.userId || '',
        name: customerName,
        phone: customerPhone,
        email: String(opts.customerEmail || '')
      }
    });

  if (intent.providerRef) {
    await db.query('UPDATE bookings SET payment_reference = $2 WHERE id = $1', [booking.id, intent.providerRef]);
  }

  return {
    booking: Object.assign({}, booking, {
      payment_reference: intent.providerRef || '',
      event_title: event.title,
      venue_name: event.venue_name,
      time_slot: event.time_slot
    }),
    event,
    payment: {
      mode: intent.mode,
      status: intent.status,
      providerRef: intent.providerRef,
      redirectUrl: intent.redirectUrl,
      instructions: intent.instructions
    },
    settings
  };
}

// Customer: records an unpaid ticket request and shows the payment step.
router.post('/tickets', async (req, res, next) => {
  const client = await getPool().connect();
  try {
    if (!req.user) throw httpError(401, 'سجّل الدخول الأول عشان تحجز تذكرة.');
    const body = req.body || {};
    if (isCustomerRole(req)) {
      const vis = await getPortalVisibility(client);
      if (!vis.client.gallery && !vis.client.party_offers) {
        throw httpError(403, VISIBILITY_BLOCKED_MSG);
      }
      if (body.offerId && !vis.client.party_offers) {
        throw httpError(403, VISIBILITY_BLOCKED_MSG);
      }
      if (String(body.promoCode || '').trim() && !vis.client.promo_code) {
        throw httpError(403, VISIBILITY_BLOCKED_MSG);
      }
    }
    await client.query('BEGIN');
    const customerRow = await client.query(
      'SELECT id, full_name, phone, email FROM customers WHERE user_id = $1 LIMIT 1',
      [req.user.id]
    );
    const customer = customerRow.rows[0] || null;
    const created = await createTicketBooking(client, {
      eventId: body.eventId,
      offerId: body.offerId,
      tickets: body.tickets,
      method: body.method,
      userId: req.user.id,
      customerId: customer ? Number(customer.id) : null,
      customerName: (customer && customer.full_name) || req.user.full_name || req.user.username || '',
      customerPhone: (customer && customer.phone) || req.user.phone || '',
      customerEmail: (customer && customer.email) || req.user.email || '',
      transferImage: body.transferImage,
      allowPaymob: true,
      publicBaseUrl: String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, ''),
      promoCode: body.promoCode,
      referralCode: body.referralCode,
      redeemPoints: body.redeemPoints,
      notes: body.notes
    });
    if (!created.payment.redirectUrl && body.method === 'paymob') {
      await client.query('ROLLBACK');
      throw httpError(502, 'Paymob did not return a checkout URL.');
    }
    await client.query('COMMIT');
    return res.status(201).json({
      booking: created.booking,
      payment: created.payment,
      settings: {
        instapayNumber: created.settings.instapayNumber,
        fawryCode: created.settings.fawryCode
      }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// Manager / staff: same flow for a chosen customer, and the payment is recorded
// as paid, which is what issues the QR passes.
router.post('/tickets/collect', requireRole('manager', 'staff'), requireVisibility('staff', 'tickets'), async (req, res, next) => {
  const client = await getPool().connect();
  try {
    const body = req.body || {};
    const customerId = Number(body.customerId);
    if (!Number.isInteger(customerId) || customerId <= 0) throw httpError(400, 'اختر العميل الأول.');
    const customerRow = await client.query(
      'SELECT id, full_name, phone, email, user_id FROM customers WHERE id = $1',
      [customerId]
    );
    if (customerRow.rowCount === 0) throw httpError(404, 'العميل غير موجود.');
    const customer = customerRow.rows[0];
    if (!customer.user_id) throw httpError(400, 'العميل ده مش مربوط بحساب مستخدم، اربطه من ملف العميل الأول.');
    if (String(body.method || '').toLowerCase() === 'paymob') throw httpError(400, 'Paymob is available only through customer online checkout.');

    await client.query('BEGIN');
    const created = await createTicketBooking(client, {
      eventId: body.eventId,
      offerId: body.offerId,
      tickets: body.tickets,
      method: body.method,
      userId: customer.user_id,
      customerId: Number(customer.id),
      customerName: customer.full_name,
      customerPhone: customer.phone,
      customerEmail: customer.email,
      transferImage: body.transferImage,
      allowManualFawry: true,
      promoCode: body.promoCode,
      referralCode: body.referralCode,
      redeemPoints: body.redeemPoints,
      notes: body.notes
    });
    if (created.payment && created.payment.mode === 'live') throw httpError(400, 'Live checkout is not supported for desk collection.');

    const booking = created.booking;
    await client.query(
      `UPDATE bookings SET status = 'approved', payment_status = 'paid', decided_by = $2, decided_at = now(),
              settlement_source = 'desk', settled_at = now()
       WHERE id = $1`,
      [booking.id, req.user.id]
    );
    await client.query(
      `INSERT INTO payments (booking_id, customer_id, amount, kind, method, reference, note, recorded_by)
       VALUES ($1, $2, $3, 'final', $4, $5, $6, $7)`,
      [
        booking.id,
        Number(customer.id),
        Number(booking.total_price),
        booking.payment_method,
        created.payment.providerRef || booking.booking_code,
        'دفع تذاكر',
        req.user.id
      ]
    );
    const passes = await issuePasses(client, {
      bookingId: booking.id,
      tickets: Number(booking.ticket_count),
      customerName: customer.full_name,
      actorId: req.user.id
    });
    await client.query(
      'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, $2, $3, $4)',
      [
        customer.user_id,
        booking.id,
        'تذاكرك جاهزة!',
        `تم تسجيل دفع ${booking.ticket_count} تذكرة لحفلة «${booking.party_title}» وإصدار تذاكر الـ QR. تقدر تحمّلها من صفحة حجوزاتك.`
      ]
    );
    await client.query('COMMIT');
    return res.status(201).json({
      booking: Object.assign({}, booking, { status: 'approved', payment_status: 'paid' }),
      passes
    });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// Manager confirms a pending ticket payment (InstaPay transfer image or a Fawry
// reference), which is the only place a ticket gets its QR passes.
router.post('/tickets/:id/confirm', requireRole('manager', 'staff'), requireVisibility('staff', 'tickets'), async (req, res, next) => {
  const client = await getPool().connect();
  try {
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) throw httpError(400, 'الحجز غير موجود.');
    await client.query('BEGIN');
    const found = await client.query(
      `SELECT id, user_id, party_title, ticket_count, total_price::float8 AS total_price,
              payment_method, payment_status, status, client_name, settlement_source, settled_at
         FROM bookings WHERE id = $1 AND booking_type = 'ticket' FOR UPDATE`,
      [bookingId]
    );
    if (found.rowCount === 0) {
      await client.query('ROLLBACK');
      throw httpError(404, 'حجز التذاكر غير موجود.');
    }
    const booking = found.rows[0];
    if (booking.payment_status === 'paid') {
      // Already settled, possibly by a provider webhook. This is a no-op: the
      // settlement that was recorded stands, and no second set of passes is issued.
      const existing = await passesFor(client, bookingId);
      await client.query('COMMIT');
      return res.json({
        passes: existing,
        alreadyPaid: true,
        settledBy: booking.settlement_source || '',
        settledByLabel: settledByLabel(booking.settlement_source),
        message: 'الدفع متسجل مدفوع بالفعل، ومفيش تغيير حصل.'
      });
    }
    const settlementRef = String((req.body && req.body.reference) || '').trim();
    if (!settlementRef) {
      await client.query('ROLLBACK');
      throw httpError(400, 'اكتب رقم عملية التحويل من البنك الأول (صورة التحويل لوحدها مش إثبات دفع).');
    }
    const duplicate = await client.query(
      `SELECT id, booking_code FROM bookings
        WHERE booking_type = 'ticket' AND payment_reference = $1 AND id <> $2
        LIMIT 1`,
      [settlementRef, bookingId]
    );
    if (duplicate.rowCount > 0) {
      await client.query('ROLLBACK');
      throw httpError(409, `رقم العملية ${settlementRef} مستخدم قبل كده في تذكرة تانية.`);
    }
    await client.query(
      `UPDATE bookings SET status = 'approved', payment_status = 'paid',
              payment_reference = $3, decided_by = $2, decided_at = now(),
              settlement_source = 'manager', settled_at = now()
       WHERE id = $1`,
      [bookingId, req.user.id, settlementRef]
    );
    const customerRow = await client.query(
      'SELECT id FROM customers WHERE user_id = $1 LIMIT 1',
      [booking.user_id]
    );
    await client.query(
      `INSERT INTO payments (booking_id, customer_id, amount, kind, method, reference, note, recorded_by)
       VALUES ($1, $2, $3, 'final', $4, $5, $6, $7)`,
      [
        bookingId,
        customerRow.rows[0] ? Number(customerRow.rows[0].id) : null,
        Number(booking.total_price),
        booking.payment_method || 'instapay',
        settlementRef,
        'تأكيد دفع تذاكر',
        req.user.id
      ]
    );
    const existingPasses = await passesFor(client, bookingId);
    const passes = existingPasses.length > 0
      ? existingPasses
      : await issuePasses(client, {
        bookingId,
        tickets: Number(booking.ticket_count) || 1,
        customerName: booking.client_name || 'عميل',
        actorId: req.user.id
      });
    await client.query(
      'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, $2, $3, $4)',
      [
        booking.user_id,
        bookingId,
        'تم تأكيد دفع التذاكر',
        `تم تأكيد دفع ${booking.ticket_count} تذكرة لحفلة «${booking.party_title}» وإصدار تذاكر الـ QR.`
      ]
    );
    await client.query('COMMIT');
    return res.json({ passes });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.get('/tickets/pending', requireRole('manager', 'staff'), requireVisibility('staff', 'tickets'), async (req, res, next) => {
  try {
    const pool = getPool();
    const result = await pool.query(
      `SELECT b.id, b.booking_code, b.party_title, b.ticket_count, b.total_price::float8 AS total_price,
              b.payment_method, b.payment_status, b.transfer_image, b.client_name, b.client_phone,
              b.settlement_source, b.settled_at,
              to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date, b.created_at
         FROM bookings b
        WHERE b.booking_type = 'ticket' AND b.payment_status <> 'paid' AND b.status <> 'cancelled'
        ORDER BY b.created_at DESC
        LIMIT 30`
    );
    // What settled itself in the last week, so the desk can tell a payment the
    // provider confirmed from one it confirmed by hand.
    const settled = await pool.query(
      `SELECT b.id, b.booking_code, b.party_title, b.ticket_count, b.total_price::float8 AS total_price,
              b.payment_method, b.client_name, b.settlement_source, b.settled_at
         FROM bookings b
        WHERE b.booking_type = 'ticket' AND b.payment_status = 'paid' AND b.settled_at IS NOT NULL
          AND b.settled_at > now() - interval '7 days'
        ORDER BY b.settled_at DESC
        LIMIT 10`
    );
    return res.json({
      tickets: result.rows.map((row) => Object.assign({}, row, {
        settledByLabel: settledByLabel(row.settlement_source)
      })),
      settled: settled.rows.map((row) => Object.assign({}, row, {
        settledByLabel: settledByLabel(row.settlement_source)
      }))
    });
  } catch (err) {
    return next(err);
  }
});

// Manager: the ticket register. Every ticket booking ever recorded, newest first,
// with the transfer image and the QR passes the desk already issues. It only
// reads: a payment is still confirmed from the pending list, never from here.
router.get('/tickets/register', requireRole('manager'), async (req, res, next) => {
  try {
    const pool = getPool();
    const term = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();
    const party = String(req.query.party || '').trim();
    const limit = parseLimit(req.query.limit, 100, 200);
    const cursor = decodeCursor(req.query.cursor, ['createdAt', 'id']);
    const offset = cursor ? 0 : Math.max(Number(req.query.offset) || 0, 0);

    const params = [];
    const where = ["b.booking_type = 'ticket'"];
    if (term) {
      params.push(`%${term}%`);
      where.push(`(b.client_name ILIKE $${params.length} OR b.booking_code ILIKE $${params.length}
                   OR b.client_phone ILIKE $${params.length} OR b.payment_reference ILIKE $${params.length})`);
    }
    if (status === 'paid' || status === 'pending') {
      params.push(status);
      where.push(`b.payment_status = $${params.length}`);
    }
    if (party) {
      const match = /^([eo])(\d+)$/.exec(party);
      if (match) {
        params.push(Number(match[2]));
        where.push(match[1] === 'e' ? `b.event_id = $${params.length}` : `b.offer_id = $${params.length}`);
      }
    }
    const whereSql = `WHERE ${where.join(' AND ')}`;
    const listWhere = where.slice();
    const listParams = params.slice();
    if (cursor) {
      const cursorId = parseCursorPositiveBigint(cursor.id);
      const cursorCreated = String(cursor.createdAt || '');
      listParams.push(cursorCreated, cursorId);
      listWhere.push(`(b.created_at, b.id) < ($${listParams.length - 1}::timestamptz, $${listParams.length}::bigint)`);
    }
    const listWhereSql = `WHERE ${listWhere.join(' AND ')}`;

    const limitParam = listParams.length + 1;
    const offsetClause = !cursor && offset > 0 ? ` OFFSET $${listParams.length + 2}` : '';
    const queryParams = !cursor && offset > 0 ? listParams.concat([limit + 1, offset]) : listParams.concat([limit + 1]);
    const listSql = `
      SELECT b.id, b.booking_code, b.party_title, b.event_id, b.offer_id,
             b.ticket_count, b.total_price::float8 AS total_price,
             b.payment_method, b.payment_status, b.payment_reference, b.transfer_image,
             b.client_name, b.client_phone, b.status,
             b.settlement_source, b.settled_at,
             to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date,
             b.created_at, b.decided_at,
             e.title AS event_title, to_char(e.event_date, 'YYYY-MM-DD') AS event_date,
             e.time_slot, e.venue_name
        FROM bookings b
        LEFT JOIN events e ON e.id = b.event_id
        ${listWhereSql}
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT $${limitParam}${offsetClause}`;

    const [list, count, summary, parties] = await Promise.all([
      pool.query(listSql, queryParams),
      pool.query(`SELECT count(*)::int AS total FROM bookings b ${whereSql}`, params),
      pool.query(
        `SELECT count(*)::int AS bookings,
                COALESCE(SUM(b.ticket_count), 0)::int AS tickets,
                COALESCE(SUM(CASE WHEN b.payment_status = 'paid' THEN b.ticket_count ELSE 0 END), 0)::int AS tickets_paid,
                COALESCE(SUM(CASE WHEN b.payment_status = 'paid' THEN b.total_price ELSE 0 END), 0)::float8 AS collected,
                COALESCE(SUM(CASE WHEN b.payment_status <> 'paid' AND b.status <> 'cancelled' THEN 1 ELSE 0 END), 0)::int AS awaiting
           FROM bookings b
          WHERE b.booking_type = 'ticket'`
      ),
      pool.query(
        `SELECT b.event_id, b.offer_id, b.party_title,
                to_char(MIN(COALESCE(e.event_date, b.requested_date)), 'YYYY-MM-DD') AS party_date,
                count(*)::int AS booking_count
           FROM bookings b
           LEFT JOIN events e ON e.id = b.event_id
          WHERE b.booking_type = 'ticket'
          GROUP BY b.event_id, b.offer_id, b.party_title
          ORDER BY MIN(COALESCE(e.event_date, b.requested_date)) DESC, b.party_title ASC`
      )
    ]);

    const page = sliceCursorPage(list.rows, limit, (row) => ({
      createdAt: new Date(row.created_at).toISOString(),
      id: Number(row.id)
    }));
    const tickets = page.items.map((row) => Object.assign({}, row, {
      id: Number(row.id),
      event_id: row.event_id ? Number(row.event_id) : null,
      offer_id: row.offer_id ? Number(row.offer_id) : null,
      party_key: row.event_id ? `e${row.event_id}` : (row.offer_id ? `o${row.offer_id}` : ''),
      settledByLabel: settledByLabel(row.settlement_source),
      passes: []
    }));

    if (tickets.length > 0) {
      const passRows = await pool.query(
        `SELECT id, booking_id, guest_name, qr_token, is_active, scan_count, first_scanned_at
           FROM guest_passes WHERE booking_id = ANY($1::bigint[]) ORDER BY id ASC`,
        [tickets.map((row) => row.id)]
      );
      const byBooking = new Map();
      passRows.rows.forEach((pass) => {
        const key = String(pass.booking_id);
        if (!byBooking.has(key)) byBooking.set(key, []);
        byBooking.get(key).push(Object.assign({}, pass, {
          qrUrl: `/api/passes/${pass.id}/qr.png`,
          pdfUrl: `/api/passes/${pass.id}/pdf`
        }));
      });
      tickets.forEach((row) => {
        row.passes = byBooking.get(String(row.id)) || [];
      });
    }

    const summaryRow = summary.rows[0] || {};
    return res.json({
      tickets,
      total: count.rows[0] ? Number(count.rows[0].total) : 0,
      limit,
      offset,
      pagination: page.pagination,
      summary: {
        bookings: Number(summaryRow.bookings) || 0,
        tickets: Number(summaryRow.tickets) || 0,
        ticketsPaid: Number(summaryRow.tickets_paid) || 0,
        collected: Number(summaryRow.collected) || 0,
        awaiting: Number(summaryRow.awaiting) || 0
      },
      parties: parties.rows.map((row) => ({
        key: row.event_id ? `e${row.event_id}` : (row.offer_id ? `o${row.offer_id}` : ''),
        title: row.party_title,
        date: row.party_date,
        bookings: Number(row.booking_count) || 0
      }))
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/tickets/status/:bookingCode', async (req, res, next) => {
  try {
    if (!req.user) throw httpError(401, 'سجّل الدخول الأول عشان تراجع الدفع.');
    const code = String(req.params.bookingCode || '').trim();
    const pool = getPool();
    const found = await pool.query(
      `SELECT id, user_id, booking_code, payment_method, payment_status, total_price::float8 AS total_price,
              payment_reference, status
         FROM bookings WHERE booking_code = $1 AND booking_type = 'ticket' LIMIT 1`,
      [code]
    );
    if (found.rowCount === 0 || Number(found.rows[0].user_id) !== Number(req.user.id)) {
      throw httpError(404, 'الحجز غير موجود.');
    }
    const booking = found.rows[0];
    if (booking.payment_method === 'paymob' && booking.payment_status === 'pending') {
      try {
        const transaction = await paymob.inquireByMerchantReference(booking.booking_code);
        const normalized = {
          ...transaction,
          integration_id: transaction.integration_id !== undefined ? transaction.integration_id : (transaction.payment_key_claims && transaction.payment_key_claims.integration_id),
          amount_cents: transaction.amount_cents !== undefined ? transaction.amount_cents : (transaction.amount_cents_int !== undefined ? transaction.amount_cents_int : (transaction.payment_key_claims && transaction.payment_key_claims.amount_cents)),
          currency: transaction.currency || (transaction.payment_key_claims && transaction.payment_key_claims.currency)
        };
        const processed = await processPaymobTransaction(normalized, { source: 'status-paymob' });
        if (processed.result && processed.result.outcome === 'paid') {
          booking.payment_status = 'paid';
          booking.status = 'approved';
          booking.payment_reference = paymob.providerReference(processed.ids.transactionId, processed.ids.orderId);
        } else if (processed.result && processed.result.outcome === 'released') {
          booking.payment_status = 'failed';
          booking.status = 'cancelled';
        }
      } catch (_err) {
        // Keep the ticket pending; the provider callback can still settle it later.
      }
    }
    return res.json({ booking, status: booking.payment_status });
  } catch (err) {
    return next(err);
  }
});

router.get('/tickets/mine', async (req, res, next) => {
  try {
    if (!req.user) return res.json({ tickets: [] });
    const pool = getPool();
    if (isCustomerRole(req)) {
      const vis = await getPortalVisibility(pool);
      if (!vis.client.my_bookings) {
        return res.status(403).json({ error: VISIBILITY_BLOCKED_MSG });
      }
    }
    const result = await pool.query(
      `SELECT b.id, b.booking_code, b.party_title, b.ticket_count, b.total_price::float8 AS total_price,
              b.payment_method, b.payment_status, b.status,
              to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date,
              e.time_slot, e.venue_name
         FROM bookings b
         LEFT JOIN events e ON e.id = b.event_id
        WHERE b.user_id = $1 AND b.booking_type = 'ticket'
        ORDER BY b.created_at DESC
        LIMIT 20`,
      [req.user.id]
    );
    const tickets = result.rows;
    for (const ticket of tickets) {
      if (ticket.payment_method === 'paymob' && ticket.payment_status === 'pending') {
        try {
          const raw = await paymob.inquireByMerchantReference(ticket.booking_code);
          const transaction = {
            ...raw,
            integration_id: raw.integration_id !== undefined ? raw.integration_id : (raw.payment_key_claims && raw.payment_key_claims.integration_id),
            amount_cents: raw.amount_cents !== undefined ? raw.amount_cents : (raw.amount_cents_int !== undefined ? raw.amount_cents_int : (raw.payment_key_claims && raw.payment_key_claims.amount_cents)),
            currency: raw.currency || (raw.payment_key_claims && raw.payment_key_claims.currency)
          };
          const processed = await processPaymobTransaction(transaction, { source: 'status-paymob' });
          if (processed.result && ['paid', 'already-paid'].includes(processed.result.outcome)) {
            ticket.payment_status = 'paid';
            ticket.status = 'approved';
          } else if (processed.result && processed.result.outcome === 'released') {
            ticket.payment_status = 'failed';
            ticket.status = 'cancelled';
          }
        } catch (_err) {
          // The callback remains the primary payment signal if inquiry is unavailable.
        }
      }
    }
    if (tickets.length > 0) {
      const refreshed = await pool.query(
        `SELECT b.id, b.booking_code, b.ticket_count, b.payment_method, b.payment_status, b.status, b.total_price::float8 AS total_price, b.payment_reference,
                to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date, e.time_slot, e.venue_name
           FROM bookings b LEFT JOIN events e ON e.id = b.event_id
          WHERE b.id = ANY($1::bigint[])`, [tickets.map((row) => row.id)]
      );
      const byId = new Map(refreshed.rows.map((row) => [String(row.id), row]));
      tickets.forEach((row, index) => Object.assign(row, byId.get(String(row.id)) || {}));
      const ids = tickets.map((row) => row.id);
      const passes = await pool.query(
        `SELECT id, booking_id, guest_name, qr_token, scan_count
           FROM guest_passes WHERE booking_id = ANY($1::bigint[]) ORDER BY id ASC`,
        [ids]
      );
      const byBooking = new Map();
      passes.rows.forEach((pass) => {
        const key = String(pass.booking_id);
        if (!byBooking.has(key)) byBooking.set(key, []);
        byBooking.get(key).push(Object.assign({}, pass, { pdfUrl: `/api/passes/${pass.id}/pdf` }));
      });
      tickets.forEach((row) => {
        row.passes = byBooking.get(String(row.id)) || [];
      });
    }
    return res.json({ tickets });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// Waitlist for sold-out parties
// ---------------------------------------------------------------------------
router.post('/tickets/waitlist', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const result = await waitlist.joinWaitlist(getPool(), {
      userId: req.user.id,
      eventId: body.eventId,
      offerId: body.offerId,
      ticketsWanted: body.ticketsWanted
    });
    return res.status(result.alreadyWaiting ? 200 : 201).json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.delete('/tickets/waitlist/:id', requireRole('customer', 'staff', 'manager'), async (req, res, next) => {
  try {
    const result = await waitlist.leaveWaitlist(getPool(), {
      userId: req.user.id,
      waitlistId: req.params.id
    });
    return res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.get('/tickets/waitlist/mine', async (req, res, next) => {
  try {
    if (!req.user) return res.json({ waitlist: [] });
    const entries = await waitlist.listUserWaitlist(getPool(), req.user.id);
    return res.json({ waitlist: entries });
  } catch (err) {
    return next(err);
  }
});

router.get('/manager/tickets/waitlist', requireRole('manager', 'staff'), async (_req, res, next) => {
  try {
    const entries = await waitlist.listManagerWaitlist(getPool());
    return res.json({ waitlist: entries });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
