'use strict';

/**
 * Manager control over customer accounts: list, create, deactivate/reactivate,
 * and the guarded delete. Runs against PGDATABASE=layali_test.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool } = require('../db/pool');
const { initializeDatabase } = require('../db/init');
const { createApp } = require('../server');

test('manager can list, create, deactivate and safely delete customer accounts', async (t) => {
  const prevDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initializeDatabase();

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
  const email = `acct_${unique}@example.com`;
  const phone = `0111${String(unique).slice(-7)}`;
  const password = 'Customer123!';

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

  // 1. Create a customer account from the manager portal.
  const created = await fetch(`${base}/api/manager/customers`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ fullName: `حساب عميل ${unique}`, email, phone, password })
  });
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  const accountId = Number(createdBody.customer.id);
  assert.ok(accountId > 0);
  assert.equal(createdBody.customer.role, 'customer');
  assert.equal(createdBody.customer.is_active, true);

  // Duplicate email is refused with a clear message.
  const duplicate = await fetch(`${base}/api/manager/customers`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ fullName: 'مكرر', email, phone, password })
  });
  assert.equal(duplicate.status, 409);
  assert.match((await duplicate.json()).error, /مسجل بالفعل/);

  // Same validation as /auth/register.
  for (const bad of [
    { fullName: 'أ', email: `x${unique}@example.com`, phone, password },
    { fullName: 'اسم صحيح', email: 'not-an-email', phone, password },
    { fullName: 'اسم صحيح', email: `y${unique}@example.com`, phone, password: '12' },
    { fullName: 'اسم صحيح', email: `z${unique}@example.com`, phone: '', password }
  ]) {
    const res = await fetch(`${base}/api/manager/customers`, { method: 'POST', headers: mgr, body: JSON.stringify(bad) });
    assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(bad)}`);
  }

  // 2. The account is listed and searchable.
  const list = await fetch(`${base}/api/manager/customers?q=${encodeURIComponent(email)}`, { headers: { Cookie: mgrCookie } });
  assert.equal(list.status, 200);
  const listBody = await list.json();
  const listed = listBody.customers.find((c) => Number(c.id) === accountId);
  assert.ok(listed, 'the new account appears in the manager list');
  assert.equal(listed.is_active, true);
  assert.equal(listed.bookings_count, 0);
  assert.ok(listBody.summary.total >= 1);

  const byPhone = await fetch(`${base}/api/manager/customers?q=${encodeURIComponent(phone)}`, { headers: { Cookie: mgrCookie } });
  const byPhoneBody = await byPhone.json();
  assert.ok(byPhoneBody.customers.some((c) => Number(c.id) === accountId), 'search matches the phone');

  // 3. The customer can sign in, and the CRM has a file for them.
  const customerLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  assert.equal(customerLogin.status, 200);
  const custCookie = customerLogin.headers.get('set-cookie').split(';')[0];
  const me = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: custCookie } })).json();
  assert.equal(Number(me.user.id), accountId);

  const profile = await fetch(`${base}/api/crm/customers?q=${encodeURIComponent(phone)}`, { headers: { Cookie: mgrCookie } });
  const profileBody = await profile.json();
  assert.equal(profileBody.customers.length, 1, 'a CRM file was created for the account');

  // 4. Deactivation blocks the login and kills the live session.
  const deactivate = await fetch(`${base}/api/manager/customers/${accountId}/status`, {
    method: 'PATCH',
    headers: mgr,
    body: JSON.stringify({ active: false })
  });
  assert.equal(deactivate.status, 200);

  const blockedLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  assert.equal(blockedLogin.status, 403, 'a deactivated account cannot sign in');

  const staleSession = await fetch(`${base}/api/auth/me`, { headers: { Cookie: custCookie } });
  const staleBody = await staleSession.json();
  assert.equal(staleBody.user, null, 'the existing session no longer resolves to a user');

  const staleBookings = await fetch(`${base}/api/bookings/mine`, { headers: { Cookie: custCookie } });
  assert.equal(staleBookings.status, 401, 'the stale session cannot reach customer routes');

  // Reactivation restores access.
  const reactivate = await fetch(`${base}/api/manager/customers/${accountId}/status`, {
    method: 'PATCH',
    headers: mgr,
    body: JSON.stringify({ active: true })
  });
  assert.equal(reactivate.status, 200);
  const relogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  assert.equal(relogin.status, 200);
  const custCookie2 = relogin.headers.get('set-cookie').split(';')[0];

  // 5. Deleting an account with data is refused and reports the cost.
  const events = await (await fetch(`${base}/api/events?limit=1`)).json();
  const bookingRes = await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie2 },
    body: JSON.stringify({
      bookingType: 'package',
      eventId: events.events[0].id,
      partyTitle: `حجز حساب ${unique}`,
      requestedDate: '2027-03-11',
      guestCount: 25
    })
  });
  assert.equal(bookingRes.status, 201);
  const bookingId = (await bookingRes.json()).booking.id;

  const refused = await fetch(`${base}/api/manager/customers/${accountId}`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  assert.equal(refused.status, 409, 'a hard delete with bookings is refused');
  const refusedBody = await refused.json();
  assert.equal(refusedBody.bookings_count, 1);
  assert.equal(refusedBody.passes_count, 0);
  assert.equal(refusedBody.can_force, true);

  const stillThere = await (await fetch(`${base}/api/manager/customers?q=${encodeURIComponent(email)}`, { headers: { Cookie: mgrCookie } })).json();
  assert.ok(stillThere.customers.some((c) => Number(c.id) === accountId), 'the account survives the refused delete');

  // The guest-pass count is reported too: approve the booking and issue two passes.
  const approve = await fetch(`${base}/api/manager/bookings/${bookingId}/decision`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ decision: 'approved', note: 'للاختبار' })
  });
  assert.equal(approve.status, 200);
  const passes = await fetch(`${base}/api/staff/bookings/${bookingId}/passes`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ guestNames: ['ضيف أول', 'ضيف ثاني'] })
  });
  assert.equal(passes.status, 201);

  const refusedAgain = await fetch(`${base}/api/manager/customers/${accountId}`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  assert.equal(refusedAgain.status, 409);
  const refusedAgainBody = await refusedAgain.json();
  assert.equal(refusedAgainBody.bookings_count, 1);
  assert.equal(refusedAgainBody.passes_count, 2, 'the guest passes that would be destroyed are reported');

  // 6. Forced delete removes the account and everything hanging off it.
  const forced = await fetch(`${base}/api/manager/customers/${accountId}?force=true`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  assert.equal(forced.status, 200);
  const forcedBody = await forced.json();
  assert.equal(forcedBody.deleted, true);
  assert.equal(forcedBody.bookings_count, 1);
  assert.equal(forcedBody.passes_count, 2);

  const gone = await (await fetch(`${base}/api/manager/customers?q=${encodeURIComponent(email)}`, { headers: { Cookie: mgrCookie } })).json();
  assert.equal(gone.customers.some((c) => Number(c.id) === accountId), false);

  const loginAfterDelete = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  assert.equal(loginAfterDelete.status, 401, 'the deleted account cannot sign in');

  // 7. Staff cannot use the customer-account routes.
  const staffLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.STAFF_USERNAME || 'Alexander',
      password: process.env.STAFF_PASSWORD || '12345678'
    })
  });
  const staffCookie = staffLogin.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${base}/api/manager/customers`, { headers: { Cookie: staffCookie } })).status, 403);
  assert.equal((await fetch(`${base}/api/manager/customers`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: staffCookie }, body: JSON.stringify({ fullName: 'x', email: `s${unique}@e.com`, phone: '01000000000', password: '1234' }) })).status, 403);
});
