'use strict';

/**
 * Home-page photo gallery: the customer page reads it, the manager adds to it
 * and deletes from it. The party offers are not stored here; the customer page
 * reads them from /api/party-offers and renders them in the same carousel.
 */

const express = require('express');
const { getPool } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const gallery = require('../services/gallery');
const { getPortalVisibility } = require('../services/portal-visibility');
const { isClientViewer } = require('../middleware/visibility');

const router = express.Router();

router.get('/gallery', async (req, res, next) => {
  try {
    const pool = getPool();
    if (isClientViewer(req)) {
      const vis = await getPortalVisibility(pool);
      if (!vis.client.gallery) {
        return res.json({ photos: [] });
      }
    }
    const result = await pool.query(
      `SELECT ${gallery.GALLERY_COLUMNS} FROM gallery_photos ORDER BY sort_order ASC, id ASC`
    );
    return res.json({ photos: result.rows.map(gallery.shapePhoto) });
  } catch (err) {
    return next(err);
  }
});

router.post('/gallery', requireRole('manager'), async (req, res, next) => {
  try {
    const { caption } = gallery.validatePhotoInput(req.body);
    const imageUrl = await gallery.saveGalleryImage(req.body.imageData);
    const inserted = await getPool().query(
      `INSERT INTO gallery_photos (image_url, caption_ar, sort_order, created_by)
       VALUES ($1, $2, 0, $3)
       RETURNING ${gallery.GALLERY_COLUMNS}`,
      [imageUrl, caption, req.user ? req.user.id : null]
    );
    return res.status(201).json({ photo: gallery.shapePhoto(inserted.rows[0]) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/gallery/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'صورة غير صالحة.' });
    }
    const deleted = await getPool().query(
      'DELETE FROM gallery_photos WHERE id = $1 RETURNING image_url',
      [id]
    );
    if (deleted.rowCount === 0) {
      return res.status(404).json({ error: 'الصورة غير موجودة.' });
    }
    await gallery.removeUploadedFile(deleted.rows[0].image_url);
    return res.json({ deleted: true, id });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
