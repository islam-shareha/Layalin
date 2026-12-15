'use strict';

const fs = require('node:fs');
const path = require('node:path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const bidi = require('bidi-js')();

const LAYALIN_LOGO_PATH = path.join(__dirname, '..', 'public', 'images', 'layalin-logo.jpg');

// A slim repeat of the brand band for the pages that follow the first one, so a
// long document carries the LAYALIN mark on every page instead of only page 1.
function drawContinuationBand(doc, title, fonts) {
  const boldFont = (fonts && fonts.boldFont) || 'Helvetica-Bold';
  const regularFont = (fonts && fonts.regularFont) || 'Helvetica';
  doc.rect(32, 32, doc.page.width - 64, 56).fill('#0B0912');
  if (fs.existsSync(LAYALIN_LOGO_PATH)) {
    doc.image(LAYALIN_LOGO_PATH, 44, 40, { width: 40, height: 40 });
  }
  doc.fillColor('#FFFFFF').font(boldFont).fontSize(13)
    .text(title, 96, 45, { align: 'left', width: doc.page.width - 168 });
  doc.fillColor('#FDBA74').font(regularFont).fontSize(9)
    .text('Continued', 96, 64, { align: 'left', width: doc.page.width - 168 });
  return 106;
}

const TAHOMA_FONT = 'C:\\Windows\\Fonts\\tahoma.ttf';
const TAHOMA_BOLD_FONT = 'C:\\Windows\\Fonts\\tahomabd.ttf';

// Tahoma is the font the Arabic layout was tuned on and it ships with Windows. On a
// machine without it (a Linux server, a container) the document would fall back to
// Helvetica and the Arabic would come out unreadable, so try Arabic-capable fonts next.
const ARABIC_FONT_CANDIDATES = [
  TAHOMA_FONT,
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf'
];
const ARABIC_BOLD_FONT_CANDIDATES = [
  TAHOMA_BOLD_FONT,
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf'
];

function firstExistingFont(candidates) {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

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

// The pass prints dates the way an Egyptian reader expects them (day first),
// while the database hands us ISO. Any other shape is left alone.
function formatPassDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value == null ? '' : value).trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : String(value == null ? '' : value);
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

    const { regularFont, boldFont } = registerArabicFonts(doc);

    // Border card
    doc.rect(18, 18, doc.page.width - 36, doc.page.height - 36).lineWidth(1.5).stroke('#1B4D3E');
    doc.rect(24, 24, doc.page.width - 48, 56).fill('#1B4D3E');
    if (fs.existsSync(LAYALIN_LOGO_PATH)) {
      doc.image(LAYALIN_LOGO_PATH, 32, 30, { width: 44, height: 44 });
    }

    doc.fillColor('#FFFFFF').font(boldFont).fontSize(17)
      .text('Layalin Event Booking', 84, 34, { align: 'center', width: doc.page.width - 136 });

    doc.font(regularFont).fontSize(10)
      .text('Personal Digital Invitation Pass', 32, 58, { align: 'center', width: doc.page.width - 64 });

    doc.fillColor('#B8862D').font(boldFont).fontSize(11)
      .text('Guest Name', 36, 98, { align: 'center', width: doc.page.width - 72 });

    // The guest name is Arabic and can be long, so it is laid out word by word
    // and everything under it moves down when it needs a second line.
    doc.fillColor('#16211E').font(boldFont).fontSize(20);
    const nameY = 116;
    const nameHeight = measureValue(doc, passData.guestName, doc.page.width - 72, 2);
    drawValue(doc, passData.guestName, 36, nameY, doc.page.width - 72, 2, 'center');

    // QR Image centered
    const qrSize = 180;
    const qrX = (doc.page.width - qrSize) / 2;
    const qrY = Math.max(152, nameY + nameHeight + 10);
    const shift = qrY - 152;
    doc.image(qrPng, qrX, qrY, { width: qrSize, height: qrSize });

    doc.fillColor('#16211E').font('Courier-Bold').fontSize(11)
      .text(String(passData.qrToken), 36, 340 + shift, { align: 'center', width: doc.page.width - 72 });

    // Event details box. Each line is laid out word by word, so the spaces
    // between Arabic words survive, and the box grows with the text so a long
    // venue or customer name wraps inside it instead of running off the card.
    const innerX = 48;
    const innerW = doc.page.width - 96;
    const lineGap = 2;

    doc.font(boldFont).fontSize(13);
    const titleHeight = measureValue(doc, passData.partyTitle, innerW, lineGap);
    doc.font(regularFont).fontSize(10.5);
    const detailTexts = [
      `Venue: ${passData.venueName}`,
      `Date: ${formatPassDate(passData.requestedDate)} | ${passData.timeSlot}`,
      `Booking Code: ${passData.bookingCode}`,
      `Booked By: ${passData.customerName}`
    ];
    const detailHeights = detailTexts.map((line) => measureValue(doc, line, innerW, lineGap));
    const detailGap = 5;
    const detailsHeight = detailHeights.reduce((a, b) => a + b, 0) + (detailTexts.length - 1) * detailGap;

    const boxTop = 368 + shift;
    const boxHeight = 14 + titleHeight + 10 + detailsHeight + 12;
    doc.roundedRect(36, boxTop, doc.page.width - 72, boxHeight, 8).fill('#F7F4EE');

    doc.fillColor('#16211E').font(boldFont).fontSize(13);
    drawValue(doc, passData.partyTitle, innerX, boxTop + 14, innerW, lineGap, 'center');

    doc.fillColor('#33403C').font(regularFont).fontSize(10.5);
    let detailY = boxTop + 14 + titleHeight + 10;
    detailTexts.forEach((line, i) => {
      drawValue(doc, line, innerX, detailY, innerW, lineGap, 'center');
      detailY += detailHeights[i] + detailGap;
    });

    doc.fillColor('#55635E').font(regularFont).fontSize(9)
      .text('Please present this QR code at the gate for verification.', 36, boxTop + boxHeight + 16, { align: 'center', width: doc.page.width - 72 });

    doc.end();
  });
}

function registerArabicFonts(doc) {
  const regularPath = firstExistingFont(ARABIC_FONT_CANDIDATES);
  const boldPath = firstExistingFont(ARABIC_BOLD_FONT_CANDIDATES);
  if (regularPath) doc.registerFont('ArRegular', regularPath);
  if (boldPath) doc.registerFont('ArBold', boldPath);
  const regularFont = regularPath ? 'ArRegular' : 'Helvetica';
  const boldFont = boldPath ? 'ArBold' : regularFont;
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

// Word-by-word layout for values that contain Arabic. pdfkit wraps a whole
// shaped string in the wrong order and drops spaces between Arabic words, so
// each word is shaped and placed on its own: words run right to left inside a
// line, lines run top to bottom, and the block stays left-aligned in its cell.
const ARABIC_RE = /[\u0600-\u06FF]/;

// A word without Arabic letters (a time, a number, "(5:00") sits inside a right
// to left line, so its brackets must swap sides and glyphs.
function shapeWordForMixedLine(word) {
  const swap = (t) => t.replace(/[()\[\]]/g, (c) => ({ '(': ')', ')': '(', '[': ']', ']': '[' }[c]));
  const m = /^([(\[]*)(.*?)([)\]]*)$/.exec(word);
  if (ARABIC_RE.test(m[2])) {
    // pdfkit mirrors brackets itself next to Arabic letters: only reorder them.
    return m[3] + shapeArabicForPdf(m[2]) + m[1];
  }
  return swap(m[3]) + m[2] + swap(m[1]);
}

function layoutMixedText(doc, text, width, lineGap) {
  const words = String(text == null ? '' : text).split(/\s+/).filter(Boolean);
  const spaceW = doc.widthOfString(' ');
  const lineHeight = doc.currentLineHeight() + lineGap;
  const lines = [];
  let current = [];
  let currentW = 0;
  for (const word of words) {
    const shaped = shapeWordForMixedLine(word);
    const w = doc.widthOfString(shaped);
    const extra = current.length ? spaceW : 0;
    if (current.length && currentW + extra + w > width) {
      lines.push({ words: current, width: currentW });
      current = [];
      currentW = 0;
    }
    currentW += (current.length ? spaceW : 0) + w;
    current.push({ shaped, w });
  }
  if (current.length) lines.push({ words: current, width: currentW });
  return { lines, spaceW, lineHeight, height: Math.max(lines.length, 1) * lineHeight - lineGap };
}

function measureValue(doc, text, width, lineGap) {
  if (!ARABIC_RE.test(String(text))) return doc.heightOfString(String(text), { width, lineGap });
  return layoutMixedText(doc, text, width, lineGap).height;
}

function drawValue(doc, text, x, y, width, lineGap, align = 'left') {
  if (!ARABIC_RE.test(String(text))) {
    doc.text(String(text), x, y, { align, width, lineGap });
    return;
  }
  const layout = layoutMixedText(doc, text, width, lineGap);
  layout.lines.forEach((line, i) => {
    let cursor = align === 'right' ? x + width : align === 'center' ? x + (width + line.width) / 2 : x + line.width;
    const top = y + i * layout.lineHeight;
    for (const word of line.words) {
      cursor -= word.w;
      doc.text(word.shaped, cursor, top, { lineBreak: false });
      cursor -= layout.spaceW;
    }
  });
}

const SLOT_NAME_ENGLISH_MAP = {
  'ليلية': 'Night',
  'مسائية': 'Evening',
  'صباحية': 'Morning',
  'ظهرية': 'Afternoon'
};

// "مسائية (5:00م - 10:00م)" -> "Evening (5:00 PM - 10:00 PM)"
function formatBookingSlotEnglish(slot) {
  let text = String(slot || '').trim();
  for (const [ar, en] of Object.entries(SLOT_NAME_ENGLISH_MAP)) {
    text = text.split(ar).join(en);
  }
  text = text
    .replace(/(\d)\s*ص(?![\u0600-\u06FF])/g, '$1 AM')
    .replace(/(\d)\s*م(?![\u0600-\u06FF])/g, '$1 PM')
    .replace(/(?<![\u0600-\u06FF])ص(?![\u0600-\u06FF])/g, 'AM')
    .replace(/(?<![\u0600-\u06FF])م(?![\u0600-\u06FF])/g, 'PM');
  return text.replace(/\s+/g, ' ').replace(/\s*-\s*/g, ' - ').replace(/\( /g, '(').replace(/ \)/g, ')');
}

const DEPOSIT_METHOD_ENGLISH = {
  cash: 'Cash',
  instapay: 'InstaPay',
  vodafone_cash: 'Vodafone Cash',
  bank_transfer: 'Bank Transfer',
  card: 'Card',
  other: 'Other'
};

function formatBookingSummaryEnglishData(booking) {
  const isCustom = booking.booking_type === 'custom';
  const statusMap = {
    approved: 'Approved',
    rejected: 'Rejected',
    pending_manager: 'Pending Management Review',
    draft: 'Draft — not saved yet'
  };
  const statusLabel = statusMap[booking.status] || String(booking.status || 'Pending');
  const venueDisplay = booking.venue_name || booking.custom_venue || 'Not Specified';
  // Name and phone are separate rows so Arabic text, digits and brackets never
  // share one text run. The package name is listed in the details table.
  const clientDisplay = booking.customer_name || 'Walk-in Client';
  const bookingTypeLabel = isCustom ? 'Custom Request' : 'Package Booking';
  const slotEnglish = booking.time_slot ? formatBookingSlotEnglish(booking.time_slot) : '';
  const dateDisplay = slotEnglish
    ? `${booking.requested_date || '-'} | ${slotEnglish}`
    : String(booking.requested_date || '-');

  const rows = [
    ['Event / Party Title', booking.party_title || '-'],
    ['Client', clientDisplay],
    ...(booking.customer_phone ? [['Client Phone', String(booking.customer_phone)]] : []),
    ['Booking Type', bookingTypeLabel],
    ['Venue / Hall', venueDisplay],
    ['Date & Time', dateDisplay],
    ['Guest Count', `${Number(booking.guest_count || 0)} Guests`],
    ['Status', statusLabel],
    ['Total Estimated Price', `${Number(booking.total_price || 0).toLocaleString('en-US')} EGP`],
    ...(Number(booking.deposit_amount || 0) > 0
      ? [
        ['Deposit Paid', `${Number(booking.deposit_amount).toLocaleString('en-US')} EGP${booking.deposit_method ? ` (${DEPOSIT_METHOD_ENGLISH[booking.deposit_method] || booking.deposit_method})` : ''}`],
        ['Remaining Balance', `${Math.max(0, Number(booking.total_price || 0) - Number(booking.deposit_amount)).toLocaleString('en-US')} EGP`]
      ]
      : [])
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

  // Two-column version of selectedItems: "Label: value" becomes [label, value].
  const detailRows = selectedItems.map((item) => {
    const idx = item.indexOf(': ');
    if (idx > 0 && idx <= 40) return [item.slice(0, idx), item.slice(idx + 2)];
    return ['Item', item];
  });

  return {
    title: 'Layalin — Booking Summary',
    subtitle: booking.status === 'draft'
      ? 'Draft Preview — not saved yet'
      : `Booking Code: ${booking.booking_code || '-'}`,
    rows,
    selectedItems,
    detailRows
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

    const contentLeft = 40;
    const contentWidth = doc.page.width - 80;
    const labelX = 54;
    const labelWidth = 158;
    const valueX = 224;
    const valueWidth = doc.page.width - 278;
    const pageLimit = () => doc.page.height - 62;

    const startContinuationPage = () => {
      doc.addPage();
      doc.rect(24, 24, doc.page.width - 48, doc.page.height - 48).lineWidth(1.5).stroke('#F97316');
      return drawContinuationBand(doc, summary.title, { boldFont, regularFont });
    };

    // One label | value row. Label and value are separate cells; the row grows
    // with wrapped text and moves to a new page when it does not fit.
    const drawRow = (label, value, atY, onNewPage) => {
      doc.font(regularFont).fontSize(10.5);
      const valueHeight = measureValue(doc, value, valueWidth, 3);
      const rowHeight = Math.max(32, Math.ceil(valueHeight) + 18);
      let top = atY;
      if (top + rowHeight > pageLimit()) {
        top = startContinuationPage();
        if (onNewPage) top = onNewPage(top);
      }
      doc.roundedRect(contentLeft, top, contentWidth, rowHeight, 6).fill('#F8FAFC');
      doc.fillColor('#C2410C').font(boldFont).fontSize(10.5)
        .text(label, labelX, top + 9, { align: 'left', width: labelWidth });
      doc.fillColor('#0F172A').font(regularFont).fontSize(10.5);
      drawValue(doc, value, valueX, top + 9, valueWidth, 3);
      return top + rowHeight + 5;
    };

    let y = 124;
    for (const [label, val] of summary.rows) {
      y = drawRow(label, val, y);
    }

    y += 8;
    if (y + 80 > pageLimit()) y = startContinuationPage();
    doc.fillColor('#C2410C').font(boldFont).fontSize(12)
      .text('Selected Options & Details:', contentLeft, y, { align: 'left', width: contentWidth });
    y += 20;
    for (const [label, val] of summary.detailRows) {
      y = drawRow(label, val, y, (top) => {
        doc.fillColor('#C2410C').font(boldFont).fontSize(12)
          .text('Selected Options & Details (continued):', contentLeft, top, { align: 'left', width: contentWidth });
        return top + 20;
      });
    }

    doc.fillColor('#64748B').font(regularFont).fontSize(9.5)
      .text('Generated automatically by Layalin Booking Platform', 40, doc.page.height - 56, { align: 'center', width: doc.page.width - 80 });

    doc.end();
  });
}

async function buildOfferSummaryPdf(ev, options) {
  const isDraft = Boolean(options && options.draft);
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

    doc.fillColor('#FFFFFF').font(boldFont).fontSize(16)
      .text('Package / Event Offer — Layalin', 104, 48, { align: 'center', width: doc.page.width - 208 });
    doc.fillColor('#FDBA74').font(regularFont).fontSize(11);
    drawValue(doc, ev.category || 'Package Offer', 120, 74, doc.page.width - 240, 0, 'center');

    let y = 128;
    const rows = [
      ['Offer Name', ev.title || '-'],
      ['Venue / Hall', ev.venue_name || '-'],
      ['Category', ev.category || '-'],
      ['Max Capacity', `${ev.capacity || 0} Guests`],
      ['Chairs Count', `${ev.chairs_count || 0} Chairs`],
      ['Time Slot', formatBookingSlotEnglish(ev.time_slot) || 'By Agreement'],
      ['Photography Price', `${Number(ev.photography_price || 0).toLocaleString('en-US')} EGP`],
      ['Base Offer Price', `${Number(ev.price || 0).toLocaleString('en-US')} EGP`]
    ];

    for (const [label, val] of rows) {
      doc.roundedRect(40, y, doc.page.width - 80, 36, 6).fill('#F8FAFC');
      doc.fillColor('#EA580C').font(boldFont).fontSize(11)
        .text(label, 54, y + 10, { align: 'left', width: 155 });
      doc.fillColor('#0F172A').font(regularFont).fontSize(11);
      drawValue(doc, val, 220, y + 10, doc.page.width - 274, 0, 'left');
      y += 44;
    }

    y += 8;
    doc.fillColor('#EA580C').font(boldFont).fontSize(12)
      .text('Package Description & Specs:', 40, y, { align: 'left', width: doc.page.width - 80 });
    y += 22;

    doc.roundedRect(40, y, doc.page.width - 80, 180, 8).fill('#FFF7ED');
    doc.fillColor('#1E293B').font(regularFont).fontSize(10.5);
    drawValue(doc, ev.description || '-', 54, y + 14, doc.page.width - 108, 5, 'left');

    doc.fillColor('#64748B').font(regularFont).fontSize(9.5)
      .text('Generated automatically by Layalin Booking Platform', 40, doc.page.height - 62, { align: 'center', width: doc.page.width - 80 });
    if (isDraft) {
      doc.fillColor('#B45309').font(boldFont).fontSize(10)
        .text('DRAFT — Offer not saved yet', 40, doc.page.height - 80, { align: 'center', width: doc.page.width - 80 });
    }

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
  S: 'Sat',
  M: 'Mon',
  T: 'Tue',
  W: 'Wed',
  R: 'Thu',
  F: 'Fri'
};

// Saturday first, like the sheet's own week columns.
const CRM_WEEK_DAY_ORDER = { S: 1, S1: 1, S2: 2, M: 3, T: 4, W: 5, R: 6, F: 7 };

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
    .replace(/(?<![\u0600-\u06FF])ص(?![\u0600-\u06FF])/g, 'AM')
    .replace(/(?<![\u0600-\u06FF])م(?![\u0600-\u06FF])/g, 'PM');
}

// A stored cell often reads like "11-1" or "12-2". Show it as a readable range
// without inventing AM/PM that the data does not carry.
function formatCrmClockRange(value) {
  const clean = String(value == null ? '' : value).trim();
  const match = /^(\d{1,2})(?::([0-5]\d))?\s*(?:-|\u2013|\u2014|to)\s*(\d{1,2})(?::([0-5]\d))?\s*(AM|PM|\u0635|\u0645)?$/i.exec(clean);
  if (!match) return clean;
  const clock = (hour, minutes) => `${Number(hour)}:${minutes || '00'}`;
  const range = `${clock(match[1], match[2])} \u2013 ${clock(match[3], match[4])}`;
  const suffix = match[5] ? match[5].toUpperCase() : '';
  if (!suffix) return range;
  return `${range} ${suffix === '\u0635' ? 'AM' : suffix === '\u0645' ? 'PM' : suffix}`;
}

function formatCrmTimeToEnglish(rawTime) {
  return formatCrmClockRange(translateCrmTimeToEnglish(rawTime));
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
  const requiredEquipment = [task.partner_1, task.partner_2].filter(Boolean).join(' · ');
  if (requiredEquipment) {
    details.push(`Required Equipment: ${requiredEquipment}`);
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

  // The PDF prints these as two-column tables: an Arabic value never shares a
  // text run with its English label.
  const detailRows = [
    ['Next Move / Task', task.next_move || ''],
    ['Last Comment', task.last_comment || ''],
    ['Required Equipment', [task.partner_1, task.partner_2].filter(Boolean).join(' · ')]
  ].filter(([, value]) => String(value || '').trim() !== '');

  const weekRows = Object.entries(ws)
    .map(([key, val]) => {
      const match = /^w(\d+)_([SMTRWF][12]?)$/.exec(key);
      if (!match || !val || !val.time) return null;
      return {
        weekNumber: Number(match[1]),
        dayOrder: CRM_WEEK_DAY_ORDER[match[2]] || 99,
        week: `Week ${Number(match[1])}`,
        day: CRM_WEEK_DAY_ENGLISH_MAP[match[2]] || match[2],
        time: formatCrmTimeToEnglish(val.time)
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.weekNumber - b.weekNumber || a.dayOrder - b.dayOrder);

  return {
    title: 'Layalin — CRM Task Report',
    subtitle: `CRM Code: ${task.customer_code || '-'}`,
    rows,
    details,
    detailRows,
    weekRows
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
      doc.fillColor('#0F172A').font(regularFont).fontSize(10);
      drawValue(doc, val, 224, y + 8, doc.page.width - 278, 0);
      y += 35;
    }

    const contentLeft = 40;
    const contentWidth = doc.page.width - 80;
    const labelX = 54;
    const labelWidth = 158;
    const valueX = 224;
    const valueWidth = doc.page.width - 278;
    const pageLimit = () => doc.page.height - 62;

    const startContinuationPage = () => {
      doc.addPage();
      doc.rect(24, 24, doc.page.width - 48, doc.page.height - 48).lineWidth(1.5).stroke('#F97316');
      return drawContinuationBand(doc, summary.title, { boldFont, regularFont });
    };

    const ensureSpace = (atY, needed) => (atY + needed <= pageLimit() ? atY : startContinuationPage());

    const sectionTitle = (text, atY) => {
      doc.fillColor('#C2410C').font(boldFont).fontSize(12)
        .text(text, contentLeft, atY, { align: 'left', width: contentWidth });
      return atY + 20;
    };

    y += 10;

    if (summary.detailRows.length > 0) {
      y = ensureSpace(y, 80);
      y = sectionTitle('Task Details & Notes:', y);
      for (const [label, value] of summary.detailRows) {
        doc.font(regularFont).fontSize(10);
        const valueHeight = measureValue(doc, value, valueWidth, 3);
        const rowHeight = Math.max(30, Math.ceil(valueHeight) + 16);
        if (y + rowHeight > pageLimit()) {
          y = startContinuationPage();
        }
        doc.roundedRect(contentLeft, y, contentWidth, rowHeight, 6).fill('#F8FAFC');
        doc.fillColor('#C2410C').font(boldFont).fontSize(10)
          .text(label, labelX, y + 8, { align: 'left', width: labelWidth });
        doc.fillColor('#0F172A').font(regularFont).fontSize(10);
        drawValue(doc, value, valueX, y + 8, valueWidth, 3);
        y += rowHeight + 5;
      }
    }

    if (summary.weekRows.length > 0) {
      y = ensureSpace(y + 8, 76);
      y = sectionTitle('Week Schedule:', y);
      const colWeek = { x: labelX, width: 90 };
      const colDay = { x: labelX + 100, width: 90 };
      const colTime = { x: labelX + 200, width: doc.page.width - 108 - 200 };
      const drawWeekHeader = (atY) => {
        doc.roundedRect(contentLeft, atY, contentWidth, 24, 6).fill('#0B0912');
        doc.fillColor('#FDBA74').font(boldFont).fontSize(9.5);
        doc.text('Week', colWeek.x, atY + 8, { align: 'left', width: colWeek.width });
        doc.text('Day', colDay.x, atY + 8, { align: 'left', width: colDay.width });
        doc.text('Time', colTime.x, atY + 8, { align: 'left', width: colTime.width });
        return atY + 26;
      };
      y = drawWeekHeader(y);
      for (const entry of summary.weekRows) {
        if (y + 24 > pageLimit()) {
          y = startContinuationPage();
          y = drawWeekHeader(y);
        }
        doc.roundedRect(contentLeft, y, contentWidth, 24, 4).fill('#F8FAFC');
        doc.fillColor('#475569').font(regularFont).fontSize(10);
        doc.text(entry.week, colWeek.x, y + 7, { align: 'left', width: colWeek.width });
        doc.text(entry.day, colDay.x, y + 7, { align: 'left', width: colDay.width });
        doc.fillColor('#0F172A').font(boldFont).fontSize(10);
        doc.text(entry.time, colTime.x, y + 7, { align: 'left', width: colTime.width });
        y += 26;
      }
    }

    doc.fillColor('#64748B').font(regularFont).fontSize(9.5)
      .text('Generated automatically by Layalin CRM Platform', 40, doc.page.height - 56, { align: 'center', width: doc.page.width - 80 });

    doc.end();
  });
}

async function buildTableReportPdf({ title, subtitle = '', headers = [], rows = [] }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const { regularFont, boldFont } = registerArabicFonts(doc);
    const pageW = doc.page.width - 56;
    const colCount = Math.max(1, headers.length);
    const colW = pageW / colCount;
    const headerBarH = 34;

    const drawHeader = () => {
      doc.rect(28, 24, pageW, 56).fill('#0B0912');
      if (fs.existsSync(LAYALIN_LOGO_PATH)) {
        doc.image(LAYALIN_LOGO_PATH, 38, 31, { width: 42, height: 42 });
      }
      doc.fillColor('#FFFFFF').font(boldFont).fontSize(12)
        .text('LAYALIN', 88, 37, { lineBreak: false });
      doc.fillColor('#FDBA74').font(regularFont).fontSize(8.5)
        .text('Party & Event Booking', 88, 53, { lineBreak: false });

      doc.fillColor('#FFFFFF').font(boldFont).fontSize(13);
      drawValue(doc, title, 220, 31, pageW - 204, 2, 'right');
      if (subtitle) {
        doc.fillColor('#FDBA74').font(regularFont).fontSize(9.5);
        drawValue(doc, subtitle, 220, 52, pageW - 204, 2, 'right');
      }

      const y = 88;
      doc.rect(28, y, pageW, headerBarH).fill('#1B4D3E');
      doc.fillColor('#FFFFFF').font(boldFont).fontSize(7.5);
      headers.forEach((h, idx) => {
        const x = 28 + idx * colW;
        const textH = measureValue(doc, String(h), colW - 8, 2);
        const topPad = Math.max(4, (headerBarH - textH) / 2);
        drawValue(doc, String(h), x + 4, y + topPad, colW - 8, 2, 'center');
      });
      return y + headerBarH + 2;
    };

    let y = drawHeader();
    if (!rows.length) {
      doc.fillColor('#475569').font(regularFont).fontSize(10.5)
        .text('No records found for this period.', 28, y + 18, { align: 'center', width: pageW });
      doc.end();
      return;
    }

    rows.forEach((row, rIdx) => {
      doc.font(regularFont).fontSize(7.5);
      let rowH = 22;
      row.forEach((cell) => {
        const str = cell == null ? '' : String(cell);
        if (str) {
          const h = measureValue(doc, str, colW - 8, 2) + 10;
          if (h > rowH) rowH = Math.min(54, h);
        }
      });

      if (y + rowH > doc.page.height - 36) {
        doc.addPage();
        y = drawHeader();
      }
      if (rIdx % 2 === 1) {
        doc.rect(28, y, pageW, rowH).fill('#F8FAFC');
      }
      doc.rect(28, y, pageW, rowH).lineWidth(0.4).stroke('#E2E8F0');

      row.forEach((cell, idx) => {
        const x = 28 + idx * colW;
        const str = cell == null ? '' : String(cell);
        doc.fillColor('#0F172A').font(regularFont).fontSize(7.5);
        drawValue(doc, str, x + 4, y + 5, colW - 8, 2, 'center');
      });
      y += rowH;
    });

    doc.end();
  });
}

module.exports = {
  buildGuestPassPdf,
  buildBookingSummaryPdf,
  buildOfferSummaryPdf,
  buildCrmTaskSummaryPdf,
  buildTableReportPdf,
  formatBookingSummaryEnglishData,
  formatCrmTaskEnglishData,
  shapeArabicForPdf,
  registerArabicFonts
};
