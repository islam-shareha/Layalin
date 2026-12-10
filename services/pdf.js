'use strict';

const fs = require('node:fs');
const path = require('node:path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const bidi = require('bidi-js')();

const LAYALIN_LOGO_PATH = path.join(__dirname, '..', 'public', 'images', 'layalin-logo.jpg');

const TAHOMA_FONT = 'C:\\Windows\\Fonts\\tahoma.ttf';
const TAHOMA_BOLD_FONT = 'C:\\Windows\\Fonts\\tahomabd.ttf';

function shapeArabicForPdf(text) {
  const input = String(text == null ? '' : text);
  if (!/[\u0600-\u06FF]/.test(input)) return input;
  const embedding = bidi.getEmbeddingLevels(input, 'rtl');
  const mirrored = bidi.getMirroredCharactersMap(input, embedding);
  const indices = bidi.getReorderedIndices(input, embedding);
  const visualLtr = indices
    .map((idx) => mirrored.get(idx) || input[idx])
    .join('');
  // pdfkit/fontkit shapes and reverses each contiguous Arabic-letter run while keeping run order LTR
  return visualLtr.replace(/[\u0600-\u06FF]+/g, (run) => [...run].reverse().join(''));
}

async function buildGuestPassPdf(passData) {
  const qrPng = await QRCode.toBuffer(String(passData.qrToken), {
    type: 'png',
    width: 280,
    margin: 2,
    color: { dark: '#16211E', light: '#FFFFFF' }
  });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 36 });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const hasTahoma = fs.existsSync(TAHOMA_FONT);
    const hasTahomaBold = fs.existsSync(TAHOMA_BOLD_FONT);
    if (hasTahoma) doc.registerFont('ArRegular', TAHOMA_FONT);
    if (hasTahomaBold) doc.registerFont('ArBold', TAHOMA_BOLD_FONT);

    const regularFont = hasTahoma ? 'ArRegular' : 'Helvetica';
    const boldFont = hasTahomaBold ? 'ArBold' : regularFont;

    // Border card
    doc.rect(18, 18, doc.page.width - 36, doc.page.height - 36).lineWidth(1.5).stroke('#1B4D3E');
    doc.rect(24, 24, doc.page.width - 48, 56).fill('#1B4D3E');
    if (fs.existsSync(LAYALIN_LOGO_PATH)) {
      doc.image(LAYALIN_LOGO_PATH, 32, 30, { width: 44, height: 44 });
    }

    doc.fillColor('#FFFFFF').font(boldFont).fontSize(17)
      .text(shapeArabicForPdf('Layalin لحجز الحفلات'), 32, 36, { align: 'center', width: doc.page.width - 64 });
    doc.font(regularFont).fontSize(10)
      .text(shapeArabicForPdf('بطاقة دعوة إلكترونية شخصية'), 32, 58, { align: 'center', width: doc.page.width - 64 });

    doc.fillColor('#B8862D').font(boldFont).fontSize(11)
      .text(shapeArabicForPdf('اسم المدعو / الضيف'), 36, 98, { align: 'center', width: doc.page.width - 72 });

    doc.fillColor('#16211E').font(boldFont).fontSize(20)
      .text(shapeArabicForPdf(passData.guestName), 36, 116, { align: 'center', width: doc.page.width - 72 });

    // QR Image centered
    const qrSize = 180;
    const qrX = (doc.page.width - qrSize) / 2;
    doc.image(qrPng, qrX, 152, { width: qrSize, height: qrSize });

    doc.fillColor('#16211E').font('Courier-Bold').fontSize(11)
      .text(String(passData.qrToken), 36, 340, { align: 'center', width: doc.page.width - 72 });

    // Event details box
    doc.roundedRect(36, 368, doc.page.width - 72, 132, 8).fill('#F7F4EE');
    doc.fillColor('#16211E').font(boldFont).fontSize(13)
      .text(shapeArabicForPdf(passData.partyTitle), 48, 382, { align: 'center', width: doc.page.width - 96 });

    doc.font(regularFont).fontSize(10.5).fillColor('#33403C')
      .text(shapeArabicForPdf(`القاعة: ${passData.venueName}`), 48, 412, { align: 'center', width: doc.page.width - 96 })
      .text(shapeArabicForPdf(`التاريخ: ${passData.requestedDate} | ${passData.timeSlot}`), 48, 434, { align: 'center', width: doc.page.width - 96 })
      .text(shapeArabicForPdf(`رقم الحجز: ${passData.bookingCode}`), 48, 456, { align: 'center', width: doc.page.width - 96 })
      .text(shapeArabicForPdf(`صاحب الحجز: ${passData.customerName}`), 48, 476, { align: 'center', width: doc.page.width - 96 });

    doc.fillColor('#55635E').font(regularFont).fontSize(9)
      .text(shapeArabicForPdf('يرجى إبراز هذا الكود عند البوابة للمسح بالكاميرا'), 36, 518, { align: 'center', width: doc.page.width - 72 });

    doc.end();
  });
}

function registerArabicFonts(doc) {
  const hasTahoma = fs.existsSync(TAHOMA_FONT);
  const hasTahomaBold = fs.existsSync(TAHOMA_BOLD_FONT);
  if (hasTahoma) doc.registerFont('ArRegular', TAHOMA_FONT);
  if (hasTahomaBold) doc.registerFont('ArBold', TAHOMA_BOLD_FONT);
  const regularFont = hasTahoma ? 'ArRegular' : 'Helvetica';
  const boldFont = hasTahomaBold ? 'ArBold' : regularFont;
  return { regularFont, boldFont };
}

const CHAIR_STYLE_ENGLISH_MAP = {
  'كراسي شيفاري ذهبي': 'Gold Chiavari Chairs',
  'كراسي أبيض مبطن': 'White Padded Chairs',
  'كراسي VIP لاونج': 'VIP Lounge Seating',
  'كراسي مسرح / مؤتمرات': 'Theater / Conference Chairs',
  'كراسي حرف L': 'L-Shape Chairs',
  'كراسي حرف V': 'V-Shape Chairs',
  'كراسي حرف W': 'W-Shape Chairs'
};

function mapChairStyleToEnglish(style) {
  const clean = String(style || '').trim();
  if (!clean) return 'Standard Chairs';
  return CHAIR_STYLE_ENGLISH_MAP[clean] || clean;
}

function translateNotesToEnglishLines(rawNotes) {
  const text = String(rawNotes || '').trim();
  if (!text) return [];
  const segments = text
    .split(/\r?\n|\s*\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  return segments
    .filter((seg) => (
      !seg.startsWith('الكراسي:') &&
      !seg.startsWith('الساوند سيستيم:') &&
      !seg.startsWith('التصوير:')
    ))
    .map((seg) => {
      let line = seg
        .replace(/^حجز خاص$/, 'Custom Request')
        .replace(/^المكان:\s*/, 'Venue: ')
        .replace(/\(يوم كامل\)/g, '(Full Day)')
        .replace(/\(نصف يوم\)/g, '(Half Day)')
        .replace(/^باقة المؤتمر:\s*/, 'Conference Package: ')
        .replace(/ج\.م\/فرد/g, 'EGP/Guest')
        .replace(/ج\.م/g, 'EGP')
        .replace(/^الضيافة:\s*/, 'Coffee Break: ')
        .replace(/^الوجبات:\s*/, 'Meals: ')
        .replace(/^معدات PDF:\s*/, 'Equipment: ')
        .replace(/^ملاحظات العميل:\s*/, 'Client Notes: ');
      return line;
    });
}

function formatBookingSummaryEnglishData(booking) {
  const isCustom = booking.booking_type === 'custom';
  const statusMap = {
    approved: 'Approved',
    rejected: 'Rejected',
    pending_manager: 'Pending Management Review'
  };
  const statusLabel = statusMap[booking.status] || String(booking.status || 'Pending');
  const venueDisplay = booking.venue_name || booking.custom_venue || 'Not Specified';
  const clientDisplay = `${booking.customer_name || 'Walk-in Client'}${booking.customer_phone ? ` (${booking.customer_phone})` : ''}`;
  const bookingTypeLabel = isCustom
    ? 'Custom Request'
    : `Package Booking${booking.event_title ? ` (${booking.event_title})` : ''}`;
  const dateDisplay = booking.time_slot
    ? `${booking.requested_date || '-'} | ${booking.time_slot}`
    : String(booking.requested_date || '-');

  const rows = [
    ['Event / Party Title', booking.party_title || '-'],
    ['Client', clientDisplay],
    ['Booking Type', bookingTypeLabel],
    ['Venue / Hall', venueDisplay],
    ['Date & Time', dateDisplay],
    ['Guest Count', `${Number(booking.guest_count || 0)} Guests`],
    ['Status', statusLabel],
    ['Total Estimated Price', `${Number(booking.total_price || 0).toLocaleString('en-US')} EGP`]
  ];

  const selectedItems = [];
  if (isCustom) {
    selectedItems.push(`Venue Selected: ${venueDisplay}`);
    if (booking.wants_chairs) {
      const chairLabel = mapChairStyleToEnglish(booking.chair_style);
      selectedItems.push(`Chairs: Yes — ${chairLabel} x ${Number(booking.chairs_count || 0)}`);
    } else {
      selectedItems.push('Chairs: No');
    }
    if (booking.wants_sound_system) {
      selectedItems.push(`Sound System: Yes (${Number(booking.sound_system_count || 1)} units)`);
    } else {
      selectedItems.push('Sound System: No');
    }
    if (booking.wants_photography) {
      selectedItems.push(`Photography: Yes (+${Number(booking.photography_price || 2000).toLocaleString('en-US')} EGP)`);
    } else {
      selectedItems.push('Photography: No');
    }
    const extraLines = translateNotesToEnglishLines(booking.customer_notes);
    for (const line of extraLines) {
      if (!selectedItems.includes(line)) selectedItems.push(line);
    }
  } else {
    selectedItems.push(`Selected Package: ${booking.event_title || booking.party_title || 'Standard Package'}`);
    if (booking.event_category) {
      selectedItems.push(`Category: ${booking.event_category}`);
    }
    if (Number(booking.event_chairs_count || 0) > 0) {
      selectedItems.push(`Included Chairs: ${Number(booking.event_chairs_count)} Chairs`);
    }
    if (booking.wants_photography) {
      selectedItems.push(`Photography: Included (+${Number(booking.photography_price || 2000).toLocaleString('en-US')} EGP)`);
    } else {
      selectedItems.push('Photography: Not Included');
    }
    if (booking.event_description) {
      selectedItems.push(`Package Details: ${booking.event_description}`);
    }
    if (booking.customer_notes) {
      selectedItems.push(`Client Notes: ${booking.customer_notes}`);
    }
  }

  if (selectedItems.length === 0) {
    selectedItems.push('No additional items selected.');
  }

  return {
    title: 'Layalin — Booking Summary',
    subtitle: `Booking Code: ${booking.booking_code || '-'}`,
    rows,
    selectedItems
  };
}

async function buildBookingSummaryPdf(booking) {
  const summary = formatBookingSummaryEnglishData(booking);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const { regularFont, boldFont } = registerArabicFonts(doc);

    doc.rect(24, 24, doc.page.width - 48, doc.page.height - 48).lineWidth(1.5).stroke('#F97316');
    doc.rect(32, 32, doc.page.width - 64, 72).fill('#0B0912');
    if (fs.existsSync(LAYALIN_LOGO_PATH)) {
      doc.image(LAYALIN_LOGO_PATH, 44, 42, { width: 52, height: 52 });
    }

    doc.fillColor('#FFFFFF').font(boldFont).fontSize(19)
      .text(summary.title, 40, 46, { align: 'center', width: doc.page.width - 80 });
    doc.fillColor('#FDBA74').font(regularFont).fontSize(11)
      .text(summary.subtitle, 40, 74, { align: 'center', width: doc.page.width - 80 });

    let y = 124;
    for (const [label, val] of summary.rows) {
      doc.roundedRect(40, y, doc.page.width - 80, 34, 6).fill('#F8FAFC');
      doc.fillColor('#C2410C').font(boldFont).fontSize(10.5)
        .text(label, 54, y + 10, { align: 'left', width: 160 });
      doc.fillColor('#0F172A').font(regularFont).fontSize(10.5)
        .text(shapeArabicForPdf(val), 220, y + 10, { align: 'left', width: doc.page.width - 274 });
      y += 40;
    }

    y += 10;
    doc.fillColor('#C2410C').font(boldFont).fontSize(12)
      .text('Selected Options & Details:', 40, y, { align: 'left', width: doc.page.width - 80 });
    y += 20;

    const boxHeight = Math.max(140, doc.page.height - y - 82);
    doc.roundedRect(40, y, doc.page.width - 80, boxHeight, 8).fill('#FFF7ED');
    let lineY = y + 14;
    for (const item of summary.selectedItems) {
      if (lineY > y + boxHeight - 24) break;
      doc.fillColor('#1E293B').font(regularFont).fontSize(10)
        .text(`• ${shapeArabicForPdf(item)}`, 54, lineY, { align: 'left', width: doc.page.width - 108, lineGap: 3 });
      lineY = doc.y + 5;
    }

    doc.fillColor('#64748B').font(regularFont).fontSize(9.5)
      .text('Generated automatically by Layalin Booking Platform', 40, doc.page.height - 56, { align: 'center', width: doc.page.width - 80 });

    doc.end();
  });
}

async function buildOfferSummaryPdf(ev) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const { regularFont, boldFont } = registerArabicFonts(doc);

    doc.rect(24, 24, doc.page.width - 48, doc.page.height - 48).lineWidth(1.5).stroke('#F97316');
    doc.rect(32, 32, doc.page.width - 64, 72).fill('#0B0912');
    if (fs.existsSync(LAYALIN_LOGO_PATH)) {
      doc.image(LAYALIN_LOGO_PATH, 44, 42, { width: 52, height: 52 });
    }

    doc.fillColor('#FFFFFF').font(boldFont).fontSize(19)
      .text(shapeArabicForPdf('Layalin — تفاصيل عرض الباقة / الإيفينت'), 40, 46, { align: 'center', width: doc.page.width - 80 });
    doc.fillColor('#FDBA74').font(regularFont).fontSize(11)
      .text(shapeArabicForPdf(ev.category || 'عرض باقة'), 40, 74, { align: 'center', width: doc.page.width - 80 });

    let y = 128;
    const rows = [
      ['اسم الباقة / العرض', ev.title || '-'],
      ['المكان / القاعة', ev.venue_name || '-'],
      ['التصنيف', ev.category || '-'],
      ['السعة القصوى', `${ev.capacity || 0} فرد`],
      ['عدد الكراسي', `${ev.chairs_count || 0} كرسي`],
      ['الفترة / الوقت', ev.time_slot || 'حسب الاتفاق'],
      ['سعر التصوير الإضافي', `${Number(ev.photography_price || 0).toLocaleString('en-US')} ج.م`],
      ['السعر الأساسي للعرض', `${Number(ev.price || 0).toLocaleString('en-US')} ج.م`]
    ];

    for (const [label, val] of rows) {
      doc.roundedRect(40, y, doc.page.width - 80, 36, 6).fill('#F8FAFC');
      doc.fillColor('#EA580C').font(boldFont).fontSize(11)
        .text(shapeArabicForPdf(label), doc.page.width - 210, y + 10, { align: 'right', width: 155 });
      doc.fillColor('#0F172A').font(regularFont).fontSize(11)
        .text(shapeArabicForPdf(val), 52, y + 10, { align: 'left', width: doc.page.width - 270 });
      y += 44;
    }

    y += 8;
    doc.fillColor('#EA580C').font(boldFont).fontSize(12)
      .text(shapeArabicForPdf('وصف ومواصفات الباقة:'), 40, y, { align: 'right', width: doc.page.width - 80 });
    y += 22;

    doc.roundedRect(40, y, doc.page.width - 80, 180, 8).fill('#FFF7ED');
    doc.fillColor('#1E293B').font(regularFont).fontSize(10.5)
      .text(shapeArabicForPdf(ev.description || '-'), 54, y + 14, { align: 'right', width: doc.page.width - 108, lineGap: 5 });

    doc.fillColor('#64748B').font(regularFont).fontSize(9.5)
      .text(shapeArabicForPdf('تم إصدار هذا المستند تلقائياً من منصة Layalin'), 40, doc.page.height - 62, { align: 'center', width: doc.page.width - 80 });

    doc.end();
  });
}

const CRM_STATUS_ENGLISH_MAP = {
  pending: 'Pending / Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled'
};

const CRM_PRIORITY_ENGLISH_MAP = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent'
};

const CRM_WEEK_DAY_ENGLISH_MAP = {
  S1: 'Sat',
  S2: 'Sun',
  M: 'Mon',
  T: 'Tue',
  W: 'Wed',
  R: 'Thu',
  F: 'Fri'
};

function translateCrmTimeToEnglish(rawTime) {
  const clean = String(rawTime || '').trim();
  if (!clean) return '-';
  return clean
    .replace(/نصف يوم صباحاً/g, 'Half Day Morning')
    .replace(/نصف يوم مساءً/g, 'Half Day Evening')
    .replace(/يوم كامل/g, 'Full Day')
    .replace(/صباحاً/g, 'AM')
    .replace(/ظهراً/g, 'PM')
    .replace(/عصراً/g, 'PM')
    .replace(/مساءً/g, 'PM')
    .replace(/ليلاً/g, 'PM')
    .replace(/\bص\b/g, 'AM')
    .replace(/\bم\b/g, 'PM');
}

function formatCrmTaskEnglishData(task) {
  const statusLabel = CRM_STATUS_ENGLISH_MAP[task.status] || String(task.status || 'Pending');
  const priorityLabel = CRM_PRIORITY_ENGLISH_MAP[task.priority] || String(task.priority || 'Normal');
  const approvalLabel = task.approved_by_management ? 'Approved' : 'Pending Approval';
  const timeDisplay = task.scheduled_time ? translateCrmTimeToEnglish(task.scheduled_time) : '';
  const dateDisplay = timeDisplay
    ? `${task.scheduled_date || '-'} | ${timeDisplay}`
    : String(task.scheduled_date || '-');

  const rows = [
    ['Customer / Company', task.customer_name || '-'],
    ['Mobile Number', task.contact_number || '-'],
    ['Area', task.area || '-'],
    ['Venue / Workplace', task.workplace || '-'],
    ['Category', task.category || '-'],
    ['Sales Agent (Staff)', task.assigned_staff_name || 'Unassigned'],
    ['Created By (Manager)', task.manager_name || 'Management'],
    ['Scheduled Date & Time', dateDisplay],
    ['Status & Priority', `${statusLabel} (${priorityLabel})`],
    ['Management Approval', `${approvalLabel} | Meetings: ${Number(task.meetings_count || 0)}`]
  ];

  const details = [
    `Next Move / Task: ${task.next_move || '-'}`
  ];
  if (task.last_comment) {
    details.push(`Last Comment: ${task.last_comment}`);
  }
  if (task.partner_1) {
    details.push(`Ref / Equipment 1: ${task.partner_1}`);
  }
  if (task.partner_2) {
    details.push(`Ref / Equipment 2: ${task.partner_2}`);
  }

  const ws = task.week_schedule && typeof task.week_schedule === 'object' ? task.week_schedule : {};
  const wsEntries = Object.entries(ws).sort(([a], [b]) => a.localeCompare(b));
  for (const [key, val] of wsEntries) {
    const match = /^w(\d+)_([SMTRWF][12]?)$/.exec(key);
    if (!match || !val || !val.time) continue;
    const weekNum = match[1];
    const dayLabel = CRM_WEEK_DAY_ENGLISH_MAP[match[2]] || match[2];
    details.push(`Week ${weekNum} (${dayLabel}): ${translateCrmTimeToEnglish(val.time)}`);
  }

  return {
    title: 'Layalin — CRM Task Report',
    subtitle: `CRM Code: ${task.customer_code || '-'}`,
    rows,
    details
  };
}

async function buildCrmTaskSummaryPdf(task) {
  const summary = formatCrmTaskEnglishData(task);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const { regularFont, boldFont } = registerArabicFonts(doc);

    doc.rect(24, 24, doc.page.width - 48, doc.page.height - 48).lineWidth(1.5).stroke('#F97316');
    doc.rect(32, 32, doc.page.width - 64, 72).fill('#0B0912');
    if (fs.existsSync(LAYALIN_LOGO_PATH)) {
      doc.image(LAYALIN_LOGO_PATH, 44, 42, { width: 52, height: 52 });
    }

    doc.fillColor('#FFFFFF').font(boldFont).fontSize(19)
      .text(summary.title, 40, 46, { align: 'center', width: doc.page.width - 80 });
    doc.fillColor('#FDBA74').font(regularFont).fontSize(11)
      .text(summary.subtitle, 40, 74, { align: 'center', width: doc.page.width - 80 });

    let y = 120;
    for (const [label, val] of summary.rows) {
      doc.roundedRect(40, y, doc.page.width - 80, 30, 6).fill('#F8FAFC');
      doc.fillColor('#C2410C').font(boldFont).fontSize(10)
        .text(label, 54, y + 8, { align: 'left', width: 165 });
      doc.fillColor('#0F172A').font(regularFont).fontSize(10)
        .text(shapeArabicForPdf(val), 224, y + 8, { align: 'left', width: doc.page.width - 278 });
      y += 35;
    }

    y += 10;
    doc.fillColor('#C2410C').font(boldFont).fontSize(12)
      .text('Task Details, Notes & Week Schedule:', 40, y, { align: 'left', width: doc.page.width - 80 });
    y += 20;

    const boxHeight = Math.max(120, doc.page.height - y - 82);
    doc.roundedRect(40, y, doc.page.width - 80, boxHeight, 8).fill('#FFF7ED');
    let lineY = y + 14;
    for (const item of summary.details) {
      if (lineY > y + boxHeight - 24) break;
      doc.fillColor('#1E293B').font(regularFont).fontSize(10)
        .text(`• ${shapeArabicForPdf(item)}`, 54, lineY, { align: 'left', width: doc.page.width - 108, lineGap: 3 });
      lineY = doc.y + 5;
    }

    doc.fillColor('#64748B').font(regularFont).fontSize(9.5)
      .text('Generated automatically by Layalin CRM Platform', 40, doc.page.height - 56, { align: 'center', width: doc.page.width - 80 });

    doc.end();
  });
}

module.exports = {
  buildGuestPassPdf,
  buildBookingSummaryPdf,
  buildOfferSummaryPdf,
  buildCrmTaskSummaryPdf,
  formatBookingSummaryEnglishData,
  formatCrmTaskEnglishData,
  shapeArabicForPdf
};
