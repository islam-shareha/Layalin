'use strict';

/**
 * Royal Gate catalogue routes: the venue / equipment / coffee break / business
 * menu price lists, custom requests (quotes) and packages built from the same
 * catalogue.
 *
 * Manager and staff only. Nothing here is exposed to the customer portal.
 */

const express = require('express');
const { getPool } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { requireVisibility } = require('../middleware/visibility');
const rg = require('../services/royal-gate');
const { buildQuotePdf } = require('../services/rg-pdf');
const { saveOfferImage } = require('../services/party-offers');

const router = express.Router();

const MONEY_MAX = 10000000;

function badMoney(value) {
  const n = Number(value);
  return !Number.isFinite(n) || n < 0 || n > MONEY_MAX;
}

function shapeVenue(row) {
  return {
    id: row.id,
    slug: row.slug,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    areaSqm: row.area_sqm === null ? null : Number(row.area_sqm),
    lengthM: row.length_m === null ? null : Number(row.length_m),
    widthM: row.width_m === null ? null : Number(row.width_m),
    heightM: row.height_m === null ? null : Number(row.height_m),
    caps: {
      uShape: row.cap_u_shape,
      round: row.cap_round,
      long: row.cap_long,
      theatre: row.cap_theatre
    },
    priceHalfDay: row.price_half_day === null ? null : Number(row.price_half_day),
    priceFullDay: row.price_full_day === null ? null : Number(row.price_full_day),
    pkg450: {
      half: row.pkg450_half === null ? null : Number(row.pkg450_half),
      full: row.pkg450_full === null ? null : Number(row.pkg450_full),
      free: Boolean(row.pkg450_free)
    },
    pkg650: {
      half: row.pkg650_half === null ? null : Number(row.pkg650_half),
      full: row.pkg650_full === null ? null : Number(row.pkg650_full),
      free: Boolean(row.pkg650_free)
    },
    noteAr: row.note_ar || '',
    noteEn: row.note_en || ''
  };
}

function shapeItem(row) {
  return {
    id: row.id,
    slug: row.slug,
    category: row.category,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    descriptionAr: row.description_ar || '',
    descriptionEn: row.description_en || '',
    price: Number(row.price),
    unitAr: row.unit_ar || '',
    unitEn: row.unit_en || '',
    perPax: Boolean(row.per_pax)
  };
}

async function readPackage(pool, id) {
  const pkg = await pool.query('SELECT * FROM rg_packages WHERE id = $1', [id]);
  if (pkg.rowCount === 0) return null;
  const items = await pool.query(
    `SELECT pi.item_id, pi.qty, i.name_ar, i.name_en, i.category, i.price, i.per_pax
       FROM rg_package_items pi
       JOIN rg_items i ON i.id = pi.item_id
      WHERE pi.package_id = $1
      ORDER BY pi.id`,
    [id]
  );
  const row = pkg.rows[0];
  return {
    id: row.id,
    nameAr: row.name_ar,
    nameEn: row.name_en || '',
    venueId: row.venue_id,
    pricingMode: row.pricing_mode,
    price: Number(row.price),
    notesAr: row.notes_ar || '',
    isActive: row.is_active,
    createdBy: row.created_by,
    published: (await pool.query(`SELECT rpp.event_id, e.event_date, e.time_slot, e.capacity, e.chairs_count, e.photography_price, e.audience, e.image_url FROM rg_published_packages rpp JOIN events e ON e.id=rpp.event_id WHERE rpp.package_id=$1 AND e.is_active=true`, [id])).rows.map((e) => ({eventId:Number(e.event_id),eventDate:String(e.event_date).slice(0,10),timeSlot:e.time_slot,capacity:Number(e.capacity),chairsCount:Number(e.chairs_count),photographyPrice:Number(e.photography_price),audience:e.audience,imageUrl:e.image_url||''}))[0] || null,
    items: items.rows.map((i) => ({
      itemId: i.item_id,
      qty: Number(i.qty),
      nameAr: i.name_ar,
      nameEn: i.name_en,
      category: i.category,
      price: Number(i.price),
      perPax: Boolean(i.per_pax)
    }))
  };
}

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------
router.get('/rg/catalog', requireRole('manager', 'staff'), requireVisibility('staff', 'quotes'), async (_req, res, next) => {
  try {
    const pool = getPool();
    const catalog = await rg.loadCatalog(pool);
    const packages = await pool.query(
      `SELECT id FROM rg_packages WHERE is_active ORDER BY id DESC`
    );
    const full = [];
    for (const row of packages.rows) {
      const pkg = await readPackage(pool, row.id);
      if (pkg) full.push(pkg);
    }
    return res.json({
      venues: catalog.venues.map(shapeVenue),
      items: catalog.items.map(shapeItem),
      settings: catalog.settings,
      packages: full
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/rg/venues/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = req.body || {};
    const fields = [];
    const values = [];

    const setNumber = (column, value) => {
      if (value === undefined) return;
      if (value === null || value === '') {
        values.push(null);
      } else {
        if (badMoney(value)) throw Object.assign(new Error('قيمة غير صالحة في الأسعار.'), { status: 400 });
        values.push(Number(value));
      }
      fields.push(`${column} = $${values.length}`);
    };

    setNumber('price_half_day', body.priceHalfDay);
    setNumber('price_full_day', body.priceFullDay);
    setNumber('pkg450_half', body.pkg450Half);
    setNumber('pkg450_full', body.pkg450Full);
    setNumber('pkg650_half', body.pkg650Half);
    setNumber('pkg650_full', body.pkg650Full);

    if (body.pkg450Free !== undefined) {
      values.push(Boolean(body.pkg450Free));
      fields.push(`pkg450_free = $${values.length}`);
    }
    if (body.pkg650Free !== undefined) {
      values.push(Boolean(body.pkg650Free));
      fields.push(`pkg650_free = $${values.length}`);
    }
    if (body.noteAr !== undefined) {
      values.push(String(body.noteAr || '').slice(0, 600));
      fields.push(`note_ar = $${values.length}`);
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'مفيش أي تعديل في الطلب.' });
    }

    values.push(id);
    const updated = await getPool().query(
      `UPDATE rg_venues SET ${fields.join(', ')}, updated_at = now() WHERE id = $${values.length} RETURNING *`,
      values
    );
    if (updated.rowCount === 0) return res.status(404).json({ error: 'القاعة غير موجودة.' });
    return res.json({ venue: shapeVenue(updated.rows[0]) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// Catalogue items: manager and staff both keep the lists current.
// The staff is not read-only here: they add new items and edit existing ones
// (name, price, unit, description). Deleting an item stays with the manager,
// like every other destructive action in this file.
// ---------------------------------------------------------------------------
const ITEM_CATEGORIES = ['equipment', 'beverage', 'meal'];

function readItemFields(body) {
  const fields = [];
  const values = [];
  const add = (column, value) => {
    values.push(value);
    fields.push(`${column} = $${values.length}`);
  };

  if (body.category !== undefined) {
    const category = String(body.category || '').trim();
    if (!ITEM_CATEGORIES.includes(category)) {
      throw Object.assign(new Error('اختر نوع البند.'), { status: 400 });
    }
    add('category', category);
  }
  if (body.nameAr !== undefined) {
    const name = String(body.nameAr || '').trim();
    if (name.length < 2) throw Object.assign(new Error('الاسم قصير جداً.'), { status: 400 });
    add('name_ar', name.slice(0, 160));
  }
  if (body.nameEn !== undefined) add('name_en', String(body.nameEn || '').trim().slice(0, 160));
  if (body.price !== undefined) {
    if (badMoney(body.price)) throw Object.assign(new Error('سعر غير صالح.'), { status: 400 });
    add('price', Number(body.price));
  }
  if (body.unitAr !== undefined) add('unit_ar', String(body.unitAr || '').slice(0, 60));
  if (body.unitEn !== undefined) add('unit_en', String(body.unitEn || '').slice(0, 60));
  if (body.descriptionAr !== undefined) add('description_ar', String(body.descriptionAr || '').slice(0, 800));
  if (body.descriptionEn !== undefined) add('description_en', String(body.descriptionEn || '').slice(0, 800));
  if (body.perPax !== undefined) add('per_pax', Boolean(body.perPax));

  return { fields, values };
}

function newItemSlug(category) {
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${category}-custom-${stamp}${rand}`;
}

router.post('/rg/items', requireRole('manager', 'staff'), requireVisibility('staff', 'quotes'), async (req, res, next) => {
  try {
    const body = req.body || {};
    const pool = getPool();
    const category = String(body.category || '').trim();
    const nameAr = String(body.nameAr || '').trim();
    const nameEn = String(body.nameEn || '').trim();
    if (!ITEM_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: 'اختر نوع البند.' });
    }
    if (nameAr.length < 2) return res.status(400).json({ error: 'الاسم قصير جداً.' });
    if (badMoney(body.price === undefined ? 0 : body.price)) {
      return res.status(400).json({ error: 'سعر غير صالح.' });
    }

    const next = await pool.query(
      'SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM rg_items WHERE category = $1',
      [category]
    );

    // name_en is NOT NULL in the table: an item saved with only its Arabic name
    // keeps the Arabic name there too, the same way the printed lists do.
    const inserted = await pool.query(
      `INSERT INTO rg_items
         (slug, category, name_ar, name_en, description_ar, description_en,
          price, unit_ar, unit_en, per_pax, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        newItemSlug(category),
        category,
        nameAr.slice(0, 160),
        (nameEn || nameAr).slice(0, 160),
        String(body.descriptionAr || '').slice(0, 800),
        String(body.descriptionEn || '').slice(0, 800),
        Number(body.price === undefined ? 0 : body.price),
        String(body.unitAr || '').slice(0, 60),
        String(body.unitEn || '').slice(0, 60),
        Boolean(body.perPax),
        Number(next.rows[0].next) || 1
      ]
    );
    return res.status(201).json({ item: shapeItem(inserted.rows[0]) });
  } catch (err) {
    return next(err);
  }
});

router.patch('/rg/items/:id', requireRole('manager', 'staff'), requireVisibility('staff', 'quotes'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const body = req.body || {};
    let fields;
    let values;
    try {
      ({ fields, values } = readItemFields(body));
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      throw err;
    }
    if (fields.length === 0) {
      return res.status(400).json({ error: 'مفيش أي تعديل في الطلب.' });
    }

    values.push(id);
    const updated = await getPool().query(
      `UPDATE rg_items SET ${fields.join(', ')}, updated_at = now() WHERE id = $${values.length} RETURNING *`,
      values
    );
    if (updated.rowCount === 0) return res.status(404).json({ error: 'البند غير موجود.' });
    return res.json({ item: shapeItem(updated.rows[0]) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/rg/items/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    // Retire the item instead of deleting the row: saved packages keep their
    // line, and the list simply stops offering it.
    const updated = await getPool().query(
      'UPDATE rg_items SET is_active = false, updated_at = now() WHERE id = $1 AND is_active RETURNING id',
      [id]
    );
    if (updated.rowCount === 0) return res.status(404).json({ error: 'البند غير موجود.' });
    return res.json({ deleted: true, id });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// Packages built from the catalogue
// ---------------------------------------------------------------------------
async function savePackageItems(client, packageId, items) {
  await client.query('DELETE FROM rg_package_items WHERE package_id = $1', [packageId]);
  for (const entry of items || []) {
    const itemId = Number(entry && entry.id);
    const qty = Number(entry && entry.qty);
    if (!itemId || !Number.isFinite(qty) || qty <= 0) continue;
    await client.query(
      'INSERT INTO rg_package_items (package_id, item_id, qty) VALUES ($1, $2, $3)',
      [packageId, itemId, qty]
    );
  }
}

router.post('/rg/packages', requireRole('manager', 'staff'), requireVisibility('staff', 'quotes'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const body = req.body || {};
    const nameAr = String(body.nameAr || '').trim();
    if (nameAr.length < 2) return res.status(400).json({ error: 'اكتب اسم الباقة.' });
    const pricingMode = body.pricingMode === 'fixed' ? 'fixed' : 'per_person';
    if (badMoney(body.price)) return res.status(400).json({ error: 'سعر الباقة غير صالح.' });
    const venueId = Number(body.venueId) || null;

    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO rg_packages (name_ar, name_en, venue_id, pricing_mode, price, notes_ar, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        nameAr.slice(0, 160),
        String(body.nameEn || '').trim().slice(0, 160),
        venueId,
        pricingMode,
        Number(body.price) || 0,
        String(body.notesAr || '').slice(0, 800),
        req.user ? req.user.id : null
      ]
    );
    const packageId = inserted.rows[0].id;
    await savePackageItems(client, packageId, body.items);
    await client.query('COMMIT');
    const pkg = await readPackage(pool, packageId);
    return res.status(201).json({ package: pkg });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.post('/rg/published-packages', requireRole('manager'), async (req,res,next)=>{
 const pool=getPool(),client=await pool.connect();try{const body=req.body||{},pkg=body.package||{},pub=body.publish||{};const nameAr=String(pkg.nameAr||'').trim(),venueId=Number(pkg.venueId)||null,price=Number(pkg.price),eventDate=String(pub.eventDate||'').trim(),timeSlot=String(pub.timeSlot||'').trim(),capacity=Number(pub.capacity),chairsCount=Number(pub.chairsCount||0),photographyPrice=Number(pub.photographyPrice||0),audience=String(pub.audience||'mixed');const validDate=/^\d{4}-\d{2}-\d{2}$/.test(eventDate)&&!Number.isNaN(Date.parse(`${eventDate}T12:00:00Z`))&&new Date(`${eventDate}T12:00:00Z`).toISOString().slice(0,10)===eventDate;if(nameAr.length<2)return res.status(400).json({error:'اكتب اسم الباقة.'});if(badMoney(price)||!venueId)return res.status(400).json({error:'السعر أو القاعة غير صالحين.'});if(!validDate||!timeSlot)return res.status(400).json({error:'حدد تاريخ وميعاد العرض.'});if(!Number.isInteger(capacity)||capacity<1||!Number.isInteger(chairsCount)||chairsCount<0||badMoney(photographyPrice))return res.status(400).json({error:'السعة أو الأسعار غير صالحة.'});if(!['mixed','girls','boys','families'].includes(audience))return res.status(400).json({error:'نوع الجمهور غير صالح.'});const imageData=String(pub.imageData||'').trim(),imageUrl=imageData?await saveOfferImage(imageData):'/images/pkg-royal-wedding.jpg',notes=String(pkg.notesAr||'').trim().slice(0,800);await client.query('BEGIN');const venue=await client.query('SELECT name_ar FROM rg_venues WHERE id=$1 AND is_active',[venueId]);if(!venue.rowCount){await client.query('ROLLBACK');return res.status(400).json({error:'القاعة غير متاحة.'});}const inserted=await client.query(`INSERT INTO rg_packages(name_ar,name_en,venue_id,pricing_mode,price,notes_ar,created_by) VALUES($1,$2,$3,'fixed',$4,$5,$6) RETURNING id`,[nameAr.slice(0,160),String(pkg.nameEn||'').trim().slice(0,160),venueId,price,notes,req.user?req.user.id:null]);const packageId=Number(inserted.rows[0].id);await savePackageItems(client,packageId,pkg.items);const event=await client.query(`INSERT INTO events(title,category,venue_name,capacity,chairs_count,photography_price,event_date,time_slot,price,description,image_url,audience) VALUES($1,'باقات رويال جيت',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,[nameAr.slice(0,160),venue.rows[0].name_ar,capacity,chairsCount,photographyPrice,eventDate,timeSlot,price,String(pub.description||notes||'باقة رويال جيت').slice(0,2000),imageUrl,audience]);await client.query('INSERT INTO rg_published_packages(package_id,event_id,created_by) VALUES($1,$2,$3)',[packageId,event.rows[0].id,req.user?req.user.id:null]);await client.query('COMMIT');return res.status(201).json({package:await readPackage(pool,packageId),event:{id:Number(event.rows[0].id)}});}catch(err){await client.query('ROLLBACK').catch(()=>{});return next(err);}finally{client.release();}
});

router.patch('/rg/packages/:id', requireRole('manager'), async (req, res, next) => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    const body = req.body || {};
    const fields = [];
    const values = [];

    if (body.nameAr !== undefined) {
      const nameAr = String(body.nameAr || '').trim();
      if (nameAr.length < 2) return res.status(400).json({ error: 'اكتب اسم الباقة.' });
      values.push(nameAr.slice(0, 160));
      fields.push(`name_ar = $${values.length}`);
    }
    if (body.nameEn !== undefined) {
      values.push(String(body.nameEn || '').slice(0, 160));
      fields.push(`name_en = $${values.length}`);
    }
    if (body.price !== undefined) {
      if (badMoney(body.price)) return res.status(400).json({ error: 'سعر الباقة غير صالح.' });
      values.push(Number(body.price));
      fields.push(`price = $${values.length}`);
    }
    if (body.pricingMode !== undefined) {
      values.push(body.pricingMode === 'fixed' ? 'fixed' : 'per_person');
      fields.push(`pricing_mode = $${values.length}`);
    }
    if (body.venueId !== undefined) {
      values.push(Number(body.venueId) || null);
      fields.push(`venue_id = $${values.length}`);
    }
    if (body.notesAr !== undefined) {
      values.push(String(body.notesAr || '').slice(0, 800));
      fields.push(`notes_ar = $${values.length}`);
    }

    await client.query('BEGIN');
    if (fields.length > 0) {
      values.push(id);
      const updated = await client.query(
        `UPDATE rg_packages SET ${fields.join(', ')}, updated_at = now() WHERE id = $${values.length} RETURNING id`,
        values
      );
      if (updated.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'الباقة غير موجودة.' });
      }
    }
    if (Array.isArray(body.items)) {
      await savePackageItems(client, id, body.items);
    }
    const link=await client.query('SELECT event_id FROM rg_published_packages WHERE package_id=$1 FOR UPDATE',[id]);
    if(link.rowCount){const row=(await client.query('SELECT p.name_ar,p.price,p.notes_ar,v.name_ar venue_name FROM rg_packages p LEFT JOIN rg_venues v ON v.id=p.venue_id WHERE p.id=$1',[id])).rows[0];await client.query('UPDATE events SET title=$1,venue_name=$2,price=$3,description=$4 WHERE id=$5',[row.name_ar,row.venue_name||'',Number(row.price),String(row.notes_ar||''),link.rows[0].event_id]);}
    await client.query('COMMIT');
    const pkg = await readPackage(pool, id);
    return res.json({ package: pkg });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.delete('/rg/packages/:id', requireRole('manager'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const client=await getPool().connect();await client.query('BEGIN');
    const link=await client.query('SELECT event_id FROM rg_published_packages WHERE package_id=$1 FOR UPDATE',[id]);
    if(link.rowCount)await client.query('UPDATE events SET is_active=false WHERE id=$1',[link.rows[0].event_id]);
    const deleted=await client.query('DELETE FROM rg_packages WHERE id=$1 RETURNING id',[id]);
    if(!deleted.rowCount){await client.query('ROLLBACK');client.release();return res.status(404).json({error:'الباقة غير موجودة.'});}
    await client.query('COMMIT');client.release();
    if (deleted.rowCount === 0) return res.status(404).json({ error: 'الباقة غير موجودة.' });
    return res.json({ deleted: true, id });
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// Custom request: compute, and the PDF the booking forms already print
// ---------------------------------------------------------------------------
router.post('/rg/quote', requireRole('manager', 'staff'), requireVisibility('staff', 'quotes'), async (req, res, next) => {
  try {
    const pool = getPool();
    const catalog = await rg.loadCatalog(pool);
    const quote = rg.computeQuote(req.body || {}, catalog);
    return res.json({ quote });
  } catch (err) {
    return next(err);
  }
});

// Confirm a custom quote into the durable booking log. Prices and totals are
// recalculated from the current server-side catalog, never trusted from the client.
router.post('/rg/quote-orders', requireRole('manager', 'staff'), requireVisibility('staff', 'quotes'), async (req, res, next) => {
  try {
    const pool = getPool();
    const body = req.body || {};
    const pax = Number(body.pax);
    if (!Number.isInteger(pax) || pax < 0 || pax > 100000) {
      return res.status(400).json({ error: 'عدد الأفراد غير صالح.' });
    }
    if (!Array.isArray(body.items) || body.items.length > 500) {
      return res.status(400).json({ error: 'قائمة البنود غير صالحة.' });
    }
    const items = [];
    const seenItems = new Set();
    for (const raw of body.items) {
      const id = Number(raw && raw.id);
      const qty = Number(raw && raw.qty);
      if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(qty) || qty < 0 || qty > 100000) {
        return res.status(400).json({ error: 'كمية أحد البنود غير صالحة.' });
      }
      if (seenItems.has(id)) return res.status(400).json({ error: 'يوجد بند مكرر في الطلب.' });
      seenItems.add(id);
      if (qty > 0) items.push({ id, qty });
    }
    const request = {
      venueId: body.venueId ? Number(body.venueId) : null,
      dayType: body.dayType === 'full' ? 'full' : 'half',
      tier: ['pkg450', 'pkg650'].includes(body.tier) ? body.tier : 'none',
      pax,
      items
    };
    if (request.tier !== 'none' && request.pax <= 0) {
      return res.status(400).json({ error: 'حدد عدد الأفراد قبل تأكيد الباقة.' });
    }
    if (request.venueId !== null && (!Number.isInteger(request.venueId) || request.venueId <= 0)) {
      return res.status(400).json({ error: 'اختيار القاعة غير صالح.' });
    }
    const catalog = await rg.loadCatalog(pool);
    if (request.venueId !== null && !catalog.venues.some((venue) => Number(venue.id) === request.venueId)) {
      return res.status(400).json({ error: 'القاعة المختارة لم تعد متاحة، حدّث القوائم وحاول مرة أخرى.' });
    }
    const availableItemIds = new Set(catalog.items.map((item) => Number(item.id)));
    if (request.items.some((item) => !availableItemIds.has(item.id))) {
      return res.status(400).json({ error: 'أحد البنود لم يعد متاحاً، حدّث القوائم وحاول مرة أخرى.' });
    }
    const quote = rg.computeQuote(request, catalog);
    if (quote.lines.length === 0) {
      return res.status(400).json({ error: 'اختار قاعة أو بند واحد على الأقل قبل التأكيد.' });
    }
    const saved = await pool.query(
      `INSERT INTO rg_quote_orders (user_id, created_by_name, request_snapshot, quote_snapshot)
       VALUES ($1, $2, $3::jsonb, $4::jsonb)
       RETURNING id, created_by_name, request_snapshot, quote_snapshot, created_at`,
      [req.user.id, req.user.full_name || req.user.username || '', JSON.stringify(request), JSON.stringify(quote)]
    );
    return res.status(201).json({ order: saved.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.get('/rg/quote-orders', requireRole('manager', 'staff'), requireVisibility('staff', 'quote_orders'), async (_req, res, next) => {
  try {
    const result = await getPool().query(
      `SELECT id, created_by_name, request_snapshot, quote_snapshot, created_at
         FROM rg_quote_orders
        ORDER BY created_at DESC, id DESC
        LIMIT 200`
    );
    return res.json({ orders: result.rows });
  } catch (err) {
    return next(err);
  }
});

router.get('/rg/site-bookings', requireRole('manager', 'staff'), requireVisibility('staff', 'quote_orders'), async (req, res, next) => {
  try {
    const type = ['all', 'event', 'ticket', 'quote'].includes(String(req.query.type || 'all'))
      ? String(req.query.type || 'all') : 'all';
    const result = await getPool().query(
      `WITH site_bookings AS (
        SELECT b.id, 'booking'::text AS source,
               CASE WHEN b.booking_type = 'ticket' THEN 'ticket' ELSE 'event' END AS type,
               CASE WHEN b.booking_type = 'ticket' THEN 'حجز تذاكر'
                    WHEN b.booking_type = 'custom' THEN 'حجز حفلة مخصص' ELSE 'حجز حفلة' END AS type_label,
               b.booking_code AS reference, b.created_at,
               COALESCE(NULLIF(b.client_name, ''), u.full_name, u.username, 'غير محدد') AS customer_name,
               COALESCE(NULLIF(b.client_phone, ''), u.phone, '') AS customer_phone,
               COALESCE(NULLIF(b.client_email, ''), u.email, '') AS customer_email,
               COALESCE(NULLIF(b.party_title, ''), e.title, 'حجز') AS title,
               jsonb_build_object('bookingType', b.booking_type, 'venue', COALESCE(NULLIF(b.custom_venue, ''), e.venue_name, ''), 'wantsChairs', b.wants_chairs, 'chairStyle', b.chair_style, 'chairsCount', b.chairs_count, 'wantsSound', b.wants_sound_system, 'soundCount', b.sound_system_count, 'wantsPhotography', b.wants_photography, 'photographyPrice', b.photography_price, 'guestCount', b.guest_count, 'ticketCount', b.ticket_count, 'notes', b.customer_notes, 'requestedDate', b.requested_date) AS details,
               CASE WHEN b.booking_type = 'ticket'
                    THEN concat(COALESCE(b.ticket_count, b.guest_count), ' تذكرة · ', b.party_title)
                    ELSE concat('عدد الأفراد: ', b.guest_count,
                      CASE WHEN b.wants_chairs THEN concat(' · كراسي ', b.chair_style, ' × ', b.chairs_count) ELSE '' END,
                      CASE WHEN b.wants_sound_system THEN concat(' · نظام صوت × ', b.sound_system_count) ELSE '' END,
                      CASE WHEN b.wants_photography THEN concat(' · تصوير ', b.photography_price, ' ج.م') ELSE '' END,
                      CASE WHEN b.customer_notes <> '' THEN concat(' · ', b.customer_notes) ELSE '' END)
               END AS items_summary,
               b.total_price::float8 AS total, b.status,
               CASE b.status WHEN 'pending_manager' THEN 'بانتظار الإدارة' WHEN 'approved' THEN 'مؤكد' WHEN 'completed' THEN 'مكتمل' WHEN 'rejected' THEN 'مرفوض' WHEN 'cancelled' THEN 'ملغي' ELSE b.status END AS status_label,
               ''::text AS created_by_name
          FROM bookings b
          LEFT JOIN users u ON u.id = b.user_id
          LEFT JOIN events e ON e.id = b.event_id
         WHERE b.booking_type <> 'ticket' OR COALESCE(b.payment_status, '') <> 'failed'
        UNION ALL
        SELECT q.id, 'quote'::text AS source, 'quote'::text AS type, 'طلب رويال جيت' AS type_label,
               concat('RG-', q.id) AS reference, q.created_at,
               '' AS customer_name, '' AS customer_phone, '' AS customer_email,
               COALESCE(NULLIF(q.quote_snapshot->'venue'->>'nameAr', ''), 'طلب رويال جيت') AS title,
               q.request_snapshot AS details,
               COALESCE((SELECT string_agg(line->>'labelAr', ' · ' ORDER BY ord)
                           FROM jsonb_array_elements(q.quote_snapshot->'lines') WITH ORDINALITY AS lines(line, ord)), '') AS items_summary,
               COALESCE((q.quote_snapshot->>'total')::float8, 0) AS total,
               'confirmed'::text AS status, 'مؤكد' AS status_label, q.created_by_name
          FROM rg_quote_orders q
      )
      SELECT id, source, type, type_label AS "typeLabel", reference, created_at AS "createdAt",
             customer_name AS "customerName", customer_phone AS "customerPhone", customer_email AS "customerEmail",
             title, details, items_summary AS "itemsSummary", total, status, status_label AS "statusLabel", created_by_name AS "createdByName"
        FROM site_bookings
       WHERE $1 = 'all' OR type = $1
       ORDER BY "createdAt" DESC, source ASC, id DESC`,
      [type]
    );
    return res.json({ bookings: result.rows, type });
  } catch (err) {
    return next(err);
  }
});

router.post('/rg/quote/pdf', requireRole('manager', 'staff'), requireVisibility('staff', 'quotes'), async (req, res, next) => {
  try {
    const pool = getPool();
    const catalog = await rg.loadCatalog(pool);
    const quote = rg.computeQuote(req.body || {}, catalog);
    if (quote.lines.length === 0) {
      return res.status(400).json({ error: 'اختار قاعة أو بند واحد على الأقل قبل الطباعة.' });
    }
    const buffer = await buildQuotePdf(quote, {
      reference: `RG-${Date.now().toString().slice(-8)}`,
      preparedBy: req.user ? (req.user.full_name || req.user.username || '') : '',
      date: new Date().toISOString().slice(0, 10)
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="royal-gate-quote.pdf"');
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
