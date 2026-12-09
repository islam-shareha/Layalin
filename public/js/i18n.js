(function (root) {
  'use strict';

  const LANG_KEY = 'layali_lang';

  const AR_TO_EN = {
    'الإيفينتات والحجز': 'Events & Booking',
    'حجوزاتي والإشعارات': 'My Bookings & Alerts',
    'دخول / إنشاء حساب': 'Sign In / Sign Up',
    'خروج': 'Logout',
    'تسجيل خروج': 'Logout',
    'احجز حفلتك الجاية مع Layalin': 'Book Your Next Event with Layalin',
    'اختر الباقة المناسبة أو صمّم حجزك الخاص فوراً.': 'Choose a ready package or customize your own conference, cafe, or party event.',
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
    'هل تريد كراسي؟': 'Need Chairs?',
    'نعم': 'Yes',
    'لا': 'No',
    'شكل الكراسي': 'Chair Style',
    'عدد الكراسي': 'Chairs Count',
    'عاوز ساوند سيستيم؟': 'Need Sound System?',
    'هل تريد ساوند سيستيم؟': 'Need Sound System?',
    'عدد الساوند سيستيم': 'Sound Systems Count',
    'عاوز خدمة تصوير؟': 'Need Photography?',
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
    'وجبات Business Menu (اختياري)': 'Business Menu Meals (Optional)',
    'معدات وتجهيزات المؤتمر / الإيفينت (حسب قائمة الأسعار)': 'Conference & Event Equipment (Price List)',
    'تجهيزات المؤتمرات والكافيهات والضيافة (من كتالوج الـ PDF)': 'Conference, Cafe & Catering Builder (PDF Catalog)',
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
    'ملخص PDF إنجليزي': 'English PDF Summary'
  };

  const EN_TO_AR = {};
  Object.keys(AR_TO_EN).forEach((ar) => {
    EN_TO_AR[AR_TO_EN[ar]] = ar;
  });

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
