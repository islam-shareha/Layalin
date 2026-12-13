'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');
const { hashPassword } = require('../services/auth');

test('manager can update own login details only after current-password check', async (t) => {
  const previousDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();
  const pool = getPool();
  const unique = Date.now().toString();
  const initialPassword = 'ManagerPass123!';
  const manager = await pool.query(
    `INSERT INTO users (username, email, phone, password_hash, full_name, role)
     VALUES ($1, $2, $3, $4, 'Test Manager', 'manager') RETURNING id`,
    [`mgr_${unique}`, `mgr_${unique}@example.com`, '01012345678', hashPassword(initialPassword)]
  );
  const managerId = manager.rows[0].id;
  const collision = await pool.query(
    `INSERT INTO users (username, email, phone, password_hash, full_name, role)
     VALUES ($1, $2, $3, $4, 'Other User', 'customer') RETURNING id`,
    [`taken_${unique}`, `taken_${unique}@example.com`, '01123456789', hashPassword(initialPassword)]
  );
  const collisionId = collision.rows[0].id;
  const app = createApp();
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(async () => {
    await pool.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [[managerId, collisionId]]);
    server.close();
    await closePool();
    if (previousDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = previousDb;
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: `mgr_${unique}`, password: initialPassword })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const headers = { 'Content-Type': 'application/json', Cookie: cookie };
  const accountResponse = await fetch(`${base}/api/manager/account`, { headers });
  assert.equal(accountResponse.status, 200);
  assert.equal((await accountResponse.json()).account.username, `mgr_${unique}`);

  const wrongPassword = await fetch(`${base}/api/manager/account`, {
    method: 'PATCH', headers,
    body: JSON.stringify({ username: `changed_${unique}`, currentPassword: 'wrong' })
  });
  assert.equal(wrongPassword.status, 403);
  assert.equal((await (await fetch(`${base}/api/manager/account`, { headers })).json()).account.username, `mgr_${unique}`);

  for (const [field, value, message] of [
    ['username', `taken_${unique}`, /اسم المستخدم مستخدم/],
    ['email', `taken_${unique}@example.com`, /البريد الإلكتروني مستخدم/],
    ['phone', '01123456789', /رقم الموبايل مستخدم/]
  ]) {
    const res = await fetch(`${base}/api/manager/account`, {
      method: 'PATCH', headers,
      body: JSON.stringify({ [field]: value, currentPassword: initialPassword })
    });
    assert.equal(res.status, 409, `${field} duplicate`);
    assert.match((await res.json()).error, message);
  }

  const invalidPhone = await fetch(`${base}/api/manager/account`, {
    method: 'PATCH', headers,
    body: JSON.stringify({ phone: '12345', currentPassword: initialPassword })
  });
  assert.equal(invalidPhone.status, 400);

  const changed = await fetch(`${base}/api/manager/account`, {
    method: 'PATCH', headers,
    body: JSON.stringify({
      username: `new_${unique}`,
      email: `new_${unique}@example.com`,
      phone: '+20 101 234 5678',
      newPassword: 'NextManager123!',
      currentPassword: initialPassword
    })
  });
  assert.equal(changed.status, 200, JSON.stringify(await changed.clone().json()));
  const account = (await changed.json()).account;
  assert.equal(account.username, `new_${unique}`);
  assert.equal(account.email, `new_${unique}@example.com`);
  assert.equal(account.phone, '01012345678');

  const oldLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: `new_${unique}`, password: initialPassword })
  });
  assert.equal(oldLogin.status, 401);
  const newLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mobile: '+20 101 234 5678', password: 'NextManager123!' })
  });
  assert.equal(newLogin.status, 200);
});
