'use strict';

/**
 * The full name is exactly four parts, and the manager's "add customer" route
 * holds a customer to the same phone, email and name rules as sign-up.
 * Runs against PGDATABASE=layali_test.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');
const rules = require('../services/validation');

test('a full name is exactly four parts on sign-up and on the manager route', async (t) => {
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
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

  // 1. The rule itself.
  assert.equal(rules.isValidFullName('أحمد محمد علي حسن'), true, 'four parts pass');
  assert.equal(rules.isValidFullName('  أحمد   محمد علي حسن  '), true, 'extra spaces are ignored');
  assert.equal(rules.isValidFullName('أحمد محمد علي'), false, 'three parts fail');
  assert.equal(rules.isValidFullName('أحمد محمد علي حسن محمود'), false, 'five parts fail');
  assert.equal(rules.NAME_PARTS, 4);

  // 2. Sign-up refuses five parts with the four-part message.
  const fivePart = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'أحمد محمد علي حسن محمود',
      phone: `0125${String(unique).slice(-7)}`,
      email: `five_${unique}@example.com`,
      password: 'Password123!',
      gender: 'male'
    })
  });
  assert.equal(fivePart.status, 400);
  assert.equal((await fivePart.json()).error, rules.MESSAGES.name);

  // Four parts still go through.
  const signupEmail = `four_${unique}@example.com`;
  const fourPart = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'أحمد محمد علي حسن',
      phone: `0126${String(unique).slice(-7)}`,
      email: signupEmail,
      password: 'Password123!',
      gender: 'male'
    })
  });
  assert.equal(fourPart.status, 201, await fourPart.clone().text());

  // 3. The manager route applies the same three rules.
  const managerLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.MANAGER_USERNAME || 'Shady',
      password: process.env.MANAGER_PASSWORD || '12345678'
    })
  });
  assert.equal(managerLogin.status, 200);
  const mgr = {
    'Content-Type': 'application/json',
    Cookie: managerLogin.headers.get('set-cookie').split(';')[0]
  };

  const post = (body) => fetch(`${base}/api/manager/customers`, { method: 'POST', headers: mgr, body: JSON.stringify(body) });

  const mgrFivePart = await post({
    fullName: 'منى سيد أحمد إبراهيم محمد',
    phone: `0127${String(unique).slice(-7)}`,
    email: `mgr5_${unique}@example.com`,
    password: 'Password123!'
  });
  assert.equal(mgrFivePart.status, 400, 'five parts are refused here too');
  assert.equal((await mgrFivePart.json()).error, rules.MESSAGES.name);

  const mgrBadPhone = await post({
    fullName: 'منى سيد أحمد إبراهيم',
    phone: '0881234567',
    email: `mgrp_${unique}@example.com`,
    password: 'Password123!'
  });
  assert.equal(mgrBadPhone.status, 400, 'a landline is refused');
  assert.equal((await mgrBadPhone.json()).error, rules.MESSAGES.phone);

  const mgrBadEmail = await post({
    fullName: 'منى سيد أحمد إبراهيم',
    phone: `0128${String(unique).slice(-7)}`,
    email: 'not-an-email',
    password: 'Password123!'
  });
  assert.equal(mgrBadEmail.status, 400, 'a malformed email is refused');
  assert.equal((await mgrBadEmail.json()).error, rules.MESSAGES.email);

  // A clean four-part customer is created, with the phone stored in local digits.
  const mgrPhone = `0129${String(unique).slice(-7)}`;
  const mgrEmail = `mgr_ok_${unique}@example.com`;
  const mgrOk = await post({
    fullName: 'منى سيد أحمد إبراهيم',
    phone: `+20 129 ${mgrPhone.slice(-7, -4)} ${mgrPhone.slice(-4)}`,
    email: mgrEmail,
    password: 'Password123!'
  });
  assert.equal(mgrOk.status, 201, await mgrOk.clone().text());
  const created = (await mgrOk.json()).customer;
  assert.equal(created.phone, mgrPhone, 'the manager form stores the same eleven digits as sign-up');

  // 4. Clean up both accounts this test created.
  for (const id of [created.id]) {
    const del = await fetch(`${base}/api/manager/customers/${id}?force=true`, { method: 'DELETE', headers: { Cookie: mgr.Cookie } });
    assert.equal(del.status, 200);
  }
  const pool = getPool();
  await pool.query("DELETE FROM customers WHERE email = $1", [signupEmail]);
  await pool.query("DELETE FROM users WHERE LOWER(email) = $1", [signupEmail]);
});
