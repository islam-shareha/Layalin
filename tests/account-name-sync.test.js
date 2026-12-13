'use strict';

/**
 * The header badge on the manager and staff portals shows the account's current
 * name. Two things used to break that: the boot seed rewrote full_name from .env
 * on every start, and a rename did not refresh the badge in the open session.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { initializeDatabase } = require('../db/init');
const { createApp } = require('../server');

async function login(base, username, password, expectedRole) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, expectedRole })
  });
  assert.equal(res.status, 200, `login failed for ${username}`);
  return res.headers.get('set-cookie').split(';')[0];
}

test('renamed account names survive a restart and reach the header', async (t) => {
  const prevDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();

  const pool = getPool();
  const managerUsername = process.env.MANAGER_USERNAME || 'Shady';
  const managerPassword = process.env.MANAGER_PASSWORD || '12345678';
  const staffUsername = process.env.STAFF_USERNAME || 'Alexander';
  const staffPassword = process.env.STAFF_PASSWORD || '12345678';

  const before = await pool.query(
    'SELECT username, full_name FROM users WHERE LOWER(username) IN (LOWER($1), LOWER($2))',
    [managerUsername, staffUsername]
  );
  const originalNames = {};
  for (const row of before.rows) originalNames[row.username.toLowerCase()] = row.full_name;

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  t.after(async () => {
    for (const [username, fullName] of Object.entries(originalNames)) {
      await pool.query('UPDATE users SET full_name = $1 WHERE LOWER(username) = $2', [fullName, username]);
    }
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  const base = `http://127.0.0.1:${server.address().port}`;
  const unique = `${Date.now()}`;
  const newManagerName = `مدير ${unique}`;
  const newStaffName = `موظف ${unique}`;

  // 1. The manager renames their own account
  const mgrCookie = await login(base, managerUsername, managerPassword, 'manager');
  const renamedSelf = await fetch(`${base}/api/manager/profile/name`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ fullName: newManagerName })
  });
  assert.equal(renamedSelf.status, 200);
  assert.equal((await renamedSelf.json()).manager.full_name, newManagerName);

  // 2. The same session already sees the new name from /api/auth/me, which is
  //    what the header badge renders
  const meAfterRename = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: mgrCookie } })).json();
  assert.equal(meAfterRename.user.full_name, newManagerName);

  // 3. The manager renames the staff account, and that account sees it on login
  const staffCookie = await login(base, staffUsername, staffPassword, 'staff');
  const staffMe = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: staffCookie } })).json();
  const staffId = Number(staffMe.user.id);
  const renamedStaff = await fetch(`${base}/api/manager/staff/${staffId}/name`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: mgrCookie },
    body: JSON.stringify({ fullName: newStaffName })
  });
  assert.equal(renamedStaff.status, 200);
  const staffMeAfter = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: staffCookie } })).json();
  assert.equal(staffMeAfter.user.full_name, newStaffName);

  // 4. A restart re-runs the schema and the boot seed; the names must survive it
  await initializeDatabase();

  const managerRow = await pool.query('SELECT full_name FROM users WHERE LOWER(username) = LOWER($1)', [managerUsername]);
  assert.equal(managerRow.rows[0].full_name, newManagerName);
  const staffRow = await pool.query('SELECT full_name FROM users WHERE LOWER(username) = LOWER($1)', [staffUsername]);
  assert.equal(staffRow.rows[0].full_name, newStaffName);

  const mgrMeAfterBoot = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: mgrCookie } })).json();
  assert.equal(mgrMeAfterBoot.user.full_name, newManagerName);
  const staffMeAfterBoot = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: staffCookie } })).json();
  assert.equal(staffMeAfterBoot.user.full_name, newStaffName);

  // 5. Both headers have the badge the scripts fill, and the scripts re-read the
  //    name on focus so a rename lands without a reload
  const managerPage = await (await fetch(`${base}/manager`, { headers: { Cookie: mgrCookie } })).text();
  assert.ok(managerPage.includes('id="mgr-user-label"'));
  const staffPage = await (await fetch(`${base}/staff`, { headers: { Cookie: staffCookie } })).text();
  assert.ok(staffPage.includes('id="staff-user-label"'));

  const managerScript = await (await fetch(`${base}/js/pages/manager.js`)).text();
  assert.ok(managerScript.includes("addEventListener('focus', refreshUserLabel)"));
  assert.ok(managerScript.includes('applyUserLabel(res.manager.full_name'));
  const staffScript = await (await fetch(`${base}/js/pages/staff.js`)).text();
  assert.ok(staffScript.includes("addEventListener('focus', refreshUserLabel)"));
});
