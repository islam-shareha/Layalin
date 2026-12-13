'use strict';

/**
 * The manager's maximum number of tickets per party.
 *
 * A party keeps a ceiling: its capacity, the limit the manager sets, or the lower
 * of the two. The card's «فاضل X تذكرة» and the server's refusal come from the same
 * calculation, and a booking that would pass the ceiling is not created.
 *
 * A ticket holds a place from the moment it is ordered (pending_manager) and keeps
 * it when approved or completed; a cancelled or rejected order releases it.
 * Runs against PGDATABASE=layali_test.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(Boolean).map((value) => String(value).split(';')[0]).join('; ');
}

test('ticket limit: the manager caps a party, the card and the server use one number, and cancelled orders release their place', async (t) => {
  const prevDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  const base = `http://127.0.0.1:${server.address().port}`;
  const json = async (res) => ({ status: res.status, body: await res.json().catch(() => ({})) });
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const pool = getPool();

  t.after(async () => {
    const db = getPool();
    await db.query("DELETE FROM guest_passes WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1)", [`%${unique}%`]);
    await db.query("DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1)", [`%${unique}%`]);
    await db.query("DELETE FROM notifications WHERE booking_id IN (SELECT id FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1)", [`%${unique}%`]);
    await db.query("DELETE FROM bookings WHERE booking_type = 'ticket' AND party_title LIKE $1", [`%${unique}%`]);
    await db.query('DELETE FROM events WHERE title LIKE $1', [`حفلة حد ${unique}%`]);
    await db.query('DELETE FROM party_offers WHERE venue_name LIKE $1', [`%${unique}%`]);
    await db.query('DELETE FROM customers WHERE full_name LIKE $1', [`%${unique}%`]);
    await db.query('DELETE FROM users WHERE email LIKE $1', [`limit_${unique}%`]);
    await closePool();
  });

  const managerLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.MANAGER_USERNAME || 'Shady',
      password: process.env.MANAGER_PASSWORD || '12345678'
    })
  });
  assert.equal(managerLogin.status, 200);
  const managerCookie = cookieFrom(managerLogin);

  const staffLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.STAFF_USERNAME || 'Alexander',
      password: process.env.STAFF_PASSWORD || '12345678'
    })
  });
  assert.equal(staffLogin.status, 200);
  const staffCookie = cookieFrom(staffLogin);

  const customerName = `عميل حد التذاكر ${unique}`;
  const reg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: customerName,
      phone: `0108${String(unique).slice(-7)}`,
      email: `limit_${unique}@example.com`,
      password: 'Password123!'
    })
  });
  assert.equal(reg.status, 201);
  const customerCookie = cookieFrom(reg);

  // A party with capacity 10 and no limit yet.
  const eventRes = await pool.query(
    `INSERT INTO events (title, category, venue_name, capacity, chairs_count, photography_price,
                         event_date, time_slot, price, description, image_url, is_active,
                         tickets_enabled, ticket_price)
     VALUES ($1, 'حفلات', 'قاعة الحد', 10, 0, 0, CURRENT_DATE + 10, 'مسائي', 10000, 'اختبار', '', true, true, 100)
     RETURNING id`,
    [`حفلة حد ${unique}`]
  );
  const eventId = Number(eventRes.rows[0].id);

  const remainingOf = async () => {
    const list = await (await fetch(`${base}/api/tickets/upcoming`)).json();
    const row = list.events.find((item) => Number(item.id) === eventId);
    return row ? row.remaining : null;
  };
  const ticketRows = async () => (await pool.query(
    "SELECT id, status, ticket_count FROM bookings WHERE booking_type = 'ticket' AND event_id = $1 ORDER BY id",
    [eventId]
  )).rows;

  // Without a limit the party still cannot pass its capacity.
  assert.equal(await remainingOf(), 10);

  // The manager sets a limit of 3; the limit, not the capacity, is what is left.
  const setLimit = await json(await fetch(`${base}/api/tickets/events/${eventId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ ticketLimit: 3 })
  }));
  assert.equal(setLimit.status, 200);
  assert.equal(Number(setLimit.body.event.ticket_limit), 3);
  assert.equal(await remainingOf(), 3, 'the card reads the limit, not the capacity');

  // A limit above the capacity is refused: it could never be reached anyway.
  const tooBig = await json(await fetch(`${base}/api/tickets/events/${eventId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ ticketLimit: 20 })
  }));
  assert.equal(tooBig.status, 400);
  assert.match(tooBig.body.error, /أكبر من سعة الحفلة/);

  // Staff cannot set it: the limit is the manager's.
  const staffTry = await json(await fetch(`${base}/api/tickets/events/${eventId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
    body: JSON.stringify({ ticketLimit: 5 })
  }));
  assert.equal(staffTry.status, 403);

  // The customer books 2: pending holds a place, so the card already drops to 1.
  const first = await json(await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({ eventId, tickets: 2, method: 'instapay', transferImage: TINY_PNG })
  }));
  assert.equal(first.status, 201);
  assert.equal(await remainingOf(), 1, 'a pending order holds its tickets');

  // One more than what is left is refused, and no booking is created.
  const over = await json(await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({ eventId, tickets: 2, method: 'instapay', transferImage: TINY_PNG })
  }));
  assert.equal(over.status, 400);
  assert.match(over.body.error, /فاضل 1 تذكرة/);
  assert.equal((await ticketRows()).length, 1, 'the refused booking was not created');

  // The desk path is held to the same ceiling.
  const deskOver = await json(await fetch(`${base}/api/tickets/collect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ eventId, customerId: (await (await fetch(`${base}/api/tickets/customers?q=${encodeURIComponent(customerName)}`, { headers: { Cookie: managerCookie } })).json()).customers[0].id, tickets: 2, method: 'fawry' })
  }));
  assert.equal(deskOver.status, 400);
  assert.match(deskOver.body.error, /فاضل 1 تذكرة/);
  assert.equal((await ticketRows()).length, 1);

  const deskLast = await json(await fetch(`${base}/api/tickets/collect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ eventId, customerId: (await (await fetch(`${base}/api/tickets/customers?q=${encodeURIComponent(customerName)}`, { headers: { Cookie: managerCookie } })).json()).customers[0].id, tickets: 1, method: 'fawry' })
  }));
  assert.equal(deskLast.status, 201, 'the last ticket can still be sold');
  assert.equal(await remainingOf(), 0);

  const soldOut = await json(await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({ eventId, tickets: 1, method: 'instapay', transferImage: TINY_PNG })
  }));
  assert.equal(soldOut.status, 400);
  assert.match(soldOut.body.error, /مفيش تذاكر فاضلة/);

  // A cancelled order gives its place back: the party is not blocked forever.
  const pendingRow = (await ticketRows()).find((row) => row.status === 'pending_manager');
  assert.ok(pendingRow, 'the customer order is still pending');
  await pool.query("UPDATE bookings SET status = 'cancelled' WHERE id = $1", [pendingRow.id]);
  assert.equal(await remainingOf(), 2, 'cancelling releases the tickets it held');

  // Emptying the limit hands the party back to its capacity.
  const clearLimit = await json(await fetch(`${base}/api/tickets/events/${eventId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({ ticketLimit: '' })
  }));
  assert.equal(clearLimit.status, 200);
  assert.equal(Number(clearLimit.body.event.ticket_limit), 0);
  assert.equal(await remainingOf(), 9, 'capacity 10 minus the one paid ticket that still holds a place');

  // A party offer has no capacity, so a limit is the only ceiling it can have.
  const offerRes = await json(await fetch(`${base}/api/party-offers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({
      venueName: `قاعة عرض الحد ${unique}`,
      eventDate: '2027-02-14',
      eventTime: '20:00',
      audience: 'mixed',
      ticketPrice: 150,
      ticketLimit: 2,
      imageUrl: '/photos/HappyDolphen1.jpg'
    })
  }));
  assert.equal(offerRes.status, 201);
  const offerId = Number(offerRes.body.offer.id);
  assert.equal(Number(offerRes.body.offer.ticketLimit), 2);

  const offers = await (await fetch(`${base}/api/party-offers`)).json();
  const listedOffer = offers.offers.find((offer) => Number(offer.id) === offerId);
  assert.equal(listedOffer.remaining, 2, 'the offer card can show what is left');

  const offerFirst = await json(await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({ offerId, tickets: 2, method: 'instapay', transferImage: TINY_PNG })
  }));
  assert.equal(offerFirst.status, 201);

  const offersAfter = await (await fetch(`${base}/api/party-offers`)).json();
  assert.equal(offersAfter.offers.find((offer) => Number(offer.id) === offerId).remaining, 0);

  const offerOver = await json(await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({ offerId, tickets: 1, method: 'instapay', transferImage: TINY_PNG })
  }));
  assert.equal(offerOver.status, 400);
  assert.match(offerOver.body.error, /مفيش تذاكر فاضلة/);
  const offerRows = await pool.query("SELECT count(*)::int AS n FROM bookings WHERE offer_id = $1", [offerId]);
  assert.equal(offerRows.rows[0].n, 1, 'the refused offer booking was not created');

  // A limit of 0 on an offer means no extra ceiling at all, as before.
  const openOffer = await json(await fetch(`${base}/api/party-offers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: managerCookie },
    body: JSON.stringify({
      venueName: `قاعة عرض مفتوح ${unique}`,
      eventDate: '2027-02-15',
      eventTime: '20:00',
      audience: 'mixed',
      ticketPrice: 150,
      ticketLimit: 0,
      imageUrl: '/photos/HappyDolphen1.jpg'
    })
  }));
  assert.equal(openOffer.status, 201);
  assert.equal(Number(openOffer.body.offer.ticketLimit), 0);
});
