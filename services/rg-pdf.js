'use strict';

/**
 * Quote PDF for the Royal Gate catalogue, in the same look as the booking and
 * offer summaries: orange frame, dark header band, label/value rows.
 *
 * The content is English and left-to-right on purpose; the catalogue's own
 * descriptions are English in the price lists, and the booking PDFs already
 * print the same way.
 */

const fs = require('node:fs');
const path = require('node:path');
const PDFDocument = require('pdfkit');
const { registerArabicFonts, shapeArabicForPdf } = require('./pdf');

const LAYALIN_LOGO_PATH = path.join(__dirname, '..', 'public', 'images', 'layalin-logo.jpg');

// The dark band that carries the mark and the document title. The quote repeats
// it on every page so the logo is not only on page 1.
function drawBrandBand(doc, title, subtitle) {
  doc.rect(32, 32, doc.page.width - 64, 74).fill('#0B0912');
  if (fs.existsSync(LAYALIN_LOGO_PATH)) {
    doc.image(LAYALIN_LOGO_PATH, 44, 42, { width: 52, height: 52 });
  }
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(18)
    .text(title, 40, 46, { align: 'center', width: doc.page.width - 80 });
  doc.fillColor('#FDBA74').font('Helvetica').fontSize(10.5)
    .text(subtitle, 40, 74, { align: 'center', width: doc.page.width - 80 });
}

function fmt(amount) {
  const n = Number(amount) || 0;
  return `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`;
}

function buildQuotePdf(quote, options) {
  const data = quote || {};
  const opts = options || {};

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // A manager's name is Arabic, and this document is otherwise Latin, so the
    // Arabic font is registered here and used for the values that need it.
    const arabic = registerArabicFonts(doc);

    const pageWidth = doc.page.width;
    const contentLeft = 40;
    const contentWidth = pageWidth - 80;
    const pageLimit = () => doc.page.height - 70;

    doc.rect(24, 24, pageWidth - 48, doc.page.height - 48).lineWidth(1.5).stroke('#F97316');
    drawBrandBand(
      doc,
      'Royal Gate — Custom Request',
      'Meeting rooms, equipment, coffee breaks and business menu · Layalin'
    );

    const startPage = () => {
      doc.addPage();
      doc.rect(24, 24, pageWidth - 48, doc.page.height - 48).lineWidth(1.5).stroke('#F97316');
      drawBrandBand(
        doc,
        'Royal Gate — Custom Request (continued)',
        'Meeting rooms, equipment, coffee breaks and business menu · Layalin'
      );
      return 122;
    };

    let y = 122;

    const drawMeta = (rows) => {
      doc.font('Helvetica').fontSize(10);
      for (const [label, value] of rows) {
        if (y + 22 > pageLimit()) y = startPage();
        doc.fillColor('#64748B').font('Helvetica').fontSize(9.5)
          .text(label, contentLeft, y, { width: 150, continued: false });
        const text = String(value);
        if (/[\u0600-\u06FF]/.test(text)) {
          doc.fillColor('#0F172A').font(arabic.regularFont).fontSize(10)
            .text(shapeArabicForPdf(text).replace(/ /g, '\u00A0'), contentLeft + 158, y, { width: contentWidth - 158 });
        } else {
          doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10)
            .text(text, contentLeft + 158, y, { width: contentWidth - 158 });
        }
        y += 20;
      }
      y += 4;
    };

    drawMeta([
      ['Reference', opts.reference || '—'],
      ['Prepared by', opts.preparedBy || '—'],
      ['Date', opts.date || new Date().toISOString().slice(0, 10)],
      ['Venue', data.venue ? data.venue.nameEn : '—'],
      ['Day type', data.dayType === 'full' ? 'Full day' : 'Half day'],
      ['Package tier', data.tier === 'pkg450' ? '450 EGP per person' : data.tier === 'pkg650' ? '650 EGP per person' : 'Without package'],
      ['Pax', String(data.pax || 0)]
    ]);

    // Table header
    if (y + 26 > pageLimit()) y = startPage();
    doc.rect(contentLeft, y, contentWidth, 22).fill('#0B0912');
    doc.fillColor('#FDBA74').font('Helvetica-Bold').fontSize(9.5);
    doc.text('Item', contentLeft + 8, y + 6, { width: contentWidth - 210 });
    doc.text('Qty', contentLeft + contentWidth - 200, y + 6, { width: 40, align: 'right' });
    doc.text('Unit', contentLeft + contentWidth - 150, y + 6, { width: 60, align: 'right' });
    doc.text('Amount', contentLeft + contentWidth - 82, y + 6, { width: 74, align: 'right' });
    y += 26;

    doc.font('Helvetica').fontSize(9.5);
    for (const line of data.lines || []) {
      const label = String(line.labelEn || '');
      const labelHeight = doc.heightOfString(label, { width: contentWidth - 220 });
      const rowHeight = Math.max(24, Math.ceil(labelHeight) + 12);
      if (y + rowHeight > pageLimit()) {
        y = startPage();
        doc.rect(contentLeft, y, contentWidth, 22).fill('#0B0912');
        doc.fillColor('#FDBA74').font('Helvetica-Bold').fontSize(9.5);
        doc.text('Item (continued)', contentLeft + 8, y + 6, { width: contentWidth - 210 });
        doc.text('Qty', contentLeft + contentWidth - 200, y + 6, { width: 40, align: 'right' });
        doc.text('Unit', contentLeft + contentWidth - 150, y + 6, { width: 60, align: 'right' });
        doc.text('Amount', contentLeft + contentWidth - 82, y + 6, { width: 74, align: 'right' });
        y += 26;
        doc.font('Helvetica').fontSize(9.5);
      }
      doc.fillColor('#0F172A').font('Helvetica').fontSize(9.5)
        .text(label, contentLeft + 8, y + 5, { width: contentWidth - 220 });
      doc.fillColor('#0F172A').fontSize(9.5)
        .text(String(line.qty), contentLeft + contentWidth - 200, y + 5, { width: 40, align: 'right' });
      doc.text(fmt(line.unitPrice), contentLeft + contentWidth - 150, y + 5, { width: 60, align: 'right' });
      doc.font('Helvetica-Bold').text(fmt(line.amount), contentLeft + contentWidth - 82, y + 5, { width: 74, align: 'right' });
      doc.font('Helvetica');
      doc.moveTo(contentLeft, y + rowHeight).lineTo(contentLeft + contentWidth, y + rowHeight)
        .lineWidth(0.5).strokeColor('#E2E8F0').stroke();
      y += rowHeight;
    }

    const totals = [
      ['Subtotal', fmt(data.subtotal)],
      [`VAT ${data.vatRate || 0}%`, fmt(data.vat)],
      ['Grand total', fmt(data.total)]
    ];
    y += 10;
    for (const [label, value] of totals) {
      if (y + 24 > pageLimit()) y = startPage();
      const strong = label === 'Grand total';
      doc.fillColor(strong ? '#C2410C' : '#475569')
        .font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 12 : 10.5)
        .text(label, contentLeft + contentWidth - 300, y, { width: 190, align: 'right' });
      doc.fillColor(strong ? '#C2410C' : '#0F172A')
        .font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 12 : 10.5)
        .text(value, contentLeft + contentWidth - 100, y, { width: 92, align: 'right' });
      y += strong ? 26 : 20;
    }

    if (data.termsEn) {
      y += 12;
      if (y + 90 > pageLimit()) y = startPage();
      doc.fillColor('#C2410C').font('Helvetica-Bold').fontSize(11)
        .text('Payment & cancellation', contentLeft, y, { width: contentWidth });
      y += 18;
      doc.fillColor('#334155').font('Helvetica').fontSize(9.5)
        .text(String(data.termsEn).replace(/\s+/g, ' ').trim(),
          contentLeft, y, { width: contentWidth, lineGap: 2 });
    }

    doc.fillColor('#64748B').font('Helvetica').fontSize(9)
      .text('Prices are subject to change due to market instability. Generated automatically by Layalin.',
        contentLeft, doc.page.height - 56, { align: 'center', width: contentWidth });

    doc.end();
  });
}

module.exports = { buildQuotePdf, fmt };
