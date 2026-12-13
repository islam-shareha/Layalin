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

test('security headers, /health, portal role guard, and 3-attempt per-person rate limit', async (t) => {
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

  // 1. Health check & helmet security headers
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  const healthJson = await health.json();
  assert.equal(healthJson.ok, true);
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(health.headers.get('x-powered-by'), null);
  assert.ok(health.headers.get('content-security-policy'));

  // 2. Signed-in customer cannot open /manager or /staff portals directly
  const uniqueEmail = `sec-${Date.now()}@example.com`;
  const register = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل أمان اختبار جديد',
      phone: `010${String(Date.now()).slice(-8)}`,
      email: uniqueEmail,
      password: 'Test1234!',
      confirmPassword: 'Test1234!'
    })
  });
  assert.equal(register.status, 201);
  const customerCookie = cookieFrom(register);

  for (const portalPath of ['/manager', '/manager.html', '/staff', '/staff.html']) {
    const res = await fetch(`${base}${portalPath}`, {
      redirect: 'manual',
      headers: { Cookie: customerCookie }
    });
    assert.equal(res.status, 302, `${portalPath} should redirect customer`);
    assert.equal(res.headers.get('location'), '/');
  }

  // 3. Rate limiting: 3 failed login attempts per person, 4th returns 429
  const targetEmail = `ratelimit-${Date.now()}@example.com`;
  for (let i = 1; i <= 3; i += 1) {
    const attempt = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: targetEmail, password: 'WrongPassword1!' })
    });
    assert.equal(attempt.status, 401, `attempt ${i} should be 401`);
  }

  const blocked = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: targetEmail, password: 'WrongPassword1!' })
  });
  assert.equal(blocked.status, 429);
  const blockedJson = await blocked.json();
  assert.match(blockedJson.error, /3 محاولات/);

  // A different person is not blocked by the first person's limit
  const otherAttempt = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: `other-${Date.now()}@example.com`, password: 'WrongPassword1!' })
  });
  assert.equal(otherAttempt.status, 401);
});
