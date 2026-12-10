-- CRM layer migration (2026-12-10)
-- Adds real customer records, payments, an append-only follow-up log and the
-- reminders queue, and links bookings + CRM tasks to customers.
-- Idempotent: safe to run more than once. `npm run db:init` applies the same
-- statements, so this file is only for applying the change by hand:
--   psql "$DATABASE_URL" -f db/migrations/2026-12-10-crm.sql

BEGIN;

-- ============================================================================
-- CRM layer: real customer records, money, follow-up log and reminders.
-- These statements are idempotent so `npm run db:init` upgrades an existing
-- database in place. The same block lives in db/migrations/2026-12-10-crm.sql.
-- ============================================================================

CREATE TABLE IF NOT EXISTS customers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  phone_raw text NOT NULL DEFAULT '',
  alt_phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  area text NOT NULL DEFAULT '',
  workplace text NOT NULL DEFAULT '',
  user_id bigint REFERENCES users(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS customers_phone_unique_idx ON customers (phone) WHERE phone <> '';
CREATE INDEX IF NOT EXISTS customers_user_id_idx ON customers (user_id);
CREATE INDEX IF NOT EXISTS customers_name_idx ON customers (lower(full_name));

CREATE TABLE IF NOT EXISTS payments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id bigint NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  customer_id bigint REFERENCES customers(id) ON DELETE SET NULL,
  amount numeric(10, 2) NOT NULL CHECK (amount > 0),
  kind text NOT NULL DEFAULT 'deposit' CHECK (kind IN ('deposit', 'installment', 'final', 'refund')),
  method text NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'instapay', 'vodafone_cash', 'bank_transfer', 'card', 'other')),
  reference text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  paid_at timestamptz NOT NULL DEFAULT now(),
  recorded_by bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payments_booking_idx ON payments (booking_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS payments_customer_idx ON payments (customer_id);
CREATE INDEX IF NOT EXISTS payments_paid_at_idx ON payments (paid_at DESC);

CREATE TABLE IF NOT EXISTS customer_interactions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  booking_id bigint REFERENCES bookings(id) ON DELETE SET NULL,
  crm_task_id bigint REFERENCES crm_tasks(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'note' CHECK (kind IN ('call', 'meeting', 'whatsapp', 'email', 'note', 'payment', 'status')),
  summary text NOT NULL,
  outcome text NOT NULL DEFAULT '',
  next_action text NOT NULL DEFAULT '',
  next_action_date date,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_by bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customer_interactions_customer_idx ON customer_interactions (customer_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS customer_interactions_booking_idx ON customer_interactions (booking_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS crm_reminders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id bigint REFERENCES bookings(id) ON DELETE CASCADE,
  customer_id bigint REFERENCES customers(id) ON DELETE SET NULL,
  crm_task_id bigint REFERENCES crm_tasks(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('pre_event', 'post_event', 'deposit_due', 'follow_up')),
  audience text NOT NULL DEFAULT 'staff' CHECK (audience IN ('staff', 'manager', 'customer')),
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'dismissed')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  dedupe_key text NOT NULL UNIQUE,
  completed_at timestamptz,
  completed_by bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_reminders_due_idx ON crm_reminders (status, due_at);
CREATE INDEX IF NOT EXISTS crm_reminders_booking_idx ON crm_reminders (booking_id);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_id bigint REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS assigned_staff_id bigint REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS deposit_required numeric(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE crm_tasks ADD COLUMN IF NOT EXISTS customer_id bigint REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE crm_tasks ADD COLUMN IF NOT EXISTS booking_id bigint REFERENCES bookings(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS bookings_customer_idx ON bookings (customer_id);
CREATE INDEX IF NOT EXISTS bookings_assigned_staff_idx ON bookings (assigned_staff_id);
CREATE INDEX IF NOT EXISTS crm_tasks_customer_idx ON crm_tasks (customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS crm_tasks_booking_unique_idx ON crm_tasks (booking_id);

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_status_check;
ALTER TABLE bookings ADD CONSTRAINT bookings_status_check
  CHECK (status IN ('pending_manager', 'approved', 'rejected', 'completed', 'cancelled'));

COMMIT;
