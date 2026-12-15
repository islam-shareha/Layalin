'use strict';

const crypto = require('node:crypto');

function getCloudinaryConfig() {
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();
  return {
    cloudName,
    apiKey,
    apiSecret,
    enabled: Boolean(cloudName && apiKey && apiSecret)
  };
}

function signCloudinaryParams(params, apiSecret) {
  const sorted = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');

  return crypto
    .createHash('sha1')
    .update(`${sorted}${apiSecret}`)
    .digest('hex');
}

async function uploadImageToCloudinary(dataUri, folder = 'layali/venues') {
  const cfg = getCloudinaryConfig();
  if (!cfg.enabled) {
    throw new Error('إعدادات Cloudinary غير مكتملة (CLOUDINARY_CLOUD_NAME مطلوب).');
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams({ folder, timestamp }, cfg.apiSecret);

  const form = new URLSearchParams();
  form.set('file', dataUri);
  form.set('api_key', cfg.apiKey);
  form.set('timestamp', String(timestamp));
  form.set('folder', folder);
  form.set('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/upload`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString()
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.secure_url) {
    const msg = (data && data.error && data.error.message) || `فشل رفع الصورة إلى Cloudinary (HTTP ${res.status}).`;
    const err = new Error(msg);
    err.status = 502;
    throw err;
  }

  return data.secure_url;
}

/**
 * Extract the Cloudinary public_id from a secure_url like:
 * https://res.cloudinary.com/<cloud>/image/upload/v1700000000/layali/venues/abc123.jpg
 */
function extractCloudinaryPublicId(imageUrl) {
  const raw = String(imageUrl || '').trim();
  if (!raw || !/^https?:\/\/res\.cloudinary\.com\//i.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    const match = parsed.pathname.match(/\/image\/upload\/(?:v\d+\/)?(.+?)(?:\.[a-z0-9]+)?$/i);
    if (!match || !match[1]) return null;
    return decodeURIComponent(match[1]);
  } catch (_err) {
    return null;
  }
}

async function deleteImageFromCloudinary(imageUrl) {
  const cfg = getCloudinaryConfig();
  const publicId = extractCloudinaryPublicId(imageUrl);
  if (!cfg.enabled || !publicId) {
    return { deleted: false, skipped: true };
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams({ public_id: publicId, timestamp }, cfg.apiSecret);

  const form = new URLSearchParams();
  form.set('public_id', publicId);
  form.set('api_key', cfg.apiKey);
  form.set('timestamp', String(timestamp));
  form.set('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/destroy`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString()
    });
    const data = await res.json().catch(() => ({}));
    return {
      deleted: res.ok && (data.result === 'ok' || data.result === 'not found'),
      result: data.result || null
    };
  } catch (err) {
    return { deleted: false, error: err.message };
  }
}

module.exports = {
  getCloudinaryConfig,
  signCloudinaryParams,
  uploadImageToCloudinary,
  extractCloudinaryPublicId,
  deleteImageFromCloudinary
};
