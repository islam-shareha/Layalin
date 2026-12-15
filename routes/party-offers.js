'use strict';

/**
 * Party offers: list (public, the customer page reads it), create (manager and
 * staff), edit and delete (manager).
 */

const express = require('express');
const { getPool } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { requireVisibility, isClientViewer } = require('../middleware/visibility');
const { getPortalVisibility } = require('../services/portal-visibility');
const offers = require('../services/party-offers');

const router = express.Router();

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Public: the customer page is not signed in, so the active list has to be readable.
router.get('/party-offers', async (req, res, next) => {
  try {
    const pool = getPool();
    if (isClientViewer(req)) {
      const vis = await getPortalVisibility(pool);
      if (!vis.client.party_offers) {
        return res.json({ offers: [] });
      }
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    // Same rule as the events list: a male account never sees a girls-only
    // party, a female account never sees a boys-only one.
    const viewerGender = req.user && req.user.gender;
    const hideAudience = viewerGender === 'male' ? 'girls' : viewerGender === 'female' ? 'boys' : null;
    const result = await pool.query(
      `SELECT ${offers.OFFER_COLUMNS},
              COALESCE((
                SELECT SUM(b.ticket_count) FROM bookings b
                 WHERE b.offer_id = party_offers.id AND b.booking_type = 'ticket'
                   AND b.status IN ('pending_manager', 'approved', 'completed')
              ), 0)::int AS sold
         FROM party_offers
        WHERE is_active
          AND ($2::text IS NULL OR audience <> $2::text)
        ORDER BY event_date DESC, event_time DESC, id DESC
        LIMIT $1`,
      [limit, hideAudience]
    );
    return res.json({ offers: result.rows.map(offers.shapeOffer) });
  } catch (err) {
    return next(err);
  }
});

router.post('/party-offers', requireRole('manager', 'staff'), requireVisibility('staff', 'offers'), async (req, res, next) => {
  try {
    const parsed = offers.validateOfferInput(req.body);
    const imageUrl = parsed.imageData ? await offers.saveOfferImage(parsed.imageData) : parsed.imageUrl;

    const inserted = await getPool().query(
      `INSERT INTO party_offers (venue_name, event_date, event_time, audience, ticket_price, ticket_limit, image_url, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${offers.OFFER_COLUMNS}`,
      [
        parsed.venueName,
        parsed.eventDate,
        parsed.eventTime,
        parsed.audience,
        parsed.ticketPrice,
        parsed.ticketLimit || 0,
        imageUrl,
        req.user ? req.user.id : null
      ]
    );

    return res.status(201).json({ offer: offers.shapeOffer(inserted.rows[0]) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.patch('/party-offers/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'معرف العرض غير صالح.' });

    const parsed = offers.validateOfferInput(req.body, { partial: true });
    const fields = [];
    const values = [];
    const set = (column, value) => {
      values.push(value);
      fields.push(`${column} = $${values.length}`);
    };

    if (parsed.venueName !== undefined) set('venue_name', parsed.venueName);
    if (parsed.eventDate !== undefined) set('event_date', parsed.eventDate);
    if (parsed.eventTime !== undefined) set('event_time', parsed.eventTime);
    if (parsed.audience !== undefined) set('audience', parsed.audience);
    if (parsed.ticketPrice !== undefined) set('ticket_price', parsed.ticketPrice);
    if (parsed.ticketLimit !== undefined) set('ticket_limit', parsed.ticketLimit);
    if (parsed.imageData) set('image_url', await offers.saveOfferImage(parsed.imageData));
    else if (parsed.imageUrl !== undefined) set('image_url', parsed.imageUrl);

    if (fields.length === 0) {
      return res.status(400).json({ error: 'مفيش أي تعديل في الطلب.' });
    }

    values.push(id);
    const updated = await getPool().query(
      `UPDATE party_offers
          SET ${fields.join(', ')}, updated_at = now()
        WHERE id = $${values.length}
        RETURNING ${offers.OFFER_COLUMNS}`,
      values
    );
    if (updated.rowCount === 0) return res.status(404).json({ error: 'العرض غير موجود.' });
    return res.json({ offer: offers.shapeOffer(updated.rows[0]) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

router.delete('/party-offers/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'معرف العرض غير صالح.' });
    const deleted = await getPool().query('DELETE FROM party_offers WHERE id = $1 RETURNING id, image_url', [id]);
    if (deleted.rowCount === 0) return res.status(404).json({ error: 'العرض غير موجود.' });
    await offers.removeOfferImage(deleted.rows[0].image_url);
    return res.json({ deleted: true, id });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
