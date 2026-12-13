'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

/**
 * The navbar no longer carries a «دخول / إنشاء حساب» button, because the site
 * asks for an account as soon as it opens. Logging out has to leave the page
 * and land on the login page, for the customer, the manager and the staff
 * member alike.
 */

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

  t.after(async () => {
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  return { pool, base: `http://127.0.0.1:${server.address().port}` };
}

test('the navbar has no login button and every logout lands on the login page', async (t) => {
  const { base, pool } = await startServer(t);

  // The customer site now asks for an account first, so the page is fetched with
  // a signed-in customer; a signed-out visitor is redirected to /login instead.
  const customerEmail = `logout-home-${Date.now()}@example.com`;
  const signup = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل خروج تجريبي اختبار',
      phone: `011${String(Date.now()).slice(-8)}`,
      email: customerEmail,
      password: 'Test1234!',
      confirmPassword: 'Test1234!'
    })
  });
  assert.equal(signup.status === 201 || signup.status === 200, true, `signup ${signup.status}`);
  const homeCookie = String(signup.headers.get('set-cookie') || '').split(';')[0];

  const signedOut = await fetch(`${base}/`, { redirect: 'manual' });
  assert.equal(signedOut.status, 302, 'a signed-out visitor is sent to the login page');
  assert.equal(signedOut.headers.get('location'), '/login?next=%2F');

  const home = await fetch(`${base}/`, { headers: { Cookie: homeCookie } });
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.ok(!html.includes('nav-login-btn'), 'the home page still ships a login button');
  assert.ok(!html.includes('دخول / إنشاء حساب'), 'the login button label is still on the page');

  // The login prompt itself is still there, so a visitor can reach it.
  assert.ok(html.includes('id="auth-modal"'), 'the auth dialog is missing from the home page');

  for (const [file, id] of [
    ['/js/pages/index.js', 'nav-logout-btn'],
    ['/js/pages/manager.js', 'mgr-logout-btn'],
    ['/js/pages/staff.js', 'staff-logout-btn']
  ]) {
    const res = await fetch(`${base}${file}`);
    assert.equal(res.status, 200);
    const js = await res.text();
    const at = js.indexOf(`'${id}'`);
    assert.ok(at !== -1, `${file} has no ${id} handler`);
    const handler = js.slice(at, at + 600);
    assert.ok(
      handler.includes("window.location.replace('/login')"),
      `${file}: the logout handler does not send the user to the login page`
    );
  }

  // Logging out really ends the session the server knows about.
  const stamp = Date.now();
  const email = `logout${stamp}@example.com`;
  const reg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'مستخدم خروج تجريبي كامل',
      phone: `010${String(stamp).slice(-8)}`,
      email,
      password: '12345678',
      gender: 'male'
    })
  });
  assert.equal(reg.status, 201);
  const cookie = reg.headers.get('set-cookie').split(';')[0];

  const before = await fetch(`${base}/api/auth/me`, { headers: { cookie } });
  assert.equal(before.status, 200);

  const out = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { cookie } });
  assert.equal(out.status, 200);

  const after = await fetch(`${base}/api/auth/me`, { headers: { cookie } });
  assert.equal(after.status, 200);
  assert.equal(
    (await after.json()).user,
    null,
    'the old cookie still identifies the account after logging out'
  );

  await pool.query('DELETE FROM users WHERE email = $1', [email]);
});
