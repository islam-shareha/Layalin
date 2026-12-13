'use strict';

/**
 * Royal Gate catalogue: venues, equipment, coffee breaks and business menu.
 *
 * Every number here comes from the 2026 price lists the manager uploaded. The
 * tables are seeded from db/schema.sql and the manager can change any price
 * afterwards, so nothing is hardcoded in the quote math below.
 *
 * Deliberately absent: hotel room rates per night and the hotel reservation
 * method. Those were excluded from the catalogue on request.
 */

const VAT_KEY = 'vat_rate';

const TIER_RATES = {
  pkg450: 450,
  pkg650: 650
};

const TIER_LABELS = {
  pkg450: { ar: 'باقة اجتماعات 450 ج.م للفرد', en: 'Meeting package at 450 EGP per person' },
  pkg650: { ar: 'باقة اجتماعات 650 ج.م للفرد', en: 'Meeting package at 650 EGP per person' }
};

const DAY_LABELS = {
  half: { ar: 'نصف يوم', en: 'Half day' },
  full: { ar: 'يوم كامل', en: 'Full day' }
};

function money(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

async function loadCatalog(pool) {
  const [venues, items, settings] = await Promise.all([
    pool.query(
      `SELECT * FROM rg_venues WHERE is_active ORDER BY sort_order, id`
    ),
    pool.query(
      `SELECT * FROM rg_items WHERE is_active ORDER BY category, sort_order, id`
    ),
    pool.query('SELECT * FROM rg_settings WHERE id = 1')
  ]);

  const row = settings.rows[0] || {};
  return {
    venues: venues.rows,
    items: items.rows,
    settings: {
      vatRate: money(row.vat_rate === undefined || row.vat_rate === null ? 14 : row.vat_rate),
      depositPercent: money(row.deposit_percent === undefined || row.deposit_percent === null ? 50 : row.deposit_percent),
      termsAr: row.terms_ar || '',
      termsEn: row.terms_en || ''
    }
  };
}

function venueChargeFor(venue, dayType, tier) {
  if (!venue) return { amount: 0, free: false, available: false };
  if (tier === 'pkg450' || tier === 'pkg650') {
    const free = tier === 'pkg450' ? venue.pkg450_free : venue.pkg650_free;
    const half = money(tier === 'pkg450' ? venue.pkg450_half : venue.pkg650_half);
    const full = money(tier === 'pkg450' ? venue.pkg450_full : venue.pkg650_full);
    if (free) return { amount: 0, free: true, available: true };
    const amount = dayType === 'full' ? full : half;
    return { amount, free: false, available: amount > 0 };
  }
  const half = money(venue.price_half_day);
  const full = money(venue.price_full_day);
  const amount = dayType === 'full' ? full : half;
  return { amount, free: false, available: amount > 0 };
}

/**
 * Build the quote the same way on the screen and in the PDF.
 * input: { venueId, dayType: 'half'|'full', tier: 'none'|'pkg450'|'pkg650',
 *          pax, items: [{ id, qty }] }
 */
function computeQuote(input, catalog) {
  const data = input || {};
  const dayType = data.dayType === 'full' ? 'full' : 'half';
  const tier = ['pkg450', 'pkg650'].includes(data.tier) ? data.tier : 'none';
  const pax = Math.max(0, Math.floor(money(data.pax)));
  const venueId = Number(data.venueId) || null;

  const venue = (catalog.venues || []).find((v) => Number(v.id) === venueId) || null;
  const lines = [];

  if (venue) {
    const charge = venueChargeFor(venue, dayType, tier);
    const tierPart = tier === 'none' ? '' : ` — ${TIER_LABELS[tier].ar}`;
    lines.push({
      key: 'venue',
      labelAr: `${venue.name_ar} — ${DAY_LABELS[dayType].ar}${tierPart}`,
      labelEn: `${venue.name_en} — ${DAY_LABELS[dayType].en}${tier === 'none' ? '' : ` (${TIER_LABELS[tier].en})`}`,
      qty: 1,
      unitPrice: charge.amount,
      amount: charge.amount,
      noteAr: charge.free ? 'مجاناً حسب قائمة الأسعار' : (!charge.available ? 'مش مسعّرة في القائمة لهذا الاختيار' : ''),
      noteEn: charge.free ? 'Free of charge per the price list' : (!charge.available ? 'Not priced in the list for this choice' : '')
    });
  }

  if (tier !== 'none') {
    const rate = TIER_RATES[tier];
    lines.push({
      key: 'package-tier',
      labelAr: `${TIER_LABELS[tier].ar} × ${pax} فرد`,
      labelEn: `${TIER_LABELS[tier].en} x ${pax} pax`,
      qty: pax,
      unitPrice: rate,
      amount: round2(rate * pax),
      noteAr: 'سعر الباقة للفرد زي ما هو في القائمة',
      noteEn: 'Package rate per person as printed in the list'
    });
  }

  for (const entry of data.items || []) {
    const itemId = Number(entry && entry.id);
    const qty = money(entry && entry.qty);
    if (!itemId || qty <= 0) continue;
    const item = (catalog.items || []).find((i) => Number(i.id) === itemId);
    if (!item) continue;
    const unitPrice = money(item.price);
    lines.push({
      key: `item-${item.id}`,
      itemId: item.id,
      category: item.category,
      labelAr: `${item.name_ar} × ${qty}${item.per_pax ? ' فرد' : ''}`,
      labelEn: `${item.name_en} x ${qty}${item.per_pax ? ' pax' : ''}`,
      qty,
      unitPrice,
      amount: round2(unitPrice * qty),
      noteAr: item.description_ar || '',
      noteEn: item.description_en || ''
    });
  }

  const subtotal = round2(lines.reduce((sum, line) => sum + money(line.amount), 0));
  const vatRate = money(catalog.settings && catalog.settings.vatRate);
  const vat = round2(subtotal * vatRate / 100);
  const total = round2(subtotal + vat);

  return {
    venue: venue ? { id: venue.id, nameAr: venue.name_ar, nameEn: venue.name_en } : null,
    dayType,
    tier,
    pax,
    lines,
    subtotal,
    vatRate,
    vat,
    total,
    currency: 'EGP',
    termsAr: (catalog.settings && catalog.settings.termsAr) || '',
    termsEn: (catalog.settings && catalog.settings.termsEn) || '',
    depositPercent: money(catalog.settings && catalog.settings.depositPercent)
  };
}

module.exports = {
  loadCatalog,
  computeQuote,
  venueChargeFor,
  TIER_RATES,
  VAT_KEY,
  round2,
  money
};
