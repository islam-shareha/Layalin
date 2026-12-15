'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(Boolean).map((value) => String(value).split(';')[0]).join('; ');
}

test('production readiness: X-Request-Id header, /health, and manager audit logs', async (t) => {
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

  // 1. X-Request-Id generated and echoed
  const healthRes = await fetch(`${base}/health`, {
    headers: { 'X-Request-Id': 'req-audit-check-123' }
  });
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('x-request-id'), 'req-audit-check-123');
  assert.deepEqual(await healthRes.json(), { ok: true });

  // 2. Unauthenticated user cannot read audit logs
  const unauthAudit = await fetch(`${base}/api/manager/audit-logs`);
  assert.equal(unauthAudit.status, 401);

  // 3. Manager signs in, creates & deletes a venue, and sees both in audit logs
  const mgrLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: process.env.MANAGER_USERNAME || 'Shady',
      password: process.env.MANAGER_PASSWORD || '12345678',
      expectedRole: 'manager'
    })
  });
  assert.equal(mgrLogin.status, 200);
  const mgrCookie = cookieFrom(mgrLogin);

  const venueName = `قاعة تدقيق ${Date.now()}`;
  const createVenue = await fetch(`${base}/api/manager/venues`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ name: venueName, capacity: 120, priceHalf: 5000, priceFull: 9000 })
  });
  assert.equal(createVenue.status, 201);
  const venueId = (await createVenue.json()).venue.id;

  const delVenue = await fetch(`${base}/api/manager/venues/${venueId}`, {
    method: 'DELETE',
    headers: { Cookie: mgrCookie }
  });
  assert.equal(delVenue.status, 200);

  const auditRes = await fetch(`${base}/api/manager/audit-logs?limit=1`, {
    headers: { Cookie: mgrCookie }
  });
  assert.equal(auditRes.status, 200);
  const auditPage1 = await auditRes.json();
  assert.equal(auditPage1.logs.length, 1);
  assert.equal(auditPage1.pagination.hasMore, true);
  assert.ok(auditPage1.pagination.nextCursor);

  const auditRes2 = await fetch(`${base}/api/manager/audit-logs?limit=1&cursor=${encodeURIComponent(auditPage1.pagination.nextCursor)}`, {
    headers: { Cookie: mgrCookie }
  });
  assert.equal(auditRes2.status, 200);
  const auditPage2 = await auditRes2.json();
  assert.equal(auditPage2.logs.length, 1);
  assert.notEqual(auditPage2.logs[0].id, auditPage1.logs[0].id);

  // 4. Ticket register supports cursor pagination
  const regRes = await fetch(`${base}/api/tickets/register?limit=5`, {
    headers: { Cookie: mgrCookie }
  });
  assert.equal(regRes.status, 200);
  const regJson = await regRes.json();
  assert.ok(regJson.pagination);
  assert.equal(regJson.pagination.limit, 5);
});
