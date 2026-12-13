-- Manager-editable extras prices (2026-12-10)
-- The customer booking form and the server-side booking total both read these
-- rows, so the price on screen is the price charged.
-- Idempotent; `npm run db:init` applies the same statements.

BEGIN;

CREATE TABLE IF NOT EXISTS price_settings (
  key text PRIMARY KEY,
  amount numeric(10, 2) NOT NULL CHECK (amount >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint REFERENCES users(id) ON DELETE SET NULL
);

INSERT INTO price_settings (key, amount) VALUES
  ('photography', 2000),
  ('sound_system', 2500),
  ('chair:كراسي شيفاري ذهبي', 60),
  ('chair:كراسي أبيض مبطن', 50),
  ('chair:كراسي VIP لاونج', 85),
  ('chair:كراسي مسرح / مؤتمرات', 40),
  ('chair:كراسي حرف L', 65),
  ('chair:كراسي حرف V', 65),
  ('chair:كراسي حرف W', 70)
ON CONFLICT (key) DO NOTHING;

COMMIT;
