'use strict';

/**
 * Fawry and gateway (InstaPay/PSP) callback verification.
 *
 * Fawry — Server To Server Notification V2 (developer.fawrystaging.com):
 *   messageSignature = SHA-256( fawryRefNumber + merchantRefNumber
 *     + paymentAmount(2dp) + orderAmount(2dp) + orderStatus + paymentMethod
 *     + paymentRefrenceNumber + secureKey )        ← plain SHA-256, not HMAC
 * The secure key is concatenated, the amounts are hashed with two decimals, and
 * paymentRefrenceNumber is empty on the order-creation notification. Fawry
 * answers on the HTTP status only: a 200 marks the callback delivered.
 *
 * Gateway (InstaPay through a bank or PSP) — HMAC-SHA256 over the raw request
 * body with PAYMENT_WEBHOOK_SECRET, sent in the header named by
 * PAYMENT_WEBHOOK_HEADER (default x-payment-signature, "sha256=" prefix allowed).
 * Change the header name to whatever the provider documents.
 */

const crypto = require('node:crypto');

function fawrySecurityKey() {
  return String(process.env.FAWRY_SECURITY_KEY || '').trim();
}

function gatewaySecret() {
  return String(process.env.PAYMENT_WEBHOOK_SECRET || '').trim();
}

function gatewayHeaderName() {
  return String(process.env.PAYMENT_WEBHOOK_HEADER || 'x-payment-signature').trim().toLowerCase();
}

function amount2(value) {
  if (value === undefined || value === null || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toFixed(2);
}

function sameDigest(a, b) {
  const left = Buffer.from(String(a || '').trim().toLowerCase(), 'utf8');
  const right = Buffer.from(String(b || '').trim().toLowerCase(), 'utf8');
  if (!left.length || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function fawryPreimage(payload, securityKey) {
  const body = payload || {};
  return [
    body.fawryRefNumber === undefined ? '' : String(body.fawryRefNumber),
    String(body.merchantRefNumber !== undefined ? body.merchantRefNumber : (body.merchantRefNum || '')),
    amount2(body.paymentAmount),
    amount2(body.orderAmount),
    String(body.orderStatus || ''),
    String(body.paymentMethod || ''),
    String(body.paymentRefrenceNumber !== undefined ? body.paymentRefrenceNumber : (body.paymentReferenceNumber || '')),
    securityKey
  ].join('');
}

function fawrySignature(payload, securityKey) {
  return crypto.createHash('sha256').update(fawryPreimage(payload, securityKey)).digest('hex');
}

function verifyFawry(payload) {
  const key = fawrySecurityKey();
  if (!key) return { ok: false, reason: 'no-security-key' };
  const body = payload || {};
  const provided = body.messageSignature || body.signature;
  if (!provided) return { ok: false, reason: 'missing-signature' };
  const expected = fawrySignature(body, key);
  return sameDigest(expected, provided)
    ? { ok: true, expected }
    : { ok: false, reason: 'bad-signature', expected };
}

function verifyGateway(rawBody, headers) {
  const secret = gatewaySecret();
  if (!secret) return { ok: false, reason: 'no-secret' };
  const header = gatewayHeaderName();
  const source = headers || {};
  const provided = String(source[header] || source[header.toLowerCase()] || '').trim();
  if (!provided) return { ok: false, reason: 'missing-signature' };
  const expected = crypto.createHmac('sha256', secret).update(rawBody || Buffer.alloc(0)).digest('hex');
  const candidate = provided.replace(/^sha256=/i, '');
  return sameDigest(expected, candidate)
    ? { ok: true, expected }
    : { ok: false, reason: 'bad-signature', expected };
}

// Fawry orderStatus -> what happens to the order.
function fawryOutcome(status) {
  const value = String(status || '').trim().toUpperCase();
  if (value === 'PAID') return 'paid';
  if (value === 'CANCELED' || value === 'CANCELLED' || value === 'EXPIRED' || value === 'FAILED') return 'failed';
  if (value === 'REFUNDED' || value === 'PARTIAL_REFUNDED') return 'refunded';
  if (value === 'NEW' || value === 'PENDING' || value === 'PROCESSING') return 'pending';
  return 'unknown';
}

// Gateway status strings vary by PSP; these are the common ones.
function gatewayOutcome(status) {
  const value = String(status || '').trim().toLowerCase();
  if (['paid', 'succeeded', 'success', 'completed', 'captured', 'settled'].includes(value)) return 'paid';
  if (['failed', 'declined', 'cancelled', 'canceled', 'expired', 'voided', 'rejected'].includes(value)) return 'failed';
  if (['refunded', 'partially_refunded'].includes(value)) return 'refunded';
  if (['pending', 'processing', 'authorized', 'created', 'new'].includes(value)) return 'pending';
  return 'unknown';
}

module.exports = {
  fawrySignature,
  fawryPreimage,
  verifyFawry,
  verifyGateway,
  fawryOutcome,
  gatewayOutcome,
  gatewayHeaderName,
  fawrySecurityKey,
  gatewaySecret
};
