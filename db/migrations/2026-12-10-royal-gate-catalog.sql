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
