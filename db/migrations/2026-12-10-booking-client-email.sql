-- Optional customer email on the booking form. Additive and idempotent.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS client_email text NOT NULL DEFAULT '';
