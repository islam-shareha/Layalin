(function (root) {
  'use strict';

  const escapeHtml = (root.LayaliUI && root.LayaliUI.escapeHtml) || ((value) => String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])));
  const formatCurrency = (root.LayaliUI && root.LayaliUI.formatCurrency) || ((value) => `${Number(value) || 0} ج.م`);
  const showToast = (root.LayaliUI && root.LayaliUI.showToast) || (() => {});

  // Non-hotel data extracted from Royal Gate Conference & E& Egypt Quotation PDFs + Layalin Cafes
  const PDF_EVENT_CATALOG = {
    venues: [
      {
        id: 'royal-gate-conference',
        name: 'Royal Gate Conference Hall',
        category: 'مؤتمرات واجتماعات',
        size: '228 م² (19×12×3م)',
        capacity: 200,
        chairsDefault: 180,
        capacities: { uShape: 40, round: 180, long: 35, theatre: 200 },
        halfDay: 6800,
        fullDay: 10000,
        pkg450Half: 3400,
        pkg450Full: 5000,
        pkg650Half: 0,
        pkg650Full: 0,
        notes: 'تشمل مضيف مؤتمرات متفرغ + تجهيزات صوت ومرئيات قياسية',
        image: '/photos/Screenshot 2026-12-03 182807.png'
      },
      {
        id: 'rooftop',
        name: 'Royal Gate — Rooftop',
        category: 'مؤتمرات واجتماعات',
        size: 'تراس مفتوح',
        capacity: 100,
        chairsDefault: 90,
        capacities: { uShape: 20, round: 90, long: 35, theatre: 100 },
        halfDay: 3500,
        fullDay: 6000,
        pkg450Half: 0,
        pkg450Full: 0,
        pkg650Half: 0,
        pkg650Full: 0,
        notes: 'مناسب للندوات المفتوحة واللقاءات المسائية',
        image: '/photos/Screenshot 2026-12-03 182858.png'
      },
      {
        id: 'meeting-office',
        name: 'Royal Gate — Meeting Office',
        category: 'مؤتمرات واجتماعات',
        size: 'غرفة اجتماعات تنفيذية',
        capacity: 15,
        chairsDefault: 15,
        capacities: { uShape: 0, round: 0, long: 8, theatre: 15 },
        halfDay: 2800,
        fullDay: 2800,
        pkg450Half: 1700,
        pkg450Full: 1700,
        pkg650Half: 0,
        pkg650Full: 0,
        notes: 'مثالي لاجتماعات الشركات والـ VIP (طاولة 8 أو مسرح 15)',
        image: '/photos/Screenshot 2026-12-03 182807.png'
      },
      {
        id: 'main-garden',
        name: 'Royal Gate — Main Garden',
        category: 'مؤتمرات واجتماعات',
        size: 'الحديقة الرئيسية',
        capacity: 150,
        chairsDefault: 150,
        capacities: { uShape: 50, round: 80, long: 80, theatre: 150 },
        halfDay: 5000,
        fullDay: 5600,
        pkg450Half: 3000,
        pkg450Full: 3000,
        pkg650Half: 0,
        pkg650Full: 0,
        notes: 'متاح شاشة خارجية 18 م² عند الطلب (+6,000 ج.م)',
        image: '/photos/Screenshot 2026-12-03 182839.png'
      },
      {
        id: 'upper-garden',
        name: 'Royal Gate — Upper Garden',
        category: 'إيفينتات وحفلات',
        size: 'الحديقة العلوية',
        capacity: 70,
        chairsDefault: 70,
        capacities: { uShape: 0, round: 45, long: 35, theatre: 70 },
        halfDay: 3000,
        fullDay: 3000,
        pkg450Half: 0,
        pkg450Full: 0,
        pkg650Half: 0,
        pkg650Full: 0,
        notes: 'متاح شاشة خارجية 18 م² عند الطلب (+6,000 ج.م)',
        image: '/photos/Screenshot 2026-12-03 182839.png'
      },
      {
        id: 'exterior-nile',
        name: 'Royal Gate — Exterior Nile Area',
        category: 'إيفينتات وحفلات',
        size: 'إطلالة النيل الخارجية',
        capacity: 100,
        chairsDefault: 100,
        capacities: { uShape: 40, round: 50, long: 60, theatre: 100 },
        halfDay: 6000,
        fullDay: 6000,
        pkg450Half: 3000,
        pkg450Full: 3000,
        pkg650Half: 0,
        pkg650Full: 0,
        notes: 'منطقة نيلية مفتوحة للمؤتمرات والسهرات · متاح شاشة 18 م²',
        image: '/photos/Screenshot 2026-12-03 182907.png'
      },
      {
        id: 'lounge',
        name: 'Royal Gate — Lounge',
        category: 'كافيهات ولاونج',
        size: 'لاونج خاص',
        capacity: 50,
        chairsDefault: 50,
        capacities: { uShape: 0, round: 30, long: 25, theatre: 50 },
        halfDay: 4000,
        fullDay: 4000,
        pkg450Half: 2800,
        pkg450Full: 2800,
        pkg650Half: 0,
        pkg650Full: 0,
        notes: 'مناسب لاجتماعات الكافيه واللاونج واللقاءات غير الرسمية',
        image: '/photos/Screenshot 2026-12-03 182907.png'
      },
      {
        id: 'small-meeting-roof',
        name: 'Royal Gate — Small Meeting Roof',
        category: 'كافيهات ولاونج',
        size: 'روف اجتماعات مصغر',
        capacity: 15,
        chairsDefault: 15,
        capacities: { uShape: 0, round: 0, long: 8, theatre: 15 },
        halfDay: 600,
        fullDay: 600,
        pkg450Half: 0,
        pkg450Full: 0,
        pkg650Half: 0,
        pkg650Full: 0,
        notes: 'جلسة روف سريعة لورش العمل والاجتماعات المصغرة',
        image: '/photos/Screenshot 2026-12-03 182858.png'
      },
      {
        id: 'the-horizon',
        name: 'Royal Gate — The Horizon',
        category: 'مؤتمرات واجتماعات',
        size: 'قاعة ذا هورايزون',
        capacity: 20,
        chairsDefault: 20,
        capacities: { uShape: 20, round: 20, long: 20, theatre: 20 },
        halfDay: 5000,
        fullDay: 5000,
        pkg450Half: 3000,
        pkg450Full: 3000,
        pkg650Half: 1000,
        pkg650Full: 1000,
        notes: 'سعة ثابتة 20 فرد بجميع الترتيبات',
        image: '/photos/Screenshot 2026-12-03 182858.png'
      },
      {
        id: 'indoor-hall',
        name: 'Royal Gate — Indoor Hall',
        category: 'مؤتمرات واجتماعات',
        size: 'القاعة الداخلية (عرض E& Egypt)',
        capacity: 80,
        chairsDefault: 80,
        capacities: { uShape: 30, round: 60, long: 30, theatre: 80 },
        halfDay: 4000,
        fullDay: 4000,
        pkg450Half: 2500,
        pkg450Full: 2500,
        pkg650Half: 0,
        pkg650Full: 0,
        notes: 'قاعة داخلية مجهزة للمؤتمرات والدورات التدريبية',
        image: '/photos/Screenshot 2026-12-03 182807.png'
      },
      {
        id: 'alegria-cafe',
        name: 'Alegria Cafe — أسيوط',
        category: 'كافيهات ولاونج',
        size: 'كافيه ولاونج VIP',
        capacity: 80,
        chairsDefault: 80,
        capacities: { uShape: 0, round: 60, long: 40, theatre: 80 },
        halfDay: 8000,
        fullDay: 8000,
        pkg450Half: 8000,
        pkg450Full: 8000,
        pkg650Half: 8000,
        pkg650Full: 8000,
        notes: 'حفلات كافيهات وإطلاق منتجات وسهرات VIP بإطلالة النيل',
        image: '/photos/Screenshot 2026-12-03 182709.png'
      },
      {
        id: 'happy-dolphin',
        name: 'Happy Dolphin — أسيوط',
        category: 'كافيهات ولاونج',
        size: 'تراس وقاعة مفتوحة',
        capacity: 150,
        chairsDefault: 150,
        capacities: { uShape: 40, round: 120, long: 60, theatre: 150 },
        halfDay: 9000,
        fullDay: 9000,
        pkg450Half: 9000,
        pkg450Full: 9000,
        pkg650Half: 9000,
        pkg650Full: 9000,
        notes: 'إيفينتات كافيهات وتراس وحفلات جماعية',
        image: '/photos/HappyDolphen1.jpg'
      }
    ],

    equipment: [
      { id: 'sound1', name: 'Sound System 1 (2 سماعة + 1 مايك لاسلكي)', price: 1950 },
      { id: 'sound2', name: 'Sound System 2 (2 سماعة + 2 مايك لاسلكي + ميكسر)', price: 2950 },
      { id: 'datashow', name: 'Data Show (بروجيكتور + شاشة)', price: 1250 },
      { id: 'internet', name: 'Direct Internet (إنترنت مباشر للمؤتمر)', price: 1500 },
      { id: 'lcd', name: 'LCD Screen Samsung 4K - 50 Inch', price: 1000 },
      { id: 'led', name: 'LED Screen IP 3.19 (سعر المتر)', price: 500 },
      { id: 'podium', name: 'Podium 150 cm (منصة متحدث)', price: 1200 },
      { id: 'flipstand', name: 'Flip Chart Stand', price: 250 },
      { id: 'flippaper', name: 'Flip Chart Paper (1 Batch)', price: 300 },
      { id: 'walls', name: 'Covering Walls (تجهيز وتغطية الجدران)', price: 500 },
      { id: 'outdoor18', name: 'Large Outdoor Screen 18 m² (للحديقة/النيل)', price: 6000 },
      { id: 'parking', name: 'Private Parking (موقف خاص 18-20 سيارة)', price: 2750 },
      { id: 'dispenser', name: 'Water Dispenser (موزع مياه للمؤتمر)', price: 700 }
    ],

    coffeeBreaks: [
      { id: 'none', name: 'بدون Coffee Break', pricePerPerson: 0 },
      { id: 'cb1', name: 'Coffee Break 1 (شاي + نسكافيه 3×1 + 2 كوكيز)', pricePerPerson: 155 },
      { id: 'ongoing', name: 'Ongoing Beverages (3 شاي + 3 نسكافيه طوال اليوم)', pricePerPerson: 180 },
      { id: 'cb3', name: 'Coffee Break 3 (نسكافيه + 4 حلويات شرقية + 4 ساليزون)', pricePerPerson: 185 },
      { id: 'cb2', name: 'Coffee Break 2 (نسكافيه + ساندويتش تركي وسوسيس وكرواسون نوتيلا + مياه)', pricePerPerson: 280 },
      { id: 'water', name: 'Small Mineral Water 600 ML', pricePerPerson: 12 }
    ],

    meals: [
      { id: 'none', name: 'بدون وجبات Business Menu', pricePerPerson: 0 },
      { id: 'quarter-chicken', name: '¼ Grilled Chicken + أرز + بطاطس + سلطات + مياه', pricePerPerson: 247 },
      { id: 'fillet', name: 'Fillet Meal (3 قطع فيليه + أرز بني + سلطات + مياه)', pricePerPerson: 300 },
      { id: 'kofta', name: 'Kofta Meal (شوربة لسان عصفور + 5 كفتة + أرز + سلطات)', pricePerPerson: 315 },
      { id: 'shish', name: 'Shish Tawouk Meal (شوربة + 5 شيش طاووق + أرز + سلطات)', pricePerPerson: 325 },
      { id: 'veg1', name: 'Vegetarian Meal 1 (مكرونة بشاميل نباتي + محشي ورق عنب + بطاطس)', pricePerPerson: 330 },
      { id: 'quarter-kofta', name: '¼ Grilled Chicken & 3 Pieces Kofta', pricePerPerson: 330 },
      { id: 'veg2', name: 'Vegetarian Meal 2 (مسقعة + محشي ورق عنب + أرز + بطاطس)', pricePerPerson: 399 },
      { id: 'mix2', name: 'Mix Grill 2 (شوربة + 3 كفتة + 3 شيش طاووق + أرز)', pricePerPerson: 405 },
      { id: 'half-kofta', name: '½ Grilled Chicken & 3 Pieces Kofta', pricePerPerson: 460 },
      { id: 'pigeon', name: 'Stuffed Pigeon Meal (حمام محشي فريك + 3 كفتة + أرز)', pricePerPerson: 485 },
      { id: 'mix1', name: 'Mix Grill 1 (شوربة + 2 كباب + 2 كفتة + ¼ فراخ)', pricePerPerson: 520 },
      { id: 'mix3', name: 'Mix Grill 3 (3 كباب + 3 كفتة + 3 شيش طاووق + أرز)', pricePerPerson: 640 },
      { id: 'mix4', name: 'Mix Grill 4 (حمام محشي + اسكالوب + كفتة + شيش طاووق)', pricePerPerson: 800 },
      { id: 'mix5', name: 'Mix Grill 5 (كباب + كفتة + ¼ فراخ + حمام محشي)', pricePerPerson: 835 },
      { id: 'mix6', name: 'Mix Grill 6 (كفتة + شيش + فراخ بانيه + مكرونة بشاميل)', pricePerPerson: 860 },
      { id: 'mix7', name: 'Mix Grill 7 (كباب + كفتة + شيش + موزة ضاني + ¼ فراخ)', pricePerPerson: 899 },
      { id: 'seafood', name: 'Mix Seafood (3 جمبري + 3 كاليماري + 3 فيليه + أرز بني)', pricePerPerson: 915 },
      { id: 'royal-guest', name: 'Royal Guest Meal (وجبة كبار الشخصيات الكاملة)', pricePerPerson: 1800 }
    ]
  };


  // -------------------------------------------------------------------------
  // Equipment list on the booking form. The manager and the staff keep it
  // current from the form itself; the customer page only reads it.
  // -------------------------------------------------------------------------
  const EQUIP_DIALOG_ID = 'equip-dialog';

  function equipChipHtml(eq, checked, canEdit) {
    const safeId = `equip-${eq.id}`;
    return `
      <div class="pdf-equip-chip" data-eq-chip="${escapeHtml(eq.id)}">
        <input type="checkbox" id="${escapeHtml(safeId)}" value="${escapeHtml(eq.id)}" ${checked ? 'checked' : ''}>
        <label for="${escapeHtml(safeId)}" class="pdf-equip-name">${escapeHtml(eq.name)}</label>
        <strong class="tabular">${formatCurrency(eq.price)}</strong>
        ${canEdit ? `<button type="button" class="pdf-equip-edit" data-eq-edit="${escapeHtml(eq.id)}">تعديل</button>` : ''}
      </div>`;
  }

  function renderEquipBox(box, canEdit, onChange) {
    const checked = new Set(
      Array.from(box.querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value)
    );
    box.innerHTML = PDF_EVENT_CATALOG.equipment
      .map((eq) => equipChipHtml(eq, checked.has(eq.id), canEdit))
      .join('');
    box.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (typeof onChange === 'function') onChange();
      });
    });
    box.querySelectorAll('[data-eq-edit]').forEach((btn) => {
      btn.addEventListener('click', () => openEquipDialog(btn.getAttribute('data-eq-edit'), canEdit, canEdit));
    });
  }

  function wireEquipBox(box, { canEdit, canEditItems, canDeleteItems, onChange }) {
    const editable = canEditItems !== false && canEdit !== false;
    box.__renderEquip = () => renderEquipBox(box, editable, onChange);
    box.__equipOptions = { canEditItems: editable, canDeleteItems: Boolean(canDeleteItems), onChange };
    box.__renderEquip();
  }

  function rerenderEquipLists() {
    document.querySelectorAll('.pdf-equip-grid').forEach((box) => {
      if (typeof box.__renderEquip === 'function') box.__renderEquip();
    });
  }

  async function fetchEquipmentList() {
    try {
      const res = await fetch('/api/event-equipment', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      const items = Array.isArray(data.items) ? data.items : [];
      if (items.length === 0) return;
      PDF_EVENT_CATALOG.equipment = items.map((item) => ({
        id: item.slug || item.id,
        name: item.name,
        price: Number(item.price) || 0
      }));
      rerenderEquipLists();
    } catch (err) {
      // keep the built-in list if the server cannot be reached
    }
  }

  function closeEquipDialog() {
    const el = document.getElementById(EQUIP_DIALOG_ID);
    if (el) el.remove();
  }

  function openEquipDialog(slug, canEdit, canDelete) {
    closeEquipDialog();
    const item = slug ? PDF_EVENT_CATALOG.equipment.find((eq) => String(eq.id) === String(slug)) : null;
    const heading = item ? 'تعديل بند' : 'إضافة بند جديد';
    const wrap = document.createElement('div');
    wrap.id = EQUIP_DIALOG_ID;
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="${heading}">
        <h3 class="rg-cat-title" style="margin-bottom:10px;">${heading}</h3>
        <div class="form-group">
          <label class="form-label" for="equip-name">اسم البند</label>
          <input class="form-control" id="equip-name" type="text" value="${item ? escapeHtml(item.name) : ''}">
        </div>
        <div class="form-group">
          <label class="form-label" for="equip-price">السعر (ج.م)</label>
          <input class="form-control tabular" id="equip-price" type="number" min="0" step="1" value="${item ? item.price : ''}">
        </div>
        <div class="rg-actions" style="margin-top:12px;">
          <button type="button" class="btn btn-primary btn-sm" id="equip-save">${item ? 'حفظ التعديل' : 'إضافة البند'}</button>
          <button type="button" class="btn btn-secondary btn-sm" id="equip-cancel">إلغاء</button>
          ${item && canDelete ? '<button type="button" class="btn btn-secondary btn-sm" id="equip-delete">حذف البند</button>' : ''}
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const nameEl = wrap.querySelector('#equip-name');
    if (nameEl) nameEl.focus();

    wrap.querySelector('#equip-cancel').addEventListener('click', closeEquipDialog);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) closeEquipDialog(); });

    wrap.querySelector('#equip-save').addEventListener('click', async () => {
      const name = (wrap.querySelector('#equip-name').value || '').trim();
      const price = Number(wrap.querySelector('#equip-price').value) || 0;
      if (name.length < 2) { showToast('اكتب اسم البند الأول.', 'error'); return; }
      try {
        const res = await fetch(item ? `/api/event-equipment/${encodeURIComponent(item.id)}` : '/api/event-equipment', {
          method: item ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ name, price })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'مش قادر أحفظ البند.');
        showToast(item ? 'تم حفظ تعديل البند.' : 'تمت إضافة البند، وهتلاقيه في القائمة على طول.', 'success');
        closeEquipDialog();
        await fetchEquipmentList();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    const delBtn = wrap.querySelector('#equip-delete');
    if (delBtn) {
      delBtn.addEventListener('click', async () => {
        try {
          const res = await fetch(`/api/event-equipment/${encodeURIComponent(item.id)}`, {
            method: 'DELETE',
            credentials: 'same-origin'
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'مش قادر أحذف البند.');
          showToast('تم حذف البند من القائمة.', 'success');
          closeEquipDialog();
          await fetchEquipmentList();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  }

  function initPdfEventPresetBuilder(prefix, options) {
    const container = document.getElementById(`${prefix}-pdf-preset-builder`);
    if (!container) return null;
    const opts = options || {};
    const canEditItems = opts.canEditItems !== false;
    const canDeleteItems = Boolean(opts.canDeleteItems);

    let selectedPresetImage = '';

    container.innerHTML = `
      <div class="pdf-preset-card stack-sm">
        <div class="row-between">
          <div>
            <strong style="font-size:0.95rem;">مُنشئ المؤتمرات والكافيهات والإيفينتات</strong>
          </div>
          <span class="badge badge-approved">Conferences &amp; Cafes</span>
        </div>

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="${prefix}-pdf-venue">القاعة / الكافيه</label>
            <select class="form-control" id="${prefix}-pdf-venue">
              ${PDF_EVENT_CATALOG.venues.map((v) => `<option value="${v.id}">${escapeHtml(v.name)} (${v.capacity} فرد)</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="${prefix}-pdf-duration">المدة وباقة المؤتمر</label>
            <select class="form-control" id="${prefix}-pdf-duration">
              <option value="half_none">نصف يوم (بدون باقة أفراد)</option>
              <option value="full_none">يوم كامل (بدون باقة أفراد)</option>
              <option value="half_450">نصف يوم + باقة 450 ج.م / فرد</option>
              <option value="full_450">يوم كامل + باقة 450 ج.م / فرد</option>
              <option value="half_650">نصف يوم + باقة 650 ج.م / فرد</option>
              <option value="full_650">يوم كامل + باقة 650 ج.م / فرد</option>
            </select>
          </div>
        </div>

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="${prefix}-pdf-guests">عدد الحضور المتوقع</label>
            <input class="form-control tabular" id="${prefix}-pdf-guests" type="number" min="1" max="2000" value="40">
          </div>
          <div class="form-group">
            <label class="form-label" for="${prefix}-pdf-coffeebreak">باقة Coffee Break</label>
            <select class="form-control" id="${prefix}-pdf-coffeebreak">
              ${PDF_EVENT_CATALOG.coffeeBreaks.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}${c.pricePerPerson ? ` (${c.pricePerPerson} ج.م/فرد)` : ''}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="${prefix}-pdf-meal">وجبات Business Menu</label>
          <select class="form-control" id="${prefix}-pdf-meal">
            ${PDF_EVENT_CATALOG.meals.map((m) => `<option value="${m.id}">${escapeHtml(m.name)}${m.pricePerPerson ? ` (${m.pricePerPerson} ج.م/فرد)` : ''}</option>`).join('')}
          </select>
        </div>

        <div class="form-group">
          <div class="row-between" style="align-items:center;margin-bottom:6px;">
            <span class="form-label" style="margin:0;">معدات وتجهيزات المؤتمر / الإيفينت (حسب قائمة الأسعار)</span>
            ${canEditItems ? `<button type="button" class="btn btn-secondary btn-sm" id="${prefix}-pdf-equip-add">إضافة بند</button>` : ''}
          </div>
          <div class="pdf-equip-grid" id="${prefix}-pdf-equip-list"></div>
        </div>

        <div class="row-between card-subtle" style="padding:10px 14px;">
          <div>
            <div class="muted" style="font-size:0.78rem;" id="${prefix}-pdf-summary-line">اختر المواصفات واضغط تطبيق</div>
            <strong class="tabular" id="${prefix}-pdf-total-preview" style="font-size:1.1rem; color: var(--ly-orange, #f97316);">0 ج.م</strong>
          </div>
          <button type="button" class="btn btn-gold btn-sm" id="${prefix}-apply-pdf-btn">تطبيق على نموذج الإيفينت</button>
        </div>
      </div>
    `;

    const venueSel = document.getElementById(`${prefix}-pdf-venue`);
    const durSel = document.getElementById(`${prefix}-pdf-duration`);
    const guestsInput = document.getElementById(`${prefix}-pdf-guests`);
    const cbSel = document.getElementById(`${prefix}-pdf-coffeebreak`);
    const mealSel = document.getElementById(`${prefix}-pdf-meal`);
    const equipBox = document.getElementById(`${prefix}-pdf-equip-list`);
    wireEquipBox(equipBox, {
      canEditItems,
      canDeleteItems,
      onChange: () => {
        if (typeof opts.onChange === 'function') opts.onChange();
      }
    });
    const equipAdd = document.getElementById(`${prefix}-pdf-equip-add`);
    if (equipAdd) {
      equipAdd.addEventListener('click', () => openEquipDialog(null, canEditItems, canDeleteItems));
    }
    const summaryEl = document.getElementById(`${prefix}-pdf-summary-line`);
    const totalEl = document.getElementById(`${prefix}-pdf-total-preview`);
    const applyBtn = document.getElementById(`${prefix}-apply-pdf-btn`);

    // The venue options are the manager's list from the database; the printed
    // Royal Gate catalogue above stays as the fallback and still supplies the
    // size, notes and photo for the venues it knows.
    let liveVenues = null;

    function staticVenue(name) {
      return PDF_EVENT_CATALOG.venues.find((v) => v.name === name) || null;
    }

    function venueForValue(value) {
      if (liveVenues) {
        const row = liveVenues.find((v) => String(v.name) === String(value));
        if (row) {
          const base = staticVenue(row.name) || {};
          const half = Number(row.price_half) || 0;
          const full = Number(row.price_full) || 0;
          const pick = (v, fallback) => (v === null || v === undefined ? fallback : Number(v) || 0);
          return {
            id: row.id,
            name: row.name,
            category: base.category || 'مؤتمرات واجتماعات',
            size: base.size || '',
            capacity: Number(row.capacity) || Number(base.capacity) || 0,
            chairsDefault: Number(base.chairsDefault) || Number(row.capacity) || 0,
            capacities: base.capacities || {},
            halfDay: half,
            fullDay: full,
            pkg450Half: pick(row.pkg450_half, half),
            pkg450Full: pick(row.pkg450_full, full),
            pkg650Half: pick(row.pkg650_half, half),
            pkg650Full: pick(row.pkg650_full, full),
            notes: base.notes || '',
            image: base.image || ''
          };
        }
      }
      return PDF_EVENT_CATALOG.venues.find((v) => v.id === value) || PDF_EVENT_CATALOG.venues[0];
    }

    async function loadLiveVenues() {
      if (!venueSel) return;
      try {
        const res = await fetch('/api/venues', { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = await res.json();
        const list = data && Array.isArray(data.venues) ? data.venues : [];
        if (!list.length) return;
        liveVenues = list;
        const keep = venueSel.value;
        venueSel.innerHTML = list.map((v) => {
          const name = String(v.name || '');
          const cap = Number(v.capacity) > 0 ? ` (${Number(v.capacity)} فرد)` : '';
          return `<option value="${escapeHtml(name)}">${escapeHtml(name + cap)}</option>`;
        }).join('');
        if (keep && list.some((v) => String(v.name) === keep)) venueSel.value = keep;
        updatePreview();
      } catch (_err) {
        // keep the printed catalogue list
      }
    }

    function computeState() {
      const venue = venueForValue(venueSel.value);
      const durKey = durSel.value;
      const isFull = durKey.startsWith('full_');
      const pkgRate = durKey.endsWith('_450') ? 450 : durKey.endsWith('_650') ? 650 : 0;
      const guests = Math.max(1, Number(guestsInput.value || 1));

      let venueCost = isFull ? venue.fullDay : venue.halfDay;
      if (pkgRate === 450) venueCost = isFull ? venue.pkg450Full : venue.pkg450Half;
      if (pkgRate === 650) venueCost = isFull ? venue.pkg650Full : venue.pkg650Half;

      const pkgCost = pkgRate * guests;
      const cb = PDF_EVENT_CATALOG.coffeeBreaks.find((c) => c.id === cbSel.value) || PDF_EVENT_CATALOG.coffeeBreaks[0];
      const meal = PDF_EVENT_CATALOG.meals.find((m) => m.id === mealSel.value) || PDF_EVENT_CATALOG.meals[0];
      const cbCost = cb.pricePerPerson * guests;
      const mealCost = meal.pricePerPerson * guests;

      const selectedEquipIds = Array.from(equipBox.querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value);
      const selectedEquip = PDF_EVENT_CATALOG.equipment.filter((eq) => selectedEquipIds.includes(eq.id));
      const equipCost = selectedEquip.reduce((sum, eq) => sum + eq.price, 0);

      const total = venueCost + pkgCost + cbCost + mealCost + equipCost;
      const durationLabel = isFull ? 'يوم كامل (9:00 ص - 6:00 م)' : 'نصف يوم (4-5 ساعات)';
      const pkgLabel = pkgRate > 0 ? `باقة مؤتمر ${pkgRate} ج.م/فرد` : 'إيجار القاعة فقط';

      const parts = [
        `${venue.name} (${venue.size})`,
        durationLabel,
        pkgLabel
      ];
      if (selectedEquip.length > 0) parts.push(`تجهيزات: ${selectedEquip.map((e) => e.name).join(' + ')}`);
      if (cb.pricePerPerson > 0) parts.push(`ضيافة: ${cb.name}`);
      if (meal.pricePerPerson > 0) parts.push(`غداء: ${meal.name}`);
      if (venue.notes) parts.push(venue.notes);

      return {
        venue,
        guests,
        total,
        durationLabel,
        pkgRate,
        description: parts.join(' | '),
        title: `${venue.category === 'كافيهات ولاونج' ? 'باقة كافيه وإيفينت' : 'باقة مؤتمر / فعالية'} — ${venue.name}`
      };
    }

    function updatePreview() {
      const state = computeState();
      summaryEl.textContent = `${state.venue.name} · ${state.guests} فرد · ${state.durationLabel}`;
      totalEl.textContent = formatCurrency(state.total);
    }

    [venueSel, durSel, guestsInput, cbSel, mealSel].forEach((el) => {
      el.addEventListener('change', updatePreview);
      el.addEventListener('input', updatePreview);
    });
    loadLiveVenues();
    equipBox.addEventListener('change', updatePreview);

    applyBtn.addEventListener('click', () => {
      const state = computeState();
      const titleInput = document.getElementById(`${prefix}-offer-title`);
      const venueInput = document.getElementById(`${prefix}-offer-venue`);
      const priceInput = document.getElementById(`${prefix}-offer-price`);
      const capInput = document.getElementById(`${prefix}-offer-capacity`);
      const chairsInput = document.getElementById(`${prefix}-offer-chairs`);
      const catSelect = document.getElementById(`${prefix}-offer-category`);
      const timeInput = document.getElementById(`${prefix}-offer-time`);
      const descInput = document.getElementById(`${prefix}-offer-description`);
      const presetHidden = document.getElementById(`${prefix}-offer-preset-image`);
      const previewBox = document.getElementById(`${prefix}-offer-image-preview-box`);
      const previewImg = document.getElementById(`${prefix}-offer-image-preview`);

      if (titleInput) titleInput.value = state.title;
      if (venueInput) {
        if (venueInput.tagName === 'SELECT') {
          const exists = Array.from(venueInput.options).some((o) => o.value === state.venue.name);
          if (!exists) {
            const opt = document.createElement('option');
            opt.value = state.venue.name;
            opt.textContent = state.venue.name;
            venueInput.appendChild(opt);
          }
        }
        venueInput.value = state.venue.name;
      }
      if (priceInput) priceInput.value = String(state.total);
      if (capInput) capInput.value = String(state.venue.capacity);
      if (chairsInput) chairsInput.value = String(Math.min(state.venue.capacity, Math.max(state.guests, state.venue.chairsDefault)));
      if (catSelect) {
        const exists = Array.from(catSelect.options).some((o) => o.value === state.venue.category);
        if (!exists) {
          const opt = document.createElement('option');
          opt.value = state.venue.category;
          opt.textContent = state.venue.category;
          catSelect.appendChild(opt);
        }
        catSelect.value = state.venue.category;
      }
      if (timeInput) timeInput.value = state.durationLabel;
      if (descInput) descInput.value = state.description;

      selectedPresetImage = state.venue.image;
      if (presetHidden) presetHidden.value = selectedPresetImage;
      if (previewImg && previewBox && selectedPresetImage) {
        previewImg.src = selectedPresetImage;
        previewBox.classList.remove('hidden');
      }

      if (showToast) {
        showToast('تم تعبئة بيانات المؤتمر/الكافيه من كتالوج الـ PDF.', 'success');
      }
    });

    updatePreview();
    return { updatePreview };
  }

  // XLSX-style CRM utilities & Calendar Component
  const CRM_STATUS_META = {
    pending: { label: 'مجدول / قيد الانتظار', cls: 'badge-review' },
    in_progress: { label: 'جاري التنفيذ', cls: 'badge-staff' },
    completed: { label: 'تم التنفيذ', cls: 'badge-approved' },
    cancelled: { label: 'ملغي', cls: 'badge-rejected' }
  };

  const CRM_PRIORITY_META = {
    low: { label: 'منخفضة', cls: 'badge-staff' },
    normal: { label: 'عادية', cls: 'badge-review' },
    high: { label: 'عالية', cls: 'badge-orange' },
    urgent: { label: 'عاجل', cls: 'badge-rejected' }
  };

  const WEEK_DAYS = [
    { key: 'S1', label: 'S' },
    { key: 'S2', label: 'S' },
    { key: 'M', label: 'M' },
    { key: 'T', label: 'T' },
    { key: 'W', label: 'W' },
    { key: 'R', label: 'R' },
    { key: 'F', label: 'F' }
  ];

  function crmStatusBadge(status) {
    const meta = CRM_STATUS_META[status] || { label: status, cls: 'badge-staff' };
    return `<span class="badge ${meta.cls}">${escapeHtml(meta.label)}</span>`;
  }

  function crmPriorityBadge(priority) {
    const meta = CRM_PRIORITY_META[priority] || { label: priority, cls: 'badge-staff' };
    return `<span class="badge ${meta.cls}">${escapeHtml(meta.label)}</span>`;
  }

  function renderXlsxWeekCells(task, weekNum) {
    const ws = task.week_schedule || {};
    return WEEK_DAYS.map((d) => {
      const cellKey = `w${weekNum}_${d.key}`;
      const cell = ws[cellKey];
      const time = cell && cell.time ? cell.time : '';
      const color = cell && cell.color ? cell.color : '';
      const colorCls = color ? `crm-cell-${color}` : '';
      return `<td class="crm-day-cell ${colorCls}" title="Week ${weekNum} (${d.label})">${escapeHtml(time)}</td>`;
    }).join('');
  }

  function renderCrmXlsxTable({ tasks, isManager, onEdit, onDelete, onStaffUpdate }) {
    if (!tasks || tasks.length === 0) {
      return `<div class="card-subtle muted">لا توجد سجلات CRM مطابقة حالياً.</div>`;
    }

    const weekHeaders = [1, 2, 3, 4].map((w) => `
      <th colspan="7" class="crm-week-head crm-week-h${w}">Week ${w}</th>
    `).join('');

    const daySubHeaders = [1, 2, 3, 4].map((w) =>
      WEEK_DAYS.map((d) => `<th class="crm-day-sub crm-day-sub-w${w}">${d.label}</th>`).join('')
    ).join('');

    const rowsHtml = tasks.map((t) => {
      const weekCells = [1, 2, 3, 4].map((w) => renderXlsxWeekCells(t, w)).join('');
      const actionCell = isManager
        ? `
          <div style="display:flex; gap:4px; flex-wrap:nowrap;">
            <a class="btn btn-primary btn-xs crm-pdf-btn" href="/api/crm/tasks/${t.id}/summary-pdf">تحميل PDF</a>
            <button type="button" class="btn btn-secondary btn-xs crm-edit-btn" data-task-id="${t.id}">تعديل</button>
            <button type="button" class="btn btn-danger btn-xs crm-delete-btn" data-task-id="${t.id}">حذف</button>
          </div>
        `
        : `
          <button type="button" class="btn btn-primary btn-xs crm-staff-open-btn" data-task-id="${t.id}">تحديث</button>
        `;

      return `
        <tr data-crm-id="${t.id}">
          <td class="tabular crm-code-cell">${escapeHtml(t.customer_code)}</td>
          <td class="crm-sticky-name"><strong>${escapeHtml(t.customer_name)}</strong></td>
          <td class="tabular">${escapeHtml(t.contact_number || '-')}</td>
          <td><span class="crm-area-pill">${escapeHtml(t.area)}</span></td>
          <td>${escapeHtml(t.workplace || '-')}</td>
          <td>${escapeHtml(t.category || '-')}</td>
          <td class="crm-comment-cell">${escapeHtml(t.last_comment || '-')}</td>
          <td class="crm-next-cell">${escapeHtml(t.next_move || '-')}</td>
          <td><strong>${escapeHtml(t.assigned_staff_name || 'غير محدد')}</strong></td>
          <td class="tabular">${escapeHtml(t.scheduled_date || '-')}${t.scheduled_time ? `<br><span class="muted">${escapeHtml(t.scheduled_time)}</span>` : ''}</td>
          <td style="text-align:center;">${t.approved_by_management ? '<span class="badge badge-approved">معتمد ✓</span>' : '<span class="badge badge-review">معلق</span>'}</td>
          <td class="tabular" style="text-align:center;">${Number(t.meetings_count || 0)}</td>
          <td>${crmStatusBadge(t.status)}<div style="margin-top:4px;">${crmPriorityBadge(t.priority)}</div></td>
          <td>${escapeHtml([t.partner_1, t.partner_2].filter(Boolean).join(' · ') || '-')}</td>
          ${weekCells}
          <td>${actionCell}</td>
        </tr>
      `;
    }).join('');

    return `
      <div class="crm-sheet-scroll">
        <table class="crm-xlsx-table">
          <thead>
            <tr>
              <th rowspan="2">CODE</th>
              <th rowspan="2" class="crm-sticky-name">FULL CUSTOMER NAME</th>
              <th rowspan="2">MOBILE NUMBER</th>
              <th rowspan="2">AREA</th>
              <th rowspan="2">WORK PLACE / VENUE</th>
              <th rowspan="2">CATEGORY</th>
              <th rowspan="2">LAST COMMENT</th>
              <th rowspan="2">NEXT MOVE / TASK</th>
              <th rowspan="2">SALES AGENT (STAFF)</th>
              <th rowspan="2">NEXT DATE &amp; TIME</th>
              <th rowspan="2">APPROVED</th>
              <th rowspan="2">MEETINGS</th>
              <th rowspan="2">STATUS</th>
              <th rowspan="2">التجهيزات المطلوبة</th>
              ${weekHeaders}
              <th rowspan="2">ACTIONS</th>
            </tr>
            <tr>
              ${daySubHeaders}
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderCrmTaskList({ tasks, isManager }) {
    if (!tasks || tasks.length === 0) {
      return `<div class="card-subtle muted crm-empty-state">مفيش مهام مطابقة. جرّب تغيّر البحث أو الفلاتر.</div>`;
    }

    return `<div class="crm-task-list">${tasks.map((t) => {
      const weekEntries = Object.entries(t.week_schedule || {})
        .filter(([, item]) => item && item.time)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => `<span class="crm-detail-chip">${escapeHtml(key.replace(/^w(\d+)_/, 'الأسبوع $1 · '))}: ${escapeHtml(item.time)}</span>`)
        .join('');
      const actions = isManager
        ? `<a class="btn btn-secondary btn-sm crm-pdf-btn" href="/api/crm/tasks/${Number(t.id)}/summary-pdf">تقرير PDF</a>
           <button type="button" class="btn btn-secondary btn-sm crm-edit-btn" data-task-id="${Number(t.id)}">تعديل</button>
           <button type="button" class="btn btn-danger btn-sm crm-delete-btn" data-task-id="${Number(t.id)}">حذف</button>`
        : `<button type="button" class="btn btn-primary btn-sm crm-staff-open-btn" data-task-id="${Number(t.id)}">تحديث المهمة</button>`;

      return `<article class="crm-task-card" data-crm-id="${Number(t.id)}">
        <div class="crm-task-main">
          <div class="crm-task-heading">
            <div class="crm-task-customer">
              <span class="tabular token-code">${escapeHtml(t.customer_code || '')}</span>
              <h3>${escapeHtml(t.customer_name || 'عميل بدون اسم')}</h3>
              <div class="crm-task-contact">
                ${t.contact_number ? `<a class="tabular" href="tel:${escapeHtml(t.contact_number)}">${escapeHtml(t.contact_number)}</a>` : '<span>لا يوجد رقم مسجل</span>'}
                <span>${escapeHtml(t.area || '')}</span>
                ${isManager ? `<span>المسؤول: ${escapeHtml(t.assigned_staff_name || 'غير محدد')}</span>` : ''}
              </div>
            </div>
            <div class="crm-task-badges">${crmStatusBadge(t.status)}${crmPriorityBadge(t.priority)}</div>
          </div>
          <div class="crm-task-next">
            <span>الخطوة القادمة</span>
            <strong>${escapeHtml(t.next_move || 'لم تُحدد خطوة قادمة')}</strong>
          </div>
          <div class="crm-task-meta">
            <span><strong>الموعد</strong> ${escapeHtml(t.scheduled_date || 'بدون موعد')}${t.scheduled_time ? ` · ${escapeHtml(t.scheduled_time)}` : ''}</span>
            ${t.workplace ? `<span><strong>المكان</strong> ${escapeHtml(t.workplace)}</span>` : ''}
            ${t.meetings_count ? `<span><strong>المقابلات</strong> ${Number(t.meetings_count)}</span>` : ''}
          </div>
          <details class="crm-task-details">
            <summary>تفاصيل العميل والمتابعة</summary>
            <div class="crm-task-detail-content">
              <span class="crm-detail-chip">التصنيف: ${escapeHtml(t.category || 'غير مصنف')}</span>
              <span class="crm-detail-chip">${t.approved_by_management ? 'معتمد من الإدارة' : 'بانتظار اعتماد الإدارة'}</span>
              ${t.last_comment ? `<p><strong>آخر ملاحظة:</strong> ${escapeHtml(t.last_comment)}</p>` : ''}
              ${(t.partner_1 || t.partner_2) ? `<span class="crm-detail-chip">التجهيزات المطلوبة: ${escapeHtml([t.partner_1, t.partner_2].filter(Boolean).join(' · '))}</span>` : ''}
              ${weekEntries}
            </div>
          </details>
          <div class="crm-task-actions">${actions}</div>
        </div>
      </article>`;
    }).join('')}</div>`;
  }

  function renderOperationsCalendar({ containerId, tasks, currentMonthDate, onMonthChange, onSelectTask, onDayClick }) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const state = container._calState || { view: 'month', selectedDate: '' };
    container._calState = state;

    const year = currentMonthDate.getFullYear();
    const month = currentMonthDate.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const startOffset = (firstDayOfMonth.getDay() + 1) % 7;
    const todayStr = new Date().toISOString().slice(0, 10);

    const monthNames = [
      'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
      'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
    ];
    const monthShort = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const dayLabels = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

    const tasksByDate = new Map();
    (tasks || []).forEach((t) => {
      if (!t.scheduled_date) return;
      const list = tasksByDate.get(t.scheduled_date) || [];
      list.push(t);
      tasksByDate.set(t.scheduled_date, list);
    });

    if (!state.selectedDate) {
      const firstScheduled = (tasks || []).find((t) => t.scheduled_date && t.scheduled_date.startsWith(`${year}-${String(month + 1).padStart(2, '0')}`));
      state.selectedDate = firstScheduled ? firstScheduled.scheduled_date : todayStr;
    }

    const cells = [];
    for (let i = 0; i < startOffset; i += 1) {
      cells.push('<div class="cal-v2-cell cal-v2-empty"></div>');
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      const dateStr = `${year}-${mm}-${dd}`;
      const dayTasks = tasksByDate.get(dateStr) || [];
      const isToday = dateStr === todayStr;
      const isSelected = dateStr === state.selectedDate;

      const itemsHtml = dayTasks.slice(0, 2).map((t) => `
        <button type="button" class="cal-v2-chip cal-status-${escapeHtml(t.status)}" data-task-id="${t.id}" title="${escapeHtml(t.customer_name)} — ${escapeHtml(t.next_move)}">
          <span class="cal-v2-dot"></span>
          <span class="cal-v2-chip-txt">${escapeHtml(t.customer_name)}</span>
        </button>
      `).join('');
      const moreHtml = dayTasks.length > 2
        ? `<div class="cal-v2-more tabular">+${dayTasks.length - 2} أخرى</div>`
        : '';

      cells.push(`
        <div class="cal-v2-cell ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''} ${dayTasks.length > 0 ? 'has-tasks' : ''}" data-cal-date="${dateStr}">
          <div class="cal-v2-day-top">
            <span class="cal-v2-day-num tabular">${day}</span>
            ${isToday ? '<span class="cal-v2-today-tag">اليوم</span>' : (dayTasks.length > 0 ? `<span class="cal-v2-count-pill tabular">${dayTasks.length}</span>` : '')}
          </div>
          <div class="cal-v2-items">${itemsHtml}${moreHtml}</div>
        </div>
      `);
    }

    const sortedAll = (tasks || [])
      .filter((t) => t.scheduled_date)
      .sort((a, b) => String(a.scheduled_date).localeCompare(String(b.scheduled_date)));

    const selectedDayTasks = tasksByDate.get(state.selectedDate) || [];
    const listToShow = state.view === 'agenda'
      ? sortedAll.filter((t) => t.status !== 'cancelled')
      : (selectedDayTasks.length > 0 ? selectedDayTasks : sortedAll.filter((t) => t.status !== 'completed' && t.status !== 'cancelled').slice(0, 6));

    const agendaTitle = state.view === 'agenda'
      ? `كل العمليات المجدولة (${listToShow.length})`
      : (selectedDayTasks.length > 0
          ? `عمليات يوم ${state.selectedDate} (${selectedDayTasks.length})`
          : `العمليات القادمة (${listToShow.length})`);

    function renderAgendaCard(t) {
      const parts = String(t.scheduled_date || '').split('-');
      const dayNum = parts[2] || '--';
      const monIdx = Math.max(0, Math.min(11, Number(parts[1] || 1) - 1));
      return `
        <button type="button" class="cal-v2-agenda-card" data-task-id="${t.id}">
          <div class="cal-v2-date-badge">
            <span class="cal-v2-badge-day tabular">${escapeHtml(dayNum)}</span>
            <span class="cal-v2-badge-mon">${monthShort[monIdx]}</span>
          </div>
          <div class="cal-v2-agenda-body">
            <div class="row-between">
              <strong>${escapeHtml(t.customer_name)}</strong>
              ${crmStatusBadge(t.status)}
            </div>
            <div class="muted" style="font-size:0.82rem; margin-top:3px;">${escapeHtml(t.next_move)}</div>
            <div class="cal-v2-agenda-meta">
              <span class="badge badge-orange tabular">${escapeHtml(t.scheduled_time || 'طوال اليوم')}</span>
              <span class="muted">${escapeHtml(t.workplace || t.area)}</span>
              ${t.assigned_staff_name ? `<span class="muted">· ${escapeHtml(t.assigned_staff_name)}</span>` : ''}
            </div>
          </div>
        </button>
      `;
    }

    container.innerHTML = `
      <div class="cal-v2-shell stack-md">
        <div class="cal-v2-toolbar">
          <div class="cal-v2-nav">
            <button type="button" class="btn btn-secondary btn-sm" id="${containerId}-prev" title="الشهر السابق">‹</button>
            <strong class="cal-v2-month-title">${monthNames[month]} ${year}</strong>
            <button type="button" class="btn btn-secondary btn-sm" id="${containerId}-next" title="الشهر التالي">›</button>
            <button type="button" class="btn btn-secondary btn-sm" id="${containerId}-today">اليوم</button>
          </div>
          <div class="cal-v2-view-switch">
            <button type="button" class="tab-btn btn-xs ${state.view === 'month' ? 'active' : ''}" id="${containerId}-view-month">الشهر</button>
            <button type="button" class="tab-btn btn-xs ${state.view === 'agenda' ? 'active' : ''}" id="${containerId}-view-agenda">الأجندة</button>
          </div>
        </div>

        <div class="cal-v2-legend">
          <span><i class="cal-leg-dot is-pending"></i> مجدول</span>
          <span><i class="cal-leg-dot is-progress"></i> جاري التنفيذ</span>
          <span><i class="cal-leg-dot is-done"></i> تم التنفيذ</span>
        </div>

        ${state.view === 'month' ? `
          <div class="cal-v2-weekdays">
            ${dayLabels.map((lbl) => `<div class="cal-v2-wday">${lbl}</div>`).join('')}
          </div>
          <div class="cal-v2-grid">
            ${cells.join('')}
          </div>
        ` : ''}

        <div class="stack-sm">
          <strong style="font-size:0.92rem;">${agendaTitle}</strong>
          ${listToShow.length === 0
            ? '<div class="card-subtle muted">لا توجد عمليات مجدولة حالياً.</div>'
            : `<div class="cal-v2-agenda-list">${listToShow.map(renderAgendaCard).join('')}</div>`}
        </div>
      </div>
    `;

    const prevBtn = document.getElementById(`${containerId}-prev`);
    const nextBtn = document.getElementById(`${containerId}-next`);
    const todayBtn = document.getElementById(`${containerId}-today`);
    const vMonthBtn = document.getElementById(`${containerId}-view-month`);
    const vAgendaBtn = document.getElementById(`${containerId}-view-agenda`);

    if (prevBtn) prevBtn.addEventListener('click', () => onMonthChange(new Date(year, month - 1, 1)));
    if (nextBtn) nextBtn.addEventListener('click', () => onMonthChange(new Date(year, month + 1, 1)));
    if (todayBtn) todayBtn.addEventListener('click', () => {
      state.selectedDate = todayStr;
      onMonthChange(new Date());
    });
    if (vMonthBtn) vMonthBtn.addEventListener('click', () => {
      state.view = 'month';
      renderOperationsCalendar({ containerId, tasks, currentMonthDate, onMonthChange, onSelectTask, onDayClick });
    });
    if (vAgendaBtn) vAgendaBtn.addEventListener('click', () => {
      state.view = 'agenda';
      renderOperationsCalendar({ containerId, tasks, currentMonthDate, onMonthChange, onSelectTask, onDayClick });
    });

    container.querySelectorAll('[data-cal-date]').forEach((cell) => {
      cell.addEventListener('click', (e) => {
        if (e.target.closest('[data-task-id]')) return;
        const clickedDate = cell.getAttribute('data-cal-date');
        state.selectedDate = clickedDate;
        if (typeof onDayClick === 'function') onDayClick(clickedDate);
        renderOperationsCalendar({ containerId, tasks, currentMonthDate, onMonthChange, onSelectTask, onDayClick });
      });
    });

    container.querySelectorAll('[data-task-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(btn.getAttribute('data-task-id'));
        if (typeof onSelectTask === 'function') onSelectTask(id);
      });
    });
  }

  function mountCustomPdfExtras({ containerId, prefix, onChange, canEditItems, canDeleteItems }) {
    const container = document.getElementById(containerId);
    if (!container) return null;
    const editItems = canEditItems !== false;
    const deleteItems = Boolean(canDeleteItems);

    container.innerHTML = `
      <div class="pdf-preset-card stack-sm" style="margin-top:8px;">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="${prefix}-custom-duration">المدة وباقة المؤتمر</label>
            <select class="form-control" id="${prefix}-custom-duration">
              <option value="half_none">نصف يوم (بدون باقة أفراد)</option>
              <option value="full_none">يوم كامل (بدون باقة أفراد)</option>
              <option value="half_450">نصف يوم + باقة 450 ج.م / فرد</option>
              <option value="full_450">يوم كامل + باقة 450 ج.م / فرد</option>
              <option value="half_650">نصف يوم + باقة 650 ج.م / فرد</option>
              <option value="full_650">يوم كامل + باقة 650 ج.م / فرد</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="${prefix}-custom-coffeebreak">باقة Coffee Break</label>
            <select class="form-control" id="${prefix}-custom-coffeebreak">
              ${PDF_EVENT_CATALOG.coffeeBreaks.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}${c.pricePerPerson ? ` (${c.pricePerPerson} ج.م/فرد)` : ''}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="${prefix}-custom-meal">وجبات Business Menu</label>
          <select class="form-control" id="${prefix}-custom-meal">
            ${PDF_EVENT_CATALOG.meals.map((m) => `<option value="${m.id}">${escapeHtml(m.name)}${m.pricePerPerson ? ` (${m.pricePerPerson} ج.م/فرد)` : ''}</option>`).join('')}
          </select>
        </div>

        <div class="form-group">
          <div class="row-between" style="align-items:center;margin-bottom:6px;">
            <span class="form-label" style="margin:0;">معدات وتجهيزات المؤتمر / الإيفينت (حسب قائمة الأسعار)</span>
            ${editItems ? `<button type="button" class="btn btn-secondary btn-sm" id="${prefix}-custom-equip-add">إضافة بند</button>` : ''}
          </div>
          <div class="pdf-equip-grid" id="${prefix}-custom-equip-list"></div>
        </div>
      </div>
    `;

    const durSel = document.getElementById(`${prefix}-custom-duration`);
    const cbSel = document.getElementById(`${prefix}-custom-coffeebreak`);
    const mealSel = document.getElementById(`${prefix}-custom-meal`);
    const equipBox = document.getElementById(`${prefix}-custom-equip-list`);

    wireEquipBox(equipBox, {
      canEditItems: editItems,
      canDeleteItems: deleteItems,
      onChange: () => {
        if (typeof onChange === 'function') onChange();
      }
    });
    const equipAdd = document.getElementById(`${prefix}-custom-equip-add`);
    if (equipAdd) {
      equipAdd.addEventListener('click', () => openEquipDialog(null, editItems, deleteItems));
    }

    [durSel, cbSel, mealSel].forEach((el) => {
      if (el) el.addEventListener('change', () => {
        if (typeof onChange === 'function') onChange();
      });
    });

    function getState(venueName, guestsCount) {
      const guests = Math.max(1, Number(guestsCount || 1));
      const durKey = durSel ? durSel.value : 'half_none';
      const isFull = durKey.startsWith('full_');
      const pkgRate = durKey.endsWith('_450') ? 450 : durKey.endsWith('_650') ? 650 : 0;

      const pdfVenue = PDF_EVENT_CATALOG.venues.find((v) => v.name === venueName);
      let venuePrice = null;
      let venueImage = '';
      if (pdfVenue) {
        venuePrice = isFull ? pdfVenue.fullDay : pdfVenue.halfDay;
        if (pkgRate === 450) venuePrice = isFull ? pdfVenue.pkg450Full : pdfVenue.pkg450Half;
        if (pkgRate === 650) venuePrice = isFull ? pdfVenue.pkg650Full : pdfVenue.pkg650Half;
        venueImage = pdfVenue.image;
      }

      const cbId = cbSel ? cbSel.value : 'none';
      const cb = PDF_EVENT_CATALOG.coffeeBreaks.find((c) => c.id === cbId) || PDF_EVENT_CATALOG.coffeeBreaks[0];
      const mealId = mealSel ? mealSel.value : 'none';
      const meal = PDF_EVENT_CATALOG.meals.find((m) => m.id === mealId) || PDF_EVENT_CATALOG.meals[0];
      const equipIds = equipBox
        ? Array.from(equipBox.querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value)
        : [];
      const equipCost = PDF_EVENT_CATALOG.equipment
        .filter((eq) => equipIds.includes(eq.id))
        .reduce((sum, eq) => sum + eq.price, 0);

      const extrasPrice = (pkgRate * guests) + (cb.pricePerPerson * guests) + (meal.pricePerPerson * guests) + equipCost;
      return {
        customDurationPackage: durKey,
        customCoffeeBreakId: cbId,
        customMealId: mealId,
        customEquipmentIds: equipIds,
        venuePriceOverride: venuePrice,
        venueImageOverride: venueImage,
        extrasPrice
      };
    }

    return { getState };
  }

  if (typeof document !== 'undefined') {
    const bootEquipment = () => { fetchEquipmentList(); };
    if (document.readyState === 'complete') bootEquipment();
    else window.addEventListener('load', bootEquipment);
  }

  root.LayaliCRM = {
    PDF_EVENT_CATALOG,
    refreshEquipmentList: fetchEquipmentList,
    initPdfEventPresetBuilder,
    mountCustomPdfExtras,
    crmStatusBadge,
    crmPriorityBadge,
    renderCrmXlsxTable,
    renderCrmTaskList,
    renderOperationsCalendar
  };
})(window);
