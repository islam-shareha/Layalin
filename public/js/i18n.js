(function (root) {
  'use strict';

  const LANG_KEY = 'layali_lang';

  const AR_TO_EN = {
    '1. الحفلات وفحص QR': '1. Parties & QR Scanner',
    '2. نظام الـ CRM وتوزيع المهام والتقويم': '2. CRM, task assignment & calendar',
    '3. طلبات مخصصة وباقات رويال جيت': '3. Royal Gate custom requests & packages',
    '4. حسابات العملاء': '4. Customer Accounts',
    '5. إشعارات المدير': '5. Manager Notifications',
    '6. الباقات وعروض الحفلات': '6. Packages & Party Offers',
    '7. إعدادات الأسعار': '7. Price Settings',
    '8. الموظفون وكلمات السر': '8. Staff & Passwords',
    '9. إرسال بريد إلكتروني': '9. Send Email',
    '10. فحص QR': '10. QR Check-in',
    '11. معرض الصور': '11. Gallery',
    '12. الأماكن والقاعات': '12. Venues & Halls',
    '13. تقارير الموظفين والأرباح': '13. Staff Reports & Profit',
    '2. الـ CRM وتقويم العمليات القادمة': '2. CRM & upcoming follow-ups calendar',
    '3. طلب مخصص وباقات رويال جيت': '3. Royal Gate custom request & packages',
    '4. لوحة أدائي ومبيعاتي': '4. My Performance Dashboard',
    '5. إشعارات الموظف من المدير': '5. Notifications from the Manager',
    '7. إرسال بريد إلكتروني': '7. Send Email',
    '8. فحص QR': '8. QR Check-in',
    '14. حجز التذاكر': '14. Ticket Booking',
    '15. سجل التذاكر': '15. Ticket Register',
    'أقصى عدد تذاكر للحفلة': 'Maximum tickets for the party',
    'سيبه فاضي يعني بدون حد إضافي. لما تحدد رقم، السيرفر بيرفض أي حجز يعدّيه وبيقول للعميل فاضل كام تذكرة.': 'Leave it empty for no extra ceiling. When you set a number, the server refuses any booking above it and tells the customer how many are left.',
    'الحد الأقصى للتذاكر لازم يكون رقم صحيح، أو سيبه فاضي.': 'The ticket limit must be a whole number, or leave it empty.',
    'الحفلة دي مفيش تذاكر فاضلة فيها.': 'This party has no tickets left.',
    'سجل التذاكر': 'Ticket Register',
    'كل التذاكر اللي اتحجزت: العميل، العدد، المبلغ، طريقة وحالة الدفع، كود الحجز، وصورة التحويل وتذاكر الـ QR.': 'Every booked ticket: customer, count, amount, payment method and status, booking code, transfer image and QR passes.',
    'ابحث باسم العميل أو كود الحجز أو الموبايل': 'Search by customer name, booking code or phone',
    'كل حالات الدفع': 'All payment statuses',
    'مدفوع': 'Paid',
    'بانتظار التأكيد': 'Awaiting confirmation',
    'ملغي': 'Cancelled',
    'مسح الفلاتر': 'Clear filters',
    'كل الحفلات': 'All parties',
    'مفيش تذاكر مطابقة للبحث ده.': 'No tickets match this search.',
    'مفيش QR لسه — الدفع مش متأكد.': 'No QR yet - payment not confirmed.',
    'صورة التحويل': 'Transfer image',
    'حجوزات تذاكر': 'Ticket bookings',
    'تذاكر متدفوعة': 'Paid tickets',
    'إجمالي المحصّل': 'Total collected',
    'عرض المزيد': 'Show more',
    'السجل للعرض بس. تأكيد الدفع وإصدار الـ QR لسه بيتم من «دفعات تذاكر بانتظار التأكيد» في قسم حجز التذاكر.': 'This register is read-only. Confirming a payment and issuing the QR still happens from the pending ticket payments list in the Ticket Booking section.',
    '9. حجز التذاكر': '9. Ticket Booking',
    'احجز تذكرة': 'Book a ticket',
    'الحفلات الجاية': 'Upcoming Parties',
    'احجز تذكرة': 'Book a Ticket',
    'تأكيد الحجز': 'Confirm Booking',
    'عدد التذاكر': 'Tickets Count',
    'الإجمالي': 'Total',
    'انستا باي': 'InstaPay',
    'فوري': 'Fawry',
    'تسجيل الدفع وإصدار التذكرة': 'Record payment and issue ticket',
    'حفظ إعدادات الدفع': 'Save payment settings',
    'تأكيد الدفع وإصدار QR': 'Confirm payment and issue QR',
    'دفعات تذاكر بانتظار التأكيد': 'Ticket payments awaiting confirmation',
    'صورة التحويل': 'Transfer screenshot',
    'إعدادات الدفع': 'Payment settings',
    'رقم انستا باي': 'InstaPay number',
    'كود الخدمة في فوري': 'Fawry service code',
    'الحفلة': 'Party',
    'العميل': 'Customer',
    'تذكرة جديدة لعميل': 'New ticket for a customer',
    'صورة تحويل انستا باي (مطلوبة)': 'InstaPay transfer screenshot (required)',
    'رجوع للأزرار': 'Back to cards',
    '4. حسابات العملاء': '4. Customer Accounts',
    'تأكيد': 'Confirm',
    'ابحث في البنود بالعربي أو الإنجليزي…': 'Search items in Arabic or English…',
    'مسح': 'Clear',
    'مفيش نتائج مطابقة للبحث.': 'No items match your search.',
    'الإيفينتات والحجز': 'Events & Booking',
    'حجوزاتي والإشعارات': 'My Bookings & Alerts',
    'دخول / إنشاء حساب': 'Sign In / Sign Up',
    'خروج': 'Logout',
    'تسجيل خروج': 'Logout',
    'احجز حفلتك الجاية مع Layalin': 'Book Your Next Event with Layalin',
    'ابحث عن مؤتمر، كافيه، حفل زفاف، أو قاعة...': 'Search conferences, cafes, parties, or halls...',
    'الكل': 'All',
    'مؤتمرات': 'Conferences',
    'كافيهات': 'Cafes',
    'زفاف وخطوبة': 'Weddings',
    'تخرج وحفلات': 'Graduation',
    'VIP / سهرات': 'VIP / Nights',
    'الإيفينتات والباقات المتاحة': 'Available Events & Packages',
    'اختر باقة لتعبئة نموذج الحجز تلقائياً، أو اطلب حجزاً خاصاً': 'Pick a package to auto-fill booking or create a custom request',
    'حجز خاص': 'Custom Request',
    'طلب حجز حفلة': 'Event Booking Request',
    'الباقة المختارة': 'Selected Package',
    'اختر باقة من قائمة الإيفينتات.': 'Select a package from the events list.',
    'اختيار الكافية / المكان': 'Select Venue / Cafe / Hall',
    'اختيار المكان / القاعة / الكافية': 'Select Venue / Hall / Cafe',
    'اختيار المكان / الكافية': 'Select Venue / Cafe',
    'كراسي': 'Chairs',
    'نعم': 'Yes',
    'لا': 'No',
    'شكل الكراسي': 'Chair Style',
    'عدد الكراسي': 'Chairs Count',
    'ساوند سيستيم': 'Sound System',
    'عدد الساوند سيستيم': 'Sound Systems Count',
    'خدمة التصوير': 'Photography Service',
    'عنوان المناسبة': 'Event Title',
    'التاريخ المطلوب': 'Requested Date',
    'عدد المدعوين': 'Guests Count',
    'ملاحظات إضافية': 'Additional Notes',
    'ملاحظات': 'Notes',
    'السعر المقدر': 'Estimated Price',
    'السعر المقدر:': 'Estimated Price:',
    'تأكيد الحجز': 'Confirm Booking',
    'معرض صور القاعات والتجهيزات': 'Venues & Setups Gallery',
    'حجوزاتي وتذاكر الـ QR (PDF)': 'My Bookings & QR Passes (PDF)',
    'تحديث': 'Refresh',
    'تحديث البيانات': 'Refresh Data',
    'الإشعارات': 'Notifications',
    'تحديد الكل كمقروء': 'Mark All Read',
    'تحديد كمقروء': 'Mark Read',
    'حساب العميل لمتابعة الحجز': 'Customer Account',
    'إغلاق': 'Close',
    'إنشاء حساب جديد': 'Create Account',
    'تسجيل الدخول': 'Sign In',
    'الموبايل': 'Mobile',
    'كلمة المرور': 'Password',
    'تأكيد كلمة المرور': 'Confirm Password',
    'الاسم لازم يكون رباعي (أربع أسماء بالظبط، مش أكتر ومش أقل).': 'Enter your full name in four parts (exactly four names).',
    'أربع أجزاء بالظبط، مثال: أحمد محمد علي حسن.': 'Exactly four parts, e.g. Ahmed Mohamed Ali Hassan.',
    'مثال: أحمد محمد علي حسن': 'e.g. Ahmed Mohamed Ali Hassan',
    'رقم الموبايل لازم يكون رقم موبايل مصري صحيح (11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015).': 'Enter a valid Egyptian mobile number (11 digits starting with 010, 011, 012 or 015).',
    'يرجى إدخال بريد إلكتروني صالح مثل name@example.com.': 'Enter a valid email address, e.g. name@example.com.',
    'إنشاء الحساب': 'Create Account',
    'اختر صورة': 'Choose Photo',
    'الصورة الشخصية': 'Profile Photo',
    'الصورة الشخصية (اختياري)': 'Profile Photo (optional)',
    'تظهر جنب اسمك، وتقدر تضيفها بعدين من الهيدر.': 'Appears next to your name; you can add it later from the header.',
    'لم يتم اختيار صورة': 'No photo chosen',
    'رجوع للدخول': 'Back to Sign In',
    'طلب مخصص': 'Custom Request',
    'إنشاء باقة جديدة': 'Create New Package',
    'تحرير الأسعار': 'Edit Prices',
    'طلبات مخصصة وباقات رويال جيت': 'Royal Gate Requests & Packages',
    'طلب مخصص وباقات رويال جيت': 'Royal Gate Custom Request & Packages',
    'نوع اليوم': 'Day Type',
    'نصف يوم': 'Half Day',
    'يوم كامل': 'Full Day',
    'نظام السعر': 'Pricing',
    'بدون باقة': 'Without Package',
    'عدد الأفراد': 'Pax',
    'تحميل باقة محفوظة': 'Load Saved Package',
    'المعدات والأجهزة': 'Equipment',
    'البريك والمشروبات': 'Coffee Breaks & Beverages',
    'قوائم البزنس (الوجبات)': 'Business Menu Meals',
    'الإجمالي قبل الضريبة': 'Subtotal',
    'ضريبة القيمة المضافة': 'VAT',
    'الإجمالي النهائي': 'Grand Total',
    'تحميل الطلب PDF': 'Download Request PDF',
    'تفريغ الطلب': 'Clear Request',
    'اسم الباقة': 'Package Name',
    'طريقة السعر': 'Price Mode',
    'للفرد': 'Per Person',
    'سعر ثابت للباقة': 'Fixed Package Price',
    'سعر الباقة (ج.م)': 'Package Price (EGP)',
    'حفظ الباقة': 'Save Package',
    'حفظ التعديل': 'Save Changes',
    'إلغاء التعديل': 'Cancel Edit',
    'الباقات المحفوظة': 'Saved Packages',
    'استخدم في طلب مخصص': 'Use in Custom Request',
    'حفظ أسعار القاعات': 'Save Venue Prices',
    'حفظ أسعار البنود': 'Save Item Prices',
    'تحديث القوائم': 'Refresh Catalogue',
    'القاعات': 'Venues',
    'ملاحظات': 'Notes',
    'كلمتا المرور غير متطابقتين.': 'The two passwords do not match.',
    'إنشاء حساب عميل جديد': 'Create a New Customer Account',
    'سجل حسابك وادخل على طول، وتحجز من غير انتظار.': 'Sign up and go straight in, then book right away.',
    'الاسم الكامل': 'Full Name',
    'رقم الهاتف': 'Phone Number',
    'رقم الموبايل': 'Mobile Number',
    'البريد الإلكتروني': 'Email Address',
    'كلمة السر': 'Password',
    'إنشاء حساب وتأكيد الحجز': 'Create Account & Confirm',
    'لوحة تحكم المدير — الإدارة والـ CRM': 'Manager Portal — Operations & CRM',
    'بوابة الموظف — العمليات والـ CRM': 'Staff Portal — Operations & CRM',
    '1. الحجوزات، الإيفينتات وفحص QR': '1. Bookings, Events & QR Scanner',
    '2. نظام الـ CRM وتوزيع المهام والتقويم': '2. CRM, Task Assignment & Calendar',
    '1. الحجوزات، الإيفينتات وتوليد الـ QR': '1. Bookings, Events & QR Passes',
    '2. الـ CRM وتقويم العمليات القادمة': '2. CRM & Upcoming Calendar',
    'اختيار باقة': 'Select Package',
    'عرض حفلة جديدة': 'New Party Offer',
    'عروض الحفلات المنشورة': 'Published Party Offers',
    'عروض الحفلات': 'Party Offers',
    'تذاكر حفلات بمواعيدها ونوع الجمهور وسعر التذكرة': 'Party tickets with their dates, audience and ticket price',
    'نوع الجمهور': 'Audience',
    'للأولاد والبنات': 'Boys and girls',
    'بنات بس': 'Girls only',
    'أولاد بس': 'Boys only',
    'عائلات بس': 'Families only',
    'سعر التذكرة': 'Ticket Price',
    'سعر التذكرة (ج.م)': 'Ticket Price (EGP)',
    'صورة الحفلة': 'Party Photo',
    'الميعاد': 'Time',
    'حفظ العرض': 'Save Offer',
    'حفظ التعديل': 'Save Changes',
    'تحديث': 'Refresh',
    'إغلاق': 'Close',
    'للتذكرة': 'per ticket',
    'لا توجد صورة': 'No photo',
    'مفيش عروض حفلات منشورة بعد.': 'No party offers published yet.',
    'المكان': 'Venue',
    'طلب مخصص': 'Custom Request',
    'عرض باقة جديد': 'New Package Offer',
    'اختيار وطلب حجز': 'Select & Book',
    'تطبيق على نموذج الإيفينت': 'Apply to Event Form',
    'حفظ ونشر عرض الباقة': 'Publish Offer & Download PDF',
    'توليد أكواد QR وملفات PDF وإرسالها للعميل': 'Generate QR PDFs & Notify Customer',
    'كاميرا فحص دخول المدعوين (QR)': 'QR Pass Gate Scanner',
    'تشغيل الكاميرا': 'Start Camera',
    'إيقاف الكاميرا': 'Stop Camera',
    'فحص الكود': 'Verify Code',
    'نتيجة الفحص من قاعدة البيانات': 'Verification Result',
    'إضافة موظف جديد': 'Add New Staff',
    'إضافة الموظف': 'Add Staff Member',
    'الموظفون وتغيير كلمة السر': 'Staff & Password Reset',
    'تحديث الـ CRM': 'Refresh CRM',
    'حفظ وإسناد المهمة': 'Save & Assign Task',
    'حفظ التحديث وإشعار المدير': 'Save Update & Notify Manager',
    'إرسال بريد إلكتروني (Email)': 'Send Email',
    'اختر من المسجلين / المحفوظين': 'Registered / Saved Email',
    'اختر من المسجلين بالموقع': 'Registered User',
    'إيميل جديد': 'New Email Address',
    'إرسال البريد الإلكتروني': 'Send Email',
    'تاريخ المهمة (للتقويم)': 'Task Date (Calendar)',
    'المدة وباقة المؤتمر': 'Duration & Conference Package',
    'باقة Coffee Break': 'Coffee Break Package',
    'وجبات Business Menu': 'Business Menu Meals',
    'ايميل العميل': 'Customer Email',
    'معدات وتجهيزات المؤتمر / الإيفينت (حسب قائمة الأسعار)': 'Conference & Event Equipment (Price List)',
    'تجهيزات المؤتمرات والكافيهات والضيافة': 'Conference, Cafe & Catering Builder (PDF Catalog)',
    'قبول الحفلة وإرسال إشعار': 'Approve & Notify',
    'رفض الحفلة': 'Reject Booking',
    'قبول الطلب': 'Approve Request',
    'رفض الطلب': 'Reject Request',
    'تسجيل دخول المدير': 'Manager Login',
    'تسجيل دخول الموظف': 'Staff Login',
    'دخول لوحة المدير': 'Enter Manager Portal',
    'دخول لوحة الموظف': 'Enter Staff Portal',
    'إجمالي الطلبات': 'Total Requests',
    'بانتظار قرارك': 'Pending Decision',
    'حفلات مقبولة': 'Approved',
    'حفلات مرفوضة': 'Rejected',
    'إجمالي عملاء CRM': 'Total CRM Clients',
    'مهام جارية / قادمة': 'Upcoming / Active Tasks',
    'مهام مكتملة': 'Completed Tasks',
    'معتمدة من الإدارة': 'Management Approved',
    'تقويم العمليات القادمة (Calendar)': 'Upcoming Operations Calendar',
    'تقويم العمليات المجدولة للفريق': 'Team Operations Calendar',
    'شيت الـ CRM الخاص بك (XLSX CRM Sheet)': 'Your CRM Sheet (XLSX Style)',
    'اليوم': 'Today',
    '◀ السابق': '◀ Prev',
    'التالي ▶': 'Next ▶',
    'تحميل PDF': 'Download PDF',
    'عرض': 'View',
    'معاينة': 'Preview',
    'تعديل': 'Edit',
    'حذف': 'Delete',
    'تحديث': 'Update',
    'عنوان الرسالة (Subject)': 'Email Subject',
    'نص الرسالة': 'Message Body',
    'سجل الإيميلات المرسلة': 'Sent Emails Log',
    'عرض المزيد': 'Load More',
    'جاري التحميل...': 'Loading...',
    'تم عرض كل النتائج': 'All items loaded',
    'ملخص PDF إنجليزي': 'English PDF Summary',
    'العربون': 'Deposit',
    'المبلغ المدفوع': 'Amount Paid',
    'نوع الدفع': 'Payment Method',
    'كاش': 'Cash',
    'إنستا باي': 'InstaPay',
    'فودافون كاش': 'Vodafone Cash',
    'تحويل بنكي': 'Bank Transfer',
    'بطاقة': 'Card',
    'أخرى': 'Other',
    'إعدادات الأسعار': 'Price Settings',
    'تحديث الأسعار': 'Reload Prices',
    'سعر خدمة التصوير (ج.م)': 'Photography Service Price (EGP)',
    'سعر الساوند سيستيم الواحد (ج.م)': 'Sound System Unit Price (EGP)',
    'سعر الكرسي حسب النوع (ج.م)': 'Chair Price by Style (EGP)',
    'حفظ الأسعار': 'Save Prices',
    'إضافة بند': 'Add Item',
    'إضافة بند جديد': 'Add New Item',
    'تعديل بند': 'Edit Item',
    'تعديل': 'Edit',
    'حذف البند': 'Delete Item',
    'اسم البند': 'Item Name',
    'الاسم بالإنجليزي': 'English Name',
    'السعر (ج.م)': 'Price (EGP)',
    'الوحدة': 'Unit',
    'الوصف': 'Description',
    'السعر للفرد': 'Price per person',
    'إضافة البند': 'Add Item',
    'حفظ التعديل': 'Save Changes',
    'إلغاء': 'Cancel',
    'مفيش بنود في القسم ده بعد.': 'No items in this category yet.'
  };

  const EN_TO_AR = {};
  Object.keys(AR_TO_EN).forEach((ar) => {
    EN_TO_AR[AR_TO_EN[ar]] = ar;
  });

  // Price texts are built at runtime ("2,500 ج.م للواحد"), so they can never match a fixed
  // key. English mode rewrites the ones that are a pure price, and leaves mixed Arabic
  // sentences untouched.
  const PRICE_ONLY = /^([\s(]*)([\d.,]+)\s*ج\.م(?:\s*\/?\s*(فرد|للواحد|للكرسي))?([\s)]*)$/;
  const PRICE_UNIT = { 'فرد': ' per person', 'للواحد': ' per unit', 'للكرسي': ' per chair' };

  function translatePriceOnly(str) {
    const m = PRICE_ONLY.exec(str);
    if (!m) return str;
    const unit = PRICE_UNIT[m[3]] || '';
    return m[1] + m[2] + ' EGP' + unit + m[4];
  }

  let currentLang = 'ar';
  let isTranslating = false;

  function translateText(str, targetLang) {
    if (!str) return str;
    const trimmed = str.trim();
    if (!trimmed) return str;
    const map = targetLang === 'en' ? AR_TO_EN : EN_TO_AR;
    if (map[trimmed]) {
      return str.replace(trimmed, map[trimmed]);
    }
    if (targetLang === 'en') {
      const asPrice = translatePriceOnly(str);
      if (asPrice !== str) return asPrice;
    }
    return str;
  }

  function applyTranslationsToRoot(rootNode, targetLang) {
    if (!rootNode || isTranslating) return;
    isTranslating = true;
    try {
      const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT, null);
      let node;
      while ((node = walker.nextNode())) {
        const parentTag = node.parentElement && node.parentElement.tagName;
        if (parentTag === 'SCRIPT' || parentTag === 'STYLE') continue;
        const orig = node.nodeValue;
        const nextVal = translateText(orig, targetLang);
        if (nextVal !== orig) {
          node.nodeValue = nextVal;
        }
      }

      if (rootNode.querySelectorAll) {
        rootNode.querySelectorAll('[placeholder]').forEach((el) => {
          const ph = el.getAttribute('placeholder');
          const nextPh = translateText(ph, targetLang);
          if (nextPh !== ph) el.setAttribute('placeholder', nextPh);
        });
        rootNode.querySelectorAll('option').forEach((opt) => {
          const t = opt.textContent;
          const nextT = translateText(t, targetLang);
          if (nextT !== t) opt.textContent = nextT;
        });
      }
    } finally {
      isTranslating = false;
    }
  }

  function setLanguage(lang) {
    currentLang = lang === 'en' ? 'en' : 'ar';
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === 'en' ? 'ltr' : 'rtl';
    try {
      localStorage.setItem(LANG_KEY, currentLang);
    } catch (_err) {
      // ignore
    }

    applyTranslationsToRoot(document.body, currentLang);

    const btn = document.getElementById('lang-toggle-btn');
    if (btn) {
      btn.textContent = currentLang === 'en' ? 'AR' : 'EN';
      btn.setAttribute('title', currentLang === 'en' ? 'التبديل إلى العربية' : 'Switch to English');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    let saved = 'ar';
    try {
      saved = localStorage.getItem(LANG_KEY) || 'ar';
    } catch (_err) {
      saved = 'ar';
    }

    const observer = new MutationObserver((mutations) => {
      if (isTranslating || currentLang !== 'en') return;
      mutations.forEach((m) => {
        m.addedNodes.forEach((n) => {
          if (n.nodeType === Node.ELEMENT_NODE) {
            applyTranslationsToRoot(n, 'en');
          } else if (n.nodeType === Node.TEXT_NODE) {
            const parentTag = n.parentElement && n.parentElement.tagName;
            if (parentTag === 'SCRIPT' || parentTag === 'STYLE') return;
            const nextVal = translateText(n.nodeValue, 'en');
            if (nextVal !== n.nodeValue) n.nodeValue = nextVal;
          }
        });
      });
    });

    observer.observe(document.body, { childList: true, subtree: true });

    const btn = document.getElementById('lang-toggle-btn');
    if (btn) {
      btn.addEventListener('click', () => {
        setLanguage(currentLang === 'en' ? 'ar' : 'en');
      });
    }

    if (saved === 'en') {
      setLanguage('en');
    } else {
      setLanguage('ar');
    }
  });

  root.LayaliI18n = {
    getLang: () => currentLang,
    setLanguage
  };
})(window);
