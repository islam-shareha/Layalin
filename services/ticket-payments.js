'use strict';

/**
 * Payment provider layer for party tickets.
 *
 * Two providers share one small contract so the ticket routes never talk to a
 * provider directly:
 *
 *   createIntent({ provider, amount, currency, bookingCode, customer, description })
 *     -> { mode: 'live' | 'manual', status, providerRef, redirectUrl, instructions, raw }
 *
 * What is real here:
 *  - Fawry: the request is built to Fawry's published ECommerce charge API shape
 *    (merchantCode, merchantRefNum, customerProfileId, paymentAmount in cents,
 *    currencyCode, languageCode, chargeItems, signature = sha256 of the fields
 *    joined with the security key). Nothing has been exercised against a live
 *    merchant account.
 *  - InstaPay: there is no public self-serve merchant API for InstaPay; access is
 *    granted through a bank or a licensed PSP. The adapter only speaks to a
 *    gateway endpoint you configure (INSTAPAY_API_URL + INSTAPAY_API_KEY).
 *
 * Without credentials both adapters return mode 'manual': the order keeps a
 * reference the customer can pay with, the payment stays pending, and only a
 * human confirmation issues the QR passes. An unpaid ticket never gets a pass.
 */

const crypto = require('node:crypto');

const FAWRY_BASE_URL = process.env.FAWRY_BASE_URL || 'https://atfawry.fawrystaging.com';

function fawryConfig() {
  return {
    merchantCode: String(process.env.FAWRY_MERCHANT_CODE || '').trim(),
    securityKey: String(process.env.FAWRY_SECURITY_KEY || '').trim(),
    // Read at call time so a test or a redeploy can point it elsewhere without a restart.
    baseUrl: String(process.env.FAWRY_BASE_URL || FAWRY_BASE_URL).replace(/\/+$/, '')
  };
}

function instapayConfig() {
  return {
    apiUrl: String(process.env.INSTAPAY_API_URL || '').trim(),
    apiKey: String(process.env.INSTAPAY_API_KEY || '').trim(),
    walletNumber: String(process.env.INSTAPAY_WALLET_NUMBER || '').trim()
  };
}

function isLive(provider) {
  if (provider === 'fawry') {
    const cfg = fawryConfig();
    return Boolean(cfg.merchantCode && cfg.securityKey);
  }
  if (provider === 'instapay') {
    const cfg = instapayConfig();
    return Boolean(cfg.apiUrl && cfg.apiKey);
  }
  return false;
}

function providerStatus() {
  return {
    fawry: { live: isLive('fawry'), needs: ['FAWRY_MERCHANT_CODE', 'FAWRY_SECURITY_KEY'] },
    instapay: { live: isLive('instapay'), needs: ['INSTAPAY_API_URL', 'INSTAPAY_API_KEY'] }
  };
}

function manualInstructions(provider, options) {
  const opts = options || {};
  const amount = opts.amount;
  const settings = opts.settings || {};
  const bookingCode = opts.bookingCode;
  if (provider === 'fawry') {
    return {
      title: 'الدفع عن طريق فوري',
      lines: [
        `كود الدفع: ${opts.localRef || bookingCode}`,
        `المبلغ: ${amount} ج.م`,
        settings.fawryCode
          ? `كود الخدمة في فوري: ${settings.fawryCode}`
          : 'كود الخدمة في فوري هيظهر هنا بعد ما المدير يضيفه من إعدادات الدفع.',
        'الكود ده كود محلي لحد ما يتم ربط حساب فوري، والمدير هو اللي بيأكد الدفع.',
        'بعد التأكيد بتوصلك التذكرة بالـ QR.'
      ]
    };
  }
  return {
    title: 'الدفع عن طريق انستا باي',
    lines: [
      `رقم انستا باي: ${settings.instapayNumber || 'لسه المدير مضافهوش'}`,
      `المبلغ: ${amount} ج.م`,
      `اكتب كود الحجز في خانة الملاحظات: ${bookingCode}`,
      'ارفع صورة التحويل مع الطلب، والمدير بيتأكد منها وبعدها بتوصلك التذكرة بالـ QR.'
    ]
  };
}

function fawrySignature(fields) {
  const raw = [
    fields.merchantCode,
    fields.merchantRefNum,
    fields.customerProfileId,
    fields.paymentAmount,
    fields.currencyCode,
    fields.securityKey
  ].join('');
  return crypto.createHash('sha256').update(raw).digest('hex');
}

async function createIntent(options) {
  const opts = options || {};
  const provider = opts.provider === 'fawry' ? 'fawry' : 'instapay';
  const amount = Number(opts.amount) || 0;
  const currency = opts.currency || 'EGP';
  const bookingCode = String(opts.bookingCode || '');
  const customer = opts.customer || {};

  if (!isLive(provider)) {
    const localRef = provider === 'fawry' ? `FR-${bookingCode}` : '';
    return {
      mode: 'manual',
      status: 'pending',
      providerRef: localRef,
      redirectUrl: '',
      instructions: manualInstructions(provider, {
        amount,
        settings: opts.settings,
        bookingCode,
        localRef
      }),
      raw: null
    };
  }

  if (provider === 'fawry') {
    const cfg = fawryConfig();
    const paymentAmount = Math.round(amount * 100);
    const customerProfileId = String(customer.id || customer.profileId || 'guest');
    const body = {
      merchantCode: cfg.merchantCode,
      merchantRefNum: bookingCode,
      customerProfileId,
      customerName: customer.name || '',
      customerMobile: customer.phone || '',
      customerEmail: customer.email || '',
      paymentAmount,
      currencyCode: currency,
      languageCode: 'ar-eg',
      chargeItems: [{
        itemId: String(opts.itemId || 'ticket'),
        description: opts.description || 'تذكرة حفلة',
        price: amount,
        quantity: 1
      }],
      returnUrl: opts.returnUrl || '',
      signature: fawrySignature({
        merchantCode: cfg.merchantCode,
        merchantRefNum: bookingCode,
        customerProfileId,
        paymentAmount,
        currencyCode: currency,
        securityKey: cfg.securityKey
      })
    };
    const res = await fetch(`${cfg.baseUrl}/ECommerceWeb/Fawry/payments/charge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body)
    });
    const raw = await res.json().catch(() => null);
    const ok = Boolean(res.ok && raw && (raw.statusCode === '200' || raw.type === 'ChargeResponse'));
    return {
      mode: 'live',
      status: ok ? 'pending' : 'failed',
      providerRef: (raw && (raw.referenceNumber || raw.fawryRefNumber)) || '',
      redirectUrl: (raw && (raw.redirectUrl || (raw.nextAction && raw.nextAction.redirectUrl))) || '',
      instructions: null,
      raw
    };
  }

  // InstaPay through a bank / PSP gateway: whatever contract your provider
  // documents, we send the documented minimum and keep their reference.
  const cfg = instapayConfig();
  const res = await fetch(cfg.apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      reference: bookingCode,
      amount,
      currency,
      description: opts.description || 'تذكرة حفلة',
      customer: { name: customer.name || '', phone: customer.phone || '', email: customer.email || '' },
      returnUrl: opts.returnUrl || ''
    })
  });
  const raw = await res.json().catch(() => null);
  return {
    mode: 'live',
    status: res.ok ? 'pending' : 'failed',
    providerRef: (raw && (raw.id || raw.reference)) || '',
    redirectUrl: (raw && (raw.redirectUrl || raw.checkoutUrl)) || '',
    instructions: null,
    raw
  };
}

module.exports = { createIntent, providerStatus, isLive, manualInstructions };
