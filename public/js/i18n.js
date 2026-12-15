(function (root) {
  'use strict';

  const LANG_KEY = 'layali_lang';

  const AR_TO_EN = {
    // Navigation, auth, theme, PWA
    'Layalin | حجز الحفلات والإيفينتات': 'Layalin | Event & Party Booking',
    'تسجيل الدخول | Layalin': 'Sign In | Layalin',
    'بوابة المدير | Layalin': 'Manager Portal | Layalin',
    'بوابة الموظف — إصدار QR و PDF | Layalin': 'Staff Portal — QR & PDF | Layalin',
    'غير متصل | Layalin': 'Offline | Layalin',
    'أنت غير متصل بالإنترنت': 'You are offline',
    'صفّح التطبيق يحتاج اتصال بالإنترنت. اتصل بالشبكة ثم حاول مرة أخرى.': 'This app requires an internet connection. Please reconnect and try again.',
    'إعادة المحاولة': 'Retry',
    'الصفحة الرئيسية': 'Home',
    'فتح القائمة': 'Open Menu',
    'التنقل': 'Navigation',
    'تبديل الوضع': 'Toggle Theme',
    'ثبّت التطبيق': 'Install App',
    '☀️ فاتح': '☀️ Light',
    '🌙 داكن': '🌙 Dark',
    'فاتح': 'Light',
    'داكن': 'Dark',
    'إزالة': 'Remove',
    'رجوع': 'Back',
    'حسابي': 'My Account',
    'لتثبيت التطبيق على iPhone أو iPad، اضغط مشاركة ثم «إضافة إلى الشاشة الرئيسية».': 'To install on iPhone or iPad, tap Share then "Add to Home Screen".',
    'ارفع صورة ليك': 'Upload your photo',
    'إزالة الصورة': 'Remove photo',
    'واجهة Layalin الرئيسية': 'Layalin Home',
    '— جميع الحقوق محفوظة': '— All Rights Reserved',
    'دخول': 'Sign In',
    'دخول خاص بالإدارة': 'Management Login Only',
    'أدخل اسم المستخدم وكلمة السر الخاصة بحساب المدير.': 'Enter your manager username and password.',
    'دخول خاص بالموظفين': 'Staff Login Only',
    'سجل الدخول لمتابعة الحجوزات المعتمدة وتوليد تذاكر QR بصيغة PDF.': 'Sign in to manage approved bookings and issue QR PDF passes.',
    'ادخل ببياناتك وهيفتحلك النظام الخاص بحسابك تلقائياً.': 'Sign in with your credentials and your portal will open automatically.',
    'اسم المستخدم أو البريد الإلكتروني أو رقم الموبايل': 'Username, email, or mobile number',
    'اسم المستخدم أو البريد أو رقم الموبايل': 'Username, email, or mobile',
    'نسيت كلمة السر؟': 'Forgot password?',
    'إعادة تعيين كلمة السر': 'Reset Password',
    'أدخل البريد الإلكتروني المسجل في قاعدة البيانات. الرمز صالح لمدة 10 دقائق ويستخدم مرة واحدة.': 'Enter your registered email address. The code is valid for 10 minutes and single-use.',
    'البريد الإلكتروني المسجل في قاعدة البيانات': 'Registered email address',
    'إرسال كود التحقق': 'Send Verification Code',
    'كود التحقق': 'Verification Code',
    'كلمة السر الجديدة': 'New Password',
    'تأكيد كلمة السر': 'Confirm Password',
    'تأكيد وتغيير كلمة السر': 'Confirm & Change Password',

    // Manager & Staff Portal Cards & Tabs
    'صفحة المدير': 'Manager Page',
    'أقسام لوحة المدير': 'Manager Dashboard Sections',
    'صفحة الموظف': 'Staff Page',
    'أقسام بوابة الموظف': 'Staff Portal Sections',
    '1. الحجوزات': '1. Bookings',
    '1. الحفلات وفحص QR': '1. Parties & QR Scanner',
    '1. الحجوزات، الإيفينتات وفحص QR': '1. Bookings, Events & QR Scanner',
    '1. الحجوزات، الإيفينتات وتوليد الـ QR': '1. Bookings, Events & QR Passes',
    '1. الحجوزات (والباقات)': '1. Bookings (& Packages)',
    '2. فحص وإصدار QR': '2. QR Check-in & Issuing',
    '2. نظام الـ CRM وتوزيع المهام والتقويم': '2. CRM, Task Assignment & Calendar',
    '2. الـ CRM وتقويم العمليات القادمة': '2. CRM & Upcoming Calendar',
    '3. الحفلات': '3. Parties',
    '3. الحفلات (عروض الحفلات)': '3. Parties (Party Offers)',
    '3. طلبات مخصصة وباقات رويال جيت': '3. Royal Gate Custom Requests & Packages',
    '3. طلب مخصص وباقات رويال جيت': '3. Royal Gate Custom Request & Packages',
    '4. نظام الـ CRM وتوزيع المهام والتقويم': '4. CRM, Task Assignment & Calendar',
    '4. الـ CRM وتقويم العمليات القادمة': '4. CRM & Upcoming Calendar',
    '4. حسابات العملاء': '4. Customer Accounts',
    '4. لوحة أدائي ومبيعاتي': '4. My Performance Dashboard',
    '5. طلبات مخصصة وباقات رويال جيت': '5. Royal Gate Custom Requests & Packages',
    '5. طلب مخصص وباقات رويال جيت': '5. Royal Gate Custom Request & Packages',
    '5. إشعارات المدير': '5. Manager Notifications',
    '5. إشعارات الموظف من المدير': '5. Notifications from Manager',
    '6. الباقات وعروض الحفلات': '6. Packages & Party Offers',
    '6. سجل الحجوزات': '6. Bookings Log',
    '7. حسابات العملاء': '7. Customer Accounts',
    '7. إعدادات الأسعار': '7. Price Settings',
    '7. لوحة أدائي ومبيعاتي': '7. My Performance & Sales',
    '7. إرسال بريد إلكتروني': '7. Send Email',
    '8. إشعارات المدير': '8. Manager Notifications',
    '8. الموظفون وكلمات السر': '8. Staff & Passwords',
    '8. إشعارات الموظف من المدير': '8. Staff Notifications from Manager',
    '8. فحص QR': '8. QR Check-in',
    '9. إعدادات الأسعار': '9. Price Settings',
    '9. إرسال بريد إلكتروني': '9. Send Email',
    '9. حجز التذاكر': '9. Ticket Booking',
    '10. الموظفون وكلمات السر': '10. Staff & Passwords',
    '10. فحص QR': '10. QR Check-in',
    '10. حجز التذاكر': '10. Ticket Booking',
    '11. إرسال بريد إلكتروني': '11. Send Email',
    '11. معرض الصور': '11. Gallery',
    '12. الأماكن والقاعات': '12. Venues & Halls',
    '13. تقارير الموظفين والأرباح': '13. Staff Reports & Profit',
    '14. حجز التذاكر': '14. Ticket Booking',
    '15. سجل التذاكر': '15. Ticket Register',
    '16. التحكم في الظهور (Staff & Client)': '16. Visibility Control (Staff & Client)',
    'التحكم في الظهور (Staff & Client)': 'Visibility Control (Staff & Client)',
    'التحكم في الظهور للـ Staff والـ Client': 'Staff & Client Visibility Control',
    'أظهر أو أخفِ الأقسام والأزرار على مستوى كل حسابات الموظفين والعملاء (الإخفاء يمنع الواجهة والـ API معاً).': 'Show or hide sections and buttons globally across all staff and client accounts (hiding blocks both UI and API).',
    'إظهار الكل': 'Show All',
    'حفظ الإعدادات': 'Save Settings',
    'بوابة الموظف (Staff)': 'Staff Portal',
    'صفحة العميل (Client)': 'Client Page',
    'رجوع للأزرار': 'Back to Cards',
    'إشعارات المدير': 'Manager Notifications',
    'إشعارات الموظف من المدير': 'Staff Notifications from Manager',
    'إشعارات الموظف': 'Staff Notifications',

    // Visibility labels
    'معرض الصور والحفلات الجاية': 'Photo Gallery & Upcoming Parties',
    'عروض الحفلات (وتذاكرها)': 'Party Offers (& Tickets)',
    'قسم وزرار «احجز مناسبتك معانا» والباقات': '"Book Your Event" Section & Packages',
    'زر وخيارات «حجز خاص»': '"Custom Booking" Button & Options',
    'كود الخصم في الحجز والتذاكر': 'Promo Code in Booking & Tickets',
    'تبويب «حجوزاتي والإشعارات»': '"My Bookings & Notifications" Tab',
    'قسم «تقييمات وآراء العملاء»': '"Customer Reviews" Section',

    // Tickets, Waitlist, Loyalty, Promos, Reviews, Policy, Exports
    'أقصى عدد تذاكر للحفلة': 'Maximum tickets for the party',
    'سيبه فاضي يعني بدون حد إضافي. لما تحدد رقم، السيرفر بيرفض أي حجز يعدّيه وبيقول للعميل فاضل كام تذكرة.': 'Leave it empty for no extra ceiling. When set, the server rejects bookings above it and shows remaining tickets.',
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
    'عرض المزيد': 'Load More',
    'السجل للعرض بس. تأكيد الدفع وإصدار الـ QR لسه بيتم من «دفعات تذاكر بانتظار التأكيد» في قسم حجز التذاكر.': 'This register is read-only. Payment confirmation and QR issuing happen from pending ticket payments.',
    'حجز التذاكر': 'Ticket Booking',
    'اختار الحفلة والعميل وطريقة الدفع، وسجّل الدفع عشان تذاكر الـ QR تتولد.': 'Select the party, customer and payment method, then record payment to generate QR passes.',
    'احجز تذكرة': 'Book a Ticket',
    'تأكيد الحجز': 'Confirm Booking',
    'عدد التذاكر': 'Tickets Count',
    'الإجمالي': 'Total',
    'انستا باي': 'InstaPay',
    'فوري': 'Fawry',
    'فوري (تجريبي)': 'Fawry (Demo)',
    'تسجيل الدفع وإصدار التذكرة': 'Record payment & issue ticket',
    'حفظ إعدادات الدفع': 'Save payment settings',
    'تأكيد الدفع وإصدار QR': 'Confirm payment & issue QR',
    'دفعات تذاكر بانتظار التأكيد': 'Ticket payments awaiting confirmation',
    'إعدادات الدفع': 'Payment settings',
    'رقم انستا باي': 'InstaPay number',
    'كود الخدمة في فوري': 'Fawry service code',
    'الحفلة': 'Party',
    'العميل': 'Customer',
    'تذكرة جديدة لعميل': 'New ticket for a customer',
    'صورة تحويل انستا باي (مطلوبة)': 'InstaPay transfer screenshot (required)',
    'اختر صورة التحويل': 'Choose transfer screenshot',
    'فوري مش متاح للدفع دلوقتي. الدفع المتاح حالياً انستا باي مع صورة التحويل وتأكيد المدير.': 'Fawry is currently unavailable. Available payment method is InstaPay with transfer screenshot and manager confirmation.',
    'كود الخصم (اختياري)': 'Promo Code (optional)',
    'أدخل كود الخصم': 'Enter promo code',
    'تطبيق': 'Apply',
    'تطبيق الخصم': 'Apply Promo',
    'أدخل كود الخصم أولاً.': 'Enter a promo code first.',
    'كود دعوة صديق (اختياري)': 'Friend Referral Code (optional)',
    'مثال: LAYALI-XXXXXX': 'e.g. LAYALI-XXXXXX',
    'تحقق': 'Verify',
    'أدخل كود الدعوة الأول.': 'Enter a referral code first.',
    'استبدال نقاط الولاء (اختياري)': 'Redeem Loyalty Points (optional)',
    'عدد النقاط': 'Points count',
    'كود الدعوة ونقاط الولاء': 'Referral Code & Loyalty Points',
    'كود دعوتك للأصدقاء': 'Your Friend Referral Code',
    'نسخ الكود': 'Copy Code',
    'تم النسخ': 'Copied',
    'رصيد نقاطك الحالي (1 نقطة = 1 ج.م)': 'Your Points Balance (1 point = 1 EGP)',
    'قائمة الانتظار الخاصة بي': 'My Waitlist',
    'لست مسجلاً في أي قائمة انتظار حالياً.': 'You are not on any waitlist right now.',
    'قائمة الانتظار للحفلات (Waitlist)': 'Party Waitlist',
    'لا توجد طلبات في قائمة الانتظار حالياً.': 'No waitlist requests right now.',
    'متاحة الآن!': 'Available now!',
    'في الانتظار': 'Waiting',
    'تقييمات وآراء العملاء': 'Customer Reviews',
    'أضف تقييمك': 'Add Your Review',
    'إرسال التقييم': 'Submit Review',
    'شاركنا رأيك في الخدمة والتنظيم...': 'Share your feedback about our service...',
    'نوع الحفلة (زفاف / خطوبة / تخرج)': 'Party type (Wedding / Engagement / Graduation)',
    'مراجعة تقييمات العملاء': 'Review Customer Feedback',
    'لا توجد تقييمات منشورة بعد.': 'No published reviews yet.',
    'لا توجد تقييمات بعد.': 'No reviews yet.',
    'تعذر تحميل التقييمات حالياً.': 'Could not load reviews right now.',
    'كن أول من يقيّم تجربته معنا': 'Be the first to review your experience with us',
    'تم إرسال تقييمك بنجاح.': 'Your review has been submitted.',
    'إخفاء': 'Hide',
    'نشر': 'Publish',
    'أكواد الخصم (Promo Codes)': 'Promo Codes',
    'كود الخصم (مثال: LAYALI10)': 'Promo code (e.g. LAYALI10)',
    'نسبة %': 'Percent %',
    'مبلغ ثابت ج.م': 'Fixed Amount (EGP)',
    'القيمة': 'Value',
    'أقصى استخدام': 'Max uses',
    'إضافة كود': 'Add Code',
    'لا توجد أكواد خصم بعد.': 'No promo codes yet.',
    'تم إضافة كود الخصم.': 'Promo code added.',
    'تعطيل': 'Disable',
    'تفعيل': 'Enable',
    'تصدير التقارير (PDF / Excel)': 'Export Reports (PDF / Excel)',
    'المبيعات (Excel)': 'Sales (Excel)',
    'المبيعات (PDF)': 'Sales (PDF)',
    'كشف الحضور (Excel)': 'Attendance (Excel)',
    'كشف الحضور (PDF)': 'Attendance (PDF)',
    'سياسة الإلغاء والاسترجاع': 'Cancellation & Refund Policy',
    'المهلة قبل الحفلة (ساعة)': 'Deadline before party (hours)',
    'نسبة الاسترجاع قبل المهلة %': 'Refund % before deadline',
    'نسبة الاسترجاع بعد المهلة %': 'Refund % after deadline',
    'حفظ السياسة': 'Save Policy',
    'تم حفظ سياسة الإلغاء والاسترجاع.': 'Cancellation & refund policy saved.',

    // Home page, Gallery, Events, Booking form
    'الحفلات الجاية': 'Upcoming Parties',
    'معرض صور القاعات والتجهيزات': 'Venues & Setups Gallery',
    'التحكم في عرض الصور': 'Gallery Controls',
    'السابق': 'Previous',
    'التالي': 'Next',
    'مؤشرات المعرض': 'Gallery Indicators',
    'RoyalGate — إطلالة النيل': 'RoyalGate — Nile View',
    'RoyalGate — الواجهة والحديقة': 'RoyalGate — Facade & Garden',
    'Happy Dolphin — ليالي العيد والحفلات': 'Happy Dolphin — Eid & Party Nights',
    'Happy Dolphin — التراس': 'Happy Dolphin — Terrace',
    'Happy Dolphin — الحفلات': 'Happy Dolphin — Parties',
    'Happy Dolphin — السهرات': 'Happy Dolphin — Evening Nights',
    'كوشة وديكور خطوبة': 'Engagement Kosha & Decor',
    'تصميم كوشة وزهور': 'Kosha & Floral Design',
    'قاعة الاجتماعات والمؤتمرات': 'Meetings & Conference Hall',
    'جلسات مطلة على النيل': 'Nile-View Seating',
    'احجز مناسبتك معانا': 'Book Your Event With Us',
    'اضغط الزرار وتظهرلك الباقات الجاهزة والحجز الخاص.': 'Click the button to view ready packages and custom booking.',
    'اطلب حجز الآن': 'Book Now',
    'الإيفينتات والحجز': 'Events & Booking',
    'حجوزاتي والإشعارات': 'My Bookings & Alerts',
    'دخول / إنشاء حساب': 'Sign In / Sign Up',
    'خروج': 'Logout',
    'تسجيل خروج': 'Logout',
    'احجز حفلتك الجاية مع Layalin': 'Book Your Next Event with Layalin',
    'ابحث عن مؤتمر، كافيه، حفل زفاف، أو قاعة...': 'Search conferences, cafes, parties, or halls...',
    'تصنيفات الإيفينتات': 'Event Categories',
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
    'مثال: حفل زفاف أو خطوبة': 'e.g. Wedding or Engagement Party',
    'التاريخ المطلوب': 'Requested Date',
    'عدد المدعوين': 'Guests Count',
    'ملاحظات إضافية': 'Additional Notes',
    'أي تفاصيل خاصة بالديكور أو الضيافة...': 'Any special details for decor or catering...',
    'ملاحظات': 'Notes',
    'طريقة السداد': 'Payment Method',
    'سداد المبلغ بالكامل': 'Pay Full Amount',
    'دفع عربون 30% والباقي قبل الحفلة': 'Pay 30% Deposit & Remainder Later',
    'السعر المقدر': 'Estimated Price',
    'السعر المقدر:': 'Estimated Price:',
    '0 ج.م': '0 EGP',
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
    'النوع': 'Gender',
    'اختر النوع': 'Select gender',
    'ذكر': 'Male',
    'أنثى': 'Female',
    'بيحدد الحفلات اللي هتظهرلك.': 'Determines which parties appear for you.',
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
    'كلمتا المرور غير متطابقتين.': 'The two passwords do not match.',
    'إنشاء حساب عميل جديد': 'Create a New Customer Account',
    'سجل حسابك وادخل على طول، وتحجز من غير انتظار.': 'Sign up and go straight in, then book right away.',
    'الاسم الكامل': 'Full Name',
    'رقم الهاتف': 'Phone Number',
    'رقم الموبايل': 'Mobile Number',
    'البريد الإلكتروني': 'Email Address',
    'كلمة السر': 'Password',
    'إنشاء حساب وتأكيد الحجز': 'Create Account & Confirm',

    // Chair styles & venues
    'كراسي شيفاري ذهبي': 'Gold Chiavari Chairs',
    'كراسي أبيض مبطن': 'White Padded Chairs',
    'كراسي VIP لاونج': 'VIP Lounge Seating',
    'كراسي مسرح / مؤتمرات': 'Theater / Conference Chairs',
    'كراسي حرف L': 'L-Shape Chairs',
    'كراسي حرف V': 'V-Shape Chairs',
    'كراسي حرف W': 'W-Shape Chairs',
    'Alegria Cafe — أسيوط': 'Alegria Cafe — Assiut',
    'Happy Dolphin — أسيوط': 'Happy Dolphin — Assiut',

    // Manager & Staff forms, CRM, Venues, Gallery, Accounts, Reports
    'طلب جديد': 'New Request',
    'إنشاء طلب حجز جديد من المدير': 'Create New Booking (Manager)',
    'إنشاء طلب حجز جديد من الموظف': 'Create New Booking (Staff)',
    'إرسال طلب الحجز للمدير': 'Submit Booking Request to Manager',
    'الباقة / القاعة': 'Package / Hall',
    'باقة الزفاف': 'Wedding Package',
    'تعديل الباقة': 'Edit Package',
    'اسم العميل': 'Customer Name',
    'هاتف العميل': 'Customer Phone',
    'الوقت': 'Time',
    'السعر الإجمالي (ج.م)': 'Total Price (EGP)',
    'المقدم المدفوع (ج.م)': 'Deposit Paid (EGP)',
    'طريقة دفع المقدم': 'Deposit Payment Method',
    'تأكيد الحجز وإرسال إشعار للموظف': 'Confirm Booking & Notify Staff',
    'اسم الباقة / العرض': 'Package / Offer Name',
    'مثال: باقة الزفاف الذهبية': 'e.g. Golden Wedding Package',
    'المكان / القاعة': 'Venue / Hall',
    '+ إضافة': '+ Add',
    'حفظ': 'Save',
    'سعر التصوير (ج.م)': 'Photography Price (EGP)',
    'نوع المناسبة': 'Event Category',
    'مؤتمرات واجتماعات': 'Conferences & Meetings',
    'كافيهات ولاونج': 'Cafes & Lounge',
    'إيفينتات وحفلات': 'Events & Parties',
    'عرض خاص': 'Special Offer',
    'زفاف': 'Wedding',
    'خطوبة': 'Engagement',
    'تخرج': 'Graduation',
    'عيد ميلاد / VIP': 'Birthday / VIP',
    'الفترة / الوقت': 'Time Slot',
    'تفاصيل الباقة (اختياري)': 'Package Details (optional)',
    'مثال: تشمل الإضاءة والساوند سيستيم وتنسيق الورود': 'e.g. Includes lighting, sound system & floral decor',
    'رفع صورة للمكان من جهازك': 'Upload Venue Photo from Device',
    '(مطلوبة عند الإنشاء، واختيارية عند التعديل)': '(Required on create, optional on edit)',
    'سيظهر هذا العرض مباشرة في قائمة الباقات للعملاء والموظفين.': 'This offer appears immediately in the packages list for customers and staff.',
    'سيظهر هذا العرض مباشرة في قائمة الباقات للعملاء والمدير.': 'This offer appears immediately in the packages list for customers and manager.',
    'المكان والموعد ونوع الجمهور وسعر التذكرة وصورة — يظهر عند المدير والموظف وفي صفحة العملاء.': 'Venue, date, audience, ticket price & photo — visible to manager, staff & customers.',
    'الأرقام دي هي اللي بتظهر للعميل في فورم الحجز، ونفسها اللي الحساب على السيرفر بيستخدمها.': 'These numbers appear to customers in the booking form and are used by server pricing.',
    'أنواع الكراسي وسعر الفرد (ج.م)': 'Chair Styles & Price per Guest (EGP)',
    'تقدر تعدل اسم أي نوع كرسي أو تضيف نوع جديد بسعره، والاسم الجديد يظهر في كل الفورمات. الحجوزات القديمة بتحتفظ بالاسم اللي اتسجلت بيه.': 'You can rename any chair style or add a new one with its price. Existing bookings keep their saved name.',
    '+ إضافة نوع كرسي': '+ Add Chair Style',
    'أنشئ حساباً جديداً لموظف ليتمكن من الدخول إلى بوابة الموظفين.': 'Create a new staff account to access the staff portal.',
    'اسم المستخدم': 'Username',
    'يمكنك تحديث كلمة السر لأي موظف في أي وقت.': 'You can update any staff member password at any time.',
    'إرسال': 'Send',
    'افتح الكاميرا وامسح كود الـ QR الخاص بالضيف للتحقق من وجوده في قاعدة البيانات.': 'Open camera and scan guest QR code to verify against the database.',
    'اضغط "تشغيل الكاميرا" لمسح كود الـ QR من ضيف الحفلة.': 'Click "Start Camera" to scan a guest QR code.',
    'أو ارفع صورة كود QR للفحص': 'Or upload a QR code image to verify',
    'اختر صورة QR': 'Choose QR Image',
    'أو أدخل كود الـ QR يدوياً للفحص': 'Or enter QR code manually to verify',
    'في انتظار مسح كود QR...': 'Waiting for QR scan...',
    'معرض الصور في الصفحة الرئيسية': 'Home Page Photo Gallery',
    'الصور اللي العميل بيشوفها تحت «معرض صور القاعات والتجهيزات». عروض الحفلات بتظهر في نفس المعرض أوتوماتيك، فمش محتاجة تترفع هنا تاني.': 'Photos shown under "Venues & Setups Gallery". Party offers appear automatically.',
    'صورة جديدة': 'New Photo',
    'وصف الصورة (اختياري)': 'Photo Caption (optional)',
    'إضافة الصورة للمعرض': 'Add Photo to Gallery',
    'الأماكن والقاعات (قائمة «القاعة / الكافيه»)': 'Venues & Halls ("Venue / Cafe" List)',
    'دي الأماكن اللي بتظهر في كل قوائم الحجز والعروض. الحذف بيخفي المكان من القوائم بس، والحجوزات والعروض القديمة بتفضل باسمه.': 'Venues shown in all booking & offer lists. Deleting hides it from new lists while keeping old records.',
    'اسم المكان / القاعة': 'Venue / Hall Name',
    'مثال: قاعة النيل': 'e.g. Nile Hall',
    'السعة (فرد)': 'Capacity (guests)',
    'سعر نصف اليوم (ج.م)': 'Half-Day Price (EGP)',
    'سعر اليوم الكامل (ج.م)': 'Full-Day Price (EGP)',
    'إضافة مكان': 'Add Venue',
    'مهام اليوم والتنبيهات': "Today's Tasks & Reminders",
    'تذكير الحفلة قبلها بيوم، متابعة بعدها بأسبوع، تحصيل العربون، ومتابعات الـ CRM — كلها في مكان واحد.': '1-day event reminders, 1-week follow-ups, deposit collection & CRM tasks — all in one place.',
    'تحديث التنبيهات': 'Refresh Reminders',
    'التنبيهات القادمة': 'Upcoming Reminders',
    'حسابات العملاء': 'Customer Accounts',
    'إضافة حساب لعميل، تعطيله مؤقتاً، أو حذفه نهائياً مع كل بياناته (الحجوزات والتذاكر والمدفوعات والملاحظات).': 'Add, deactivate, or permanently delete a customer account and all its records.',
    'بحث': 'Search',
    'ابحث بالاسم أو الموبايل أو الإيميل...': 'Search by name, phone or email...',
    'ابحث بالاسم أو الموبايل...': 'Search by name or phone...',
    '+ حساب جديد': '+ New Account',
    'إضافة حساب عميل': 'Add Customer Account',
    'البريد الإلكتروني (يُستخدم للدخول)': 'Email Address (used for login)',
    'حفظ الحساب': 'Save Account',
    'نظام الـ CRM وتوزيع المهام (Tasks) على الموظفين': 'CRM & Staff Task Assignment',
    'المدير يحدد المهام والمواعيد ويسندها للموظفين، وتظهر تلقائياً في جدول الـ CRM وتقويم العمليات القادمة عند الموظف.': 'Manager assigns tasks and schedules to staff, automatically synced to CRM sheet and staff calendar.',
    'الإدارة': 'Management',
    'إضافة عميل وإسناد مهمة لموظف': 'Add Client & Assign Staff Task',
    'اسم العميل / الشركة': 'Client / Company Name',
    'تعيين الموظف (Staff)': 'Assign Staff Member',
    'المنطقة (Area)': 'Area',
    'المكان / القاعة / الكافية': 'Venue / Hall / Cafe',
    'التصنيف': 'Category',
    'Conferences (مؤتمرات)': 'Conferences',
    'Cafes (كافيهات)': 'Cafes',
    'Corporate Events (شركات)': 'Corporate Events',
    'Weddings (أفراح)': 'Weddings',
    'Parties (حفلات)': 'Parties',
    'Other (أخرى)': 'Other',
    'المهمة / الخطوة القادمة (Next Move)': 'Next Move / Task',
    'آخر ملاحظة': 'Last Note',
    'التوقيت': 'Timing',
    '09:00 - 11:00 صباحاً': '09:00 - 11:00 AM',
    '11:00 - 13:00 ظهراً': '11:00 - 1:00 PM',
    '13:00 - 15:00 عصراً': '1:00 - 3:00 PM',
    '15:00 - 17:00 عصراً': '3:00 - 5:00 PM',
    '17:00 - 19:00 مساءً': '5:00 - 7:00 PM',
    '19:00 - 21:00 مساءً': '7:00 - 9:00 PM',
    '21:00 - 23:00 ليلاً': '9:00 - 11:00 PM',
    'نصف يوم صباحاً (9:00 ص - 2:00 م)': 'Half Day Morning (9:00 AM - 2:00 PM)',
    'نصف يوم مساءً (4:00 م - 9:00 م)': 'Half Day Evening (4:00 PM - 9:00 PM)',
    'يوم كامل (9:00 ص - 6:00 م)': 'Full Day (9:00 AM - 6:00 PM)',
    'توقيت مخصص (من - إلى)...': 'Custom Time (From - To)...',
    'إلى': 'To',
    'الأولوية': 'Priority',
    'عادية (Normal)': 'Normal',
    'عالية (High)': 'High',
    'عاجل (Urgent)': 'Urgent',
    'منخفضة (Low)': 'Low',
    'الحالة': 'Status',
    'مجدول / قيد الانتظار': 'Scheduled / Pending',
    'جاري التنفيذ': 'In Progress',
    'تم التنفيذ': 'Completed',
    'التجهيزات المطلوبة': 'Required Equipment',
    'جدول الأسابيع (Week 1-4 Grid)': 'Weekly Grid (Week 1-4)',
    'S (السبت)': 'S (Sat)',
    'S (الأحد)': 'S (Sun)',
    'M (الإثنين)': 'M (Mon)',
    'T (الثلاثاء)': 'T (Tue)',
    'W (الأربعاء)': 'W (Wed)',
    'R (الخميس)': 'R (Thu)',
    'F (الجمعة)': 'F (Fri)',
    'أزرق (مجدول)': 'Blue (Scheduled)',
    'كحلي (أساسي)': 'Navy (Primary)',
    'أخضر (تم)': 'Green (Done)',
    'أحمر (عاجل)': 'Red (Urgent)',
    'معتمد من الإدارة': 'Management Approved',
    'كل الموظفين (All Agents)': 'All Agents',
    'كل الحالات': 'All Statuses',
    'رويال جيت — طلبات مخصصة وباقات': 'Royal Gate — Custom Requests & Packages',
    'قوائم أسعار القاعات والمعدات والبريك وقوائم البزنس من ملفات رويال جيت 2026، مع حساب الضريبة وإجمالي الطلب.': 'Royal Gate 2026 venue, equipment, break and business menu pricing with VAT calculation.',
    'سجل الحجوزات': 'Bookings Register',
    'كل الحجوزات المسجلة على الموقع، بما فيها حفلات العملاء والتذاكر وطلبات رويال جيت.': 'All bookings recorded on the site, including events, tickets and Royal Gate requests.',
    'حجوزات الحفلات': 'Party Bookings',
    'التذاكر': 'Tickets',
    'طلبات رويال جيت': 'Royal Gate Orders',
    'جاري تحميل السجل…': 'Loading register…',
    'ملفات العملاء': 'Customer Profiles',
    'كل عميل مربوط بحجوزاته الحقيقية ومدفوعاته ومتابعاته.': 'Every customer linked with their bookings, payments and follow-ups.',
    'ملفات بدون حساب': 'Profiles Without Account',
    'حذف كل الملفات بدون حساب': 'Delete All Profiles Without Account',
    'تقارير الموظفين والارباح': 'Staff Reports & Profit',
    'تقارير الموظفين والأرباح': 'Staff Reports & Profit',
    'مبيعات الشهر ومحصّله، وأداء كل موظف مقابل التارجت الذي تحدده من نفس الجدول.': 'Monthly sales, collections and staff performance against targets.',
    'غيّر بيانات دخول المدير. أدخل كلمة السر الحالية لتأكيد أي تعديل.': 'Change manager credentials. Enter your current password to confirm.',
    'كلمة السر الحالية للتأكيد': 'Current Password to Confirm',
    'كلمة السر الجديدة (اختياري)': 'New Password (optional)',
    'حفظ التعديلات': 'Save Changes',
    'تأكيد الموعد / تفاصيل الإيفينت': 'Confirm Date / Event Details',
    'طلبات الحجز والحفلات': 'Booking & Party Requests',
    'اختر حجزاً من القائمة لقبوله/رفضه أو لتوليد تذاكر الـ QR.': 'Select a booking from the list to approve/reject or issue QR passes.',
    'أرسل رسالة لعميل مسجل بالموقع أو لأي بريد إلكتروني جديد.': 'Send an email to a registered user or any new email address.',
    'المستخدم المسجل': 'Registered User',
    'البريد الإلكتروني الجديد': 'New Email Address',
    'جدول الـ CRM وتقويم العمليات القادمة مع العملاء': 'CRM Sheet & Upcoming Client Operations Calendar',
    'تظهر هنا المهام والعمليات التي يحددها المدير لك مع مواعيدها في التقويم لتنفيذها وتحديث حالتها.': 'Tasks and operations assigned by the manager appear here with calendar dates.',
    'تنبيهات اليوم (مهامك)': "Today's Alerts (Your Tasks)",
    'اختر مهمة من التقويم أو جدول الـ CRM لتنفيذها وتحديث الملاحظات.': 'Select a task from the calendar or CRM sheet to execute and update notes.',
    'توزيع المهام وتحديد المواعيد يتم بواسطة المدير فقط': 'Task assignment and scheduling are managed by the manager only',
    'اختار القاعة والبنود واطلع الطلب PDF، أو كوّن باقة جديدة من نفس القوائم.': 'Select venue and items to export PDF, or build a new package.',
    'أرقامك أنت فقط: مبيعاتك، تارجت الشهر، ونسبة تحقيقه، وحجوزاتك.': 'Your numbers only: your sales, monthly target, achievement rate and bookings.',
    'تعديل اسم المكان المحدد': 'Edit selected venue name',
    'اسم المكان أو القاعة الجديدة...': 'New venue or hall name...',
    'اكتب اسم المكان أو القاعة الجديدة...': 'Enter new venue or hall name...',
    'إضافة نوع مناسبة جديد': 'Add new event category',
    'تعديل نوع المناسبة المحدد': 'Edit selected event category',
    'اكتب نوع المناسبة...': 'Enter event category...',
    'إضافة تصنيف جديد': 'Add new category',
    'تعديل التصنيف المحدد': 'Edit selected category',
    'اكتب اسم التصنيف...': 'Enter category name...',
    'عرض سعر / تأكيد حجز Layalin': 'Layalin Quote / Booking Confirmation',
    'اكتب تفاصيل الرسالة...': 'Write message details...',
    'تعديل الباقة': 'Edit Package',

    // Original dictionary keys
    'طلبات مخصصة وباقات رويال جيت': 'Royal Gate Requests & Packages',
    'طلب مخصص وباقات رويال جيت': 'Royal Gate Custom Request & Packages',
    'طلب مخصص': 'Custom Request',
    'إنشاء باقة جديدة': 'Create New Package',
    'تحرير الأسعار': 'Edit Prices',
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
    'للتذكرة': 'per ticket',
    'لا توجد صورة': 'No photo',
    'مفيش عروض حفلات منشورة بعد.': 'No party offers published yet.',
    'المكان': 'Venue',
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
    'عنوان الرسالة (Subject)': 'Email Subject',
    'نص الرسالة': 'Message Body',
    'سجل الإيميلات المرسلة': 'Sent Emails Log',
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
    'حذف البند': 'Delete Item',
    'اسم البند': 'Item Name',
    'الاسم بالإنجليزي': 'English Name',
    'السعر (ج.م)': 'Price (EGP)',
    'الوحدة': 'Unit',
    'الوصف': 'Description',
    'السعر للفرد': 'Price per person',
    'إضافة البند': 'Add Item',
    'إلغاء': 'Cancel',
    'مفيش بنود في القسم ده بعد.': 'No items in this category yet.',
    'تأكيد': 'Confirm',
    'ابحث في البنود بالعربي أو الإنجليزي…': 'Search items in Arabic or English…',
    'مسح': 'Clear',
    'مفيش نتائج مطابقة للبحث.': 'No items match your search.',
    'بانتظار موافقة المدير': 'Pending Manager Approval',
    'موافق عليه': 'Approved',
    'تم تنفيذها': 'Completed',
    'مرفوض': 'Rejected',
    'حسب الاتفاق': 'By Agreement',
    'صباحية (9:00 ص - 1:00 م)': 'Morning (9:00 AM - 1:00 PM)',
    'ظهرية (1:00 م - 5:00 م)': 'Afternoon (1:00 PM - 5:00 PM)',
    'مسائية (5:00 م - 10:00 م)': 'Evening (5:00 PM - 10:00 PM)',
    'ليلية (8:00 م - 1:00 ص)': 'Night (8:00 PM - 1:00 AM)',
    'يوم كامل (9:00 ص - 10:00 م)': 'Full Day (9:00 AM - 10:00 PM)',
    'لا توجد إشعارات حالياً.': 'No notifications right now.',
    'لا توجد حجوزات حالياً.': 'No bookings right now.',
    'حفلة': 'Party',
    'صورة محددة': 'Photo selected',
    'حجم الصورة أكبر من 6 ميجابايت.': 'Image size exceeds 6 MB.'
  };

  // Dynamic patterns for runtime-generated Arabic text (English mode)
  const DYNAMIC_EN_PATTERNS = [
    [/^(.+?)\s*\((\d+)\s*فرد\)$/, '$1 ($2 guests)'],
    [/^(.+?)\s*—\s*([\d.,]+)\s*ج\.م$/, '$1 — $2 EGP'],
    [/^فاضل\s+(\d+)\s+تذكرة\s+للحفلة\s+دي\.$/, '$1 tickets left for this party.'],
    [/^تحويل على\s+(.+?)\s*\+\s*صورة التحويل$/, 'Transfer to $1 + transfer screenshot'],
    [/^تم تطبيق\s*\(([^)]+)\):\s*خصم\s*(.+)$/, 'Applied ($1): $2 discount'],
    [/^كود دعوة صحيح\s*\(([^)]+)\):\s*خصم\s*(.+)$/, 'Valid referral ($1): $2 discount'],
    [/^تذاكر مطلوبة:\s*(\d+)\s*·\s*الحالة:\s*(.+)$/, 'Tickets wanted: $1 · Status: $2'],
    [/^([\d.,]+)\s*ج\.م(?:\s*\/?\s*(فرد|للواحد|للكرسي))?$/, (_, amt, unit) => {
      const u = unit === 'فرد' ? ' per person' : unit === 'للواحد' ? ' per unit' : unit === 'للكرسي' ? ' per chair' : '';
      return `${amt} EGP${u}`;
    }],
    [/^([\d.,]+)\s*ج\.م\s*\(بدلاً من\s*([\d.,]+)\s*ج\.م\)$/, '$1 EGP (was $2 EGP)']
  ];

  let currentLang = 'ar';
  let isTranslating = false;

  const origTextMap = new WeakMap();
  const origAttrMap = new WeakMap();

  function translateToEn(str) {
    if (!str) return str;
    const normalized = str.replace(/\s+/g, ' ').trim();
    if (!normalized) return str;
    if (AR_TO_EN[normalized]) {
      const leading = str.match(/^\s*/)[0];
      const trailing = str.match(/\s*$/)[0];
      return `${leading}${AR_TO_EN[normalized]}${trailing}`;
    }
    for (const [re, repl] of DYNAMIC_EN_PATTERNS) {
      if (re.test(normalized)) {
        const leading = str.match(/^\s*/)[0];
        const trailing = str.match(/\s*$/)[0];
        return `${leading}${normalized.replace(re, repl)}${trailing}`;
      }
    }
    return str;
  }

  function applyTextNode(node, targetLang) {
    const parentTag = node.parentElement && node.parentElement.tagName;
    if (parentTag === 'SCRIPT' || parentTag === 'STYLE') return;
    if (targetLang === 'en') {
      const cur = node.nodeValue;
      if (!cur || !/[\u0600-\u06FF]/.test(cur)) return;
      const nextVal = translateToEn(cur);
      if (nextVal !== cur) {
        if (!origTextMap.has(node)) origTextMap.set(node, cur);
        node.nodeValue = nextVal;
      }
    } else if (origTextMap.has(node)) {
      node.nodeValue = origTextMap.get(node);
    }
  }

  function applyAttr(el, attr, targetLang) {
    let store = origAttrMap.get(el);
    if (!store) {
      store = {};
      origAttrMap.set(el, store);
    }
    if (targetLang === 'en') {
      const cur = el.getAttribute(attr);
      if (!cur || !/[\u0600-\u06FF]/.test(cur)) return;
      const nextVal = translateToEn(cur);
      if (nextVal !== cur) {
        if (!(attr in store)) store[attr] = cur;
        el.setAttribute(attr, nextVal);
      }
    } else if (attr in store) {
      el.setAttribute(attr, store[attr]);
    }
  }

  function applyTranslationsToRoot(rootNode, targetLang) {
    if (!rootNode || isTranslating) return;
    isTranslating = true;
    try {
      const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT, null);
      let node;
      while ((node = walker.nextNode())) {
        applyTextNode(node, targetLang);
      }

      if (rootNode.querySelectorAll) {
        rootNode.querySelectorAll('[placeholder],[title],[aria-label]').forEach((el) => {
          if (el.hasAttribute('placeholder')) applyAttr(el, 'placeholder', targetLang);
          if (el.hasAttribute('title')) applyAttr(el, 'title', targetLang);
          if (el.hasAttribute('aria-label')) applyAttr(el, 'aria-label', targetLang);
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

    if (currentLang === 'en') {
      if (!document.__layaliTitleAr) document.__layaliTitleAr = document.title;
      document.title = translateToEn(document.__layaliTitleAr);
    } else if (document.__layaliTitleAr) {
      document.title = document.__layaliTitleAr;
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
        if (m.type === 'characterData' && m.target.nodeType === Node.TEXT_NODE) {
          isTranslating = true;
          try { applyTextNode(m.target, 'en'); } finally { isTranslating = false; }
          return;
        }
        m.addedNodes.forEach((n) => {
          if (n.nodeType === Node.ELEMENT_NODE) {
            applyTranslationsToRoot(n, 'en');
          } else if (n.nodeType === Node.TEXT_NODE) {
            isTranslating = true;
            try { applyTextNode(n, 'en'); } finally { isTranslating = false; }
          }
        });
      });
    });

    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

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
