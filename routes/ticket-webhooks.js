'use strict';

/**
 * Provider callbacks that settle ticket payments.
 *
 * Two paths, one per provider family:
 *   POST /api/tickets/webhooks/fawry    — Fawry server-to-server notification V2
 *   POST /api/tickets/webhooks/gateway  — InstaPay / PSP callback (HMAC)
 *
 * Neither path needs a logged-in user: the signature is the authentication. A
 * callback that does not verify is answered 401 and logged; nothing else happens.
 * A verified callback is answered with what the provider expects (Fawry: an empty
 * 200) even when the settlement itself fails, so a code error cannot turn into an
 * endless retry loop — the order simply stays pending and the manager can still
 * confirm it by hand.
 */

const express = require('express');
const webhooks = require('../services/payment-webhooks');
const settlement = require('../services/ticket-settlement');
const paymob = require('../services/paymob');

const router = express.Router();

function outcomeFor(kind) {
  if (kind === 'paid') return 'paid';
  if (kind === 'failed') return 'failed';
  return 'ignored';
}

function paymobNotificationBase(req) {
  const configured = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const host = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
}

function getQueryTransaction(query) {
  const source = query || {};
  return {
    amount_cents: source.amount_cents,
    created_at: source.created_at,
    currency: source.currency,
    error_occured: source.error_occured,
    has_parent_transaction: source.has_parent_transaction,
    id: source.id,
    integration_id: source.integration_id,
    is_3d_secure: source.is_3d_secure,
    is_auth: source.is_auth,
    is_capture: source.is_capture,
    is_refunded: source.is_refunded,
    is_standalone_payment: source.is_standalone_payment,
    is_voided: source.is_voided,
    order_id: source.order_id !== undefined ? source.order_id : source.order,
    owner: source.owner,
    pending: source.pending,
    source_data: {
      pan: source['source_data.pan'],
      sub_type: source['source_data.sub_type'],
      type: source['source_data.type']
    },
    success: source.success
  };
}

function validPaymobTransaction(transaction) {
  const tx = transaction || {};
  const amount = Number(tx.amount_cents);
  return Boolean(
    tx.id !== undefined && String(tx.id).trim()
    && tx.integration_id !== undefined
    && Number.isSafeInteger(Number(tx.integration_id))
    && Number.isSafeInteger(amount) && amount > 0
    && String(tx.currency || '').toUpperCase() === 'EGP'
  );
}

async function processPaymobTransaction(transaction, { response = false, signatureOk = true, source = 'webhook-paymob' } = {}) {
  const tx = transaction || {};
  const ids = paymob.callbackIdentifiers(tx, { response });
  if (!signatureOk || !validPaymobTransaction(tx)
      || !paymob.isIntegrationAllowed(tx)
      || !paymob.transactionModeMatches(tx)) {
    await settlement.logWebhookEvent({
      provider: 'paymob',
      eventStatus: String(tx.success || (tx.pending ? 'pending' : '')),
      providerRef: ids.transactionId,
      merchantRef: ids.merchantReference,
      signatureOk: Boolean(signatureOk),
      outcome: 'rejected',
      note: 'invalid-signature-or-transaction-parameters',
      payload: tx
    });
    return { outcome: 'rejected', ids };
  }

  if (response) {
    await settlement.logWebhookEvent({
      provider: 'paymob',
      eventStatus: String(tx.success || (tx.pending ? 'pending' : '')),
      providerRef: ids.transactionId,
      merchantRef: ids.merchantReference,
      signatureOk: true,
      outcome: 'informational-redirect',
      note: 'GET transaction response never settles a payment.',
      payload: tx
    });
    return { outcome: 'informational-redirect', ids };
  }

  const kind = paymob.callbackOutcome(tx);
  const result = await settlement.settleTicketPayment({
    outcome: kind,
    source,
    providerRef: paymob.providerReference(ids.transactionId, ids.orderId),
    orderRef: paymob.orderReference(ids.orderId),
    merchantRef: ids.merchantReference,
    amount: Number(tx.amount_cents) / 100,
    note: `paymob:${kind}`
  });
  await settlement.logWebhookEvent({
    provider: 'paymob',
    eventStatus: String(tx.success || (tx.pending ? 'pending' : '')),
    providerRef: ids.transactionId,
    merchantRef: ids.merchantReference,
    bookingId: result.bookingId,
    signatureOk: true,
    outcome: result.outcome,
    note: result.note || (result.outcome === 'amount-mismatch' ? `amount ${result.received} != ${result.expected}` : ''),
    payload: tx
  });
  return { outcome: result.outcome, ids, result };
}

// ---------------------------------------------------------------- Paymob
router.post('/tickets/webhooks/paymob', async (req, res) => {
  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  const tx = payload.obj && typeof payload.obj === 'object' ? payload.obj : {};
  const signature = req.query && req.query.hmac;
  if (!paymob.config().hmacSecret || !paymob.verifyHmac(tx, signature, paymob.config().hmacSecret)) {
    await processPaymobTransaction(tx, { signatureOk: false });
    return res.status(401).json({ error: 'invalid signature' });
  }
  try {
    const processed = await processPaymobTransaction(tx);
    return res.status(200).json({ received: true, outcome: processed.outcome });
  } catch (err) {
    console.error('[paymob webhook] settlement failed:', err && err.message);
    await settlement.logWebhookEvent({
      provider: 'paymob',
      eventStatus: String(tx.success || ''),
      providerRef: String(tx.id || ''),
      merchantRef: String((tx.order && tx.order.merchant_order_id) || ''),
      signatureOk: true,
      outcome: 'error',
      note: 'settlement-failed',
      payload: tx
    });
    return res.status(200).json({ received: true, outcome: 'error' });
  }
});

router.get('/tickets/webhooks/paymob/response', async (req, res) => {
  const tx = getQueryTransaction(req.query);
  const signature = req.query && req.query.hmac;
  if (!paymob.config().hmacSecret || !paymob.verifyHmac(tx, signature, paymob.config().hmacSecret, { response: true })) {
    await processPaymobTransaction(tx, { response: true, signatureOk: false });
    return res.status(401).send('Payment response could not be verified. Check your ticket status in your account.');
  }
  await processPaymobTransaction(tx, { response: true });
  const ids = paymob.callbackIdentifiers(tx, { response: true });
  const code = ids.merchantReference;
  const base = paymobNotificationBase(req);
    const statusUrl = `${base}/api/tickets/status/${encodeURIComponent(code)}`;
    return res.status(200).type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Payment received</title><body><main><h1>Payment submitted</h1><p>Payment status is confirmed by Paymob's secure notification. Return to Layalin and refresh your tickets.</p><a href="${statusUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">Check ticket status</a></main></body></html>`);
});

// ---------------------------------------------------------------- Fawry
router.post('/tickets/webhooks/fawry', async (req, res) => {
  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  const providerRef = String(payload.fawryRefNumber || payload.paymentRefrenceNumber || '').trim();
  const merchantRef = String(
    payload.merchantRefNumber !== undefined ? payload.merchantRefNumber : (payload.merchantRefNum || '')
  ).trim();
  const verdict = webhooks.verifyFawry(payload);

  if (!verdict.ok) {
    await settlement.logWebhookEvent({
      provider: 'fawry',
      eventStatus: String(payload.orderStatus || ''),
      providerRef,
      merchantRef,
      signatureOk: false,
      outcome: 'rejected',
      note: verdict.reason,
      payload
    });
    return res.status(401).json({ error: 'invalid signature' });
  }

  const kind = webhooks.fawryOutcome(payload.orderStatus);
  let result;
  try {
    result = await settlement.settleTicketPayment({
      outcome: outcomeFor(kind),
      source: 'webhook-fawry',
      providerRef,
      merchantRef,
      // Fawry reports both the amount it collected and the order amount without
      // its fees; either matching the booking total is a correct settlement.
      amount: [payload.paymentAmount, payload.orderAmount],
      note: `fawry:${payload.orderStatus || ''}`
    });
  } catch (err) {
    await settlement.logWebhookEvent({
      provider: 'fawry',
      eventStatus: String(payload.orderStatus || ''),
      providerRef,
      merchantRef,
      signatureOk: true,
      outcome: 'error',
      note: err.message,
      payload
    });
    console.error('[fawry webhook] settlement failed.');
    return res.status(200).send('');
  }

  await settlement.logWebhookEvent({
    provider: 'fawry',
    eventStatus: String(payload.orderStatus || ''),
    providerRef,
    merchantRef,
    bookingId: result.bookingId,
    signatureOk: true,
    outcome: result.outcome,
    note: result.note || (result.outcome === 'amount-mismatch' ? `amount ${result.received} != ${result.expected}` : ''),
    payload
  });
  // Fawry only looks at the HTTP status: a 200 marks the callback delivered.
  return res.status(200).send('');
});

// -------------------------------------------------- InstaPay / PSP gateway
router.post('/tickets/webhooks/gateway', async (req, res) => {
  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  const providerRef = String(
    payload.providerReference || payload.transactionId || payload.id || ''
  ).trim();
  const merchantRef = String(
    payload.merchantReference || payload.bookingCode || payload.reference || ''
  ).trim();
  const verdict = webhooks.verifyGateway(req.rawBody, req.headers);

  if (!verdict.ok) {
    await settlement.logWebhookEvent({
      provider: 'gateway',
      eventStatus: String(payload.status || ''),
      providerRef,
      merchantRef,
      signatureOk: false,
      outcome: 'rejected',
      note: verdict.reason,
      payload
    });
    return res.status(401).json({ error: 'invalid signature' });
  }

  const kind = webhooks.gatewayOutcome(payload.status);
  let result;
  try {
    result = await settlement.settleTicketPayment({
      outcome: outcomeFor(kind),
      source: 'webhook-gateway',
      providerRef,
      merchantRef,
      amount: payload.amount,
      note: `gateway:${payload.status || ''}`
    });
  } catch (err) {
    await settlement.logWebhookEvent({
      provider: 'gateway',
      eventStatus: String(payload.status || ''),
      providerRef,
      merchantRef,
      signatureOk: true,
      outcome: 'error',
      note: err.message,
      payload
    });
    console.error('[gateway webhook] settlement failed.');
    return res.status(200).json({ received: true, outcome: 'error' });
  }

  await settlement.logWebhookEvent({
    provider: 'gateway',
    eventStatus: String(payload.status || ''),
    providerRef,
    merchantRef,
    bookingId: result.bookingId,
    signatureOk: true,
    outcome: result.outcome,
    note: result.note || (result.outcome === 'amount-mismatch' ? `amount ${result.received} != ${result.expected}` : ''),
    payload
  });
  return res.status(200).json({ received: true, outcome: result.outcome });
});

module.exports = router;
module.exports.processPaymobTransaction = processPaymobTransaction;
