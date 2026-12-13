'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');
const { hashPassword } = require('../services/auth');

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

test('navbar uses full account name and uploaded avatar across customer, manager and staff pages', async (t) => {
  const previousDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();
  const pool = getPool();
  const unique = Date.now().toString();
  const password = 'NavbarTest123!';
  const accounts = [
    { username: `customer_${unique}`, email: `customer_${unique}@example.com`, role: 'customer', fullName: 'اسم العميل التجريبي الكامل', page: '/', brandId: 'nav-header-username' },
    { username: `manager_${unique}`, email: `manager_${unique}@example.com`, role: 'manager', fullName: 'اسم المدير التجريبي الكامل', page: '/manager', brandId: 'mgr-user-label' },
    { username: `staff_${unique}`, email: `staff_${unique}@example.com`, role: 'staff', fullName: 'اسم الموظف التجريبي الكامل', page: '/staff', brandId: 'staff-user-label' }
  ];
  const ids = [];
  for (const account of accounts) {
    const inserted = await pool.query(
      `INSERT INTO users (username, email, phone, password_hash, full_name, role)
       VALUES ($1, $2, NULL, $3, $4, $5) RETURNING id`,
      [account.username, account.email, hashPassword(password), account.fullName, account.role]
    );
    ids.push(inserted.rows[0].id);
  }
  const app = createApp();
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const createdFiles = [];
  t.after(async () => {
    await pool.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [ids]);
    for (const file of createdFiles) {
      try { fs.unlinkSync(path.join(__dirname, '..', file)); } catch (_err) { /* already removed */ }
    }
    server.close();
    await closePool();
    if (previousDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = previousDb;
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  for (const account of accounts) {
    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: account.username, password, expectedRole: account.role })
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const me = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } });
    assert.equal((await me.json()).user.full_name, account.fullName);
    const html = await (await fetch(`${base}${account.page}`, { headers: { Cookie: cookie } })).text();
    assert.ok(html.includes(`id="${account.brandId}"`));
    assert.ok(html.includes('data-brand-logo'));
    assert.ok(html.includes('data-brand-avatar'));
    assert.ok(html.includes('data-avatar-button'));
    assert.ok(html.includes('data-avatar-clear'));

    const saved = await fetch(`${base}/api/me/avatar`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ imageData: PNG_DATA_URL })
    });
    assert.equal(saved.status, 200);
    const url = (await saved.json()).user.avatar_url;
    assert.ok(url.startsWith('/photos/uploads/'));
    createdFiles.push(url.slice(1));
    const current = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } });
    assert.equal((await current.json()).user.avatar_url, url);
  }
});
