# CRM layer: customers, money, follow-ups and reminders

This adds the missing half of the CRM: the existing sheet tracked tasks with a
typed name and phone, but nothing tied those rows to the real bookings, no
payment was recorded anywhere, follow-ups overwrote each other, and nothing
reminded anyone before or after an event.

Everything here is additive. No existing route, DOM id, table or test changed
shape, and `npm test` stays green.

## What changed

### Database

New tables (all `CREATE TABLE IF NOT EXISTS`, so the change is idempotent):

| Table | Purpose |
| --- | --- |
| `customers` | One record per person/company. The normalized phone (`201012345678`) is the identity, so the same customer arriving from a booking and from the sheet lands on one record. |
| `payments` | Deposit, installment, final payment and refund against a booking, with method (`cash`, `instapay`, `vodafone_cash`, `bank_transfer`, `card`, `other`), reference and who recorded it. |
| `customer_interactions` | Append-only log: call, meeting, WhatsApp, email, note, payment, status change, with outcome and next action. Nothing is overwritten. |
| `crm_reminders` | The reminder queue: `pre_event`, `post_event`, `deposit_due`, `follow_up`. Every row has a `dedupe_key`, so regenerating never duplicates. |

New columns:

* `bookings.customer_id`, `bookings.assigned_staff_id`, `bookings.deposit_required`
* `crm_tasks.customer_id`, `crm_tasks.booking_id` (one CRM row per booking)
* `bookings.status` now also accepts `completed` and `cancelled` (the old
  `pending_manager` / `approved` / `rejected` values and their ordering are
  unchanged, so pagination cursors keep working).

### Applying it to an existing database

Either one works, both are idempotent:

```bash
npm run db:init                       # applies schema.sql, which now includes the CRM block
# or, by hand:
psql "$DATABASE_URL" -f db/migrations/2026-12-10-crm.sql
```

Then link the data that already exists:

```bash
npm run crm:sync
```

`crm:sync` gives every existing booking and every typed CRM row a customer
record, creates the CRM task for bookings that were approved before this
change, and fills the reminder queue.

### API

| Route | Who | What |
| --- | --- | --- |
| `GET /api/crm/customers?q=&limit=` | manager, staff | Customer list with booking count, contract value, collected and remaining. |
| `GET /api/crm/customers/:id` | manager, staff | The customer file: bookings with paid/remaining, payments, follow-up log, CRM tasks, pending reminders. |
| `POST /api/crm/customers` | manager, staff | Create (or reuse, by phone) a customer. |
| `POST /api/crm/customers/:id/interactions` | manager, staff | Append a follow-up; an optional next action + date updates the linked CRM task. |
| `GET /api/bookings/:id/payments` | manager, staff | Payment history plus the current balance. |
| `POST /api/bookings/:id/payments` | manager | Record a deposit/installment/final/refund. Rejects zero, negative, over-balance and over-refund amounts. |
| `POST /api/manager/bookings/:id/assign-staff` | manager | Assign the staff member who owns the event (validated to be a `staff` account), syncs the CRM task, notifies the staff member. |
| `PATCH /api/manager/bookings/:id/status` | manager | Move a booking to `completed` or `cancelled`. |
| `GET /api/crm/reminders` | manager, staff | What is due now and what is coming. Staff only see reminders for their own bookings/tasks. |
| `PATCH /api/crm/reminders/:id` | manager, staff | Mark a reminder `done` / `dismissed`. |
| `POST /api/crm/reminders/run` | manager | Regenerate the queue. |
| `POST /api/crm/sync` | manager | The same catch-up as `npm run crm:sync`. |

`GET /api/manager/bookings` and `GET /api/staff/bookings` now also return
`paid_amount`, `remaining_amount`, `deposit_required`, `customer_id`,
`assigned_staff_id` and `assigned_staff_name`.

Approving a booking (`/manager/bookings/:id/decision`, the staff decision route,
and manager-created bookings) now, inside the same transaction:

1. creates or reuses the customer record,
2. sets `deposit_required` to 25% of the total (never overwrites a value already set),
3. assigns the booking to the assigned staff member (or the first staff account),
4. creates one linked CRM task — `تأكيد العربون وتجهيز الحفلة`, scheduled a week
   before the event — and
5. writes the approval into the follow-up log.

### UI

* **Manager → bookings:** every card shows paid / remaining / responsible staff,
  and an expandable block to record a payment and assign a staff member.
* **Manager → CRM:** a "مهام اليوم والتنبيهات" strip (due reminders with a done
  button, plus upcoming), and "ملفات العملاء" — searchable customer list and a
  customer file with bookings, balances, a payment form, and the follow-up log.
* **Staff → CRM:** "تنبيهات اليوم" with only their own reminders, and a
  read-only balance line for the booking behind the selected CRM task.

## The two automations

Both are rows in `crm_reminders`; nothing emails or messages the customer
automatically, because that is a decision the hall makes per customer.

1. **Before the event** — `pre_event`, due 09:00 Cairo the day before
   `bookings.requested_date`, to the assigned staff member: customer name,
   phone, guest count, booking code.
2. **After the event** — `post_event`, due 10:00 Cairo seven days after the
   event: call the customer, thank them, ask for a review, offer the next
   package.

Two more keep the money and the sheet honest: `deposit_due` (three days after
approval while the deposit is unpaid, to the manager) and `follow_up` (the
`scheduled_date` of a CRM task).

Generation is idempotent, so a cron job only needs to run it once a day:

```cron
0 8 * * * cd /path/to/layalin && /usr/bin/node scripts/crm-reminders.js >> /var/log/layalin-crm.log 2>&1
```

On Windows Task Scheduler, run `node scripts/crm-reminders.js` daily at 08:00.
The manager and staff portals also regenerate the queue whenever the page loads,
so the cron job is a safety net rather than a hard dependency.

## Assumptions worth knowing

* **Phone is the customer identity.** `01012345678`, `+201012345678` and
  `00201012345678` are the same person; two different people sharing one number
  would merge. Customers with no phone fall back to the exact name.
* **Deposit defaults to 25%** of the booking total, set when the booking is
  approved. Change `DEFAULT_DEPOSIT_RATIO` in `services/crm.js`, or edit
  `bookings.deposit_required` for a specific booking.
* **Category mapping** from the event category to the CRM sheet category lives in
  `CRM_CATEGORY_BY_EVENT` in `services/crm.js` (weddings, parties, conferences,
  cafes, corporate events, other).
* **Refunds** are stored as a positive `amount` with `kind = 'refund'` and are
  subtracted from the paid total.
* **Timezone** for reminder times is `Africa/Cairo` (`CAIRO_TZ` in
  `services/crm.js`).
* Reminders are staff/manager-facing. Sending them to the customer by WhatsApp
  or email is deliberately out of scope; the existing email sender can be used
  manually from the portal.

## Customer accounts (manager control)

Customers normally self-register. The manager now has the same control over
those accounts from **CRM → حسابات العملاء**:

| Route | What |
| --- | --- |
| `GET /api/manager/customers?q=` | Every customer account with name, email, phone, booking count, QR-pass count and active state; `q` searches name, phone, email and username. |
| `POST /api/manager/customers` | Create an account: full name, phone, email, password. Same validation as `/auth/register`; a taken email returns `409` with a clear Arabic message. The account also gets a CRM customer file. |
| `PATCH /api/manager/customers/:id/status` | `{ "active": false }` suspends the account and deletes its live sessions; `{ "active": true }` restores it. All data is kept. |
| `DELETE /api/manager/customers/:id` | Refused with `409` while the account owns bookings or QR passes, reporting `bookings_count` and `passes_count`. `?force=true` deletes the account and everything that cascades from it. |

Suspension is enforced twice: `attachUser` only resolves a session whose user is
active (so an existing cookie stops working on the next request) and
`/auth/login` answers `403` for a suspended account. Because `bookings`,
`guest_passes` and `notifications` cascade from `users`, a hard delete is
destructive by design; the manager UI shows the booking and pass counts in the
confirmation before forcing it.
