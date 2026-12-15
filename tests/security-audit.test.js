'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(Boolean).map((value) => String(value).split(';')[0]).join('; ');
}

test('security audit across SQLi, XSS, CSRF, File Upload, Secrets, Rate Limiting, and OWASP Top 10', async (t) => {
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

  // Register a customer and sign in as manager for access-control / IDOR checks
  const custEmail = `audit-${Date.now()}@example.com`;
  const custReg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل فحص أمان كامل',
      phone: `010${String(Date.now()).slice(-8)}`,
      email: custEmail,
      password: 'Test1234!',
      confirmPassword: 'Test1234!'
    })
  });
  assert.equal(custReg.status, 201);
  const rawSetCookie = custReg.headers.getSetCookie ? custReg.headers.getSetCookie().join('; ') : (custReg.headers.get('set-cookie') || '');
  const custCookie = cookieFrom(custReg);

  // 1. SQL Injection probes (must be parameterized, never 500 or auth bypass)
  const sqliPayload = "' OR 1=1 --";
  const sqliLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: sqliPayload, password: 'x' })
  });
  assert.equal(sqliLogin.status, 401);

  const sqliAvail = await fetch(`${base}/api/venues/availability?venue=${encodeURIComponent(sqliPayload)}&month=2026-12`);
  assert.equal(sqliAvail.status, 200);

  const sqliPromo = await fetch(`${base}/api/promos/validate?code=${encodeURIComponent(sqliPayload)}&amount=1000`, {
    headers: { Cookie: custCookie }
  });
  assert.equal(sqliPromo.status, 404);

  // 2. XSS (Reflected & Stored API responses must be JSON + CSP header present)
  const reflected = await fetch(`${base}/api/%3Cscript%3Ealert(1)%3C/script%3E`);
  assert.equal(reflected.status, 404);
  assert.match(reflected.headers.get('content-type') || '', /application\/json/);
  assert.ok(reflected.headers.get('content-security-policy'));

  const storedXssReview = await fetch(`${base}/api/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie },
    body: JSON.stringify({ rating: 5, partyType: '<b>test</b>', comment: '<script>alert(1)</script> ممتاز' })
  });
  assert.equal(storedXssReview.status, 201);
  assert.match(storedXssReview.headers.get('content-type') || '', /application\/json/);

  // 3. CSRF protection (HttpOnly + SameSite=Lax + cross-origin Origin header blocked with 403)
  assert.match(rawSetCookie, /HttpOnly/i);
  assert.match(rawSetCookie, /SameSite=Lax/i);
  const csrfRes = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: custCookie,
      Origin: 'https://evil.example'
    },
    body: JSON.stringify({ partyTitle: 'CSRF test', requestedDate: '2026-12-30', guestCount: 10 })
  });
  assert.equal(csrfRes.status, 403);

  // 4. File Upload Security (forged PNG header containing HTML/JS must fail magic-bytes check)
  const fakePngBase64 = Buffer.from('<script>alert("xss")</script>not-a-png').toString('base64');
  const eventsRes = await fetch(`${base}/api/tickets/upcoming`);
  const eventsJson = await eventsRes.json();
  const ticketEvent = (eventsJson.events || []).find((e) => Number(e.ticketPrice) > 0);
  if (ticketEvent) {
    const fakeUpload = await fetch(`${base}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: custCookie },
      body: JSON.stringify({
        eventId: ticketEvent.id || undefined,
        offerId: ticketEvent.offerId || undefined,
        tickets: 1,
        method: 'instapay',
        transferImage: `data:image/png;base64,${fakePngBase64}`
      })
    });
    assert.equal(fakeUpload.status, 400);
  }

  // 5. Secrets Management (.env not tracked in git, no x-powered-by)
  const trackedEnv = execFileSync('git', ['ls-files', '.env'], { encoding: 'utf8' }).trim();
  assert.equal(trackedEnv, '');
  assert.equal(reflected.headers.get('x-powered-by'), null);

  // 6. Rate Limiting (3 failed login attempts per person -> 4th returns 429)
  const rateEmail = `audit-rl-${Date.now()}@example.com`;
  for (let i = 0; i < 3; i += 1) {
    const r = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: rateEmail, password: 'BadPassword1!' })
    });
    assert.equal(r.status, 401);
  }
  const blocked = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: rateEmail, password: 'BadPassword1!' })
  });
  assert.equal(blocked.status, 429);

  // 7. OWASP Top 10: Broken Access Control (customer cannot access manager endpoints)
  for (const adminPath of ['/api/manager/audit-logs', '/api/manager/promos', '/api/manager/bookings', '/api/tickets/register']) {
    const r = await fetch(`${base}${adminPath}`, { headers: { Cookie: custCookie } });
    assert.equal(r.status, 403, `${adminPath} must deny customer`);
  }
});
