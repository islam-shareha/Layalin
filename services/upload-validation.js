'use strict';

const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const ALLOWED_IMAGE_EXTS = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
};

function hasValidImageMagicBytes(buffer, mime) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mime === 'image/gif') {
    const header = buffer.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (mime === 'image/webp') {
    const riff = buffer.subarray(0, 4).toString('ascii');
    const webp = buffer.subarray(8, 12).toString('ascii');
    return riff === 'RIFF' && webp === 'WEBP';
  }
  return false;
}

function validateImageDataUrl(imageData, invalidFormatMsg) {
  const raw = String(imageData || '').trim();
  const match = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    const err = new Error(invalidFormatMsg || 'صيغة الصورة غير صالحة. يرجى رفع صورة بصيغة JPG أو PNG أو WEBP.');
    err.status = 400;
    throw err;
  }

  const mime = match[1].toLowerCase();
  const ext = ALLOWED_IMAGE_EXTS[mime] || 'jpg';
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
    const err = new Error('حجم الصورة يجب أن لا يتجاوز 6 ميجابايت.');
    err.status = 400;
    throw err;
  }
  if (!hasValidImageMagicBytes(buffer, mime)) {
    const err = new Error('محتوى الملف لا يطابق صورة صالحة (JPG / PNG / WEBP / GIF).');
    err.status = 400;
    throw err;
  }

  return { raw, mime, ext, buffer };
}

module.exports = {
  MAX_UPLOAD_BYTES,
  ALLOWED_IMAGE_EXTS,
  hasValidImageMagicBytes,
  validateImageDataUrl
};
