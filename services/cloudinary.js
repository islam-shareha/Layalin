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

module.exports = {
  getCloudinaryConfig,
  signCloudinaryParams,
  uploadImageToCloudinary
};
