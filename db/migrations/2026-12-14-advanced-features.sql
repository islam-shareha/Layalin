-- Waitlist for sold-out parties, cancellation/refund policy, and referral/loyalty system

-- 1. Party Waitlist
CREATE TABLE IF NOT EXISTS party_waitlist (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id BIGINT REFERENCES events(id) ON DELETE CASCADE,
  offer_id BIGINT REFERENCES party_offers(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tickets_wanted INTEGER NOT NULL DEFAULT 1 CHECK (tickets_wanted BETWEEN 1 AND 20),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'notified', 'cancelled')),
  notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS party_waitlist_user_event_uniq
  ON party_waitlist (user_id, event_id)
  WHERE event_id IS NOT NULL AND status = 'waiting';

CREATE UNIQUE INDEX IF NOT EXISTS party_waitlist_user_offer_uniq
  ON party_waitlist (user_id, offer_id)
  WHERE offer_id IS NOT NULL AND status = 'waiting';

CREATE INDEX IF NOT EXISTS party_waitlist_lookup_idx
  ON party_waitlist (status, event_id, offer_id, created_at);

-- 2. Cancellation & Refund Policy fields on bookings + default settings
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancellation_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_percent NUMERIC(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;

INSERT INTO app_settings (key, value) VALUES
  ('cancellation_deadline_hours', '48'),
  ('cancellation_refund_percent', '100'),
  ('cancellation_late_refund_percent', '50')
ON CONFLICT (key) DO NOTHING;

-- 3. Referral & Loyalty Points
ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS loyalty_points INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS users_referral_code_uniq
  ON users (UPPER(referral_code))
  WHERE referral_code IS NOT NULL AND referral_code <> '';

CREATE TABLE IF NOT EXISTS loyalty_transactions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  reason TEXT NOT NULL,
  booking_id BIGINT REFERENCES bookings(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS loyalty_transactions_user_idx
  ON loyalty_transactions (user_id, created_at DESC, id DESC);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS referral_code_used TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS loyalty_points_used INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS loyalty_discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
