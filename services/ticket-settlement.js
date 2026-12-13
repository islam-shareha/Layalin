'use strict';

/**
 * One settlement path for ticket payments, used by every route that can settle one:
 * the manager confirming from the pending list, the desk selling a ticket, and the
 * provider webhooks.
 *
 * The rules it keeps:
 *  - Whichever route settles an order first wins. A second one is a no-op: it never
 *    issues another set of QR passes and never rewrites the recorded settlement.
 *  - A paid order is only settled when the amount the provider reports matches what
 *    the booking asks for.
 *  - A failed / expired / cancelled notification releases the places the order held,
 *    exactly like cancelling an order by hand.
 *  - Every callback leaves a row in payment_webhook_events, verified or not.
 */

const { getPool } = require('../db/pool');
const { issuePasses, passesFor } = require('./ticket-passes');

const SETTLED_BY_LABELS = {
  manager: 'المدير',
  desk: 'المكتب',
  'webhook-fawry': 'فوري (ويب هوك)',
  'webhook-gateway': 'بوابة الدفع (ويب هوك)',
  'webhook-paymob': 'باي موب (ويب هوك)',
};

function settledByLabel(source) {
  return SETTLED_BY_LABELS[source] || '';
}

async function findTicketBooking(client, options) {
  const merchantRef = String(options.merchantRef || '').trim();
  const orderRef = String(options.orderRef || '').trim();
  const providerRef = String(options.providerRef || '').trim();
  const sql = `SELECT id, user_id, booking_code, party_title, ticket_count,
                      total_price::float8 AS total_price, payment_method, payment_status,
                      status, client_name, payment_reference, settlement_source
                 FROM bookings
                WHERE booking_type = 'ticket' AND %s = $1
                FOR UPDATE`;
  if (merchantRef) {
    const byCode = await client.query(sql.replace('%s', 'booking_code'), [merchantRef]);
    if (byCode.rowCount > 0) return byCode.rows[0];
  }
  if (orderRef) {
    const byOrderRef = await client.query(sql.replace('%s', 'payment_reference'), [orderRef]);
    if (byOrderRef.rowCount > 0) return byOrderRef.rows[0];
  }
  if (providerRef) {
    const byRef = await client.query(sql.replace('%s', 'payment_reference'), [providerRef]);
    if (byRef.rowCount > 0) return byRef.rows[0];
  }
  return null;
}

async function notify(client, booking, title, message) {
  if (!booking.user_id) return;
  await client.query(
    'INSERT INTO notifications (user_id, booking_id, title, message) VALUES ($1, $2, $3, $4)',
    [booking.user_id, booking.id, title, message]
  );
}

/**
 * options: { outcome: 'paid' | 'failed' | 'ignored', source, providerRef, merchantRef,
 *            amount, note }
 * returns { outcome, bookingId?, passes?, settledBy?, note? }
 */
async function settleTicketPayment(options) {
  const opts = options || {};
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const booking = await findTicketBooking(client, opts);
    if (!booking) {
      await client.query('ROLLBACK');
      return { outcome: 'not-found' };
    }
    const bookingId = Number(booking.id);

    if (booking.payment_status === 'paid') {
      const passes = await passesFor(client, booking.id);
      await client.query('COMMIT');
      return {
        outcome: 'already-paid',
        bookingId,
        settledBy: booking.settlement_source || '',
        passes
      };
    }

    if (opts.outcome === 'paid') {
      // A provider may report more than one amount (Fawry sends the collected
      // amount and the order amount without its fees); any match settles it.
      const candidates = (Array.isArray(opts.amount) ? opts.amount : [opts.amount])
        .filter((value) => value !== undefined && value !== null && value !== '')
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value));
      if (candidates.length > 0) {
        const expected = Number(booking.total_price);
        const matched = candidates.some((value) => Math.abs(value - expected) <= 0.01);
        if (!matched) {
          await client.query('ROLLBACK');
          return {
            outcome: 'amount-mismatch',
            bookingId,
            expected,
            received: candidates[0]
          };
        }
      }
      await client.query(
        `UPDATE bookings
            SET status = 'approved', payment_status = 'paid',
                payment_reference = COALESCE(NULLIF($2, ''), payment_reference),
                decided_at = now(), settlement_source = $3, settled_at = now()
          WHERE id = $1`,
        [bookingId, String(opts.providerRef || '').trim(), opts.source || '']
      );
      const existingPayment = await client.query(
        "SELECT id FROM payments WHERE booking_id = $1 AND kind = 'final' LIMIT 1",
        [bookingId]
      );
      if (existingPayment.rowCount === 0) {
        const customerRow = await client.query('SELECT id FROM customers WHERE user_id = $1 LIMIT 1', [booking.user_id]);
        await client.query(
          `INSERT INTO payments (booking_id, customer_id, amount, kind, method, reference, note, recorded_by)
           VALUES ($1, $2, $3, 'final', $4, $5, $6, NULL)`,
          [
            bookingId,
            customerRow.rows[0] ? Number(customerRow.rows[0].id) : null,
            Number(booking.total_price),
            booking.payment_method === 'paymob' ? 'card' : (booking.payment_method || 'instapay'),
            String(opts.providerRef || '').trim() || booking.booking_code,
            opts.source && opts.source.startsWith('webhook') ? 'تأكيد دفع تذاكر من مزود الدفع' : 'تأكيد دفع تذاكر'
          ]
        );
      }
      let passes = await passesFor(client, booking.id);
      if (passes.length === 0) {
        passes = await issuePasses(client, {
          bookingId,
          tickets: Number(booking.ticket_count) || 1,
          customerName: booking.client_name || 'عميل',
          actorId: null
        });
      }
      await notify(
        client,
        booking,
        'تم تأكيد دفع التذاكر',
        `تم تأكيد دفع ${booking.ticket_count} تذكرة لحفلة «${booking.party_title}» وإصدار تذاكر الـ QR.`
      );
      await client.query('COMMIT');
      return { outcome: 'paid', bookingId, passes, settledBy: opts.source || '' };
    }

    if (opts.outcome === 'failed') {
      await client.query(
        `UPDATE bookings
            SET status = 'cancelled', payment_status = 'failed',
                settlement_source = $2, settled_at = now()
          WHERE id = $1`,
        [bookingId, opts.source || '']
      );
      await notify(
        client,
        booking,
        'الدفع لم يكتمل',
        `دفع ${booking.ticket_count} تذكرة لحفلة «${booking.party_title}» لم يكتمل، وتذاكر الحجز اترجعت للحفلة تاني.`
      );
      await client.query('COMMIT');
      return { outcome: 'released', bookingId, settledBy: opts.source || '' };
    }

    await client.query('ROLLBACK');
    return { outcome: 'ignored', bookingId, note: opts.note || '' };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function logWebhookEvent(entry) {
  const e = entry || {};
  try {
    await getPool().query(
      `INSERT INTO payment_webhook_events
         (provider, event_status, provider_ref, merchant_ref, booking_id,
          signature_ok, outcome, note, payload)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        e.provider || '',
        e.eventStatus || '',
        e.providerRef || '',
        e.merchantRef || '',
        e.bookingId || null,
        Boolean(e.signatureOk),
        e.outcome || '',
        e.note || '',
        JSON.stringify(e.payload || {})
      ]
    );
  } catch (err) {
    // A logging failure must never turn into a provider retry storm.
    console.error('[payment webhook] could not write the log row.');
  }
}

module.exports = { settleTicketPayment, logWebhookEvent, settledByLabel, SETTLED_BY_LABELS };
