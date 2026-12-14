import 'package:flutter/cupertino.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

/// Bilingual Arabic (RTL default) and English (LTR) string lookup for Layalin.
class AppStrings {
  final Locale locale;

  const AppStrings(this.locale);

  /// Supported application locales (Arabic default, English secondary).
  static const List<Locale> supportedLocales = <Locale>[
    Locale('ar'),
    Locale('en'),
  ];

  /// Localization delegates that provide [AppStrings] plus RTL/LTR [Directionality].
  static const LocalizationsDelegate<AppStrings> delegate =
      _AppStringsDelegate();

  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        _LayalinWidgetsLocalizationsDelegate(),
        _LayalinMaterialLocalizationsDelegate(),
        _LayalinCupertinoLocalizationsDelegate(),
      ];

  /// Returns `true` when the active locale is Arabic.
  bool get isArabic => locale.languageCode == 'ar';

  /// Returns [TextDirection.rtl] for Arabic and [TextDirection.ltr] otherwise.
  TextDirection get textDirection =>
      isArabic ? TextDirection.rtl : TextDirection.ltr;

  /// Resolves the nearest [AppStrings] from [context], defaulting to Arabic.
  static AppStrings of(BuildContext context) {
    final localized = Localizations.of<AppStrings>(context, AppStrings);
    if (localized != null) return localized;
    final currentLocale =
        Localizations.maybeLocaleOf(context) ?? const Locale('ar');
    return AppStrings(currentLocale);
  }

  /// Translates [key] into the current language and interpolates `{arg}` placeholders.
  String t(String key, {Map<String, String>? args}) {
    final entry = _strings[key];
    var text = entry == null ? key : (isArabic ? entry.ar : entry.en);
    if (args != null && args.isNotEmpty) {
      args.forEach((argKey, argValue) {
        text = text.replaceAll('{$argKey}', argValue);
      });
    }
    return text;
  }

  static const Map<String, ({String ar, String en})>
  _strings = <String, ({String ar, String en})>{
    // Brand & navigation
    'app_name': (ar: 'ليالين | Layalin', en: 'Layalin'),
    'home_title': (
      ar: 'Layalin | حجز الحفلات والإيفينتات',
      en: 'Layalin | Event & Party Booking',
    ),
    'home': (ar: 'الصفحة الرئيسية', en: 'Home'),
    'events_and_booking': (ar: 'الإيفينتات والحجز', en: 'Events & Booking'),
    'my_bookings': (ar: 'حجوزاتي والإشعارات', en: 'My Bookings & Alerts'),
    'notifications': (ar: 'الإشعارات', en: 'Notifications'),
    'customer_portal': (ar: 'حسابي', en: 'My Account'),
    'staff_portal': (ar: 'بوابة الموظف', en: 'Staff Portal'),
    'manager_portal': (ar: 'بوابة المدير', en: 'Manager Portal'),

    // Common actions & states
    'sign_in': (ar: 'تسجيل الدخول', en: 'Sign In'),
    'sign_up': (ar: 'إنشاء حساب جديد', en: 'Create Account'),
    'create_account': (ar: 'إنشاء الحساب', en: 'Create Account'),
    'logout': (ar: 'تسجيل خروج', en: 'Logout'),
    'close': (ar: 'إغلاق', en: 'Close'),
    'cancel': (ar: 'إلغاء', en: 'Cancel'),
    'confirm': (ar: 'تأكيد', en: 'Confirm'),
    'save': (ar: 'حفظ', en: 'Save'),
    'delete': (ar: 'حذف', en: 'Delete'),
    'edit': (ar: 'تعديل', en: 'Edit'),
    'refresh': (ar: 'تحديث', en: 'Refresh'),
    'search': (ar: 'بحث', en: 'Search'),
    'loading': (ar: 'جاري التحميل...', en: 'Loading...'),
    'retry': (ar: 'إعادة المحاولة', en: 'Retry'),
    'apply': (ar: 'تطبيق', en: 'Apply'),
    'verify': (ar: 'تحقق', en: 'Verify'),
    'back': (ar: 'رجوع', en: 'Back'),
    'offline_title': (ar: 'أنت غير متصل بالإنترنت', en: 'You are offline'),
    'offline_subtitle': (
      ar: 'تصفح التطبيق يحتاج اتصال بالإنترنت. اتصل بالشبكة ثم حاول مرة أخرى.',
      en: 'This app requires an internet connection. Please reconnect and try again.',
    ),

    // Theme & language controls
    'theme_toggle': (ar: 'تبديل الوضع', en: 'Toggle Theme'),
    'theme_dark': (ar: 'داكن', en: 'Dark'),
    'theme_light': (ar: 'فاتح', en: 'Light'),
    'lang_toggle_label': (ar: 'EN', en: 'AR'),
    'switch_to_en': (ar: 'Switch to English', en: 'Switch to English'),
    'switch_to_ar': (ar: 'التبديل إلى العربية', en: 'التبديل إلى العربية'),

    // Auth & field labels
    'identifier_label': (
      ar: 'اسم المستخدم أو البريد الإلكتروني أو رقم الموبايل',
      en: 'Username, email, or mobile number',
    ),
    'password': (ar: 'كلمة السر', en: 'Password'),
    'confirm_password': (ar: 'تأكيد كلمة السر', en: 'Confirm Password'),
    'forgot_password': (ar: 'نسيت كلمة السر؟', en: 'Forgot password?'),
    'reset_password': (ar: 'إعادة تعيين كلمة السر', en: 'Reset Password'),
    'full_name': (ar: 'الاسم الكامل', en: 'Full Name'),
    'full_name_hint': (
      ar: 'مثال: أحمد محمد علي حسن',
      en: 'e.g. Ahmed Mohamed Ali Hassan',
    ),
    'phone': (ar: 'رقم الموبايل', en: 'Mobile Number'),
    'email': (ar: 'البريد الإلكتروني', en: 'Email Address'),
    'gender': (ar: 'النوع', en: 'Gender'),
    'male': (ar: 'ذكر', en: 'Male'),
    'female': (ar: 'أنثى', en: 'Female'),

    // Validation messages matching services/validation.js & i18n.js
    'invalid_phone': (
      ar: 'رقم الموبايل لازم يكون رقم موبايل مصري صحيح (11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015).',
      en: 'Enter a valid Egyptian mobile number (11 digits starting with 010, 011, 012 or 015).',
    ),
    'invalid_email': (
      ar: 'يرجى إدخال بريد إلكتروني صالح مثل name@example.com.',
      en: 'Enter a valid email address, e.g. name@example.com.',
    ),
    'invalid_full_name': (
      ar: 'الاسم لازم يكون رباعي (أربع أسماء بالظبط، مش أكتر ومش أقل).',
      en: 'Enter your full name in four parts (exactly four names).',
    ),
    'invalid_password': (
      ar: 'كلمة السر يجب أن تكون 8 أحرف على الأقل.',
      en: 'Password must be at least 8 characters.',
    ),
    'passwords_mismatch': (
      ar: 'كلمتا المرور غير متطابقتين.',
      en: 'The two passwords do not match.',
    ),

    // Events, bookings & tickets
    'book_now': (ar: 'اطلب حجز الآن', en: 'Book Now'),
    'custom_request': (ar: 'حجز خاص', en: 'Custom Request'),
    'party_offers': (ar: 'عروض الحفلات', en: 'Party Offers'),
    'ticket_booking': (ar: 'حجز التذاكر', en: 'Ticket Booking'),
    'tickets_count': (ar: 'عدد التذاكر', en: 'Tickets Count'),
    'tickets_left': (
      ar: 'فاضل {count} تذكرة للحفلة دي.',
      en: '{count} tickets left for this party.',
    ),
    'total': (ar: 'الإجمالي', en: 'Total'),
    'estimated_price': (ar: 'السعر المقدر', en: 'Estimated Price'),
    'currency_egp': (ar: '{amount} ج.م', en: '{amount} EGP'),
    'pay_full': (ar: 'سداد المبلغ بالكامل', en: 'Pay Full Amount'),
    'pay_deposit': (
      ar: 'دفع عربون 30% والباقي قبل الحفلة',
      en: 'Pay 30% Deposit & Remainder Later',
    ),
    'instapay': (ar: 'انستا باي', en: 'InstaPay'),
    'promo_code': (ar: 'كود الخصم', en: 'Promo Code'),
    'referral_code': (ar: 'كود دعوة صديق', en: 'Referral Code'),
    'loyalty_points': (ar: 'نقاط الولاء', en: 'Loyalty Points'),
    'reviews': (ar: 'تقييمات وآراء العملاء', en: 'Customer Reviews'),
    'waitlist': (ar: 'قائمة الانتظار', en: 'Waitlist'),

    // Booking statuses
    'status_pending_manager': (
      ar: 'بانتظار موافقة المدير',
      en: 'Pending Manager Approval',
    ),
    'status_approved': (ar: 'موافق عليه', en: 'Approved'),
    'status_completed': (ar: 'تم تنفيذها', en: 'Completed'),
    'status_rejected': (ar: 'مرفوض', en: 'Rejected'),
    'status_cancelled': (ar: 'ملغي', en: 'Cancelled'),

    // Staff / Manager portals & server settings
    'qr_scanner': (ar: 'فحص QR', en: 'QR Check-in'),
    'verify_code': (ar: 'فحص الكود', en: 'Verify Code'),
    'royal_gate': (
      ar: 'طلبات مخصصة وباقات رويال جيت',
      en: 'Royal Gate Custom Requests & Packages',
    ),
    'crm_calendar': (
      ar: 'نظام الـ CRM وتقويم العمليات',
      en: 'CRM & Operations Calendar',
    ),
    'venues_halls': (ar: 'الأماكن والقاعات', en: 'Venues & Halls'),
    'price_settings': (ar: 'إعدادات الأسعار', en: 'Price Settings'),
    'staff_reports': (
      ar: 'تقارير الموظفين والأرباح',
      en: 'Staff Reports & Profit',
    ),
    'server_settings': (ar: 'إعدادات السيرفر', en: 'Server Settings'),
    'server_url': (ar: 'رابط السيرفر', en: 'Server URL'),
    'server_url_hint': (
      ar: 'مثال: http://localhost:3000 أو https://layalin.example.com',
      en: 'e.g. http://localhost:3000 or https://layalin.example.com',
    ),
    'invalid_server_url': (
      ar: 'يرجى إدخال رابط http أو https صالح بدون مسافات.',
      en: 'Enter a valid http or https URL without spaces.',
    ),
    'server_url_saved': (ar: 'تم حفظ رابط السيرفر.', en: 'Server URL saved.'),
    'reset_default': (ar: 'الوضع الافتراضي', en: 'Reset Default'),

    // Auth screens & dialogs
    'login_subtitle': (
      ar: 'سجّل الدخول لحجز حفلاتك ومتابعة طلباتك بسهولة.',
      en: 'Sign in to book events and manage your requests.',
    ),
    'identifier_required': (
      ar: 'أدخل اسم المستخدم أو البريد الإلكتروني أو رقم الموبايل.',
      en: 'Enter your username, email, or mobile number.',
    ),
    'password_required': (ar: 'أدخل كلمة السر.', en: 'Enter your password.'),
    'no_account_prompt': (ar: 'ليس لديك حساب؟', en: "Don't have an account?"),
    'already_have_account': (
      ar: 'لديك حساب بالفعل؟',
      en: 'Already have an account?',
    ),
    'password_reset_step1_hint': (
      ar: 'أدخل بريدك الإلكتروني المسجل لإرسال رمز التحقق.',
      en: 'Enter your registered email address to receive a verification code.',
    ),
    'password_reset_step2_hint': (
      ar: 'أدخل الرمز المكون من 6 أرقام وكلمة السر الجديدة.',
      en: 'Enter the 6-digit code and your new password.',
    ),
    'send_reset_code': (ar: 'إرسال رمز التحقق', en: 'Send Verification Code'),
    'verification_code': (
      ar: 'رمز التحقق (6 أرقام)',
      en: 'Verification Code (6 digits)',
    ),
    'verification_code_hint': (ar: '000000', en: '000000'),
    'invalid_verification_code': (
      ar: 'أدخل رمز التحقق المكون من 6 أرقام.',
      en: 'Enter the 6-digit verification code.',
    ),
    'new_password': (ar: 'كلمة السر الجديدة', en: 'New Password'),
    'dev_code_label': (
      ar: 'رمز الاختبار المحلي: {code}',
      en: 'Dev verification code: {code}',
    ),
    'use_dev_code': (ar: 'استخدام الرمز', en: 'Use Code'),
    'password_reset_success': (
      ar: 'تم تغيير كلمة السر بنجاح. يمكنك تسجيل الدخول الآن.',
      en: 'Password updated successfully. You can sign in now.',
    ),
    'avatar_optional': (
      ar: 'صورة شخصية (اختياري - حد أقصى 6 ميجابايت)',
      en: 'Profile photo (optional - max 6 MB)',
    ),
    'pick_photo': (ar: 'اختيار صورة', en: 'Choose Photo'),
    'remove_photo': (ar: 'إزالة الصورة', en: 'Remove Photo'),
    'avatar_too_large': (
      ar: 'حجم الصورة يجب ألا يتجاوز 6 ميجابايت.',
      en: 'Image size must not exceed 6 MB.',
    ),
    'invalid_image_format': (
      ar: 'صيغة الصورة غير صالحة. يرجى اختيار صورة JPG أو PNG أو WEBP أو GIF.',
      en: 'Unsupported image format. Choose a JPG, PNG, WEBP, or GIF image.',
    ),
    'avatar_pick_failed': (
      ar: 'تعذر اختيار الصورة على هذا الجهاز.',
      en: 'Unable to pick an image on this device.',
    ),
    'gender_optional': (ar: 'النوع (اختياري)', en: 'Gender (optional)'),
    'unspecified': (ar: 'غير محدد', en: 'Unspecified'),

    // Role router placeholders & empty states
    'no_enabled_staff_panels': (
      ar: 'لا توجد أقسام متاحة حالياً',
      en: 'No sections currently available',
    ),
    'no_enabled_staff_panels_hint': (
      ar: 'تم إيقاف جميع أقسام بوابة الموظفين مؤقتاً بقرار الإدارة. تواصل مع المدير أو حدّث الصفحة.',
      en: 'All staff portal sections are temporarily disabled by management. Contact your manager or refresh.',
    ),
    'active_panel': (
      ar: 'القسم الحالي: {panel}',
      en: 'Active section: {panel}',
    ),
    'role_customer': (ar: 'عميل', en: 'Customer'),
    'role_staff': (ar: 'موظف', en: 'Staff'),
    'role_manager': (ar: 'مدير', en: 'Manager'),

    // Adaptive shell & shared UI widgets
    'toggle_sidebar': (ar: 'تبديل القائمة الجانبية', en: 'Toggle Navigation'),
    'no_destinations_title': (
      ar: 'لا توجد أقسام متاحة',
      en: 'No sections available',
    ),
    'no_destinations_subtitle': (
      ar: 'تواصل مع الإدارة أو حدّث الصلاحيات.',
      en: 'Contact management or refresh permissions.',
    ),
    'account': (ar: 'الحساب', en: 'Account'),
    'avatar_menu': (ar: 'صورة الحساب', en: 'Profile Photo'),
    'avatar_updated': (
      ar: 'تم تحديث الصورة الشخصية.',
      en: 'Profile photo updated.',
    ),
    'avatar_removed': (
      ar: 'تمت إزالة الصورة الشخصية.',
      en: 'Profile photo removed.',
    ),
    'avatar_update_failed': (
      ar: 'تعذر تحديث الصورة الشخصية.',
      en: 'Failed to update profile photo.',
    ),
    'download_pdf': (ar: 'تحميل PDF', en: 'Download PDF'),
    'pdf_ready': (ar: 'تم تجهيز الملف.', en: 'File ready.'),
    'pdf_error': (ar: 'تعذر تحميل الملف.', en: 'Unable to download file.'),
    'empty_title': (ar: 'لا توجد بيانات', en: 'No data found'),
    'status_pending': (ar: 'قيد الانتظار', en: 'Pending'),
    'status_pending_staff': (
      ar: 'بانتظار مراجعة الموظف',
      en: 'Pending Staff Review',
    ),
    'status_in_progress': (ar: 'قيد التنفيذ', en: 'In Progress'),
    'status_paid': (ar: 'مدفوع', en: 'Paid'),
    'status_unpaid': (ar: 'غير مدفوع', en: 'Unpaid'),
    'status_open': (ar: 'مفتوح', en: 'Open'),
    'status_closed': (ar: 'مغلق', en: 'Closed'),
    'status_active': (ar: 'نشط', en: 'Active'),
    'status_inactive': (ar: 'غير نشط', en: 'Inactive'),
    'status_verified': (ar: 'تم التحقق', en: 'Verified'),

    // Customer discovery & party booking (Task 5)
    'discover': (ar: 'اكتشف', en: 'Discover'),
    'book_party': (ar: 'احجز حفلتك', en: 'Book Party'),
    'events_packages': (ar: 'الباقات والفعاليات', en: 'Packages & Events'),
    'search_events': (
      ar: 'ابحث عن باقة أو قاعة...',
      en: 'Search packages or venues...',
    ),
    'category_all': (ar: 'الكل', en: 'All'),
    'category_wedding': (ar: 'زفاف', en: 'Wedding'),
    'category_graduation': (ar: 'تخرج', en: 'Graduation'),
    'category_conferences': (ar: 'مؤتمرات', en: 'Conferences'),
    'category_cafe': (ar: 'كافيه', en: 'Cafe'),
    'category_vip': (ar: 'VIP', en: 'VIP'),
    'gallery_section': (ar: 'معرض القاعات واللحظات', en: 'Venue Gallery'),
    'party_offers_section': (ar: 'عروض الحفلات والتذاكر', en: 'Party Offers'),
    'book_this_package': (ar: 'احجز هذه الباقة', en: 'Book Package'),
    'capacity_guests': (
      ar: 'السعة: {count} فرد',
      en: 'Capacity: {count} guests',
    ),
    'chairs_included': (ar: '{count} كرسي', en: '{count} chairs'),
    'remaining_tickets': (ar: 'متبقي: {count}', en: 'Left: {count}'),
    'package_booking': (ar: 'باقة جاهزة', en: 'Ready Package'),
    'custom_booking': (ar: 'حجز مخصص', en: 'Custom Venue'),
    'select_package': (ar: 'اختر الباقة', en: 'Select Package'),
    'select_venue': (ar: 'اختر القاعة / المكان', en: 'Select Venue / Hall'),
    'duration_package': (ar: 'مدة الحجز / الباقة', en: 'Duration / Package'),
    'coffee_break': (ar: 'الكوفي بريك والضيافة', en: 'Coffee Break'),
    'meal_option': (ar: 'الوجبات', en: 'Meals'),
    'extra_equipment': (ar: 'تجهيزات ومعدات إضافية', en: 'Extra Equipment'),
    'party_title': (ar: 'عنوان الحفلة / المناسبة', en: 'Party / Event Title'),
    'party_title_required': (
      ar: 'يرجى إدخال عنوان الحفلة.',
      en: 'Party title is required.',
    ),
    'requested_date': (
      ar: 'تاريخ المناسبة (YYYY-MM-DD)',
      en: 'Event Date (YYYY-MM-DD)',
    ),
    'date_required': (
      ar: 'يرجى اختيار التاريخ.',
      en: 'Event date is required.',
    ),
    'time_slot': (ar: 'الفترة / الموعد', en: 'Time Slot'),
    'guest_count': (ar: 'عدد المدعوين', en: 'Guest Count'),
    'invalid_guest_count': (
      ar: 'أدخل عدد مدعوين أكبر من 0.',
      en: 'Enter valid guest count > 0.',
    ),
    'check_availability': (ar: 'فحص التوافر', en: 'Check Availability'),
    'venue_available': (
      ar: 'القاعة متاحة في هذا التاريخ.',
      en: 'Venue is available on this date.',
    ),
    'venue_busy_dates': (
      ar: 'تواريخ محجوزة هذا الشهر:',
      en: 'Booked dates this month:',
    ),
    'venue_conflict_warning': (
      ar: 'تنبيه: هذا التاريخ محجوز بالفعل لهذه القاعة.',
      en: 'Warning: this date is already booked for this venue.',
    ),
    'wants_chairs': (ar: 'إضافة كراسي', en: 'Add Chairs'),
    'chair_style': (ar: 'نوع الكراسي', en: 'Chair Style'),
    'chairs_count': (ar: 'عدد الكراسي', en: 'Chairs Count'),
    'wants_sound': (ar: 'إضافة ساوند سيستيم', en: 'Add Sound System'),
    'sound_count': (ar: 'عدد وحدات الساوند', en: 'Sound Units'),
    'wants_photography': (ar: 'إضافة خدمة التصوير', en: 'Add Photography'),
    'apply_promo': (ar: 'تطبيق', en: 'Apply'),
    'promo_applied': (
      ar: 'تم تطبيق الخصم: -{amount} ج.م',
      en: 'Discount applied: -{amount} EGP',
    ),
    'payment_mode': (ar: 'طريقة السداد المتفق عليها', en: 'Payment Mode'),
    'payment_full': (ar: 'السداد الكامل (100%)', en: 'Full Payment (100%)'),
    'payment_deposit': (ar: 'دفع عربون (30%)', en: 'Deposit (30%)'),
    'customer_notes': (ar: 'ملاحظات إضافية', en: 'Additional Notes'),
    'estimated_total': (ar: 'الإجمالي التقديري', en: 'Estimated Total'),
    'after_discount': (ar: 'بعد الخصم', en: 'After Discount'),
    'cancellation_policy': (
      ar: 'سياسة الإلغاء والاسترداد',
      en: 'Cancellation & Refund Policy',
    ),
    'cancellation_policy_summary': (
      ar: 'استرداد {refund}% قبل الموعد بـ {hours} ساعة على الأقل، و{late}% بعد ذلك.',
      en: '{refund}% refund at least {hours}h before the event, {late}% afterwards.',
    ),
    'download_draft_pdf': (
      ar: 'تحميل مسودة الطلب PDF',
      en: 'Download Draft PDF',
    ),
    'submit_booking': (ar: 'إرسال طلب الحجز', en: 'Submit Booking Request'),
    'booking_submitted': (
      ar: 'تم إرسال طلب الحجز بنجاح ({code}).',
      en: 'Booking request submitted ({code}).',
    ),
    'egp': (ar: 'ج.م', en: 'EGP'),
    'load_more': (ar: 'عرض المزيد', en: 'Load More'),

    // Customer tickets, Paymob, waitlist, loyalty, bookings & reviews (Task 6)
    'tickets_tab': (ar: 'التذاكر', en: 'Tickets'),
    'my_bookings_tab': (ar: 'حجوزاتي', en: 'My Bookings'),
    'reviews_tab': (ar: 'التقييمات', en: 'Reviews'),
    'loyalty_card_title': (
      ar: 'نقاط الولاء وكود الدعوة',
      en: 'Loyalty & Referral',
    ),
    'loyalty_points_balance': (ar: '{points} نقطة', en: '{points} pts'),
    'your_referral_code': (ar: 'كود دعوتك:', en: 'Your referral code:'),
    'referral_code_input': (
      ar: 'كود دعوة صديق (اختياري)',
      en: 'Friend referral code (optional)',
    ),
    'redeem_points': (ar: 'استبدال نقاط الولاء', en: 'Redeem Loyalty Points'),
    'upcoming_ticket_events': (
      ar: 'حفلات بتذاكر متاحة',
      en: 'Upcoming Ticketed Events',
    ),
    'buy_tickets': (ar: 'شراء تذاكر', en: 'Buy Tickets'),
    'join_waitlist': (ar: 'انضم لقائمة الانتظار', en: 'Join Waitlist'),
    'leave_waitlist': (ar: 'مغادرة الانتظار', en: 'Leave Waitlist'),
    'waitlist_joined': (
      ar: 'تمت إضافتك لقائمة الانتظار.',
      en: 'Added to waitlist.',
    ),
    'my_waitlist': (ar: 'قائمة الانتظار', en: 'Waitlist'),
    'sold_out': (ar: 'نفدت التذاكر', en: 'Sold Out'),
    'payment_method': (ar: 'وسيلة الدفع', en: 'Payment Method'),
    'method_instapay': (ar: 'انستا باي (تحويل)', en: 'InstaPay Transfer'),
    'method_fawry': (ar: 'فوري', en: 'Fawry'),
    'method_paymob': (ar: 'بطاقة بنكية (Paymob)', en: 'Card / Online (Paymob)'),
    'transfer_screenshot_required': (
      ar: 'يرجى إرفاق صورة تحويل انستا باي.',
      en: 'InstaPay transfer screenshot is required.',
    ),
    'checkout_title': (
      ar: 'الدفع الإلكتروني - Paymob',
      en: 'Online Checkout - Paymob',
    ),
    'open_in_browser': (
      ar: 'فتح صفحة الدفع في المتصفح',
      en: 'Open Payment in Browser',
    ),
    'verify_payment_status': (
      ar: 'تحديث حالة الدفع',
      en: 'Refresh Payment Status',
    ),
    'my_tickets': (ar: 'تذاكري وتصاريح الدخول', en: 'My Tickets & Passes'),
    'cancel_booking': (ar: 'إلغاء الحجز', en: 'Cancel Booking'),
    'confirm_cancel_title': (
      ar: 'تأكيد إلغاء الحجز',
      en: 'Confirm Cancellation',
    ),
    'confirm_cancel_body': (
      ar: 'هل تريد إلغاء الحجز وتطبيق سياسة الاسترداد الحالية؟',
      en: 'Cancel this booking under the current refund policy?',
    ),
    'booking_summary_pdf': (ar: 'ملخص الحجز PDF', en: 'Booking PDF'),
    'pass_pdf': (ar: 'تصريح الدخول PDF', en: 'Pass PDF'),
    'mark_all_read': (ar: 'تحديد الكل كمقروء', en: 'Mark All Read'),
    'write_review': (ar: 'أضف تقييمك', en: 'Write a Review'),
    'review_comment': (
      ar: 'تعليقك (4 - 600 حرف)',
      en: 'Your review (4 - 600 chars)',
    ),
    'review_party_type': (
      ar: 'نوع المناسبة (اختياري)',
      en: 'Event type (optional)',
    ),
    'submit_review': (ar: 'إرسال التقييم', en: 'Submit Review'),
    'average_rating': (
      ar: 'متوسط التقييم: {rating} ({count})',
      en: 'Average: {rating} ({count})',
    ),

    // Staff portal core & operations (Tasks 7-8)
    'staff_bookings': (ar: 'الحجوزات', en: 'Bookings'),
    'staff_qr': (ar: 'فحص QR', en: 'QR Check-in'),
    'staff_offers': (ar: 'عروض الحفلات', en: 'Party Offers'),
    'staff_crm': (ar: 'العملاء CRM', en: 'CRM'),
    'staff_quotes': (ar: 'عروض رويال جيت', en: 'Royal Gate Quotes'),
    'staff_quote_orders': (ar: 'طلبات العروض', en: 'Quote Orders'),
    'staff_notifications': (ar: 'الإشعارات', en: 'Notifications'),
    'staff_email': (ar: 'البريد الإلكتروني', en: 'Email Center'),
    'staff_tickets': (ar: 'مكتب التذاكر', en: 'Tickets Desk'),
    'approve': (ar: 'موافقة', en: 'Approve'),
    'reject': (ar: 'رفض', en: 'Reject'),
    'rejection_reason': (
      ar: 'سبب الرفض (مطلوب)',
      en: 'Rejection reason (required)',
    ),
    'issue_passes': (ar: 'إصدار تصاريح QR', en: 'Issue QR Passes'),
    'guest_names_hint': (
      ar: 'أسماء المدعوين (اسم في كل سطر)',
      en: 'Guest names (one per line)',
    ),
    'qr_manual_label': (
      ar: 'أدخل أو امسح رمز QR (كاميرا / USB)',
      en: 'Enter or scan QR token (Camera / USB)',
    ),
    'verify_qr': (ar: 'تحقق من التذكرة', en: 'Verify Pass'),
    'toggle_camera_scanner': (
      ar: 'تشغيل/إيقاف الكاميرا',
      en: 'Toggle Camera Scanner',
    ),
    'new_party_offer': (ar: 'إضافة عرض حفلة', en: 'New Party Offer'),
    'venue_name': (ar: 'اسم القاعة / المكان', en: 'Venue Name'),
    'ticket_price': (ar: 'سعر التذكرة', en: 'Ticket Price'),
    'ticket_limit': (ar: 'حد التذاكر', en: 'Ticket Limit'),
    'email_recipient': (ar: 'البريد الإلكتروني للمستلم', en: 'Recipient Email'),
    'email_subject': (ar: 'عنوان الرسالة', en: 'Subject'),
    'email_body': (ar: 'نص الرسالة', en: 'Message Body'),
    'send_email': (ar: 'إرسال البريد', en: 'Send Email'),
    'email_sent_ok': (
      ar: 'تم إرسال الرسالة بنجاح.',
      en: 'Email sent successfully.',
    ),
    'sent_history': (ar: 'سجل الرسائل المرسلة', en: 'Sent History'),

    // Staff CRM, Royal Gate, Tickets Desk & Reports (Task 8)
    'crm_tasks': (ar: 'مهام المتابعة CRM', en: 'CRM Tasks'),
    'crm_customers': (ar: 'قاعدة العملاء', en: 'Customers'),
    'crm_reminders': (ar: 'التذكيرات', en: 'Reminders'),
    'update_task': (ar: 'تحديث المهمة', en: 'Update Task'),
    'log_interaction': (ar: 'تسجيل متابعة', en: 'Log Follow-up'),
    'calculate_quote': (ar: 'حساب عرض السعر', en: 'Calculate Quote'),
    'confirm_quote_order': (ar: 'تأكيد وحفظ العرض', en: 'Confirm Quote Order'),
    'quote_pdf': (ar: 'طباعة عرض السعر PDF', en: 'Quote PDF'),
    'rg_quote_orders_title': (
      ar: 'سجل عروض رويال جيت',
      en: 'Royal Gate Quote Orders',
    ),
    'rg_site_bookings': (ar: 'حجوزات الموقع', en: 'Site Bookings'),
    'collect_ticket_payment': (
      ar: 'تحصيل تذاكر (مكتب)',
      en: 'Collect Desk Tickets',
    ),
    'pending_ticket_confirmations': (
      ar: 'تذاكر بانتظار التأكيد',
      en: 'Pending Confirmations',
    ),
    'confirm_payment': (ar: 'تأكيد الدفع', en: 'Confirm Payment'),
    'payment_reference': (
      ar: 'رقم المرجع البنكي / التحويل',
      en: 'Bank / Transfer Reference',
    ),
    'method_cash': (ar: 'نقدي (كاش)', en: 'Cash'),
    'my_sales': (ar: 'مبيعاتي الشهرية', en: 'My Monthly Sales'),
    'collected_amount': (ar: 'المحصل', en: 'Collected'),
    'outstanding_amount': (ar: 'المتبقي', en: 'Outstanding'),
    'monthly_target': (ar: 'التارجت الشهري', en: 'Monthly Target'),
    'export_attendance_pdf': (ar: 'تصدير الحضور PDF', en: 'Attendance PDF'),
    'export_attendance_csv': (ar: 'تصدير الحضور CSV', en: 'Attendance CSV'),

    // Manager portal (Task 9)
    'manager_bookings': (ar: 'إدارة الحجوزات', en: 'Bookings Control'),
    'manager_prices_venues': (ar: 'الأسعار والقاعات', en: 'Prices & Venues'),
    'manager_staff_customers': (
      ar: 'الموظفين والعملاء',
      en: 'Staff & Customers',
    ),
    'manager_content': (
      ar: 'المعرض والخصومات والتقييمات',
      en: 'Gallery, Promos & Reviews',
    ),
    'manager_reports': (
      ar: 'تقارير المبيعات والتذاكر',
      en: 'Sales & Tickets Admin',
    ),
    'manager_account_visibility': (
      ar: 'الحساب والسجل والصلاحيات',
      en: 'Account, Audit & Visibility',
    ),
    'assign_staff': (ar: 'تعيين موظف', en: 'Assign Staff'),
    'record_payment': (ar: 'تسجيل دفعة مالية', en: 'Record Payment'),
    'allow_conflict': (ar: 'السماح بتعارض التاريخ', en: 'Allow Date Conflict'),
    'create_manual_booking': (
      ar: 'إضافة حجز مباشر',
      en: 'Create Manual Booking',
    ),
    'price_settings_title': (
      ar: 'إعدادات أسعار الكراسي',
      en: 'Chair Price Settings',
    ),
    'add_venue': (ar: 'إضافة قاعة', en: 'Add Venue'),
    'add_staff': (ar: 'إضافة موظف', en: 'Add Staff'),
    'reset_staff_password': (ar: 'تغيير كلمة السر', en: 'Reset Password'),
    'set_target': (ar: 'تحديد التارجت', en: 'Set Target'),
    'add_customer': (ar: 'إضافة عميل', en: 'Add Customer'),
    'add_gallery_item': (ar: 'إضافة صورة للمعرض', en: 'Add Gallery Photo'),
    'add_promo': (ar: 'إضافة كود خصم', en: 'Add Promo Code'),
    'waitlist_queue': (ar: 'قائمة انتظار التذاكر', en: 'Ticket Waitlist'),
    'ticket_lookup': (ar: 'فحص سجل تذكرة', en: 'Ticket Lookup'),
    'total_sales': (ar: 'إجمالي المبيعات', en: 'Total Sales'),
    'net_sales': (ar: 'صافي المبيعات', en: 'Net Sales'),
    'export_sales_pdf': (ar: 'تصدير المبيعات PDF', en: 'Sales PDF'),
    'export_sales_csv': (ar: 'تصدير المبيعات CSV', en: 'Sales CSV'),
    'export_sales_excel': (ar: 'تصدير المبيعات Excel', en: 'Sales Excel'),
    'audit_logs': (ar: 'سجل التدقيق', en: 'Audit Logs'),
    'portal_visibility': (ar: 'صلاحيات ظهور البوابات', en: 'Portal Visibility'),
    'staff_visibility': (ar: 'أقسام بوابة الموظفين', en: 'Staff Modules'),
    'client_visibility': (ar: 'أقسام بوابة العملاء', en: 'Customer Modules'),
    'save_visibility': (ar: 'حفظ صلاحيات الظهور', en: 'Save Visibility'),
    'manager_account': (ar: 'بيانات حساب المدير', en: 'Manager Account'),
  };
}

class _AppStringsDelegate extends LocalizationsDelegate<AppStrings> {
  const _AppStringsDelegate();

  @override
  bool isSupported(Locale locale) =>
      locale.languageCode == 'ar' || locale.languageCode == 'en';

  @override
  Future<AppStrings> load(Locale locale) =>
      SynchronousFuture<AppStrings>(AppStrings(locale));

  @override
  bool shouldReload(covariant LocalizationsDelegate<AppStrings> old) => false;
}

class _LayalinWidgetsLocalizations extends DefaultWidgetsLocalizations {
  final TextDirection _textDirection;

  const _LayalinWidgetsLocalizations(this._textDirection);

  @override
  TextDirection get textDirection => _textDirection;
}

class _LayalinWidgetsLocalizationsDelegate
    extends LocalizationsDelegate<WidgetsLocalizations> {
  const _LayalinWidgetsLocalizationsDelegate();

  @override
  bool isSupported(Locale locale) =>
      locale.languageCode == 'ar' || locale.languageCode == 'en';

  @override
  Future<WidgetsLocalizations> load(Locale locale) =>
      SynchronousFuture<WidgetsLocalizations>(
        _LayalinWidgetsLocalizations(
          locale.languageCode == 'ar' ? TextDirection.rtl : TextDirection.ltr,
        ),
      );

  @override
  bool shouldReload(
    covariant LocalizationsDelegate<WidgetsLocalizations> old,
  ) => false;
}

class _LayalinMaterialLocalizationsDelegate
    extends LocalizationsDelegate<MaterialLocalizations> {
  const _LayalinMaterialLocalizationsDelegate();

  @override
  bool isSupported(Locale locale) =>
      locale.languageCode == 'ar' || locale.languageCode == 'en';

  @override
  Future<MaterialLocalizations> load(Locale locale) =>
      DefaultMaterialLocalizations.load(locale);

  @override
  bool shouldReload(
    covariant LocalizationsDelegate<MaterialLocalizations> old,
  ) => false;
}

class _LayalinCupertinoLocalizationsDelegate
    extends LocalizationsDelegate<CupertinoLocalizations> {
  const _LayalinCupertinoLocalizationsDelegate();

  @override
  bool isSupported(Locale locale) =>
      locale.languageCode == 'ar' || locale.languageCode == 'en';

  @override
  Future<CupertinoLocalizations> load(Locale locale) =>
      DefaultCupertinoLocalizations.load(locale);

  @override
  bool shouldReload(
    covariant LocalizationsDelegate<CupertinoLocalizations> old,
  ) => false;
}
