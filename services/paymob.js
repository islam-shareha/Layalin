'use strict';

const crypto = require('node:crypto');

const INTENTION_PATH = '/v1/intention/';
const AUTH_TOKEN_PATH = '/api/auth/tokens';
const TRANSACTION_INQUIRY_PATH = '/api/ecommerce/orders/transaction_inquiry';
const UNIFIED_CHECKOUT_URL = 'https://eg.checkout.paymob.com/';
const HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success'
];

function config() {
  const ids = String(process.env.PAYMOB_INTEGRATION_IDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const mode = String(process.env.PAYMOB_MODE || 'test').trim().toLowerCase();
  return {
    secretKey: String(process.env.PAYMOB_SECRET_KEY || '').trim(),
    publicKey: String(process.env.PAYMOB_PUBLIC_KEY || '').trim(),
    apiKey: String(process.env.PAYMOB_API_KEY || '').trim(),
    hmacSecret: String(process.env.PAYMOB_HMAC_SECRET || '').trim(),
    integrationIds: ids,
    mode: mode === 'live' ? 'live' : 'test',
    baseUrl: String(process.env.PAYMOB_BASE_URL || 'https://accept.paymob.com').trim().replace(/\/+$/, '')
  };
}

function isConfigured() {
  const cfg = config();
  const base = String(process.env.PUBLIC_BASE_URL || '').trim();
  let callbackReachable = false;
  try {
    const parsed = new URL(base);
    callbackReachable = parsed.protocol === 'https:' && Boolean(parsed.host);
  } catch (_err) {
    callbackReachable = false;
  }
  const secretAvailable = Boolean(cfg.secretKey);
  const publicAvailable = Boolean(cfg.publicKey);
  const apiAvailable = Boolean(cfg.apiKey);
  const hmacAvailable = Boolean(cfg.hmacSecret);
  const integrationAvailable = cfg.integrationIds.length > 0 && cfg.integrationIds.every((value) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0);
  return Boolean(secretAvailable && publicAvailable && apiAvailable && hmacAvailable && integrationAvailable && callbackReachable);
}

function providerStatus() {
  const cfg = config();
  return {
    configured: isConfigured(),
    mode: cfg.mode,
    needs: [
      ...(!cfg.secretKey ? ['PAYMOB_SECRET_KEY'] : []),
      ...(!cfg.publicKey ? ['PAYMOB_PUBLIC_KEY'] : []),
      ...(!cfg.apiKey ? ['PAYMOB_API_KEY'] : []),
      ...(!cfg.hmacSecret ? ['PAYMOB_HMAC_SECRET'] : []),
      ...(!cfg.integrationIds.length ? ['PAYMOB_INTEGRATION_IDS'] : []),
      ...(!(() => { try { return new URL(process.env.PUBLIC_BASE_URL || '').protocol === 'https:'; } catch (_err) { return false; } })() ? ['PUBLIC_BASE_URL (public HTTPS URL)'] : [])
    ]
  };
}

function integrationIdsForApi(ids) {
  return (ids || []).map((value) => {
    const number = Number(value);
    if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(number) || number <= 0) {
      throw new Error('PAYMOB_INTEGRATION_IDS must be comma-separated positive integer IDs.');
    }
    return number;
  });
}

function valueAt(source, key) {
  if (key === 'order.id') {
    return source.order && source.order.id !== undefined ? source.order.id : source.order_id;
  }
  if (key.startsWith('source_data.')) {
    const field = key.slice('source_data.'.length);
    return source.source_data && source.source_data[field] !== undefined ? source.source_data[field] : '';
  }
  return source[key] === undefined || source[key] === null ? '' : source[key];
}

function canonicalBoolean(value) {
  if (value === true || value === false) return String(value);
  const text = String(value == null ? '' : value).trim();
  if (text.toLowerCase() === 'true' || text === '1') return 'true';
  if (text.toLowerCase() === 'false' || text === '0') return 'false';
  return text;
}

function hmacPreimage(transaction, { response = false } = {}) {
  const source = transaction || {};
  return HMAC_FIELDS.map((field) => {
    if (field === 'order.id' && response) {
      return String(source.order_id !== undefined ? source.order_id : (source.order || ''));
    }
    const value = valueAt(source, field);
    return ['error_occured', 'has_parent_transaction', 'is_3d_secure', 'is_auth', 'is_capture', 'is_refunded', 'is_standalone_payment', 'is_voided', 'pending', 'success'].includes(field)
      ? canonicalBoolean(value)
      : String(value == null ? '' : value).trim();
  }).join('');
}

function hasRequiredHmacFields(transaction, { response = false } = {}) {
  const tx = transaction || {};
  return HMAC_FIELDS.every((field) => {
    if (field === 'order.id' && response) return tx.order_id !== undefined || tx.order !== undefined;
    if (field === 'order.id') return Boolean(tx.order && tx.order.id !== undefined) || tx.order_id !== undefined;
    if (field.startsWith('source_data.')) {
      const key = field.slice('source_data.'.length);
      return Boolean(tx.source_data && Object.prototype.hasOwnProperty.call(tx.source_data, key));
    }
    return Object.prototype.hasOwnProperty.call(tx, field);
  });
}

function signatureFor(transaction, secret, options) {
  return crypto.createHmac('sha512', String(secret || '')).update(hmacPreimage(transaction, options)).digest('hex');
}

function verifyHmac(transaction, provided, secret, options) {
  const expected = signatureFor(transaction, secret, options);
  const received = String(provided || '').trim().toLowerCase();
  const expectedBytes = Buffer.from(expected, 'hex');
  const receivedBytes = /^[a-f0-9]{128}$/.test(received) ? Buffer.from(received, 'hex') : Buffer.alloc(0);
  if (!hasRequiredHmacFields(transaction, options) || receivedBytes.length !== expectedBytes.length) return false;
  return crypto.timingSafeEqual(expectedBytes, receivedBytes);
}

function callbackOutcome(transaction) {
  const tx = transaction || {};
  if (canonicalBoolean(tx.pending) === 'true') return 'ignored';
  if (canonicalBoolean(tx.success) === 'true'
      && canonicalBoolean(tx.error_occured) === 'false'
      && canonicalBoolean(tx.is_voided) !== 'true'
      && canonicalBoolean(tx.is_refunded) !== 'true') return 'paid';
  if (canonicalBoolean(tx.success) === 'false' || canonicalBoolean(tx.error_occured) === 'true') return 'failed';
  return 'ignored';
}

function callbackIdentifiers(transaction, { response = false } = {}) {
  const tx = transaction || {};
  return {
    transactionId: String(tx.id || '').trim(),
    orderId: String(response ? (tx.order_id || tx.order || '') : ((tx.order && tx.order.id) || tx.order_id || '')).trim(),
    merchantReference: String(
      tx.merchant_order_id
      || (tx.order && (tx.order.merchant_order_id || tx.order.special_reference))
      || tx.special_reference
      || ''
    ).trim()
  };
}

function providerReference(transactionId, orderId) {
  return `paymob:${String(transactionId || '').trim()}:${String(orderId || '').trim()}`;
}

function parseProviderReference(reference) {
  const match = String(reference || '').match(/^paymob:(\d+):(\d+)$/);
  return match ? { transactionId: match[1], orderId: match[2] } : null;
}

function orderReference(orderId) {
  return `paymob-order:${String(orderId || '').trim()}`;
}

function parseOrderReference(reference) {
  const match = String(reference || '').match(/^paymob-order:(\d+)$/);
  return match ? match[1] : '';
}

function buildCheckoutUrl(publicKey, clientSecret) {
  const url = new URL(UNIFIED_CHECKOUT_URL);
  url.searchParams.set('publicKey', publicKey);
  url.searchParams.set('clientSecret', clientSecret);
  return url.toString();
}

function normalizePhone(value) {
  const phone = String(value || '').trim();
  return phone || '';
}

function billingData(customer) {
  const person = customer || {};
  const nameParts = String(person.name || '').trim().split(/\s+/).filter(Boolean);
  return {
    apartment: 'NA',
    first_name: nameParts[0] || 'Customer',
    last_name: nameParts.slice(1).join(' ') || 'NA',
    street: 'NA',
    building: 'NA',
    phone_number: normalizePhone(person.phone),
    city: 'Asyut',
    country: 'EG',
    email: String(person.email || '').trim() || 'customer@example.com',
    floor: 'NA',
    state: 'Asyut'
  };
}

async function createIntent(options) {
  const cfg = config();
  if (!isConfigured()) throw new Error('Paymob is not fully configured.');
  const opts = options || {};
  const amountCents = Math.round(Number(opts.amount) * 100);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error('Paymob amount must be a positive EGP amount.');
  const details = billingData(opts.customer);
  if (!details.phone_number) throw new Error('A customer phone number is required for Paymob billing data.');
  const body = {
    amount: amountCents,
    currency: 'EGP',
    payment_methods: integrationIdsForApi(cfg.integrationIds),
    items: [{
      name: String(opts.description || 'Layalin party ticket').slice(0, 255),
      amount: amountCents,
      description: String(opts.description || 'Layalin party ticket').slice(0, 255),
      quantity: 1
    }],
    billing_data: details,
    special_reference: String(opts.bookingCode || ''),
    notification_url: String(opts.notificationUrl || ''),
    redirection_url: String(opts.redirectionUrl || '')
  };
  const response = await fetch(`${cfg.baseUrl}${INTENTION_PATH}`, {
    method: 'POST',
    headers: {
      Authorization: `Token ${cfg.secretKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(body)
  });
  const raw = await response.json().catch(() => null);
  if (!response.ok || !raw || !raw.client_secret) {
    const error = new Error(`Paymob could not create a payment intention (HTTP ${response.status}).`);
    error.status = 502;
    throw error;
  }
  const orderId = String(raw.intention_order_id || (raw.intention_detail && raw.intention_detail.order_id) || '').trim();
  if (!orderId) throw new Error('Paymob intention response did not include an order ID.');
  return {
    mode: cfg.mode,
    status: 'pending',
    providerRef: orderReference(orderId),
    orderId,
    redirectUrl: buildCheckoutUrl(cfg.publicKey, raw.client_secret),
    raw
  };
}

async function getAuthToken(cfg) {
  const response = await fetch(`${cfg.baseUrl}${AUTH_TOKEN_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ api_key: cfg.apiKey })
  });
  const raw = await response.json().catch(() => null);
  if (!response.ok || !raw || !raw.token) throw new Error(`Paymob auth token request failed (HTTP ${response.status}).`);
  return raw.token;
}

async function inquireByMerchantReference(bookingCode) {
  const cfg = config();
  if (!cfg.apiKey) throw new Error('PAYMOB_API_KEY is required for Paymob status checks.');
  const token = await getAuthToken(cfg);
  const response = await fetch(`${cfg.baseUrl}${TRANSACTION_INQUIRY_PATH}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({ merchant_order_id: String(bookingCode || '') })
  });
  const raw = await response.json().catch(() => null);
  if (!response.ok || !raw || typeof raw !== 'object') {
    throw new Error(`Paymob transaction inquiry failed (HTTP ${response.status}).`);
  }
  const returnedRef = raw.merchant_order_id || (raw.order && raw.order.merchant_order_id);
  if (returnedRef && String(returnedRef) !== String(bookingCode || '')) {
    throw new Error('Paymob inquiry returned a different merchant reference.');
  }
  return raw;
}

function isIntegrationAllowed(transaction, cfg = config()) {
  return integrationIdsForApi(cfg.integrationIds).includes(Number(transaction && transaction.integration_id));
}

function transactionModeMatches(transaction, cfg = config()) {
  if (transaction && typeof transaction.is_live === 'boolean') return transaction.is_live === (cfg.mode === 'live');
  return true;
}

module.exports = {
  INTENTION_PATH,
  AUTH_TOKEN_PATH,
  TRANSACTION_INQUIRY_PATH,
  HMAC_FIELDS,
  config,
  isConfigured,
  providerStatus,
  integrationIdsForApi,
  hmacPreimage,
  hasRequiredHmacFields,
  signatureFor,
  verifyHmac,
  callbackOutcome,
  callbackIdentifiers,
  providerReference,
  parseProviderReference,
  orderReference,
  parseOrderReference,
  buildCheckoutUrl,
  billingData,
  createIntent,
  inquireByMerchantReference,
  isIntegrationAllowed,
  transactionModeMatches
};
