'use strict';

/**
 * The photo gallery on the customer home page.
 *
 * The manager adds and deletes photos from the manager portal, so the gallery
 * is data, not markup. An uploaded photo is a real file under photos/uploads
 * (or Cloudinary when it is configured), which is what makes it survive a
 * restart. The hall photos the page already shipped with are seeded as rows by
 * the migration, so they can be managed the same way.
 */

const fs = require('node:fs');
const path = require('node:path');
const { saveImageDataUrl } = require('./party-offers');
const { deleteImageFromCloudinary } = require('./cloudinary');

const UPLOAD_DIR = path.join(__dirname, '..', 'photos', 'uploads');
const MAX_CAPTION = 120;

const GALLERY_COLUMNS = 'id, image_url, caption_ar, sort_order, created_by, created_at';

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function saveGalleryImage(imageData) {
  return saveImageDataUrl(imageData, 'gallery');
}

function validatePhotoInput(body) {
  const data = body || {};
  if (!data.imageData) throw badRequest('اختار صورة ترفعها الأول.');
  const caption = String(data.caption || '').trim().slice(0, MAX_CAPTION);
  return { caption };
}

function shapePhoto(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    imageUrl: row.image_url || '',
    captionAr: row.caption_ar || '',
    sortOrder: Number(row.sort_order || 0),
    createdBy: row.created_by === null ? null : Number(row.created_by),
    createdAt: row.created_at
  };
}

/**
 * Only files this app uploaded are deleted from disk. The hall photos that came
 * with the project are rows pointing at /photos/... and are left alone.
 */
async function removeUploadedFile(imageUrl) {
  const url = String(imageUrl || '');
  if (!url) return;
  if (/^https?:\/\/res\.cloudinary\.com\//i.test(url)) {
    await deleteImageFromCloudinary(url);
    return;
  }
  if (!url.startsWith('/photos/uploads/')) return;
  const name = path.basename(url);
  if (!/^gallery-[A-Za-z0-9.\-]+$/.test(name)) return;
  try {
    fs.unlinkSync(path.join(UPLOAD_DIR, name));
  } catch (err) {
    // Already gone: the row is what matters.
  }
}

module.exports = {
  GALLERY_COLUMNS,
  MAX_CAPTION,
  saveGalleryImage,
  validatePhotoInput,
  shapePhoto,
  removeUploadedFile
};
