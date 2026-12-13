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
