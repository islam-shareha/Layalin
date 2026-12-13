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
