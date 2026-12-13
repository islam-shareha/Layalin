'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

/**
 * Party offers: a ticketed party the manager or a staff member publishes, shown
 * on both portals and on the customer page.
 *
 * The photo is written to photos/uploads, so it has to still be on disk (and
 * served) after the request that created it — that is what survives a restart.
 */

const ONE_PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function startServer(t) {
  const prevDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();

  const pool = getPool();
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const createdIds = [];
  const createdFiles = [];

  t.after(async () => {
    if (createdIds.length > 0) {
      await pool.query('DELETE FROM party_offers WHERE id = ANY($1::bigint[])', [createdIds]);
    }
    for (const file of createdFiles) {
      try {
        fs.unlinkSync(file);
      } catch (_err) {
        // already gone
      }
    }
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  return { pool, base: `http://127.0.0.1:${server.address().port}`, createdIds, createdFiles };
}

async function login(base, username, password, expectedRole) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, expectedRole })
  });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

function jsonHeaders(cookie) {
  return { 'Content-Type': 'application/json', cookie };
}

function fileFor(imageUrl) {
  return path.join(__dirname, '..', imageUrl.replace(/^\//, '').split('?')[0]);
}

function offerPayload(overrides) {
  return Object.assign({
    venueName: 'قاعة رويال جيت للمؤتمرات',
    eventDate: '2026-12-24',
    eventTime: '20:30',
    audience: 'girls',
    ticketPrice: 250,
    imageData: ONE_PIXEL_PNG
  }, overrides || {});
}

test('party offers: the customer list is public, staff create, only the manager edits or deletes', async (t) => {
  const { base, createdIds, createdFiles } = await startServer(t);
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');
  const stf = await login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');

  // The customer page is not signed in, so this has to answer without a cookie.
  const publicList = await fetch(`${base}/api/party-offers`);
  assert.equal(publicList.status, 200);
  const publicBody = await publicList.json();
  assert.ok(Array.isArray(publicBody.offers));

  // Staff can publish one.
  const createRes = await fetch(`${base}/api/party-offers`, {
    method: 'POST',
    headers: jsonHeaders(stf),
    body: JSON.stringify(offerPayload())
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).offer;
  createdIds.push(created.id);
  if (created.imageUrl) createdFiles.push(fileFor(created.imageUrl));

  assert.equal(created.venueName, 'قاعة رويال جيت للمؤتمرات');
  assert.equal(created.eventDate, '2026-12-24');
  assert.equal(created.eventTime, '20:30');
  assert.equal(created.audience, 'girls');
  assert.equal(created.audienceAr, 'بنات بس');
  assert.equal(created.ticketPrice, 250);

  // The photo is on disk, not just in the response, and the app serves it.
  assert.match(created.imageUrl, /^\/photos\/uploads\/party-/);
  const stored = fileFor(created.imageUrl);
  assert.ok(fs.existsSync(stored), 'the uploaded photo is written to disk');
  assert.ok(fs.statSync(stored).size > 0);
  const served = await fetch(`${base}${created.imageUrl}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');

  // It shows up in the public list the customer page reads.
  const afterCreate = await (await fetch(`${base}/api/party-offers`)).json();
  const listed = afterCreate.offers.find((o) => o.id === created.id);
  assert.ok(listed, 'the new offer is listed publicly');
  assert.equal(listed.audienceAr, 'بنات بس');

  // Staff cannot edit or delete.
  const staffPatch = await fetch(`${base}/api/party-offers/${created.id}`, {
    method: 'PATCH',
    headers: jsonHeaders(stf),
    body: JSON.stringify({ ticketPrice: 1 })
  });
  assert.equal(staffPatch.status, 403);
  const staffDelete = await fetch(`${base}/api/party-offers/${created.id}`, { method: 'DELETE', headers: { cookie: stf } });
  assert.equal(staffDelete.status, 403);

  // The manager can.
  const mgrPatch = await fetch(`${base}/api/party-offers/${created.id}`, {
    method: 'PATCH',
    headers: jsonHeaders(mgr),
    body: JSON.stringify({ ticketPrice: 300, audience: 'families', eventTime: '21:00' })
  });
  assert.equal(mgrPatch.status, 200);
  const patched = (await mgrPatch.json()).offer;
  assert.equal(patched.ticketPrice, 300);
  assert.equal(patched.audience, 'families');
  assert.equal(patched.audienceAr, 'عائلات بس');
  assert.equal(patched.eventTime, '21:00');
  // Editing without a new photo keeps the one already stored.
  assert.equal(patched.imageUrl, created.imageUrl);

  const mgrDelete = await fetch(`${base}/api/party-offers/${created.id}`, { method: 'DELETE', headers: { cookie: mgr } });
  assert.equal(mgrDelete.status, 200);
  const afterDelete = await (await fetch(`${base}/api/party-offers`)).json();
  assert.equal(afterDelete.offers.some((o) => o.id === created.id), false);
  createdIds.length = 0;
});

test('party offers: venue, date, audience, ticket price and photo are all required', async (t) => {
  const { base } = await startServer(t);
  const stf = await login(base, process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678', 'staff');

  const post = (payload) => fetch(`${base}/api/party-offers`, {
    method: 'POST',
    headers: jsonHeaders(stf),
    body: JSON.stringify(payload)
  });

  const noVenue = await post(offerPayload({ venueName: ' ' }));
  assert.equal(noVenue.status, 400);
  assert.match((await noVenue.json()).error, /المكان/);

  const noDate = await post(offerPayload({ eventDate: '2026-02-30' }));
  assert.equal(noDate.status, 400);

  const noTime = await post(offerPayload({ eventTime: '25:00' }));
  assert.equal(noTime.status, 400);

  const badAudience = await post(offerPayload({ audience: 'adults' }));
  assert.equal(badAudience.status, 400);
  assert.match((await badAudience.json()).error, /نوع الجمهور/);

  const badPrice = await post(offerPayload({ ticketPrice: -5 }));
  assert.equal(badPrice.status, 400);

  const noImage = await post(offerPayload({ imageData: '' }));
  assert.equal(noImage.status, 400);
  assert.match((await noImage.json()).error, /صورة/);

  const notAnImage = await post(offerPayload({ imageData: 'data:text/plain;base64,aGVsbG8=' }));
  assert.equal(notAnImage.status, 400);

  // Nothing was stored by any of the rejected attempts.
  const list = await (await fetch(`${base}/api/party-offers`)).json();
  assert.equal(list.offers.length, 0);
});
