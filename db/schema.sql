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

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_user_latest_idx ON password_reset_tokens (user_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS password_reset_rate_limits (
  bucket_hash text PRIMARY KEY,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0)
);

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

-- Optional customer email the manager or the staff types in on the booking form.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS client_email text NOT NULL DEFAULT '';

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

-- Manager-editable extras prices (2026-12-10)
-- The customer booking form and the server-side booking total both read these
-- rows, so the price on screen is the price charged.
CREATE TABLE IF NOT EXISTS price_settings (
  key text PRIMARY KEY,
  amount numeric(10, 2) NOT NULL CHECK (amount >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint REFERENCES users(id) ON DELETE SET NULL
);

INSERT INTO price_settings (key, amount) VALUES
  ('photography', 2000),
  ('sound_system', 2500)
ON CONFLICT (key) DO NOTHING;

-- Chair types belong to the manager: seed the built-in list once, and never
-- again, so a renamed type is not resurrected on the next server start.
INSERT INTO price_settings (key, amount)
SELECT v.key, v.amount
FROM (VALUES
  ('chair:كراسي شيفاري ذهبي', 60),
  ('chair:كراسي أبيض مبطن', 50),
  ('chair:كراسي VIP لاونج', 85),
  ('chair:كراسي مسرح / مؤتمرات', 40),
  ('chair:كراسي حرف L', 65),
  ('chair:كراسي حرف V', 65),
  ('chair:كراسي حرف W', 70)
) AS v(key, amount)
WHERE NOT EXISTS (SELECT 1 FROM price_settings WHERE key LIKE 'chair:%')
ON CONFLICT (key) DO NOTHING;

-- ===========================================================================
-- Royal Gate catalogue: venues, equipment, coffee breaks and business menu
-- from the 2026 price lists. Prices are the PDFs' own numbers and every price
-- is editable by the manager afterwards. No hotel room rates here on purpose.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS rg_venues (
  id SERIAL PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  area_sqm NUMERIC(8, 2),
  length_m NUMERIC(6, 2),
  width_m NUMERIC(6, 2),
  height_m NUMERIC(6, 2),
  cap_u_shape INT,
  cap_round INT,
  cap_long INT,
  cap_theatre INT,
  price_half_day NUMERIC(10, 2),
  price_full_day NUMERIC(10, 2),
  pkg450_half NUMERIC(10, 2),
  pkg450_full NUMERIC(10, 2),
  pkg450_free BOOLEAN NOT NULL DEFAULT false,
  pkg650_half NUMERIC(10, 2),
  pkg650_full NUMERIC(10, 2),
  pkg650_free BOOLEAN NOT NULL DEFAULT false,
  note_ar TEXT,
  note_en TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rg_items (
  id SERIAL PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('equipment', 'beverage', 'meal')),
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  description_ar TEXT,
  description_en TEXT,
  price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  unit_ar TEXT,
  unit_en TEXT,
  per_pax BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rg_packages (
  id SERIAL PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  venue_id INT REFERENCES rg_venues(id) ON DELETE SET NULL,
  pricing_mode TEXT NOT NULL DEFAULT 'per_person' CHECK (pricing_mode IN ('per_person', 'fixed')),
  price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  notes_ar TEXT,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rg_package_items (
  id SERIAL PRIMARY KEY,
  package_id INT NOT NULL REFERENCES rg_packages(id) ON DELETE CASCADE,
  item_id INT NOT NULL REFERENCES rg_items(id) ON DELETE CASCADE,
  qty NUMERIC(10, 2) NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS rg_published_packages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  package_id INT NOT NULL UNIQUE REFERENCES rg_packages(id) ON DELETE CASCADE,
  event_id BIGINT NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Confirmed Royal Gate quote orders, stored as immutable price/request snapshots.
CREATE TABLE IF NOT EXISTS rg_quote_orders (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL DEFAULT '',
  request_snapshot JSONB NOT NULL,
  quote_snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rg_quote_orders_created_idx ON rg_quote_orders (created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS rg_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 14,
  deposit_percent NUMERIC(5, 2) NOT NULL DEFAULT 50,
  terms_ar TEXT,
  terms_en TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO rg_settings (id, vat_rate, deposit_percent, terms_ar, terms_en)
VALUES (
  1,
  14,
  50,
  'يُسدد 50% قبل المؤتمر والباقي في نهاية اليوم، كاش أو تحويل بنكي. إلغاء قبل 7 أيام أو أكثر من تاريخ الإيفينت من غير أي رسوم، وخلال 7 أيام 50% من إجمالي التكلفة، وخلال 48 ساعة أو عدم الحضور 100%. التعديلات مجانية حتى 48 ساعة قبل التاريخ، وبعدها قد تُطبَّق رسوم حسب الإتاحة. الظروف القاهرة تُقدَّر بقرار إدارة الفندق.',
  '50% is required before the event and the remainder at the end of the day, cash or bank transfer. Cancellation 7 days or more before the event date is free, within 7 days is 50% of the total event cost, and within 48 hours or a no-show is 100%. Modifications are free up to 48 hours before the date, later ones may carry charges depending on availability. Force majeure and emergencies are considered at the hotel management''s discretion.'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO rg_venues (slug, name_ar, name_en, area_sqm, length_m, width_m, height_m, cap_u_shape, cap_round, cap_long, cap_theatre, price_half_day, price_full_day, pkg450_half, pkg450_full, pkg450_free, pkg650_half, pkg650_full, pkg650_free, note_ar, note_en, sort_order)
VALUES
  ('conference-hall', 'قاعة رويال جيت للمؤتمرات', 'Royal Gate Conference Hall', 228, 19, 12, 3, 40, 180, 35, 200, 6800, 10000, 3400, 5000, false, NULL, NULL, true,
   'كل الباقات تشمل مضيف مؤتمرات مخصص طول اليوم، وأجهزة صوتية وصورة قياسية حسب اختيارك من جدول المعدات.',
   'All packages include a dedicated conference butler on standby through the day and standard audio-visual equipment calculated according to your choice from the equipment table.', 1),
  ('rooftop', 'الرووف (السطح)', 'Rooftop', NULL, NULL, NULL, NULL, 20, 90, 35, 100, 3500, 6000, NULL, NULL, true, NULL, NULL, true, NULL, NULL, 2),
  ('meeting-office', 'مكتب الاجتماعات', 'Meeting Office', NULL, NULL, NULL, NULL, NULL, NULL, 8, 15, 2800, NULL, 1700, NULL, false, NULL, NULL, true, NULL, NULL, 3),
  ('main-garden', 'الحديقة الرئيسية', 'Main Garden', NULL, NULL, NULL, NULL, 50, 80, 80, 150, 5000, NULL, 3000, NULL, false, NULL, NULL, true,
   'شاشة خارجية كبيرة 18 م² عند الطلب بـ 6000 ج.م.',
   'On demand large outdoor screen 18 m2 for 6000 EGP.', 4),
  ('upper-garden', 'الحديقة العلوية', 'Upper Garden', NULL, NULL, NULL, NULL, NULL, 45, 35, 70, 3000, NULL, NULL, NULL, true, NULL, NULL, true,
   'شاشة خارجية كبيرة 18 م² عند الطلب بـ 6000 ج.م.',
   'On demand large outdoor screen 18 m2 for 6000 EGP.', 5),
  ('exterior-nile', 'منطقة النيل الخارجية', 'Exterior Nile Area', NULL, NULL, NULL, NULL, 40, 50, 60, 100, 6000, NULL, 3000, NULL, false, NULL, NULL, true,
   'شاشة خارجية كبيرة 18 م² عند الطلب بـ 6000 ج.م.',
   'On demand large outdoor screen 18 m2 for 6000 EGP.', 6),
  ('lounge', 'اللاونج', 'Lounge', NULL, NULL, NULL, NULL, NULL, 30, 25, 50, 4000, NULL, 2800, NULL, false, NULL, NULL, true, NULL, NULL, 7),
  ('small-meeting-roof', 'سطح الاجتماعات الصغير', 'Small Meeting Roof', NULL, NULL, NULL, NULL, NULL, NULL, 8, 15, 600, NULL, NULL, NULL, true, NULL, NULL, true, NULL, NULL, 8),
  ('the-horizon', 'ذا هورايزن (الأفق)', 'The Horizon', NULL, NULL, NULL, NULL, 20, 20, 20, 20, 5000, NULL, 3000, NULL, false, 1000, NULL, false, NULL, NULL, 9)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO rg_items (slug, category, name_ar, name_en, description_ar, description_en, price, unit_ar, unit_en, per_pax, sort_order)
VALUES
  ('sound-1', 'equipment', 'نظام صوت 1', 'Sound System 1', 'سماعتان – مايك لاسلكي واحد', '2 Speakers - 1 Mic wireless', 1950, 'لليوم', 'per day', false, 1),
  ('sound-2', 'equipment', 'نظام صوت 2', 'Sound System 2', 'سماعتان – 2 مايك لاسلكي – ميكسر', '2 Speakers - 2 Mic wireless - 1 Mixer', 2950, 'لليوم', 'per day', false, 2),
  ('data-show', 'equipment', 'داتا شو', 'Data Show', 'بروجيكتور مع شاشة', 'Project with screen', 1250, 'لليوم', 'per day', false, 3),
  ('internet', 'equipment', 'إنترنت', 'Internet', 'إنترنت مباشر', 'Direct internet', 1500, 'لليوم', 'per day', false, 4),
  ('flip-stand', 'equipment', 'ستاند فليب شارت', 'Flip Chart Stand', 'ستاند فقط', '---', 250, 'لليوم', 'per day', false, 5),
  ('flip-paper', 'equipment', 'ورق فليب شارت', 'Flip Chart Paper', 'رزمة واحدة', '1 Batch', 300, 'للرزمة', 'per batch', false, 6),
  ('led-screen', 'equipment', 'شاشة LED', 'LED Screen', 'IP 3.19 للمتر', 'IP 3.19 Per Meter', 500, 'للمتر', 'per meter', false, 7),
  ('lcd-screen', 'equipment', 'شاشة LCD', 'LCD Screen', 'سامسونج 4K – 50 بوصة', 'Samsung 4k - 50 Inch', 1000, 'لليوم', 'per day', false, 8),
  ('podium', 'equipment', 'منصة خطابة', 'Podium', 'ارتفاع 150 سم', '150 cm Height', 1200, 'لليوم', 'per day', false, 9),
  ('private-parking', 'equipment', 'باركينج خاص', 'Private Parking', 'باركينج خاص كامل لـ 18-20 عربية', 'Full Private Parking for 18-20 Car', 2750, 'لليوم', 'per day', false, 10),
  ('covering-walls', 'equipment', 'تغطية الحوائط', 'Covering Walls', 'تغطية كاملة للحوائط', '---', 500, 'لليوم', 'per day', false, 11),
  ('outdoor-screen', 'equipment', 'شاشة خارجية كبيرة 18 م²', 'Large Outdoor Screen 18 m2', 'عند الطلب – للحدائق والمناطق الخارجية', 'On demand - for the gardens and outdoor areas', 6000, 'لليوم', 'per day', false, 12),
  ('ongoing-beverages', 'beverage', 'مشروبات مستمرة', 'Ongoing Beverages', '3 شاي – 3 نسكافيه 3*1', '3 Tea - 3 Nescafe 3*1', 180, 'للفرد', 'per person', true, 1),
  ('small-water', 'beverage', 'مياه معدنية صغيرة', 'Small Mineral Water', 'مياه معدنية 600 مل', '600 ML Mineral Water', 12, 'للفرد', 'per person', true, 2),
  ('water-dispenser', 'beverage', 'كولر مياه', 'Water Dispenser', 'كولر مياه', '---', 700, 'لليوم', 'per day', false, 3),
  ('coffee-break-1', 'beverage', 'بريك قهوة 1', 'Coffee Break 1', 'شاي – نسكافيه 3*1 – 2 كوكيز', 'Tea - Nescafe 3*1 - 2 Cookies', 155, 'للفرد', 'per person', true, 4),
  ('coffee-break-2', 'beverage', 'بريك قهوة 2', 'Coffee Break 2', 'نسكافيه 3*1 – بوكس فطار فيه ساندوتش تركي مدخن وساندوتش سجق وكرواسون نوتيلا ومياه معدنية', 'Nescafe 3*1 - Breakfast box consisting of (Smoked Turkey Sandwich - Sausage Sandwich - Nutella Croissant) Mineral water', 280, 'للفرد', 'per person', true, 5),
  ('coffee-break-3', 'beverage', 'بريك قهوة 3', 'Coffee Break 3', 'نسكافيه 3*1 – بوكس فطار فيه 4 قطع حلويات شرقية و4 قطع مالحة (2 جبنة – 2 لحمة)', 'Nescafe 3*1 - Breakfast box consisting of 4 Pieces of Oriental Dessert - 4 Pieces of Savory Salesons (2 Cheese - 2 Meat)', 185, 'للفرد', 'per person', true, 6),
  ('meal-grilled-chicken-quarter', 'meal', 'ربع فرخة مشوية', 'Quarter Grilled Chicken', '¼ فرخة مشوية – أرز – بطاطس محمرة – سلطتين (خضراء، طحينة) – مياه معدنية – عيش', 'Quarter Grilled Chicken, Rice - French Fries - 2 Kind Salad (Green, Tahini), Mineral Water - Bread', 247, 'للفرد', 'per person', true, 1),
  ('meal-kofta', 'meal', 'وجبة كفتة', 'Kofta Meal', 'شوربة أورزو – 5 قطع كفتة (250 جم) – أرز – سلطتين (خضراء، طحينة) – مياه معدنية – عيش', 'Orzo Soup, 5 Pieces of Kofta (250 Gram), Rice - 2 Kind Salad (Green, Tahini), Mineral Water - Bread', 315, 'للفرد', 'per person', true, 2),
  ('meal-shish-tawouk', 'meal', 'وجبة شيش طاووق', 'Shish Tawouk Meal', 'شوربة أورزو – 5 شيش طاووق (250 جم) – أرز – سلطتين (خضراء، طحينة) – مياه معدنية – عيش', 'Orzo Soup, 5 Shish Tawouk (250 Gram), Rice - 2 Kind Salad (Green, Tahini), Mineral Water - Bread', 325, 'للفرد', 'per person', true, 3),
  ('meal-vegetarian-1', 'meal', 'وجبة نباتية 1', 'Vegetarian Meal 1', 'مكرونة بشاميل بالخضار – ورق عنب محشي – بطاطس محمرة – مشروب غازي – عيش', 'Veggie Bechamel Pasta, Stuffed Grape Leaves - French Fries, Soft drink - Bread', 330, 'للفرد', 'per person', true, 4),
  ('meal-vegetarian-2', 'meal', 'وجبة نباتية 2', 'Vegetarian Meal 2', 'مسقعة – ورق عنب محشي – بطاطس محمرة – أرز – سلطتين (خضراء، طحينة) – مشروب غازي – عيش', 'Moussaka - Stuffed Grape Leaves, French Fries - Rice - 2 Kind Salad (Green, Tahini), Soft drink - Bread', 399, 'للفرد', 'per person', true, 5),
  ('meal-chicken-kofta-quarter', 'meal', 'ربع فرخة وكفتة', 'Quarter Grilled Chicken and Kofta', '¼ فرخة مشوية – 3 قطع كفتة – أرز – سلطتين (خضراء، طحينة) – مياه معدنية – عيش', 'Quarter Grilled Chicken - 3 Pieces of Kofta, Rice - 2 Kind Salad (Green, Tahini), Mineral Water - Bread', 330, 'للفرد', 'per person', true, 6),
  ('meal-chicken-kofta-half', 'meal', 'نصف فرخة وكفتة', 'Half Grilled Chicken and Kofta', '½ فرخة مشوية – 3 قطع كفتة – أرز – سلطتين (خضراء، طحينة) – مياه معدنية – عيش', 'Half Grilled Chicken - 3 Pieces of Kofta, Rice - 2 Kind Salad (Green, Tahini), Mineral Water - Bread', 460, 'للفرد', 'per person', true, 7),
  ('meal-stuffed-pigeon', 'meal', 'وجبة حمام محشي', 'Stuffed Pigeon Meal', '1 حمام محشي فريك – 3 قطع كفتة – أرز – سلطتين (خضراء، طحينة) – مياه معدنية – عيش', '1 Stuffed Pigeon with Freekeh, 3 Pieces of Kofta, Rice - 2 Kind Salad (Green, Tahini), Mineral Water - Bread', 485, 'للفرد', 'per person', true, 8),
  ('meal-mix-grill-1', 'meal', 'مشاوي مشكلة 1', 'Mix Grill 1', 'شوربة أورزو – 2 كباب – 2 كفتة – ¼ فرخة مشوية – أرز – سلطتين – مياه معدنية – عيش', 'Orzo Soup, 2 Pieces of Kebab - 2 Pieces of Kofta - Quarter Grilled Chicken, Rice - 2 Kind Salad (Green, Tahini), Mineral Water - Bread', 520, 'للفرد', 'per person', true, 9),
  ('meal-mix-grill-2', 'meal', 'مشاوي مشكلة 2', 'Mix Grill 2', 'شوربة أورزو – 3 كفتة – 3 شيش طاووق – أرز – سلطتين – مياه معدنية – عيش', 'Orzo Soup, 3 Pieces of Kofta - 3 Pieces of Shish Tawouk, Rice - 2 Kind Salad (Green, Tahini), Mineral Water - Bread', 405, 'للفرد', 'per person', true, 10),
  ('meal-mix-grill-3', 'meal', 'مشاوي مشكلة 3', 'Mix Grill 3', 'شوربة أورزو – 3 كباب – 3 كفتة – 3 شيش طاووق – أرز – سلطتين – مشروب غازي – عيش', 'Orzo Soup, 3 Pieces of Kebab - 3 Pieces of Kofta, 3 Pieces of Shish Tawouk, Rice - 2 Kind Salad (Green, Tahini), Soft drink - Bread', 640, 'للفرد', 'per person', true, 11),
  ('meal-mix-grill-4', 'meal', 'مشاوي مشكلة 4', 'Mix Grill 4', 'شوربة أورزو – 1 حمام محشي فريك – 1 إسكالوب – 2 كفتة – 2 شيش طاووق – بطاطس محمرة – سلطتين – مشروب غازي – عيش', 'Orzo Soup, 1 Stuffed Pigeon with Freekeh - 1 Piece of Escalope, 2 Pieces of Kofta - 2 Pieces of Shish Tawouk, French Fries - 2 Kind Salad (Green, Tahini), Soft drink - Bread', 800, 'للفرد', 'per person', true, 12),
  ('meal-mix-grill-5', 'meal', 'مشاوي مشكلة 5', 'Mix Grill 5', 'شوربة أورزو – 2 كباب – 2 كفتة – ¼ فرخة مشوية – 1 حمام محشي فريك – أرز – سلطتين – مشروب غازي – عيش', 'Orzo Soup, 2 Pieces of Kebab - 2 Pieces of Kofta - Quarter Grilled Chicken, 1 Stuffed Pigeon with Freekeh, Rice - 2 Kind Salad (Green, Tahini), Soft drink - Bread', 835, 'للفرد', 'per person', true, 13),
  ('meal-mix-grill-6', 'meal', 'مشاوي مشكلة 6', 'Mix Grill 6', 'شوربة أورزو – 2 كفتة – 2 شيش طاووق – 2 تشيكن بانيه – بطاطس محمرة – مكرونة بشاميل – مشروب غازي – عيش', 'Orzo Soup, 2 Pieces of Kofta - 2 Pieces of Shish Tawouk, 2 Pieces of Chicken Pane, French Fries - Bechamel Pasta, Soft drink - Bread', 860, 'للفرد', 'per person', true, 14),
  ('meal-mix-grill-7', 'meal', 'مشاوي مشكلة 7', 'Mix Grill 7', 'شوربة أورزو – 2 كباب – 2 كفتة – 2 شيش طاووق – 2 ضلعة لحم – ¼ فرخة مشوية – أرز – سلطتين – مشروب غازي – عيش', 'Orzo Soup, 2 Pieces of Kebab - 2 Pieces of Kofta - 2 Pieces of Shish Tawouk - 2 Pieces of Lamb Shank - Quarter Grilled Chicken, Rice - 2 Kind Salad (Green, Tahini), Soft drink - Bread', 899, 'للفرد', 'per person', true, 15),
  ('meal-mix-seafood', 'meal', 'مشكل سي فود', 'Mix Seafood', '3 جمبري – 3 كاليماري – 3 فيليه سمك – بطاطس محمرة – أرز بني – سلطتين – مياه معدنية – عيش', '3 Pieces of Shrimps - 3 Pieces of Calamari, 3 Pieces of Fish Fillet, French Fries - Brown Rice - 2 Kind Salad (Green, Tahini), Mineral Water - Bread', 915, 'للفرد', 'per person', true, 16),
  ('meal-fillet', 'meal', 'وجبة فيليه سمك', 'Fillet Meal', '3 قطع فيليه سمك – أرز بني – سلطتين – مياه معدنية – عيش', '3 Pieces of Fish Fillet, Brown Rice - 2 Kind Salad (Green, Tahini), Mineral Water - Bread', 300, 'للفرد', 'per person', true, 17),
  ('meal-royal-guest', 'meal', 'وجبة الضيف الملكي', 'Royal Guest Meal', 'شوربة أورزو – 2 كباب – 2 ضلعة لحم – 2 كفتة – 2 شيش طاووق – 2 طرب – 2 ستيك مشوي – أرز أبيض وبني – بطاطس محمرة – 1 حمام محشي فريك – سلطتين – ورق عنب – مشروب غازي – مياه معدنية – عيش', 'Orzo Soup, 2 Pieces of Kebab - 2 Pieces Lamb Shank, 2 Pieces of Kofta - 2 Pieces of Shish Tawouk, 2 Pieces of Tarb - 2 Pieces of Grilled Steak, 2 Kind of Rice (White - Brown) - French Fries, 1 Stuffed Pigeon with Freekeh, 2 Kind Salad - Stuffed Grape Leaves, Soft drink - Mineral Water - Bread', 1800, 'للفرد', 'per person', true, 18)
ON CONFLICT (slug) DO NOTHING;

-- Party offers: a ticketed party published by the manager or a staff member
CREATE TABLE IF NOT EXISTS party_offers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venue_name text NOT NULL,
  event_date date NOT NULL,
  event_time time NOT NULL,
  audience text NOT NULL CHECK (audience IN ('mixed', 'girls', 'boys', 'families')),
  ticket_price numeric(10, 2) NOT NULL CHECK (ticket_price >= 0),
  image_url text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS party_offers_active_date_idx
  ON party_offers (event_date DESC, event_time DESC)
  WHERE is_active = true;
-- ---------------------------------------------------------------------------
-- Conference equipment list on the booking form ("معدات وتجهيزات المؤتمر").
-- Seeded from the printed Royal Gate price list; the manager and the staff keep
-- it current from the form itself. The quote math reads its prices from here.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pdf_equipment_items (
  id SERIAL PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO pdf_equipment_items (slug, name, price, sort_order)
VALUES
  ('sound1', 'Sound System 1 (2 سماعة + 1 مايك لاسلكي)', 1950, 1),
  ('sound2', 'Sound System 2 (2 سماعة + 2 مايك لاسلكي + ميكسر)', 2950, 2),
  ('datashow', 'Data Show (بروجيكتور + شاشة)', 1250, 3),
  ('internet', 'Direct Internet (إنترنت مباشر للمؤتمر)', 1500, 4),
  ('lcd', 'LCD Screen Samsung 4K - 50 Inch', 1000, 5),
  ('led', 'LED Screen IP 3.19 (سعر المتر)', 500, 6),
  ('podium', 'Podium 150 cm (منصة متحدث)', 1200, 7),
  ('flipstand', 'Flip Chart Stand', 250, 8),
  ('flippaper', 'Flip Chart Paper (1 Batch)', 300, 9),
  ('walls', 'Covering Walls (تجهيز وتغطية الجدران)', 500, 10),
  ('outdoor18', 'Large Outdoor Screen 18 m² (للحديقة/النيل)', 6000, 11),
  ('parking', 'Private Parking (موقف خاص 18-20 سيارة)', 2750, 12),
  ('dispenser', 'Water Dispenser (موزع مياه للمؤتمر)', 700, 13)
ON CONFLICT (slug) DO NOTHING;
-- ---------------------------------------------------------------------------
-- Monthly sales target per staff member, set by the manager. The dashboards
-- compare each person's sales for the month against it.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staff_targets (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_month date NOT NULL,
  target_amount numeric(10, 2) NOT NULL DEFAULT 0 CHECK (target_amount >= 0),
  updated_by bigint REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, period_month)
);

CREATE INDEX IF NOT EXISTS staff_targets_month_idx ON staff_targets (period_month);
-- ---------------------------------------------------------------------------
-- Account gender (used to hide the parties that are not for that audience) and
-- a profile photo each account can upload for itself. Events get the same
-- audience field the party offers already carry.
-- ---------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN IF NOT EXISTS gender text NOT NULL DEFAULT 'unspecified';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_gender_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_gender_check CHECK (gender IN ('male', 'female', 'unspecified'));
  END IF;
END $$;

ALTER TABLE events ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'mixed';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'events_audience_check'
  ) THEN
    ALTER TABLE events
      ADD CONSTRAINT events_audience_check CHECK (audience IN ('mixed', 'girls', 'boys', 'families'));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Home-page photo gallery.
-- The manager adds and deletes photos from the manager portal; the customer
-- home page reads this table. An uploaded photo is a real file under
-- photos/uploads, so it survives a restart.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS gallery_photos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  image_url text NOT NULL,
  caption_ar text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_by bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gallery_photos_order_idx ON gallery_photos (sort_order, id DESC);

-- The hall photos the home page already shipped with become rows, so the
-- manager can manage them like any other photo. Existing rows are left alone.
INSERT INTO gallery_photos (image_url, caption_ar, sort_order)
SELECT v.url, v.caption, v.ord
  FROM (VALUES
    ('/photos/Screenshot 2026-12-03 182709.png', 'Alegria', 10),
    ('/photos/Screenshot 2026-12-03 182858.png', 'RoyalGate — إطلالة النيل', 20),
    ('/photos/Screenshot 2026-12-03 182839.png', 'RoyalGate — الواجهة والحديقة', 30),
    ('/photos/HappyDolphen1.jpg', 'Happy Dolphin', 40),
    ('/photos/HappyDolphen2.jpg', 'Happy Dolphin — ليالي العيد والحفلات', 50),
    ('/photos/HappyDolphen3.jpg', 'Happy Dolphin — التراس', 60),
    ('/photos/HappyDolphen5.jpg', 'Happy Dolphin — الحفلات', 70),
    ('/photos/HappyDolphen6.jpg', 'Happy Dolphin — السهرات', 80),
    ('/photos/Screenshot 2026-12-03 182441.png', 'كوشة وديكور خطوبة', 90),
    ('/photos/Screenshot 2026-12-03 182447.png', 'تصميم كوشة وزهور', 100),
    ('/photos/Screenshot 2026-12-03 182807.png', 'قاعة الاجتماعات والمؤتمرات', 110),
    ('/photos/Screenshot 2026-12-03 182907.png', 'جلسات مطلة على النيل', 120)
  ) AS v(url, caption, ord)
 WHERE NOT EXISTS (SELECT 1 FROM gallery_photos g WHERE g.image_url = v.url);

-- ---------------------------------------------------------------------------
-- Venue / hall options ("القاعة / الكافيه").
--
-- These were hardcoded in four places: the booking forms on the home page, the
-- staff page and the manager page, plus the Royal Gate quote builder. The
-- manager now adds, renames and deletes them here, and every dropdown reads
-- this table. The seeded names are the exact strings old bookings, offers and
-- PDFs already carry, so nothing has to be migrated.
--
-- A deleted venue is only deactivated: it leaves the dropdowns but the rows
-- that already mention it keep their text.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS venues (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  capacity INT,
  price_half NUMERIC(10, 2) NOT NULL DEFAULT 0,
  price_full NUMERIC(10, 2) NOT NULL DEFAULT 0,
  pkg450_half NUMERIC(10, 2),
  pkg450_full NUMERIC(10, 2),
  pkg650_half NUMERIC(10, 2),
  pkg650_full NUMERIC(10, 2),
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS venues_active_sort_idx ON venues (is_active, sort_order, id);

INSERT INTO venues (name, capacity, price_half, price_full, pkg450_half, pkg450_full, pkg650_half, pkg650_full, sort_order)
VALUES
  ('Alegria', NULL, 8000, 8000, 8000, 8000, 8000, 8000, 1),
  ('RoyalGate', NULL, 10000, 10000, 10000, 10000, 10000, 10000, 2),
  ('Happy Dolphin', NULL, 9000, 9000, 9000, 9000, 9000, 9000, 3),
  ('Royal Gate Conference Hall', 200, 6800, 10000, 3400, 5000, 0, 0, 4),
  ('Royal Gate — Rooftop', 100, 3500, 6000, 0, 0, 0, 0, 5),
  ('Royal Gate — Meeting Office', 15, 2800, 2800, 1700, 1700, 0, 0, 6),
  ('Royal Gate — Main Garden', 150, 5000, 5600, 3000, 3000, 0, 0, 7),
  ('Royal Gate — Upper Garden', 70, 3000, 3000, 0, 0, 0, 0, 8),
  ('Royal Gate — Exterior Nile Area', 100, 6000, 6000, 3000, 3000, 0, 0, 9),
  ('Royal Gate — Lounge', 50, 4000, 4000, 2800, 2800, 0, 0, 10),
  ('Royal Gate — Small Meeting Roof', 15, 600, 600, 0, 0, 0, 0, 11),
  ('Royal Gate — The Horizon', 20, 5000, 5000, 3000, 3000, 1000, 1000, 12),
  ('Royal Gate — Indoor Hall', 80, 4000, 4000, 2500, 2500, 0, 0, 13),
  ('Alegria Cafe — أسيوط', 80, 8000, 8000, 8000, 8000, 8000, 8000, 14),
  ('Happy Dolphin — أسيوط', 150, 9000, 9000, 9000, 9000, 9000, 9000, 15)
ON CONFLICT (name) DO NOTHING;
-- Ticket booking for upcoming parties.
-- A ticket booking is a normal bookings row with booking_type = 'ticket': it keeps
-- the same QR pass, notification and payment machinery as every other booking.
ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_price numeric(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS tickets_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS ticket_count integer NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_reference text NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS transfer_image text NOT NULL DEFAULT '';

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_booking_type_check;
ALTER TABLE bookings ADD CONSTRAINT bookings_booking_type_check
  CHECK (booking_type IN ('package', 'custom', 'ticket'));

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_method_check
  CHECK (method IN ('cash', 'instapay', 'vodafone_cash', 'bank_transfer', 'card', 'other', 'fawry'));

CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO app_settings (key, value) VALUES ('instapay_number', '01151540893') ON CONFLICT (key) DO NOTHING;
INSERT INTO app_settings (key, value) VALUES ('fawry_code', '') ON CONFLICT (key) DO NOTHING;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_ticket_settlement_ref_idx
  ON bookings (payment_reference)
  WHERE booking_type = 'ticket' AND payment_reference <> '';

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS offer_id bigint REFERENCES party_offers(id) ON DELETE SET NULL;

-- The manager's maximum number of tickets a party may sell (0 = not set).
ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_limit integer NOT NULL DEFAULT 0;
ALTER TABLE party_offers ADD COLUMN IF NOT EXISTS ticket_limit integer NOT NULL DEFAULT 0;

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_ticket_limit_check;
ALTER TABLE events ADD CONSTRAINT events_ticket_limit_check CHECK (ticket_limit >= 0);

ALTER TABLE party_offers DROP CONSTRAINT IF EXISTS party_offers_ticket_limit_check;
ALTER TABLE party_offers ADD CONSTRAINT party_offers_ticket_limit_check CHECK (ticket_limit >= 0);

-- Provider callbacks settle a ticket payment on their own (Fawry / InstaPay gateway).
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS settlement_source text NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS settled_at timestamptz;

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider text NOT NULL DEFAULT '',
  event_status text NOT NULL DEFAULT '',
  provider_ref text NOT NULL DEFAULT '',
  merchant_ref text NOT NULL DEFAULT '',
  booking_id bigint REFERENCES bookings(id) ON DELETE SET NULL,
  signature_ok boolean NOT NULL DEFAULT false,
  outcome text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payment_webhook_events_created_idx
  ON payment_webhook_events (created_at DESC);
CREATE INDEX IF NOT EXISTS payment_webhook_events_merchant_ref_idx
  ON payment_webhook_events (merchant_ref);
