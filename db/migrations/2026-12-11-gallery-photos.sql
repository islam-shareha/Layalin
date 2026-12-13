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
