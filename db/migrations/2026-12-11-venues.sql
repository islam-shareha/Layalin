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
