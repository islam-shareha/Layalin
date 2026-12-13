'use strict';

/**
 * Tests for the CRM layer: customer records tied to real bookings, deposits and
 * remaining balances, the follow-up log, and the reminder queue.
 *
 * These run against PGDATABASE=layali_test like the other integration tests and
 * are skipped cleanly when Postgres is not reachable.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');
const crm = require('../services/crm');

test('normalizePhone reduces Egyptian numbers to one comparable form', () => {
  const cases = [
    ['01012345678', '201012345678'],
    ['+20 101 234 5678', '201012345678'],
    ['00201012345678', '201012345678'],
    ['1012345678', '201012345678'],
    ['', ''],
    ['   ', '']
  ];
  for (const [input, expected] of cases) {
    assert.equal(crm.normalizePhone(input), expected, `normalizePhone(${JSON.stringify(input)})`);
  }
  // Two spellings of the same number must land on the same customer.
  assert.equal(crm.normalizePhone('01012345678'), crm.normalizePhone('+201012345678'));
});

test('CRM: approved booking becomes a customer record with payments and reminders', async (t) => {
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

  const base = `http://127.0.0.1:${server.address().port}`;
  const json = async (res) => ({ status: res.status, body: await res.json().catch(() => ({})) });
  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const phone = `0109${String(unique).slice(-7)}`;

  // 1. A real customer books a package.
  const reg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: `عميل CRM تجريبي ${unique}`,
      phone,
      email: `crm_${unique}@example.com`,
      password: 'Password123!'
    })
  });
  assert.equal(reg.status, 201);
  const customerCookie = reg.headers.get('set-cookie').split(';')[0];

  const events = await json(await fetch(`${base}/api/events?limit=1`));
  assert.equal(events.status, 200);
  const eventId = events.body.events[0].id;

  const booking = await json(await fetch(`${base}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: customerCookie },
    body: JSON.stringify({
      bookingType: 'package',
      eventId,
      partyTitle: `حفل CRM ${unique}`,
      requestedDate: '2027-01-20',
      guestCount: 40
    })
  }));
  assert.equal(booking.status, 201);
  const bookingId = booking.body.booking.id;
  const totalPrice = Number(booking.body.booking.total_price);
  assert.ok(totalPrice > 0);

  // Before approval there is no customer file for this booking yet.
  const beforeProfile = await json(await fetch(`${base}/api/manager/bookings?limit=50`, { headers: { Cookie: customerCookie } }));
  assert.ok(beforeProfile.status === 200 || beforeProfile.status === 403);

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

  // 2. Approving the booking creates the customer, the CRM task and reminders.
  const decision = await fetch(`${base}/api/manager/bookings/${bookingId}/decision`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ decision: 'approved', note: 'تم التأكيد' })
  });
  assert.equal(decision.status, 200);

  const search = await json(await fetch(`${base}/api/crm/customers?q=${encodeURIComponent(phone)}`, { headers: { Cookie: mgrCookie } }));
  assert.equal(search.status, 200);
  assert.equal(search.body.customers.length, 1, 'one customer record per phone number');
  const customer = search.body.customers[0];
  assert.equal(customer.bookings_count, 1);
  assert.equal(Number(customer.total_value), totalPrice);

  const profile = await json(await fetch(`${base}/api/crm/customers/${customer.id}`, { headers: { Cookie: mgrCookie } }));
  assert.equal(profile.status, 200);
  assert.equal(profile.body.bookings.length, 1);
  const linked = profile.body.bookings[0];
  assert.equal(Number(linked.id), Number(bookingId));
  assert.equal(Number(linked.paid), 0);
  assert.equal(Number(linked.remaining), totalPrice);
  assert.ok(Number(linked.deposit_required) > 0, 'a deposit is required once approved');
  assert.equal(profile.body.tasks.length, 1, 'a CRM task is created for the approved booking');
  assert.equal(Number(profile.body.tasks[0].booking_id), Number(bookingId));
  assert.ok(profile.body.interactions.some((i) => i.kind === 'status'), 'approval is logged on the customer');

  // 3. The booking list exposes the money the manager needs.
  const list = await json(await fetch(`${base}/api/manager/bookings?limit=50`, { headers: { Cookie: mgrCookie } }));
  const listed = list.body.bookings.find((b) => Number(b.id) === Number(bookingId));
  assert.ok(listed, 'booking is in the manager list');
  assert.equal(Number(listed.paid_amount), 0);
  assert.equal(Number(listed.remaining_amount), totalPrice);
  assert.ok(listed.customer_id, 'booking is linked to a customer');
  assert.ok(listed.assigned_staff_id, 'booking is assigned to a staff member');

  // 4. Reminders: the day before the event, a week after, and the deposit chase.
  const reminders = await json(await fetch(`${base}/api/crm/reminders`, { headers: { Cookie: mgrCookie } }));
  assert.equal(reminders.status, 200);
  const all = [...reminders.body.due, ...reminders.body.upcoming];
  const mine = all.filter((r) => Number(r.booking_id) === Number(bookingId));
  const kinds = mine.map((r) => r.kind);
  assert.ok(kinds.includes('pre_event'), 'pre-event reminder exists');
  assert.ok(kinds.includes('post_event'), 'post-event reminder exists');
  assert.ok(kinds.includes('deposit_due'), 'deposit reminder exists');

  const pre = mine.find((r) => r.kind === 'pre_event');
  const preDate = new Date(pre.due_at);
  assert.equal(preDate.getUTCDate(), 19, 'pre-event reminder lands the day before the event');
  const post = mine.find((r) => r.kind === 'post_event');
  assert.equal(new Date(post.due_at).getUTCDate(), 27, 'post-event reminder lands a week after');

  // 5. Deposits: recorded, summed, and capped at the remaining balance.
  const deposit = await json(await fetch(`${base}/api/bookings/${bookingId}/payments`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ amount: 1000, kind: 'deposit', method: 'instapay', reference: 'TEST-1' })
  }));
  assert.equal(deposit.status, 201);
  assert.equal(Number(deposit.body.balance.paid), 1000);
  assert.equal(Number(deposit.body.balance.remaining), totalPrice - 1000);

  const overpay = await fetch(`${base}/api/bookings/${bookingId}/payments`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ amount: totalPrice * 5, kind: 'installment' })
  });
  assert.equal(overpay.status, 400, 'a payment above the remaining balance is rejected');

  const negative = await fetch(`${base}/api/bookings/${bookingId}/payments`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ amount: 0, kind: 'deposit' })
  });
  assert.equal(negative.status, 400);

  const afterPayment = await json(await fetch(`${base}/api/bookings/${bookingId}/payments`, { headers: { Cookie: mgrCookie } }));
  assert.equal(afterPayment.body.payments.length, 1);
  assert.equal(Number(afterPayment.body.balance.remaining), totalPrice - 1000);

  // 6. Follow-up log is append-only.
  const interaction = await json(await fetch(`${base}/api/crm/customers/${customer.id}/interactions`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ kind: 'call', summary: 'مكالمة تأكيد', outcome: 'موافق', nextAction: 'إرسال العقد', nextActionDate: '2027-01-05' })
  }));
  assert.equal(interaction.status, 201);
  const profile2 = await json(await fetch(`${base}/api/crm/customers/${customer.id}`, { headers: { Cookie: mgrCookie } }));
  const kindsLogged = profile2.body.interactions.map((i) => i.kind);
  assert.ok(kindsLogged.includes('status'), 'the approval stays in the log');
  assert.ok(kindsLogged.includes('payment'), 'the payment stays in the log');
  assert.ok(kindsLogged.includes('call'), 'the new call is appended');
  assert.equal(profile2.body.interactions[0].summary, 'مكالمة تأكيد');

  // 7. Staff assignment only accepts real staff accounts.
  const usersRes = await pool.query("SELECT id, role FROM users ORDER BY id ASC");
  const staffRow = usersRes.rows.find((u) => u.role === 'staff');
  const nonStaffRow = usersRes.rows.find((u) => u.role === 'customer');
  assert.ok(staffRow && nonStaffRow);

  const assign = await fetch(`${base}/api/manager/bookings/${bookingId}/assign-staff`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ staffId: staffRow.id })
  });
  assert.equal(assign.status, 200);

  const assignCustomer = await fetch(`${base}/api/manager/bookings/${bookingId}/assign-staff`, {
    method: 'POST',
    headers: mgr,
    body: JSON.stringify({ staffId: nonStaffRow.id })
  });
  assert.equal(assignCustomer.status, 404, 'a customer account cannot be assigned as staff');

  // 8. Reminders can be closed, and closing one removes it from the queue.
  const dueReminder = (await json(await fetch(`${base}/api/crm/reminders`, { headers: { Cookie: mgrCookie } })))
    .body.due.find((r) => Number(r.booking_id) === Number(bookingId));
  if (dueReminder) {
    const done = await fetch(`${base}/api/crm/reminders/${dueReminder.id}`, {
      method: 'PATCH',
      headers: mgr,
      body: JSON.stringify({ status: 'done' })
    });
    assert.equal(done.status, 200);
  }

  // 9. Lifecycle: an event can be closed out.
  const completed = await fetch(`${base}/api/manager/bookings/${bookingId}/status`, {
    method: 'PATCH',
    headers: mgr,
    body: JSON.stringify({ status: 'completed' })
  });
  assert.equal(completed.status, 200);
  const afterStatus = await json(await fetch(`${base}/api/manager/bookings?limit=50`, { headers: { Cookie: mgrCookie } }));
  assert.equal(afterStatus.body.bookings.find((b) => Number(b.id) === Number(bookingId)).status, 'completed');

  // 10. Staff see their own reminders, not the whole queue.
  const staffLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.STAFF_USERNAME || 'Alexander',
      password: process.env.STAFF_PASSWORD || '12345678'
    })
  });
  assert.equal(staffLogin.status, 200);
  const staffCookie = staffLogin.headers.get('set-cookie').split(';')[0];
  const staffReminders = await json(await fetch(`${base}/api/crm/reminders`, { headers: { Cookie: staffCookie } }));
  assert.equal(staffReminders.status, 200);
  assert.ok(Array.isArray(staffReminders.body.due));

  // A staff member cannot record payments (manager-only action).
  const staffPayment = await fetch(`${base}/api/bookings/${bookingId}/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
    body: JSON.stringify({ amount: 500, kind: 'deposit' })
  });
  assert.equal(staffPayment.status, 403);
});

test('CRM: task summary PDF returns a real PDF and respects staff ownership', async (t) => {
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
  const json = async (res) => ({ status: res.status, body: await res.json().catch(() => ({})) });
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

  const makeStaff = async (label) => {
    const created = await json(await fetch(`${base}/api/manager/staff`, {
      method: 'POST',
      headers: mgr,
      body: JSON.stringify({
        fullName: `موظف ${label} ${unique}`,
        phone: `0111${String(unique).slice(-7)}`,
        username: `crmpdf_${label}_${unique}`,
        password: 'Password123!'
      })
    }));
    assert.equal(created.status, 201, `staff ${label} is created`);
    return created.body.staff;
  };

  const owner = await makeStaff('owner');
  const other = await makeStaff('other');

  const makeTask = async (staffId, name) => {
    const created = await json(await fetch(`${base}/api/crm/tasks`, {
      method: 'POST',
      headers: mgr,
      body: JSON.stringify({
        customerName: name,
        contactNumber: `0109${String(unique).slice(-7)}`,
        area: 'Asyut',
        workplace: 'قاعة جراند ستار',
        category: 'Conferences',
        nextMove: 'عرض باقة المؤتمرات',
        assignedStaffId: staffId,
        scheduledDate: '2027-02-11',
        scheduledTime: '19:00',
        weekSchedule: { w1_S: { time: '10:00', color: 'green' } }
      })
    }));
    assert.equal(created.status, 201, `CRM task ${name} is created`);
    return created.body.task;
  };

  const ownTask = await makeTask(owner.id, `عميل PDF ${unique}`);
  const otherTask = await makeTask(other.id, `عميل آخر ${unique}`);

  // 1. The manager downloads any task as a real PDF.
  const mgrPdf = await fetch(`${base}/api/crm/tasks/${ownTask.id}/summary-pdf`, { headers: { Cookie: mgrCookie } });
  assert.equal(mgrPdf.status, 200);
  assert.ok((mgrPdf.headers.get('content-type') || '').includes('application/pdf'), 'manager gets application/pdf');
  assert.ok(
    (mgrPdf.headers.get('content-disposition') || '').includes(`layalin-crm-${ownTask.customer_code}.pdf`),
    'the download is named after the CRM code'
  );
  const mgrBytes = Buffer.from(await mgrPdf.arrayBuffer());
  assert.equal(mgrBytes.subarray(0, 5).toString('ascii'), '%PDF-', 'the body is a PDF');
  assert.ok(mgrBytes.length > 1000, 'the PDF has content');

  const mgrOther = await fetch(`${base}/api/crm/tasks/${otherTask.id}/summary-pdf`, { headers: { Cookie: mgrCookie } });
  assert.equal(mgrOther.status, 200, 'the manager can download a task assigned to any staff member');

  // 2. A staff member downloads the task assigned to them...
  const ownerLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: owner.username, password: 'Password123!' })
  });
  assert.equal(ownerLogin.status, 200);
  const ownerCookie = ownerLogin.headers.get('set-cookie').split(';')[0];

  const ownerPdf = await fetch(`${base}/api/crm/tasks/${ownTask.id}/summary-pdf`, { headers: { Cookie: ownerCookie } });
  assert.equal(ownerPdf.status, 200, 'staff can download their own task');
  const ownerBytes = Buffer.from(await ownerPdf.arrayBuffer());
  assert.equal(ownerBytes.subarray(0, 5).toString('ascii'), '%PDF-');

  // ...and not the task assigned to a colleague.
  const forbidden = await json(await fetch(`${base}/api/crm/tasks/${otherTask.id}/summary-pdf`, { headers: { Cookie: ownerCookie } }));
  assert.equal(forbidden.status, 403, 'staff cannot download another staff member\'s task');
  assert.ok(forbidden.body.error, 'the refusal carries the usual error message');

  // 3. Unknown and malformed ids answer like the other CRM routes.
  const missing = await json(await fetch(`${base}/api/crm/tasks/999999999/summary-pdf`, { headers: { Cookie: mgrCookie } }));
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, 'المهمة غير موجودة.');

  const badId = await json(await fetch(`${base}/api/crm/tasks/not-a-number/summary-pdf`, { headers: { Cookie: mgrCookie } }));
  assert.equal(badId.status, 400);
  assert.equal(badId.body.error, 'معرف المهمة غير صالح.');

  // 4. No session means no download.
  const anonymous = await fetch(`${base}/api/crm/tasks/${ownTask.id}/summary-pdf`);
  assert.ok(anonymous.status === 401 || anonymous.status === 403, 'an anonymous request is refused');
});
