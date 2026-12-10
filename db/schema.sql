CREATE TABLE IF NOT EXISTS users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text NOT NULL UNIQUE,
  email text NOT NULL DEFAULT '',
  password_hash text NOT NULL,
  full_name text NOT NULL,
  phone text DEFAULT '',
  role text NOT NULL CHECK (role IN ('customer', 'staff', 'manager')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title text NOT NULL,
  category text NOT NULL,
  venue_name text NOT NULL,
  capacity integer NOT NULL CHECK (capacity > 0),
  chairs_count integer NOT NULL DEFAULT 0,
  photography_price numeric(10, 2) NOT NULL DEFAULT 2000 CHECK (photography_price >= 0),
  event_date date NOT NULL,
  time_slot text NOT NULL,
  price numeric(10, 2) NOT NULL CHECK (price >= 0),
  description text NOT NULL,
  image_url text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS events_active_id_idx ON events (id ASC) WHERE is_active = true;

CREATE TABLE IF NOT EXISTS bookings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_code text NOT NULL UNIQUE,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id bigint REFERENCES events(id) ON DELETE RESTRICT,
  booking_type text NOT NULL DEFAULT 'package' CHECK (booking_type IN ('package', 'custom')),
  custom_venue text NOT NULL DEFAULT '',
  wants_chairs boolean NOT NULL DEFAULT false,
  chair_style text NOT NULL DEFAULT '',
  chairs_count integer NOT NULL DEFAULT 0,
  wants_sound_system boolean NOT NULL DEFAULT false,
  sound_system_count integer NOT NULL DEFAULT 0,
  wants_photography boolean NOT NULL DEFAULT false,
  photography_price numeric(10, 2) NOT NULL DEFAULT 0,
  party_title text NOT NULL,
  requested_date date NOT NULL,
  guest_count integer NOT NULL CHECK (guest_count > 0),
  client_name text NOT NULL DEFAULT '',
  client_phone text NOT NULL DEFAULT '',
  customer_notes text NOT NULL DEFAULT '',
  total_price numeric(10, 2) NOT NULL CHECK (total_price >= 0),
  status text NOT NULL DEFAULT 'pending_manager' CHECK (status IN ('pending_manager', 'approved', 'rejected', 'completed', 'cancelled')),
  manager_note text NOT NULL DEFAULT '',
  decided_by bigint REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bookings_user_id_idx ON bookings (user_id);
CREATE INDEX IF NOT EXISTS bookings_event_id_idx ON bookings (event_id);
CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings (status);
CREATE INDEX IF NOT EXISTS bookings_user_cursor_idx ON bookings (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS bookings_status_created_idx ON bookings (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS bookings_decided_cursor_idx ON bookings ((COALESCE(decided_at, '1970-01-01T00:00:00Z'::timestamptz)) DESC, id DESC);

CREATE TABLE IF NOT EXISTS guest_passes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id bigint NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  guest_name text NOT NULL,
  qr_token text NOT NULL UNIQUE,
  created_by bigint REFERENCES users(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  first_scanned_at timestamptz,
  scan_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS guest_passes_booking_id_idx ON guest_passes (booking_id);
CREATE INDEX IF NOT EXISTS guest_passes_booking_id_desc_idx ON guest_passes (booking_id, id DESC);

CREATE TABLE IF NOT EXISTS scan_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pass_id bigint REFERENCES guest_passes(id) ON DELETE SET NULL,
  scanned_by bigint REFERENCES users(id) ON DELETE SET NULL,
  scanned_token text NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('accepted', 'rejected')),
  reason text NOT NULL DEFAULT '',
  scanned_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS scan_logs_pass_id_idx ON scan_logs (pass_id);
CREATE INDEX IF NOT EXISTS scan_logs_scanned_by_idx ON scan_logs (scanned_by);

CREATE TABLE IF NOT EXISTS notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booking_id bigint REFERENCES bookings(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_user_read_idx ON notifications (user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_user_cursor_idx ON notifications (user_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS crm_tasks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_code text NOT NULL UNIQUE,
  customer_name text NOT NULL,
  contact_number text NOT NULL DEFAULT '',
  area text NOT NULL DEFAULT 'Asyut',
  workplace text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'Conferences',
  last_comment text NOT NULL DEFAULT '',
  next_move text NOT NULL DEFAULT '',
  partner_1 text NOT NULL DEFAULT '',
  partner_2 text NOT NULL DEFAULT '',
  assigned_staff_id bigint REFERENCES users(id) ON DELETE SET NULL,
  created_by bigint REFERENCES users(id) ON DELETE SET NULL,
  approved_by_management boolean NOT NULL DEFAULT false,
  meetings_count integer NOT NULL DEFAULT 0 CHECK (meetings_count >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  scheduled_date date,
  scheduled_time text NOT NULL DEFAULT '',
  week_schedule jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_tasks_staff_date_idx ON crm_tasks (assigned_staff_id, scheduled_date);
CREATE INDEX IF NOT EXISTS crm_tasks_status_idx ON crm_tasks (status);
CREATE INDEX IF NOT EXISTS crm_tasks_cursor_idx ON crm_tasks ((COALESCE(scheduled_date, DATE '9999-12-31')) ASC, id DESC);

CREATE TABLE IF NOT EXISTS sent_emails (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sender_id bigint REFERENCES users(id) ON DELETE SET NULL,
  recipient_email text NOT NULL,
  recipient_name text NOT NULL DEFAULT '',
  subject text NOT NULL,
  body text NOT NULL,
  delivery_status text NOT NULL DEFAULT 'saved',
  delivery_info text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sent_emails_created_idx ON sent_emails (created_at DESC);

CREATE TABLE IF NOT EXISTS saved_email_contacts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  contact_name text NOT NULL DEFAULT '',
  last_sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS saved_email_contacts_last_sent_idx ON saved_email_contacts (last_sent_at DESC);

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

-- Account management: a deactivated account keeps all its data but cannot sign in.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS users_role_active_idx ON users (role, is_active);
