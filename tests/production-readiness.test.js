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

  const auditRes = await fetch(`${base}/api/manager/audit-logs?limit=20`, {
    headers: { Cookie: mgrCookie }
  });
  assert.equal(auditRes.status, 200);
  const { logs } = await auditRes.json();
  assert.ok(logs.some((l) => l.action === 'venue.create' && String(l.target_id) === String(venueId)));
  assert.ok(logs.some((l) => l.action === 'venue.delete' && String(l.target_id) === String(venueId)));
});
