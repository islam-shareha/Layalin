'use strict';

/**
 * Manager control over customer accounts: list, create, deactivate/reactivate,
 * and the guarded delete. Runs against PGDATABASE=layali_test.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

test('manager can list, create, deactivate and safely delete customer accounts', async (t) => {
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
  const pool = getPool();
  await pool.query('DROP TRIGGER IF EXISTS qa_fail_customer_delete ON customers');
  await pool.query('DROP FUNCTION IF EXISTS qa_fail_delete()');

  // 1. Create a customer account from the manager portal.
  const created = await fetch(`${base}/api/manager/customers`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ fullName: `حساب عميل تجريبي ${unique}`, email, phone, password })
  });
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  const accountId = Number(createdBody.customer.id);
  assert.ok(accountId > 0);
  assert.equal(createdBody.customer.role, 'customer');
  assert.equal(createdBody.customer.is_active, true);
  const accountCustomerId = Number((await pool.query('SELECT id FROM customers WHERE user_id=$1', [accountId])).rows[0].id);
  await pool.query('UPDATE customers SET user_id=NULL, phone=$1, phone_raw=$1 WHERE id=$2', [phone, accountCustomerId]);
  await pool.query('UPDATE users SET phone=$1 WHERE id=$2', [`+20 ${phone.slice(1)}`, accountId]);
  const linkedList = await fetch(`${base}/api/crm/customers?q=${encodeURIComponent(phone)}&limit=100`, { headers: { Cookie: mgrCookie } });
  const linkedRows = (await linkedList.json()).customers;
  assert.equal(linkedRows.find((row) => Number(row.id) === accountCustomerId).has_account, true, 'local-format CRM phone resolves to the live account');
  const legacyLinkedId = Number((await pool.query(
    `INSERT INTO customers(full_name,phone,phone_raw,email,user_id) VALUES($1,$2,$2,$3,NULL) RETURNING id`,
    [`Legacy linked ${unique}`, `+20 ${phone.slice(1)}`, email]
  )).rows[0].id);
  const legacyProfile = await fetch(`${base}/api/crm/customers/${legacyLinkedId}`, { headers: { Cookie: mgrCookie } });
  assert.equal((await legacyProfile.json()).customer.has_account, true, 'legacy international phone/email identifies an active account');
  await pool.query('UPDATE customers SET user_id=$1, phone=$2, phone_raw=$2 WHERE id=$3', [accountId, phone, accountCustomerId]);
  await pool.query('UPDATE users SET phone=$1 WHERE id=$2', [phone, accountId]);

  const orphanName = `ملف يتيم اختبار ${unique}`;
  const orphanCreated = await fetch(`${base}/api/crm/customers`, {
    method: 'POST', headers: mgr,
    body: JSON.stringify({ fullName: orphanName, phone: `+20 155 ${String(unique).slice(-7)}`, email: `orphan_${unique}@example.com`, notes: 'بيانات قديمة' })
  });
  assert.equal(orphanCreated.status, 201, await orphanCreated.clone().text());
  const firstOrphanCustomerId = Number((await orphanCreated.json()).customer.id);
  const deletedPhone = `0115${String(unique).slice(-7)}`;
  const deletedUser = (await pool.query(
    `INSERT INTO users(username,email,password_hash,full_name,phone,role,is_active) VALUES($1,$2,'unused','محذوف سابقاً',$3,'customer',true) RETURNING id`,
    [`deleted_${unique}`, `deleted_${unique}@example.com`, deletedPhone]
  )).rows[0];
  const detached = (await pool.query(
    `INSERT INTO customers(full_name,phone,phone_raw,email,user_id) VALUES('حساب محذوف سابقاً',$1,$1,$2,$3) RETURNING id`,
    [`+20 ${deletedPhone.slice(1)}`, `deleted_${unique}@example.com`, deletedUser.id]
  )).rows[0];
  await pool.query('DELETE FROM users WHERE id=$1', [deletedUser.id]);
  const detachedProfile = await fetch(`${base}/api/crm/customers/${detached.id}`, { headers: { Cookie: mgrCookie } });
  assert.equal((await detachedProfile.json()).customer.has_account, false, 'a deleted account no longer counts as linked');
  const orphansAfterAccountDelete = (await (await fetch(`${base}/api/crm/customers?orphansOnly=true&limit=100`, { headers: { Cookie: mgrCookie } })).json()).customers;
  assert.ok(orphansAfterAccountDelete.some((row) => Number(row.id) === Number(detached.id)), 'a CRM file left after account deletion is safely orphaned');
  const orphansBefore = await fetch(`${base}/api/crm/customers?orphansOnly=true&limit=100`, { headers: { Cookie: mgrCookie } });
  assert.equal(orphansBefore.status, 200);
  assert.ok((await orphansBefore.json()).customers.some((row) => Number(row.id) === firstOrphanCustomerId));
  const bulkOrphanName = `ملف يتيم دفعة اختبار ${unique}`;
  const bulkOrphanCreated = await fetch(`${base}/api/crm/customers`, {
    method: 'POST', headers: mgr,
    body: JSON.stringify({ fullName: bulkOrphanName, phone: `+20 156 ${String(unique).slice(-7)}`, email: `orphan_bulk_${unique}@example.com` })
  });
  assert.equal(bulkOrphanCreated.status, 201);
  const bulkOrphanId = Number((await bulkOrphanCreated.json()).customer.id);
  const bulkPreview = await fetch(`${base}/api/crm/customers?orphansOnly=true&limit=100`, { headers: { Cookie: mgrCookie } });
  const bulkBeforeRows = (await bulkPreview.json()).customers;
  assert.ok(bulkBeforeRows.some((row) => Number(row.id) === bulkOrphanId));
  assert.equal(bulkBeforeRows.some((row) => [accountCustomerId, legacyLinkedId].includes(Number(row.id))), false, 'unlinked filter must not include live account files matched by user_id, local phone, or email');
  const bulkDelete = await fetch(`${base}/api/crm/orphans`, { method: 'DELETE', headers: mgr });
  assert.equal(bulkDelete.status, 200);
  const bulkDeleteBody = await bulkDelete.json();
  assert.equal(bulkDeleteBody.deleted, bulkBeforeRows.length, 'bulk cleanup deletes only the orphan preview set');
  const afterBulkRows = (await (await fetch(`${base}/api/crm/customers?limit=100`, { headers: { Cookie: mgrCookie } })).json()).customers;
  assert.ok(afterBulkRows.some((row) => Number(row.id) === accountCustomerId), 'bulk orphan deletion preserves linked account files');
  assert.ok(afterBulkRows.some((row) => Number(row.id) === legacyLinkedId), 'bulk orphan deletion preserves legacy files linked by normalized phone/email');
  const remainingOrphan = await fetch(`${base}/api/crm/customers`, { method: 'POST', headers: mgr,
    body: JSON.stringify({ fullName: `ملف يتيم حذف فردي ${unique}`, phone: `+20 157 ${String(unique).slice(-7)}` })
  });
  assert.equal(remainingOrphan.status, 201);
  const orphanCustomerId = Number((await remainingOrphan.json()).customer.id);


  // Duplicate email is refused with a clear message.
  const duplicate = await fetch(`${base}/api/manager/customers`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ fullName: 'حساب عميل مكرر تجريبي', email, phone, password })
  });
  assert.equal(duplicate.status, 409);
  assert.match((await duplicate.json()).error, /مسجل بالفعل/);

  // Same validation as /auth/register.
  for (const bad of [
    { fullName: 'أ', email: `x${unique}@example.com`, phone, password },
    { fullName: 'اسم صحيح تجريبي كامل', email: 'not-an-email', phone, password },
    { fullName: 'اسم صحيح تجريبي كامل', email: `y${unique}@example.com`, phone, password: '12' },
    { fullName: 'اسم صحيح تجريبي كامل', email: `z${unique}@example.com`, phone: '', password }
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
  assert.ok(profileBody.customers.some((row) => Number(row.id) === accountCustomerId), 'a CRM file was created for the account');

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

  const disabledFileProfile = await fetch(`${base}/api/crm/customers/${accountCustomerId}`, { headers: { Cookie: mgrCookie } });
  assert.equal(disabledFileProfile.status, 200);
  assert.equal((await disabledFileProfile.json()).customer.has_account, true, 'deactivated accounts still count as linked');
  const disabledOrphans = await fetch(`${base}/api/crm/customers?orphansOnly=true&limit=100`, { headers: { Cookie: mgrCookie } });
  assert.equal((await disabledOrphans.json()).customers.some((row) => Number(row.id) === accountCustomerId), false, 'deactivated accounts are excluded from orphan cleanup');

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

  // Collect before/after row counts for every customer-owned table referenced by the delete.
  const beforeEmptyCounts = await pool.query(
    `SELECT (SELECT COUNT(*)::int FROM users WHERE id=$1) AS users,
            (SELECT COUNT(*)::int FROM sessions WHERE user_id=$1) AS sessions,
            (SELECT COUNT(*)::int FROM password_reset_tokens WHERE user_id=$1) AS password_reset_tokens,
            (SELECT COUNT(*)::int FROM bookings WHERE user_id=$1) AS bookings,
            (SELECT COUNT(*)::int FROM customers WHERE user_id=$1) AS customers`, [accountId]
  );
  assert.deepEqual(Object.values(beforeEmptyCounts.rows[0]).map(Number), [1,1,0,0,1], 'state before adding test data');
  const countOwnedRows = async () => {
    const row = (await pool.query(
      `WITH booking_ids AS (SELECT id FROM bookings WHERE user_id = $1),
            customer_ids AS (SELECT id FROM customers WHERE user_id = $1),
            pass_ids AS (SELECT id FROM guest_passes WHERE booking_id IN (SELECT id FROM booking_ids)),
            task_ids AS (SELECT id FROM crm_tasks WHERE customer_id IN (SELECT id FROM customer_ids) OR booking_id IN (SELECT id FROM booking_ids))
       SELECT (SELECT COUNT(*)::int FROM users WHERE id = $1) AS users,
              (SELECT COUNT(*)::int FROM sessions WHERE user_id = $1) AS sessions,
              (SELECT COUNT(*)::int FROM password_reset_tokens WHERE user_id = $1) AS password_reset_tokens,
              (SELECT COUNT(*)::int FROM bookings WHERE user_id = $1) AS bookings,
              (SELECT COUNT(*)::int FROM bookings WHERE user_id = $1 AND booking_type = 'ticket') AS ticket_orders,
              (SELECT COUNT(*)::int FROM customers WHERE user_id = $1) AS customers,
              (SELECT COUNT(*)::int FROM guest_passes WHERE booking_id IN (SELECT id FROM booking_ids)) AS guest_passes,
              (SELECT COUNT(*)::int FROM scan_logs WHERE pass_id IN (SELECT id FROM pass_ids)) AS scan_logs,
              (SELECT COUNT(*)::int FROM payments WHERE booking_id IN (SELECT id FROM booking_ids) OR customer_id IN (SELECT id FROM customer_ids)) AS payments,
              (SELECT COUNT(*)::int FROM customer_interactions WHERE customer_id IN (SELECT id FROM customer_ids) OR booking_id IN (SELECT id FROM booking_ids)) AS customer_interactions,
              (SELECT COUNT(*)::int FROM crm_tasks WHERE id IN (SELECT id FROM task_ids)) AS crm_tasks,
              (SELECT COUNT(*)::int FROM crm_reminders WHERE customer_id IN (SELECT id FROM customer_ids) OR booking_id IN (SELECT id FROM booking_ids) OR crm_task_id IN (SELECT id FROM task_ids)) AS crm_reminders,
              (SELECT COUNT(*)::int FROM notifications WHERE user_id = $1 OR booking_id IN (SELECT id FROM booking_ids)) AS notifications,
              (SELECT COUNT(*)::int FROM payment_webhook_events WHERE booking_id IN (SELECT id FROM booking_ids)) AS payment_webhook_events,
              (SELECT COUNT(*)::int FROM rg_quote_orders WHERE user_id = $1) AS rg_quote_orders,
              (SELECT COUNT(*)::int FROM sent_emails WHERE sender_id = $1 OR LOWER(recipient_email) = LOWER((SELECT email FROM users WHERE id = $1))) AS sent_emails`,
      [accountId]
    )).rows[0];
    return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)]));
  };

  // 5. Add a paid ticket order and representative notes/payments/reminders, then audit all rows.
  await pool.query('DELETE FROM password_reset_rate_limits');
  await pool.query(
    `INSERT INTO password_reset_tokens(user_id,code_hash,expires_at) VALUES($1,'test-hash',now()+interval '10 minutes')`,
    [accountId]
  );
  await pool.query("INSERT INTO sent_emails(sender_id,recipient_email,recipient_name,subject,body) VALUES($1,$2,$3,'test','private test')", [accountId,email,`حساب ${unique}`]);
  await pool.query("INSERT INTO rg_quote_orders(user_id,request_snapshot,quote_snapshot) VALUES($1,'{}'::jsonb,'{}'::jsonb)", [accountId]);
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
  const linkedCustomerForPayment = await pool.query('SELECT id FROM customers WHERE user_id=$1', [accountId]);
  await pool.query("INSERT INTO payments(booking_id,customer_id,amount,kind,method,note) VALUES($1,$2,10,'deposit','cash','QA delete test')", [bookingId, linkedCustomerForPayment.rows[0].id]);

  const ticketEvent = await pool.query(
    `INSERT INTO events(title,category,venue_name,capacity,event_date,time_slot,price,description,tickets_enabled,ticket_price)
     VALUES($1,'حفلات','قاعة الاختبار',50,CURRENT_DATE + 10,'مسائي',0,'اختبار الحذف',true,250) RETURNING id`,
    [`حفلة حذف حساب ${unique}`]
  );
  const ticketEventIdForCleanup = ticketEvent.rows[0].id;
  const ticketOrder = await fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: custCookie2 },
    body: JSON.stringify({ eventId: ticketEvent.rows[0].id, tickets: 2, method: 'instapay', transferImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/4ZkAAAAASUVORK5CYII=' })
  });
  assert.equal(ticketOrder.status, 201, await ticketOrder.clone().text());
  const ticketBooking = (await ticketOrder.json()).booking;
  const settleTicket = await fetch(`${base}/api/tickets/collect`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ eventId: ticketEvent.rows[0].id, customerId: linkedCustomerForPayment.rows[0].id, tickets: 2, method: 'fawry' })
  });
  assert.equal(settleTicket.status, 201, await settleTicket.clone().text());
  const paidTicketBooking = await pool.query("SELECT id FROM bookings WHERE booking_type='ticket' AND user_id=$1 ORDER BY id DESC LIMIT 1", [accountId]);
  assert.equal(paidTicketBooking.rowCount, 1);
  const ticketBookingId = paidTicketBooking.rows[0].id;
  await pool.query("INSERT INTO payment_webhook_events(provider,merchant_ref,booking_id,note) VALUES('test',$1,$2,'QA delete')", [ticketBooking.booking_code,ticketBookingId]);

  const refused = await fetch(`${base}/api/manager/customers/${accountId}`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  assert.equal(refused.status, 409, 'a hard delete with bookings is refused');
  const refusedBody = await refused.json();
  assert.equal(refusedBody.bookings_count, 3);
  assert.equal(refusedBody.passes_count, 2);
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
  await pool.query("INSERT INTO scan_logs(pass_id,scanned_token,verdict,reason) SELECT id,qr_token,'accepted','QA deletion' FROM guest_passes WHERE booking_id=$1 LIMIT 1", [bookingId]);
  const customerRow = await pool.query('SELECT id FROM customers WHERE user_id = $1', [accountId]);
  const customerId = customerRow.rows[0].id;
  await pool.query("INSERT INTO customer_interactions(customer_id,booking_id,kind,summary) VALUES($1,$2,'note','QA customer note')", [customerId,bookingId]);
  await pool.query("INSERT INTO crm_tasks(customer_code,customer_name,contact_number,customer_id,booking_id) VALUES($1,$2,$3,$4,$5)", [`QA-DELETE-${unique}`,`حساب ${unique}`,phone,customerId,null]);
  const crmTask = await pool.query('SELECT id FROM crm_tasks WHERE customer_code = $1', [`QA-DELETE-${unique}`]);
  await pool.query("INSERT INTO crm_reminders(booking_id,customer_id,crm_task_id,kind,due_at,title,dedupe_key) VALUES($1,$2,$3,'follow_up',now(),'QA deletion',$4)", [bookingId,customerId,crmTask.rows[0].id,`qa-delete-${unique}`]);

  const beforeCounts = await countOwnedRows();
  assert.equal(beforeCounts.bookings, 3, 'one package booking and two ticket orders before deletion');
  assert.equal(beforeCounts.ticket_orders, 2);
  assert.equal(beforeCounts.payments, 2, 'package deposit and ticket settlement');

  const refusedAgain = await fetch(`${base}/api/manager/customers/${accountId}`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  assert.equal(refusedAgain.status, 409);
  const refusedAgainBody = await refusedAgain.json();
  assert.equal(refusedAgainBody.bookings_count, 3);
  assert.equal(refusedAgainBody.passes_count, 4, 'all booking passes that would be destroyed are reported');

  // 6. Forced delete removes the account and every owned record in one transaction.
  const forced = await fetch(`${base}/api/crm/customers/${accountCustomerId}`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  assert.equal(forced.status, 200);
  const forcedBody = await forced.json();
  assert.equal(forcedBody.deleted, true);
  assert.equal(forcedBody.bookings_count, 3);
  assert.equal(forcedBody.passes_count, 4);
  assert.equal(forcedBody.ticket_orders_count, 2);
  assert.equal(forcedBody.payments_count, 2);
  assert.equal(forcedBody.interactions_count, 2);
  assert.equal(forcedBody.crm_tasks_count, 2);
  assert.equal(forcedBody.reminders_count, 5);
  assert.equal(forcedBody.scan_logs_count, 1);
  assert.equal(forcedBody.reset_tokens_count, 1);
  assert.equal(forcedBody.quote_orders_count, 1);
  assert.equal(forcedBody.sent_emails_count, 1);
  const afterCounts = await countOwnedRows();
  assert.deepEqual(Object.fromEntries(Object.entries(beforeCounts).filter(([key]) => key !== 'notifications')), { users: 1, sessions: 1, password_reset_tokens: 1, bookings: 3, ticket_orders: 2, customers: 1, guest_passes: 4, scan_logs: 1, payments: 2, customer_interactions: 2, crm_tasks: 2, crm_reminders: 5, payment_webhook_events: 1, rg_quote_orders: 1, sent_emails: 1 });
  assert.ok(beforeCounts.notifications > 0);
  assert.deepEqual(afterCounts, { users: 0, sessions: 0, password_reset_tokens: 0, bookings: 0, ticket_orders: 0, customers: 0, guest_passes: 0, scan_logs: 0, payments: 0, customer_interactions: 0, crm_tasks: 0, crm_reminders: 0, notifications: 0, payment_webhook_events: 0, rg_quote_orders: 0, sent_emails: 0 });
  for (const [table, count] of Object.entries(afterCounts)) assert.equal(count, 0, `${table} is fully removed after account deletion`);

  const managerBookingsAfterDelete = await (await fetch(`${base}/api/manager/bookings?limit=50`, { headers: { Cookie: mgrCookie } })).json();
  assert.equal(managerBookingsAfterDelete.bookings.some((row) => row.customer_name === `حساب ${unique}`), false, 'deleted customer bookings disappear from manager list');
  const dashboardAfterDelete = await (await fetch(`${base}/api/dashboard/sales?month=${new Date().toISOString().slice(0,7)}`, { headers: { Cookie: mgrCookie } })).json();
  assert.ok(dashboardAfterDelete.totals.bookings >= 0);
  assert.ok(Number.isFinite(dashboardAfterDelete.totals.sales));

  const gone = await (await fetch(`${base}/api/manager/customers?q=${encodeURIComponent(email)}`, { headers: { Cookie: mgrCookie } })).json();
  assert.equal(gone.customers.some((c) => Number(c.id) === accountId), false);
  assert.equal(forcedBody.customer_id, accountCustomerId, 'delete initiated from the linked CRM file');
  assert.equal((await pool.query('SELECT id FROM customers WHERE id=$1', [legacyLinkedId])).rowCount, 0, 'account deletion removes legacy files linked by phone/email');
  const missingDelete = await fetch(`${base}/api/crm/customers/999999999`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  assert.equal(missingDelete.status, 404);
  assert.equal((await missingDelete.json()).error, 'ملف العميل غير موجود.', 'delete endpoint surfaces the actual missing CRM-file error');
  await pool.query("CREATE OR REPLACE FUNCTION qa_fail_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'qa forced delete failure'; END $$");
  await pool.query('CREATE TRIGGER qa_fail_customer_delete BEFORE DELETE ON customers FOR EACH ROW EXECUTE FUNCTION qa_fail_delete()');
  const deleteErrors = [];
  const realConsoleError = console.error;
  console.error = (...args) => { deleteErrors.push(args.join(' ')); };
  let failedDelete;
  try {
    failedDelete = await fetch(`${base}/api/crm/customers/${orphanCustomerId}`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  } finally {
    console.error = realConsoleError;
  }
  assert.equal(failedDelete.status, 500);
  const failedDeleteBody = await failedDelete.json();
  assert.match(failedDeleteBody.error, /تعذر حذف ملف العميل بسبب فشل الخادم/);
  assert.doesNotMatch(failedDeleteBody.error, /الصفحة المطلوبة غير موجودة/);
  assert.equal(deleteErrors.includes('[CRM] Customer file deletion failed.'), true, 'server diagnostic is tied to the correct delete action');
  await pool.query('DROP TRIGGER qa_fail_customer_delete ON customers');
  await pool.query('DROP FUNCTION qa_fail_delete()');
  const orphanDelete = await fetch(`${base}/api/crm/customers/${orphanCustomerId}`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  assert.equal(orphanDelete.status, 200, await orphanDelete.clone().text());
  assert.equal(orphanDelete.headers.get('content-type').includes('application/json'), true);
  const afterFileList = await fetch(`${base}/api/crm/customers?limit=100`, { headers: { Cookie: mgrCookie } });
  const afterFileRows = (await afterFileList.json()).customers;
  assert.equal(afterFileRows.some((row) => Number(row.id) === orphanCustomerId || Number(row.id) === accountCustomerId), false);
  const orphansAfter = await fetch(`${base}/api/crm/customers?orphansOnly=true&limit=100`, { headers: { Cookie: mgrCookie } });
  assert.equal((await orphansAfter.json()).customers.some((row) => Number(row.id) === orphanCustomerId), false);

  const deletedAccountFileId = Number((await pool.query(
    `INSERT INTO customers(full_name,phone,phone_raw,email,user_id) VALUES($1,$2,$2,$3,NULL) RETURNING id`,
    [`Deleted account historical ${unique}`, phone, email]
  )).rows[0].id);
  const recreatedAccountEmail = `recreated_${unique}@example.com`;
  const recreated = await fetch(`${base}/api/manager/customers`, { method: 'POST', headers: mgr,
    body: JSON.stringify({ fullName: `حساب إعادة إنشاء ${unique}`, email: recreatedAccountEmail, phone, password })
  });
  assert.equal(recreated.status, 201, await recreated.clone().text());
  const recreatedAccount = (await recreated.json()).customer;
  const recreatedFile = await pool.query('SELECT user_id FROM customers WHERE id=$1', [deletedAccountFileId]);
  assert.equal(Number(recreatedFile.rows[0].user_id), Number(recreatedAccount.id), 'new account reattaches a historical file matching its phone');
  const recreatedRows = (await (await fetch(`${base}/api/crm/customers?orphansOnly=true&limit=100`, { headers: { Cookie: mgrCookie } })).json()).customers;
  assert.equal(recreatedRows.some((row) => Number(row.id) === deletedAccountFileId), false, 'recreated account file is not an orphan');
  await pool.query('UPDATE customers SET user_id=NULL WHERE id=$1', [deletedAccountFileId]);
  const unlinkedButSamePhone = await fetch(`${base}/api/crm/customers/${deletedAccountFileId}`, { headers: { Cookie: mgrCookie } });
  assert.equal((await unlinkedButSamePhone.json()).customer.has_account, true, 'account detection still works if the FK was cleared but phone/email match');
  const reattachedOrphans = (await (await fetch(`${base}/api/crm/customers?orphansOnly=true&limit=100`, { headers: { Cookie: mgrCookie } })).json()).customers;
  assert.equal(reattachedOrphans.some((row) => Number(row.id) === deletedAccountFileId), false, 'detached-but-matching live-account file is excluded from orphan results');
  const deleteMatchedFile = await fetch(`${base}/api/crm/customers/${deletedAccountFileId}`, { method: 'DELETE', headers: { Cookie: mgrCookie } });
  assert.equal(deleteMatchedFile.status, 200, await deleteMatchedFile.clone().text());
  assert.equal((await pool.query('SELECT id FROM users WHERE id=$1', [recreatedAccount.id])).rowCount, 0, 'deleting the matched CRM file removes the live account too');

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
  await pool.query('DELETE FROM events WHERE id = $1', [ticketEventIdForCleanup]);
  assert.equal((await fetch(`${base}/api/manager/customers`, { headers: { Cookie: staffCookie } })).status, 403);
  assert.equal((await fetch(`${base}/api/manager/customers`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: staffCookie }, body: JSON.stringify({ fullName: 'x', email: `s${unique}@e.com`, phone: '01000000000', password: '1234' }) })).status, 403);
});
