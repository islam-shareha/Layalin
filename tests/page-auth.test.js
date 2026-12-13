'use strict';

/**
 * The customer site asks for an account before it shows anything: the root sends
 * a signed-out visitor to /login and remembers where they were heading, /login
 * stays reachable while signed out, and a signed-in visitor is sent on from it.
 * Runs against PGDATABASE=layali_test.
 */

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

test('a signed-out visitor is sent to the login page, and signing in returns them where they were going', async (t) => {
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

  // 1. The root and the customer page redirect while signed out.
  const root = await fetch(`${base}/`, { redirect: 'manual' });
  assert.equal(root.status, 302);
  assert.equal(root.headers.get('location'), '/login?next=%2F');

  const indexPage = await fetch(`${base}/index.html`, { redirect: 'manual' });
  assert.equal(indexPage.status, 302);
  assert.equal(indexPage.headers.get('location'), '/login?next=%2Findex.html');

  // 2. The login page itself is reachable while signed out.
  const login = await fetch(`${base}/login`, { redirect: 'manual' });
  assert.equal(login.status, 200);

  // 3. An unknown API path answers JSON, not a page.
  const api404 = await fetch(`${base}/api/does-not-exist`);
  assert.equal(api404.status, 404);
  assert.match(api404.headers.get('content-type') || '', /application\/json/);

  // 4. A signed-in customer reaches the site, and /login sends them home.
  const customerEmail = `pageauth-${Date.now()}@example.com`;
  const register = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل بوابة تجريبي اختبار',
      phone: `010${String(Date.now()).slice(-8)}`,
      email: customerEmail,
      password: 'Test1234!',
      confirmPassword: 'Test1234!'
    })
  });
  assert.equal(register.status === 201 || register.status === 200, true, `register ${register.status}`);
  const cookie = cookieFrom(register);

  const home = await fetch(`${base}/`, { redirect: 'manual', headers: { Cookie: cookie } });
  assert.equal(home.status, 200);

  const loginWhileSignedIn = await fetch(`${base}/login`, { redirect: 'manual', headers: { Cookie: cookie } });
  assert.equal(loginWhileSignedIn.status, 302);
  assert.equal(loginWhileSignedIn.headers.get('location'), '/');

  // 5. Manager and staff pages keep their own behaviour.
  const manager = await fetch(`${base}/manager`, { redirect: 'manual' });
  assert.equal(manager.status, 200);
  const staff = await fetch(`${base}/staff`, { redirect: 'manual' });
  assert.equal(staff.status, 200);
});
