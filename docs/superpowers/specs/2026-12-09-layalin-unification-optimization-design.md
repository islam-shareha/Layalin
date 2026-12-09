# تصميم توحيد وتحسين نظام ليالي (Layalin) — الواجهة، قاعدة البيانات، الـ Pagination، واختبارات Playwright

**التاريخ:** 2026-12-09  
**النطاق:** توحيد نظام التصميم والواجهات (`/`, `/staff`, `/manager`)، تطبيق أفضل ممارسات PostgreSQL وCursor-based Pagination، وبناء اختبارات متصفح Playwright E2E.

---

## 1. الهدف والغرض (Intent & Why)
يمتلك مشروع **Layalin** بنية عمل متكاملة (Node.js + Express + PostgreSQL + Vanilla HTML/CSS/JS) وبوابة ثلاثية الأدوار (عميل، موظف، مدير)، لكنه مرّ بعدة مراحل تعديل متتالية أدت إلى:
1. تراكم طبقات CSS متعارضة في [styles.css](file:///c:/Users/Islam/Desktop/layaly/public/css/styles.css) (~2,553 سطراً) مع قواعد `!important` تكسر التباين في الوضع الفاتح وتباين بعض القوائم والإشعارات والـ CRM.
2. تحميل قوائم البيانات في [routes/api.js](file:///c:/Users/Islam/Desktop/layaly/routes/api.js) دفعة واحدة بدون **Cursor-based Pagination**، ووجود استعلامات تحتاج فهارس مركبة/جزئية وتحسيناً لعدّ التذاكر وإدارة الجلسات.
3. اقتصار الاختبارات الحالية ([tests/layali.test.js](file:///c:/Users/Islam/Desktop/layaly/tests/layali.test.js)) على 4 اختبارات `node:test` على مستوى HTTP والوحدات بدون اختبارات متصفح حقيقية (Playwright) للتحقق من تجربة المستخدم وتفاعلات الواجهة عبر الديسكتوب والموبايل.

**الهدف:** الحفاظ على هوية Layalin الحالية (المرحلة الداكنة مع اللكنة البرتقالية الدافئة ودعم الوضع الفاتح واللغتين AR/EN) مع توحيدها وإصلاح عيوبها البصرية، ورفع أداء وأمان PostgreSQL، وإضافة Cursor-based Pagination متكامل، وتغطية النظام باختبارات Playwright و`node:test`.

---

## 2. الأهداف، غير الأهداف، وما يجب تجنبه

### الأهداف (Goals)
1. **نظام تصميم موحد (UI UX Pro Max + Frontend Design + أنماط 21st.dev):**
   - توليد مرجع نظام التصميم `design-system/layalin/MASTER.md` باستخدام أداة `ui-ux-pro-max`.
   - توحيد [public/css/styles.css](file:///c:/Users/Islam/Desktop/layaly/public/css/styles.css) حول نظام متغيرات دلالية (Semantic Tokens) نظيف للوضعين الداكن والفاتح بحيث يعكس `html[data-theme="light"]` القيم الدلالية بدلاً من تكرار قواعد `!important` متضاربة.
   - إصلاح عيوب التباين وقابلية الوصول (Accessibility): تباين نصوص ≥ 4.5:1 (خصوصاً `.notif-item`، التسميات الخافتة، خلايا الجداول والتقويم في الوضعين)، حلقات تركيز واضحة `:focus-visible`، أهداف لمس لا تقل عن `44×44px` على الموبايل، دعم `prefers-reduced-motion`، وإدارة التركيز وزر `Escape` داخل نافذة تسجيل الدخول `#auth-modal`.
   - تطبيق لمسات مكونات حديثة مستلهمة من `21st.dev` (تحسين حالات التحميل والأزرار المقسمة والشارات والبطاقات وتنسيق زر "عرض المزيد") داخل Vanilla HTML/CSS/JS مع الحفاظ التام على جميع `id` والـ selectors التي تعتمد عليها السكربتات والاختبارات.
2. **أفضل ممارسات PostgreSQL والـ Cursor-based Pagination:**
   - إضافة الفهارس المركبة والجزئية الملائمة لأكثر الاستعلامات استخداماً في [db/schema.sql](file:///c:/Users/Islam/Desktop/layaly/db/schema.sql) و[db/init.js](file:///c:/Users/Islam/Desktop/layaly/db/init.js).
   - تهيئة `statement_timeout` وإعدادات التجمع في [db/pool.js](file:///c:/Users/Islam/Desktop/layaly/db/pool.js)، وتنظيف الجلسات المنتهية (`sessions`) بشكل دوري/آمن.
   - استبدال الـ scalar subquery في `/api/manager/bookings` بجلب أعداد التذاكر دفعة واحدة للـ IDs المعروضة في الصفحة فقط (لتفادي تكرار الاستعلام مع كل صف).
   - تطبيق **Cursor-based (Keyset) Pagination** على مسارات القوائم في [routes/api.js](file:///c:/Users/Islam/Desktop/layaly/routes/api.js) مع توافق عكسي كامل، وإضافة واجهة "عرض المزيد" (`Load more`) في [index.js](file:///c:/Users/Islam/Desktop/layaly/public/js/pages/index.js)، [staff.js](file:///c:/Users/Islam/Desktop/layaly/public/js/pages/staff.js)، و[manager.js](file:///c:/Users/Islam/Desktop/layaly/public/js/pages/manager.js) وترجماتها في [i18n.js](file:///c:/Users/Islam/Desktop/layaly/public/js/i18n.js).
3. **الاختبارات الشاملة (Webapp Testing + Superpowers TDD):**
   - توسيع [tests/layali.test.js](file:///c:/Users/Islam/Desktop/layaly/tests/layali.test.js) لتغطية دوال الـ Cursor Pagination وقواعد التحقق والفهارس مع الحفاظ على نجاح الاختبارات الأربعة الحالية.
   - إضافة جناح اختبارات **Playwright** (`tests/e2e/test_layali_e2e.py`) يختبر البوابات الثلاث (`/`, `/staff`, `/manager`) في الوضعين الداكن والفاتح، واللغتين AR/EN، وقياسي الديسكتوب (`1440×900`) والموبايل (`375×812`)، والتدفقات الكاملة (تصفح الباقات، الحجز، الموافقة، توليد الـ QR والتحقق منه، و"عرض المزيد") مع فحص خلو الـ Console من الأخطاء وعدم وجود تمرير أفقي غير مقصود.

### غير الأهداف (Non-Goals)
- إعادة كتابة الواجهة بـ React أو Next.js أو إدخال أداة Build مثل Vite/Webpack.
- الانتقال من PostgreSQL المحلي إلى Supabase Cloud أو استبدال مصادقة الكوكيز بـ Supabase Auth.
- تغيير مسارات الصفحات (`/`, `/staff`, `/manager`) أو تغيير بيانات الدخول الافتراضية أو كسر بنية الكتالوج في `crm-catalog.js`.

### ما يجب تجنبه (Anti-Goals)
- استخدام `OFFSET` في استعلامات التقسيم (Pagination) — يُمنع تماماً لصالح Keyset/Cursor Pagination.
- كسر أو إخفاء أي عنصر تتحقق منه اختبارات `tests/layali.test.js` (مثل: عدم كشف روابط `/staff` أو `/manager` أو كلمات المرور داخل `index.html`).
- إضافة قواعد `!important` عشوائية تكسر تبديل الثيمين الفاتح والداكن.

---

## 3. القيود التقنية (Constraints)
- **بيئة التشغيل:** Windows، Node.js (`node --test`)، قاعدة بيانات PostgreSQL محلية (`ليالي`)، Python مع `playwright` (الإصدار `1.65.2`).
- **الأداء والتوافق:** أي استدعاء قديم لمسارات القوائم بدون تمرير `cursor` أو `limit` يجب أن يعمل تلقائياً ويرجع الصفحة الأولى بالحجم الافتراضي مع الحفاظ على أسماء مفاتيح JSON الحالية (`events`, `bookings`, `notifications`, `tasks`).
- **الاتجاه واللغة:** دعم RTL افتراضياً (`lang="ar" dir="rtl"`) مع التبديل السلس إلى LTR عند اختيار الإنجليزية عبر [i18n.js](file:///c:/Users/Islam/Desktop/layaly/public/js/i18n.js).

---

## 4. المنهجيات المطروحة والاختيار المعتمد (Approaches)
1. **النهج المعتمد — توحيد وتطوير متدرج على نفس البنية (In-Place Unification):**
   - إعادة تنظيم [styles.css](file:///c:/Users/Islam/Desktop/layaly/public/css/styles.css) بنظام توكنز دلالي موحد للثيمين مع الإبقاء على كل `id` و`class` مرتبطة بالسكربتات، وتحديث الـ API بالـ Cursor Pagination بتوافق عكسي، وإضافة Playwright E2E.
   - **سبب الاختيار:** يحافظ على استقرار النظام والاختبارات الحالية ويعالج المشكلات البصرية والأدائية من جذورها بأقل مخاطرة.
2. **النهج البديل (مرفوض) — فصل ملفات CSS لكل بوابة وإنشاء `/api/v2/`:**
   - يضاعف ملفات التنسيق ومسارات الـ API ويزيد كلفة الصيانة دون فائدة حقيقية في مشروع بهذا الحجم.
3. **إعادة البناء بـ React/Tailwind (مرفوض):** يتعارض مع هدف الحفاظ على بنية Layalin الحالية.

---

## 5. المواصفات التقنية التفصيلية

### أ. توحيد التصميم وواجهة المستخدم (Design System & CSS)
- **توليد المرجع:** تشغيل سكربت `ui-ux-pro-max` المثبت محلياً على المسار:
  `C:\Users\Islam\Desktop\Git hub Rebos\ui-ux-pro-max-skill\.claude\skills\ui-ux-pro-max\scripts\search.py`
  لتوليد وحفظ `design-system/layalin/MASTER.md` مع تكييف مخرجاته للحفاظ على هوية Layalin الداكنة/البرتقالية الحالية ومراجعة قيود RTL والتباين.
- **معمارية التوكنز في [styles.css](file:///c:/Users/Islam/Desktop/layaly/public/css/styles.css):**
  - توحيد طبقة `:root` (الوضع الداكن الافتراضي) و`html[data-theme="light"]` في بداية الملف لتحديد متغيرات السطح والخطوط والحدود والألوان الدلالية (`--bg-canvas`, `--bg-surface`, `--bg-subtle`, `--bg-elevated`, `--ink-primary`, `--ink-muted`, `--border-hairline`, `--border-strong`, `--accent-primary`, `--accent-secondary`, `--accent-soft`, `--status-*`).
  - إزالة تعريفات `:root` المكررة في منتصف الملف وإزالة قواعد `!important` المتضاربة في النهاية (خاصة `.notif-item span { color: #e2dcf5 !important; }`) واستبدالها بالاعتماد على المتغيرات الدلالية بحيث تكون الإشعارات، الجداول، البطاقات، والتقويم واضحة وبنسبة تباين ≥ 4.5:1 في كلا الوضعين.
  - الحفاظ على المرحلة الرئيسية `.g3d-stage` بهويتها السوداء والعناصر البرتقالية/البيضاء كعنصر مميز، مع تحسين تدرجها واستجابتها على شاشات `<= 768px` و`<= 480px`.
- **تحسينات الوصول والتفاعل (Accessibility & Micro-interactions):**
  - إضافة `:focus-visible` موحد واضح (`outline: 2px solid var(--accent-primary); outline-offset: 2px;`).
  - ضمان حد أدنى `min-height: 44px` للأزرار وحبوب التصنيف وأزرار التبويب على شاشات اللمس.
  - تحسين `#auth-modal` في [index.js](file:///c:/Users/Islam/Desktop/layaly/public/js/pages/index.js): نقل التركيز لأول حقل عند الفتح، إغلاق النافذة عند الضغط على `Escape` أو النقر على الخلفية، وحصر `Tab`/`Shift+Tab` داخلها ثم إرجاع التركيز للزر الذي فتحها عند الإغلاق.
  - إضافة شريط/زر موحد لتحميل المزيد (`.pagination-footer` / `.load-more-btn`) بتصميم متسق مع أزرار النظام ومؤشر عدد العناصر المحملة أو حالة التحميل (`aria-busy`).

### ب. قاعدة البيانات والـ Cursor-based Pagination
- **الفهارس المقترحة في [db/schema.sql](file:///c:/Users/Islam/Desktop/layaly/db/schema.sql) و[db/init.js](file:///c:/Users/Islam/Desktop/layaly/db/init.js):**
  - `events_active_id_idx`: `ON events (id ASC) WHERE is_active = true` (Partial Index لقائمة الإيفينتات النشطة).
  - `bookings_user_cursor_idx`: `ON bookings (user_id, created_at DESC, id DESC)` (لصفحة "حجوزاتي").
  - `bookings_status_created_idx`: `ON bookings (status, created_at DESC, id DESC)` (للوحات المدير والموظف).
  - `bookings_decided_cursor_idx`: `ON bookings (COALESCE(decided_at, '1970-01-01T00:00:00Z'::timestamptz) DESC, id DESC)`.
  - `guest_passes_booking_id_desc_idx`: `ON guest_passes (booking_id, id DESC)`.
  - `notifications_user_cursor_idx`: `ON notifications (user_id, created_at DESC, id DESC)` (إضافةً لفهرس `is_read` الموجود).
  - `crm_tasks_cursor_idx`: `ON crm_tasks (COALESCE(scheduled_date, DATE '9999-12-31') ASC, id DESC)`.
  - `sessions_expires_at_idx`: `ON sessions (expires_at)` لدعم تنظيف الجلسات المنتهية بكفاءة.
- **تحسينات الاتصال والاستعلامات ([db/pool.js](file:///c:/Users/Islam/Desktop/layaly/db/pool.js) و[routes/api.js](file:///c:/Users/Islam/Desktop/layaly/routes/api.js)):**
  - ضبط `statement_timeout: 15000` و`query_timeout: 15000` في `getPgConfig()`.
  - حذف الجلسات المنتهية (`DELETE FROM sessions WHERE expires_at <= now()`) بشكل دوري/محدود المعدل عند تسجيل الدخول أو عبر دالة مساعدة غير معرقلة.
  - في `/api/manager/bookings`: تنفيذ الاستعلام بالحد المطلوب أولاً (`limit + 1`) ثم جلب أعداد التذاكر (`GROUP BY booking_id` عبر `WHERE booking_id = ANY($1::bigint[])`) لصفحة النتائج الحالية فقط بدلاً من subquery لكل صف.
- **مواصفة الـ Cursor Pagination الموحدة:**
  - دالة مساعدة صافية قابلة للاختبار (`encodeCursor(payload)`, `decodeCursor(cursorStr)`, `parseLimit(raw, defaultLimit, maxLimit)`):
    - تشفير Base64URL لكائن JSON؛ في حال كان `cursor` غير صالح ترجع الـ API رمز `400` برسالة عربية واضحة.
    - أسلوب `limit + 1`: جلب `limit + 1` صف لتحديد `hasMore = rows.length > limit` بدقة $O(1)$ بدون `COUNT(*)` مع كل صفحة تنقّل.
    - الاستجابة تضيف كائن `pagination: { limit, nextCursor, hasMore }` مع بقاء نفس مفاتيح المصفوفات (`events`, `bookings`, `notifications`, `tasks`).
  - **المسارات المشمولة وترتيبها الحتمي (Keyset):**
    1. `GET /api/events` (الافتراضي `limit=12`, الأقصى `50`, مع دعم `?q=` و`?category=` من جانب الخادم): الترتيب `id ASC`، المؤشر `{ id }`، الشرط `id > $id`. عندما يبحث المستخدم أو يختار تصنيفاً على `/`، تعيد الواجهة ضبط المؤشر وتجلب النتائج المطابقة من الخادم مع دعم "عرض المزيد".
    2. `GET /api/bookings/mine` (الافتراضي `limit=10`, الأقصى `50`): الترتيب `created_at DESC, id DESC`، المؤشر `{ createdAt, id }`، الشرط `(created_at, id) < ($createdAt::timestamptz, $id::bigint)`.
    3. `GET /api/notifications` (الافتراضي `limit=15`, الأقصى `50`): الترتيب `created_at DESC, id DESC`، المؤشر `{ createdAt, id }`، وإرجاع `unreadCount` عبر استعلام خفيف يستخدم `notifications_user_read_idx` (`WHERE user_id = $1 AND is_read = false`).
    4. `GET /api/manager/bookings` (الافتراضي `limit=12`, الأقصى `50`, مع دعم فلتر اختياري `?status=`): الترتيب `status_rank ASC, created_at DESC, id DESC` حيث `status_rank = CASE b.status WHEN 'pending_manager' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END`، والمؤشر `{ rank, createdAt, id }` باستخدام:
       `(status_rank > $rank) OR (status_rank = $rank AND (created_at, id) < ($createdAt::timestamptz, $id::bigint))`.
       *(قرار معماري معتمد)*: عند طلب الصفحة الأولى (`!cursor`)، يُرجع الخادم كائن `summary` يحتوي على أعداد المؤشرات الإجمالية (`total`, `pending_manager`, `approved`, `rejected`, `approvedRevenue`) باستعلام تجميعي شرطي واحد (`COUNT(*) FILTER ...`) بحيث تبقى بطاقات `#mgr-kpis` دقيقة بغض النظر عن تقسيم الصفحات.
    5. `GET /api/staff/bookings` (الافتراضي `limit=12`, الأقصى `50`, مع دعم فلتر اختياري `?status=`): الترتيب `status_rank ASC, COALESCE(b.decided_at, '1970-01-01T00:00:00Z'::timestamptz) DESC, b.id DESC`، والمؤشر `{ rank, decidedAt, id }`.
    6. `GET /api/crm/tasks` (الافتراضي `limit=20`, الأقصى `100`): الترتيب `COALESCE(t.scheduled_date, DATE '9999-12-31') ASC, t.id DESC`، والمؤشر `{ scheduledDate, id }`.
       *(قرار معماري معتمد)*: عند طلب الصفحة الأولى (`!cursor`)، يُرجع الخادم أيضاً `summary` لمؤشرات `#mgr-crm-kpis` و`calendarEvents` (الحقول الخفيفة المطلوبة لعرض التقويم الشهري: `id`, `customer_name`, `status`, `scheduled_date`, `scheduled_time`, `priority`, `assigned_staff_name`) لكي يظل التقويم الشهري والـ KPIs كاملين ودقيقين مع استمرار Cursor Pagination في جدول المهام.
- **تحديث الواجهة للـ Pagination:**
  - دعم الحالة التراكمية في `index.js`, `staff.js`, `manager.js` (حالة الصفحة الأولى تستبدل القائمة، والضغط على "عرض المزيد" يلحق النتائج التالية عبر `cursor`).
  - عند التبديل بين تبويبات الحالة في `/staff` و`/manager` أو البحث/التصنيف في `/`، يتم إعادة جلب الصفحة الأولى بالفلتر المطلوب من الـ API لضمان دقة النتائج وتوفر "عرض المزيد" في كل تبويب.

### ج. استراتيجية الاختبار (Webapp Testing & TDD)
1. **اختبارات Node (`tests/layali.test.js`):**
   - الحفاظ على الاختبارات الـ 4 الحالية ناجحة.
   - إضافة اختبارات وحدة وتكامل لدوال الـ Cursor (`encodeCursor`/`decodeCursor`، رفض الـ cursor التالف بـ 400) واختبار Cursor Pagination فعلياً على مسارات الـ API عند توفر قاعدة بيانات الاختبار.
2. **اختبارات Playwright E2E (`tests/e2e/test_layali_e2e.py`):**
   - *(قرار معماري معتمد)*: تشغيل السيرفر في الاختبارات على قاعدة بيانات اختبارية معزولة **`PGDATABASE=layali_test`** (تُنشأ وتُهيأ تلقائياً عبر `db/init.js` دون المساس ببيانات قاعدة `ليالي` الفعلية)، مع حقن بيانات اختبارية كافية (> حد الصفحة الافتراضي مثل 15 فعالية/حجز) للتحقق الفعلي من زر **"عرض المزيد"** وجلب الصفحة الثانية دون تكرار صفوف.
   - تغطية السيناريوهات التالية:
     - تحميل `/` على الديسكتوب (`1440×900`) والموبايل (`375×812`) بدون أخطاء Console أو Page Errors وبدون تمرير أفقي (`scrollWidth <= clientWidth`).
     - تبديل الثيم (Dark ↔ Light) والتحقق من تباين النصوص وسلامة العناصر، وتبديل اللغة (AR ↔ EN) والتحقق من `dir="ltr"`/`dir="rtl"`.
     - فتح نافذة تسجيل الدخول `#auth-modal` والتحقق من التركيز وإغلاق `Escape`.
     - تسجيل عميل جديد، تقديم حجز باقة، تسجيل دخول المدير على `/manager` والموافقة على الحجز، تسجيل دخول الموظف على `/staff` وتوليد تذكرة QR والتحقق منها عبر `/api/passes/verify` أو حقل الإدخال اليدوي.
     - اختبار Cursor Pagination فعلياً عبر الواجهة/الـ API (التحقق من ظهور زر "عرض المزيد" وجلب الصفحة التالية بدون تكرار صفوف).
     - التقاط لقطات شاشة تحققية للمراجعة البصرية في مجلد مؤقت أو تقارير الاختبار (دون تلويث المشروع بملفات غير لازمة).

---

## 6. ما يُترك للمنفذ (Left to the Builder)
- التفاصيل الدقيقة لأسماء المتغيرات الوسيطة داخل [styles.css](file:///c:/Users/Islam/Desktop/layaly/public/css/styles.css) ودوال التنظيم المساعدة (مثل فصل `services/pagination.js`).
- الصياغة النهائية لنصوص أزرار "عرض المزيد" ورسائل التحميل في [i18n.js](file:///c:/Users/Islam/Desktop/layaly/public/js/i18n.js).
- اختيار منفذ الاختبار (مثل `3199`) وتفاصيل مساعدة التنظيف في سكربت Playwright.
