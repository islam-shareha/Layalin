'use strict';

/**
 * Manager can rename staff accounts and their own account, so the names that
 * appear on CRM task PDFs (Sales Agent / Created By) are the real ones.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

test('manager renames staff accounts and their own account', async (t) => {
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

  const managerLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.MANAGER_USERNAME || 'Shady',
      password: process.env.MANAGER_PASSWORD || '12345678'
    })
  });
  assert.equal(managerLogin.status, 200);
  const mgrCookie = managerLogin.headers.get('set-cookie').split(';')[0];
  const mgr = { 'Content-Type': 'application/json', Cookie: mgrCookie };

  const staffUser = `staff_${unique}`;
  const createdStaff = await fetch(`${base}/api/manager/staff`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({
      username: staffUser,
      password: 'Staff123!',
      fullName: 'موظف تنظيم ليالي',
      phone: '01000000000'
    })
  });
  assert.equal(createdStaff.status, 201);
  const staffId = Number((await createdStaff.json()).staff.id);

  const renamed = await fetch(`${base}/api/manager/staff/${staffId}/name`, {
    method: 'PATCH',
    headers: mgr,
    body: JSON.stringify({ fullName: 'Karim Ali' })
  });
  assert.equal(renamed.status, 200);
  assert.equal((await renamed.json()).staff.full_name, 'Karim Ali');

  const list = await (await fetch(`${base}/api/manager/staff`, { headers: mgr })).json();
  const listed = list.staff.find((row) => Number(row.id) === staffId);
  assert.equal(listed.full_name, 'Karim Ali');
  assert.ok(list.manager && list.manager.full_name, 'manager row is returned with the staff list');

  const selfRenamed = await fetch(`${base}/api/manager/profile/name`, {
    method: 'PATCH',
    headers: mgr,
    body: JSON.stringify({ fullName: 'Dr.Shady' })
  });
  assert.equal(selfRenamed.status, 200);
  assert.equal((await selfRenamed.json()).manager.full_name, 'Dr.Shady');

  const tooShort = await fetch(`${base}/api/manager/profile/name`, {
    method: 'PATCH',
    headers: mgr,
    body: JSON.stringify({ fullName: 'x' })
  });
  assert.equal(tooShort.status, 400);

  const missingStaff = await fetch(`${base}/api/manager/staff/99999999/name`, {
    method: 'PATCH',
    headers: mgr,
    body: JSON.stringify({ fullName: 'Nobody Here' })
  });
  assert.equal(missingStaff.status, 404);

  const staffLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: staffUser, password: 'Staff123!' })
  });
  assert.equal(staffLogin.status, 200);
  const staffCookie = staffLogin.headers.get('set-cookie').split(';')[0];

  const forbidden = await fetch(`${base}/api/manager/staff/${staffId}/name`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
    body: JSON.stringify({ fullName: 'Not Allowed' })
  });
  assert.equal(forbidden.status, 403);
});
