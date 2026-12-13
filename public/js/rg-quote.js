(function (root) {
  'use strict';

  /**
   * Royal Gate catalogue UI: «طلب مخصص» and «إنشاء باقة جديدة».
   *
   * Mounted by the manager and staff pages only. Everything it knows about
   * prices comes from /api/rg/catalog, so a manager's edit shows up here
   * without touching this file.
   */

  const TIER_RATES = { pkg450: 450, pkg650: 650 };

  const CATEGORY_LABELS = {
    equipment: 'المعدات والأجهزة',
    beverage: 'البريك والمشروبات',
    meal: 'قوائم البزنس (الوجبات)'
  };

  function money(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function round2(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  function fmt(value) {
    return `${round2(money(value)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م`;
  }

  function venueCharge(venue, dayType, tier) {
    if (!venue) return { amount: 0, free: false, available: false };
    if (tier === 'pkg450' || tier === 'pkg650') {
      const tierData = venue[tier] || {};
      if (tierData.free) return { amount: 0, free: true, available: true };
      const amount = dayType === 'full' ? money(tierData.full) : money(tierData.half);
      return { amount, free: false, available: amount > 0 };
    }
    const amount = dayType === 'full' ? money(venue.priceFullDay) : money(venue.priceHalfDay);
    return { amount, free: false, available: amount > 0 };
  }

  function computeQuote(catalog, request) {
    const lines = [];
    const venue = (catalog.venues || []).find((v) => String(v.id) === String(request.venueId)) || null;
    if (venue) {
      const charge = venueCharge(venue, request.dayType, request.tier);
      lines.push({
        key: 'venue',
        label: `${venue.nameAr} — ${request.dayType === 'full' ? 'يوم كامل' : 'نصف يوم'}`,
        qty: 1,
        unitPrice: charge.amount,
        amount: charge.amount,
        note: charge.free ? 'مجاناً حسب القائمة' : (!charge.available ? 'مش مسعّرة لهذا الاختيار' : '')
      });
    }
    if (request.tier !== 'none') {
      const rate = TIER_RATES[request.tier];
      lines.push({
        key: 'tier',
        label: `باقة اجتماعات ${rate} ج.م للفرد × ${request.pax} فرد`,
        qty: request.pax,
        unitPrice: rate,
        amount: round2(rate * request.pax),
        note: 'سعر الباقة للفرد'
      });
    }
    Object.keys(request.items || {}).forEach((id) => {
      const qty = money(request.items[id]);
      if (qty <= 0) return;
      const item = (catalog.items || []).find((i) => String(i.id) === String(id));
      if (!item) return;
      lines.push({
        key: `item-${item.id}`,
        label: `${item.nameAr} × ${qty}${item.perPax ? ' فرد' : ''}`,
        qty,
        unitPrice: money(item.price),
        amount: round2(money(item.price) * qty),
        note: item.descriptionAr || ''
      });
    });

    const subtotal = round2(lines.reduce((sum, line) => sum + money(line.amount), 0));
    const vatRate = money(catalog.settings && catalog.settings.vatRate);
    const vat = round2(subtotal * vatRate / 100);
    return { lines, subtotal, vatRate, vat, total: round2(subtotal + vat) };
  }

  function mount(options) {
    const opts = options || {};
    const prefix = opts.prefix || 'rg';
    const container = document.getElementById(opts.containerId);
    if (!container || !root.LayaliUI) return null;

    const { escapeHtml, showToast, api, postPdfDownload } = root.LayaliUI;
    const canEditPrices = opts.canEditPrices !== false;
    const canEditPackages = opts.canEditPackages !== false;
    // Manager and staff both keep the item lists current; only the manager can
    // retire an item from them.
    const canEditItems = opts.canEditItems !== false;
    const canDeleteItems = opts.canDeleteItems === true;

    function emptyItemEditor() {
      return { open: false, id: null, category: 'equipment', nameAr: '', nameEn: '', price: '', unitAr: '', descriptionAr: '', perPax: false };
    }

    const state = {
      catalog: null,
      tab: 'request',
      search: '',
      request: { venueId: '', dayType: 'half', tier: 'none', pax: 50, items: {} },
      pkgDraft: { id: null, nameAr: '', nameEn: '', venueId: '', pricingMode: 'per_person', price: 0, notesAr: '', items: {} },
      publishDraft: { imageData: '' },
      showPricesEditor: false,
      itemEditor: emptyItemEditor()
    };

    const id = (suffix) => `${prefix}-rg-${suffix}`;
    const q = (suffix) => document.getElementById(id(suffix));

    const SEARCH_EMPTY_TEXT = 'مفيش نتائج مطابقة للبحث.';

    // بيتجاهل التشكيل والتطويل ويوحّد الحروف العربية والمسافات قبل المقارنة
    function normalizeSearchText(value) {
      return String(value || '')
        .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ئ/g, 'ي')
        .replace(/ؤ/g, 'و')
        .replace(/ة/g, 'ه')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    }

    function searchBoxHtml() {
      return `
        <div class="rg-search">
          <input class="form-control rg-search-input" id="${id('search')}" type="search" autocomplete="off"
                 placeholder="ابحث في البنود بالعربي أو الإنجليزي…" value="${escapeHtml(state.search)}">
          <button type="button" class="btn btn-secondary btn-sm rg-search-clear" id="${id('search-clear')}">مسح</button>
          <span class="rg-search-count" id="${id('search-count')}" aria-live="polite"></span>
        </div>`;
    }

    function applyCatalogSearch() {
      const catalog = container.querySelector('.rg-catalog');
      if (!catalog) return;
      const term = normalizeSearchText(state.search);
      let visible = 0;
      let total = 0;
      catalog.querySelectorAll('.rg-cat-block').forEach((block) => {
        const list = block.querySelector('.rg-item-list');
        const rows = Array.from(block.querySelectorAll('.rg-item-row'));
        let blockVisible = 0;
        rows.forEach((row) => {
          total += 1;
          const haystack = normalizeSearchText(row.textContent);
          const match = !term || haystack.indexOf(term) !== -1;
          row.classList.toggle('rg-hidden', !match);
          if (match) {
            blockVisible += 1;
            visible += 1;
          }
        });
        const previous = block.querySelector('.rg-search-empty');
        if (previous) previous.remove();
        if (term && rows.length > 0 && blockVisible === 0 && list) {
          const note = document.createElement('div');
          note.className = 'muted rg-search-empty';
          note.textContent = SEARCH_EMPTY_TEXT;
          list.appendChild(note);
        }
      });
      const countBox = q('search-count');
      if (countBox) {
        countBox.textContent = term ? `${visible} / ${total}` : '';
      }
    }

    function itemRows(category, selection, namePrefix) {
      const items = (state.catalog.items || []).filter((i) => i.category === category);
      if (items.length === 0) {
        return '<div class="muted" style="font-size:0.82rem;">مفيش بنود في القسم ده بعد.</div>';
      }
      return items.map((item) => {
        const qty = money(selection[item.id]);
        const checked = qty > 0;
        return `
          <div class="rg-item-row ${checked ? 'is-on' : ''}" data-item-row="${item.id}">
            <label class="rg-item-pick">
              <input type="checkbox" data-${namePrefix}-toggle="${item.id}" ${checked ? 'checked' : ''}>
              <span>
                <strong>${escapeHtml(item.nameAr)}</strong>
                <span class="rg-item-en" dir="ltr">${escapeHtml(item.nameEn)}</span>
                ${item.descriptionAr ? `<span class="rg-item-desc">${escapeHtml(item.descriptionAr)}</span>` : ''}
              </span>
            </label>
            <span class="rg-item-price tabular">${fmt(item.price)}<small> ${escapeHtml(item.unitAr || '')}</small></span>
            <input class="form-control rg-qty tabular" type="number" min="0" step="1" value="${checked ? qty : ''}"
                   placeholder="0" data-${namePrefix}-qty="${item.id}" aria-label="الكمية">
            ${canEditItems
              ? `<button type="button" class="rg-item-edit" data-item-edit="${item.id}" title="تعديل البند">تعديل</button>`
              : '<span></span>'}
          </div>`;
      }).join('');
    }

    function categoryHead(category) {
      return `
        <div class="rg-cat-head">
          <h3 class="rg-cat-title">${escapeHtml(CATEGORY_LABELS[category])}</h3>
          ${canEditItems
            ? `<button type="button" class="btn btn-secondary btn-sm rg-cat-add" data-item-add="${category}">إضافة بند</button>`
            : ''}
        </div>`;
    }

    function renderItemEditor() {
      const ed = state.itemEditor;
      if (!ed.open) return '';
      const heading = ed.id ? 'تعديل بند' : 'إضافة بند جديد';
      return `
        <div class="modal-backdrop" data-item-editor>
          <div class="modal-card rg-item-editor" role="dialog" aria-modal="true" aria-label="${heading}">
            <h3 class="rg-cat-title" style="margin-bottom:10px;">${heading}</h3>
            <div class="form-group">
              <label class="form-label" for="${id('ie-name')}">اسم البند</label>
              <input class="form-control" id="${id('ie-name')}" type="text" value="${escapeHtml(ed.nameAr)}" placeholder="مثال: شاشة LED">
            </div>
            <div class="rg-editor-grid">
              <div class="form-group">
                <label class="form-label" for="${id('ie-price')}">السعر (ج.م)</label>
                <input class="form-control tabular" id="${id('ie-price')}" type="number" min="0" step="1" value="${ed.price === '' ? '' : ed.price}">
              </div>
              <div class="form-group">
                <label class="form-label" for="${id('ie-unit')}">الوحدة</label>
                <input class="form-control" id="${id('ie-unit')}" type="text" value="${escapeHtml(ed.unitAr)}" placeholder="لليوم / للفرد">
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="${id('ie-cat')}">القسم</label>
              <select class="form-control" id="${id('ie-cat')}">
                ${Object.keys(CATEGORY_LABELS).map((category) => (
                  `<option value="${category}" ${ed.category === category ? 'selected' : ''}>${escapeHtml(CATEGORY_LABELS[category])}</option>`
                )).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="${id('ie-desc')}">الوصف</label>
              <input class="form-control" id="${id('ie-desc')}" type="text" value="${escapeHtml(ed.descriptionAr)}" placeholder="اختياري">
            </div>
            <div class="form-group">
              <label class="form-label" for="${id('ie-name-en')}">الاسم بالإنجليزي</label>
              <input class="form-control" id="${id('ie-name-en')}" type="text" dir="ltr" value="${escapeHtml(ed.nameEn)}" placeholder="اختياري">
            </div>
            <label class="rg-item-pick" style="margin:0 0 6px;">
              <input type="checkbox" id="${id('ie-perpax')}" ${ed.perPax ? 'checked' : ''}>
              <span><strong>السعر للفرد</strong></span>
            </label>
            <div class="rg-actions" style="margin-top:12px;">
              <button type="button" class="btn btn-primary btn-sm" id="${id('ie-save')}">${ed.id ? 'حفظ التعديل' : 'إضافة البند'}</button>
              <button type="button" class="btn btn-secondary btn-sm" id="${id('ie-cancel')}">إلغاء</button>
              ${ed.id && canDeleteItems
                ? `<button type="button" class="btn btn-secondary btn-sm" id="${id('ie-del')}">حذف البند</button>`
                : ''}
            </div>
          </div>
        </div>`;
    }

    function venueOptions(selected) {
      return ['<option value="">— اختر القاعة —</option>']
        .concat((state.catalog.venues || []).map((v) => (
          `<option value="${v.id}" ${String(selected) === String(v.id) ? 'selected' : ''}>${escapeHtml(v.nameAr)}</option>`
        )))
        .join('');
    }

    function capsLine(venue) {
      const caps = venue.caps || {};
      const parts = [];
      if (caps.uShape) parts.push(`U ${caps.uShape}`);
      if (caps.round) parts.push(`دائري ${caps.round}`);
      if (caps.long) parts.push(`طويل ${caps.long}`);
      if (caps.theatre) parts.push(`مسرح ${caps.theatre}`);
      return parts.length > 0 ? `السعة: ${parts.join(' · ')}` : '';
    }

    function renderRequestPanel() {
      const catalog = state.catalog;
      const req = state.request;
      const quote = computeQuote(catalog, req);
      const venue = (catalog.venues || []).find((v) => String(v.id) === String(req.venueId)) || null;
      const packageOptions = ['<option value="">— من غير باقة محفوظة —</option>']
        .concat((catalog.packages || []).map((p) => `<option value="${p.id}">${escapeHtml(p.nameAr)}</option>`))
        .join('');

      return `
        <div class="rg-grid">
          <div class="form-group">
            <label class="form-label" for="${id('venue')}">القاعة</label>
            <select class="form-control" id="${id('venue')}">${venueOptions(req.venueId)}</select>
            ${venue ? `<span class="rg-hint">${escapeHtml(capsLine(venue))}</span>` : ''}
            ${venue && venue.noteAr ? `<span class="rg-hint">${escapeHtml(venue.noteAr)}</span>` : ''}
          </div>
          <div class="form-group">
            <label class="form-label" for="${id('daytype')}">نوع اليوم</label>
            <select class="form-control" id="${id('daytype')}">
              <option value="half" ${req.dayType === 'half' ? 'selected' : ''}>نصف يوم</option>
              <option value="full" ${req.dayType === 'full' ? 'selected' : ''}>يوم كامل</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="${id('tier')}">نظام السعر</label>
            <select class="form-control" id="${id('tier')}">
              <option value="none" ${req.tier === 'none' ? 'selected' : ''}>بدون باقة</option>
              <option value="pkg450" ${req.tier === 'pkg450' ? 'selected' : ''}>باقة اجتماعات 450 ج.م للفرد</option>
              <option value="pkg650" ${req.tier === 'pkg650' ? 'selected' : ''}>باقة اجتماعات 650 ج.م للفرد</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="${id('pax')}">عدد الأفراد</label>
            <input class="form-control tabular" id="${id('pax')}" type="number" min="0" step="1" value="${req.pax}">
          </div>
          <div class="form-group">
            <label class="form-label" for="${id('pkgload')}">تحميل باقة محفوظة</label>
            <select class="form-control" id="${id('pkgload')}">${packageOptions}</select>
          </div>
        </div>

        ${searchBoxHtml()}
        <div class="rg-catalog">
          ${Object.keys(CATEGORY_LABELS).map((category) => `
            <section class="rg-cat-block">
              ${categoryHead(category)}
              <div class="rg-item-list">${itemRows(category, req.items, 'req')}</div>
            </section>`).join('')}
        </div>

        <div class="rg-totals" id="${id('totals')}">
          <div class="rg-lines">
            ${quote.lines.length === 0
              ? '<div class="muted" style="font-size:0.86rem;">اختار قاعة أو بند عشان يبدأ الحساب.</div>'
              : quote.lines.map((line) => `
                <div class="rg-line">
                  <span class="rg-line-label">${escapeHtml(line.label)}</span>
                  <span class="rg-line-amount tabular">${fmt(line.amount)}</span>
                </div>`).join('')}
          </div>
          <div class="rg-total-rows">
            <div class="rg-total-row"><span>الإجمالي قبل الضريبة</span><strong class="tabular">${fmt(quote.subtotal)}</strong></div>
            <div class="rg-total-row"><span>ضريبة القيمة المضافة ${quote.vatRate}%</span><strong class="tabular">${fmt(quote.vat)}</strong></div>
            <div class="rg-total-row is-grand"><span>الإجمالي النهائي</span><strong class="tabular">${fmt(quote.total)}</strong></div>
          </div>
        </div>

        <div class="rg-actions">
          <button type="button" class="btn btn-primary btn-sm" id="${id('confirm')}">تأكيد</button>
          <button type="button" class="btn btn-secondary btn-sm" id="${id('pdf')}">تحميل الطلب PDF</button>
          <button type="button" class="btn btn-secondary btn-sm" id="${id('reset')}">تفريغ الطلب</button>
        </div>
        ${(catalog.settings && catalog.settings.termsAr)
          ? `<p class="rg-terms">${escapeHtml(catalog.settings.termsAr)}</p>` : ''}
      `;
    }

    async function confirmOrder() {
      if (!state.catalog) return;
      const payload = {
        venueId: state.request.venueId || null,
        dayType: state.request.dayType,
        tier: state.request.tier,
        pax: state.request.pax,
        items: Object.keys(state.request.items).map((key) => ({ id: Number(key), qty: money(state.request.items[key]) }))
      };
      const button = q('confirm');
      if (button) { button.disabled = true; button.textContent = 'جاري التسجيل…'; }
      try {
        const saved = await api('/api/rg/quote-orders', { method: 'POST', body: payload });
        const orderId = Number(saved.order && saved.order.id);
        showToast(`تم تأكيد الطلب وتسجيله برقم ${orderId}.`, 'success');
        state.tab = 'orders';
        render();
      } catch (err) {
        showToast(err.message || 'تعذر تسجيل الطلب.', 'error');
        if (button) { button.disabled = false; button.textContent = 'تأكيد'; }
      }
    }

    function renderOrdersPanel() {
      return `
        <section class="card stack-sm">
          <div class="row-between">
            <h3 class="card-title" style="margin:0;">سجل الحجوزات</h3>
            <label class="form-label">النوع
              <select class="form-control" id="${id('orders-filter')}">
                <option value="all">الكل</option>
                <option value="event">حجوزات الحفلات</option>
                <option value="ticket">التذاكر</option>
                <option value="quote">طلبات رويال جيت</option>
              </select>
            </label>
          </div>
          <div id="${id('orders-list')}" class="stack-sm"><div class="muted">جاري تحميل السجل…</div></div>
        </section>`;
    }

    function renderPackagePanel(options) {
      const publishMode = Boolean(options && options.publishMode);
      const catalog = state.catalog;
      const draft = state.pkgDraft;
      const packages = catalog.packages || [];
      return `
        <div class="rg-grid">
          <div class="form-group">
            <label class="form-label" for="${id('pkg-name')}">اسم الباقة</label>
            <input class="form-control" id="${id('pkg-name')}" type="text" value="${escapeHtml(draft.nameAr)}" placeholder="مثال: باقة مؤتمر نصف يوم">
          </div>
          <div class="form-group">
            <label class="form-label" for="${id('pkg-venue')}">القاعة</label>
            <select class="form-control" id="${id('pkg-venue')}">${venueOptions(draft.venueId)}</select>
          </div>
          ${publishMode ? `
            <div class="form-group"><label class="form-label" for="${id('pub-price-display')}">السعر للعميل (ج.م)</label><input class="form-control tabular" id="${id('pub-price-display')}" type="number" min="0" step="1" value="${draft.price || 0}" data-publish-price></div>
          ` : `
            <div class="form-group">
              <label class="form-label" for="${id('pkg-mode')}">طريقة السعر</label>
              <select class="form-control" id="${id('pkg-mode')}" ${draft.id ? 'disabled' : ''}>
                <option value="per_person" ${draft.pricingMode === 'per_person' ? 'selected' : ''}>للفرد</option>
                <option value="fixed" ${draft.pricingMode === 'fixed' ? 'selected' : ''}>سعر ثابت للباقة</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="${id('pkg-price')}">سعر الباقة (ج.م)</label>
              <input class="form-control tabular" id="${id('pkg-price')}" type="number" min="0" step="1" value="${draft.price || 0}">
            </div>
          `}
        </div>
        <div class="form-group">
          <label class="form-label" for="${id('pkg-notes')}">ملاحظات</label>
          <input class="form-control" id="${id('pkg-notes')}" type="text" value="${escapeHtml(draft.notesAr)}" placeholder="اختياري">
        </div>

        ${publishMode ? `
          <h3 class="rg-cat-title" style="margin-top:14px;">بيانات العرض للعميل</h3>
          <p class="rg-hint">اختار الموعد والسعة والصورة. الباقة هتظهر في قائمة العميل بزرار اختيار وطلب حجز.</p>
          <div class="rg-grid">
            <div class="form-group"><label class="form-label" for="${id('pub-date')}">تاريخ العرض</label><input class="form-control tabular" id="${id('pub-date')}" type="date" required value="${escapeHtml(state.publishDraft.eventDate || '')}"></div>
            <div class="form-group"><label class="form-label" for="${id('pub-time')}">المعاد / الفترة</label><input class="form-control" id="${id('pub-time')}" type="text" required maxlength="80" placeholder="مثال: مسائية (5:00 م - 10:00 م)" value="${escapeHtml(state.publishDraft.timeSlot || '')}"></div>
            <div class="form-group"><label class="form-label" for="${id('pub-capacity')}">السعة (فرد)</label><input class="form-control tabular" id="${id('pub-capacity')}" type="number" min="1" step="1" required value="${escapeHtml(state.publishDraft.capacity || '')}"></div>
            <div class="form-group"><label class="form-label" for="${id('pub-chairs')}">عدد الكراسي</label><input class="form-control tabular" id="${id('pub-chairs')}" type="number" min="0" step="1" value="${escapeHtml(state.publishDraft.chairsCount ?? '')}"></div>
            <div class="form-group"><label class="form-label" for="${id('pub-photo-price')}">سعر التصوير (ج.م)</label><input class="form-control tabular" id="${id('pub-photo-price')}" type="number" min="0" step="1" value="${escapeHtml(state.publishDraft.photographyPrice ?? '0')}"></div>
            <div class="form-group"><label class="form-label" for="${id('pub-audience')}">الجمهور</label><select class="form-control" id="${id('pub-audience')}">${[['mixed','للأولاد والبنات'],['girls','بنات بس'],['boys','أولاد بس'],['families','عائلات بس']].map(([v,l])=>`<option value="${v}" ${state.publishDraft.audience===v?'selected':''}>${l}</option>`).join('')}</select></div>
          </div>
          <div class="form-group"><label class="form-label" for="${id('pub-image')}">صورة الباقة (اختياري)</label><input class="form-control" id="${id('pub-image')}" type="file" accept="image/*"><span class="rg-hint">لو ما رفعتش صورة، هتظهر صورة الباقة الافتراضية.</span><img id="${id('pub-image-preview')}" class="${state.publishDraft.imageData?'':'hidden'}" src="${state.publishDraft.imageData || ''}" alt="معاينة صورة الباقة" style="max-width:220px; max-height:140px; border-radius:12px; margin-top:8px;"></div>
        ` : ''}

        ${searchBoxHtml()}
        <div class="rg-catalog">
          ${Object.keys(CATEGORY_LABELS).map((category) => `
            <section class="rg-cat-block">
              ${categoryHead(category)}
              <div class="rg-item-list">${itemRows(category, draft.items, 'pkg')}</div>
            </section>`).join('')}
        </div>

        <div class="rg-actions">
          <button type="button" class="btn btn-primary btn-sm" id="${id('pkg-save')}">${publishMode ? 'حفظ ونشر عرض الباقة' : (draft.id ? 'حفظ التعديل' : 'حفظ الباقة')}</button>
          ${draft.id ? `<button type="button" class="btn btn-secondary btn-sm" id="${id('pkg-cancel')}">إلغاء التعديل</button>` : ''}
        </div>

        ${publishMode ? '' : `
          <h3 class="rg-cat-title" style="margin-top:14px;">الباقات المحفوظة</h3>
          <div class="rg-package-list">
            ${packages.length === 0
              ? '<div class="muted" style="font-size:0.86rem;">مفيش باقات محفوظة بعد.</div>'
              : packages.map((pkg) => `
                <div class="rg-package" data-package="${pkg.id}">
                  <div class="rg-package-main">
                    <strong>${escapeHtml(pkg.nameAr)}</strong>
                    <span class="rg-item-desc">${pkg.pricingMode === 'fixed' ? 'سعر ثابت' : 'للفرد'} · ${fmt(pkg.price)} · ${pkg.items.length} بند</span>
                  </div>
                  ${pkg.published ? `<span class="badge badge-approved">منشورة للعميل</span>` : ''}
                  <div class="rg-package-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-pkg-use="${pkg.id}">استخدم في طلب مخصص</button>
                    ${canEditPackages ? `<button type="button" class="btn btn-secondary btn-sm" data-pkg-edit="${pkg.id}">تعديل</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-pkg-del="${pkg.id}">حذف</button>` : ''}
                  </div>
                </div>`).join('')}
          </div>
        `}
      `;
    }

    function renderPricesPanel() {
      const catalog = state.catalog;
      return `
        <p class="rg-hint" style="margin:0 0 10px;">أسعار القوائم زي ما هي في ملفات رويال جيت. عدّل أي رقم واضغط حفظ — الأسعار بتتحدث في الطلبات والباقات الجديدة على طول.</p>
        <h3 class="rg-cat-title">القاعات</h3>
        <div class="rg-price-table">
          <div class="rg-price-head">
            <span>القاعة</span><span>نصف يوم</span><span>يوم كامل</span><span>450 نصف</span><span>450 كامل</span><span>650 نصف</span><span>650 كامل</span>
          </div>
          ${(catalog.venues || []).map((v) => `
            <div class="rg-price-row" data-venue-price="${v.id}">
              <span>${escapeHtml(v.nameAr)}</span>
              <input class="form-control tabular" type="number" min="0" step="1" data-vfield="priceHalfDay" value="${v.priceHalfDay === null ? '' : v.priceHalfDay}">
              <input class="form-control tabular" type="number" min="0" step="1" data-vfield="priceFullDay" value="${v.priceFullDay === null ? '' : v.priceFullDay}">
              <input class="form-control tabular" type="number" min="0" step="1" data-vfield="pkg450Half" placeholder="${v.pkg450.free ? 'مجاناً' : ''}" value="${v.pkg450.half === null ? '' : v.pkg450.half}">
              <input class="form-control tabular" type="number" min="0" step="1" data-vfield="pkg450Full" placeholder="${v.pkg450.free ? 'مجاناً' : ''}" value="${v.pkg450.full === null ? '' : v.pkg450.full}">
              <input class="form-control tabular" type="number" min="0" step="1" data-vfield="pkg650Half" placeholder="${v.pkg650.free ? 'مجاناً' : ''}" value="${v.pkg650.half === null ? '' : v.pkg650.half}">
              <input class="form-control tabular" type="number" min="0" step="1" data-vfield="pkg650Full" placeholder="${v.pkg650.free ? 'مجاناً' : ''}" value="${v.pkg650.full === null ? '' : v.pkg650.full}">
            </div>`).join('')}
        </div>
        <div class="rg-actions">
          <button type="button" class="btn btn-primary btn-sm" id="${id('venues-save')}">حفظ أسعار القاعات</button>
        </div>

        <h3 class="rg-cat-title" style="margin-top:14px;">المعدات والمشروبات والوجبات</h3>
        <div class="rg-item-list">
          ${(catalog.items || []).map((item) => `
            <div class="rg-item-row is-price" data-item-price="${item.id}">
              <span class="rg-item-pick"><span><strong>${escapeHtml(item.nameAr)}</strong>
                <span class="rg-item-en" dir="ltr">${escapeHtml(item.nameEn)}</span></span></span>
              <input class="form-control tabular" type="number" min="0" step="1" data-iprice="${item.id}" value="${item.price}">
            </div>`).join('')}
        </div>
        <div class="rg-actions">
          <button type="button" class="btn btn-primary btn-sm" id="${id('items-save')}">حفظ أسعار البنود</button>
        </div>
      `;
    }

    function render() {
      if (!state.catalog) {
        container.innerHTML = '<div class="muted">جاري تحميل قوائم رويال جيت…</div>';
        return;
      }
      const tabs = [
        { key: 'request', label: 'طلب مخصص' },
        { key: 'orders', label: 'سجل الحجوزات' },
        { key: 'package', label: 'إنشاء باقة جديدة' }
      ];
      if (canEditPackages) tabs.push({ key: 'publish', label: 'عرض باقة' });
      if (canEditPrices) tabs.push({ key: 'prices', label: 'تحرير الأسعار' });

      container.innerHTML = `
        <div class="rg-tabs" role="tablist">
          ${tabs.map((tab) => `
            <button type="button" class="portal-half-btn ${state.tab === tab.key ? 'active' : ''}" data-rg-tab="${tab.key}">${escapeHtml(tab.label)}</button>
          `).join('')}
        </div>
        <div class="rg-body">
          ${state.tab === 'request' ? renderRequestPanel() : ''}
          ${state.tab === 'orders' ? renderOrdersPanel() : ''}
          ${state.tab === 'package' ? renderPackagePanel() : ''}
          ${state.tab === 'publish' ? renderPackagePanel({ publishMode: true }) : ''}
          ${state.tab === 'prices' ? renderPricesPanel() : ''}
        </div>
        ${renderItemEditor()}
      `;
      wire();
      if (state.tab === 'orders') mountOrdersLog({ listId: id('orders-list'), filterId: id('orders-filter') });
    }

    function refreshTotals() {
      const box = q('totals');
      if (!box) return;
      const quote = computeQuote(state.catalog, state.request);
      box.querySelector('.rg-lines').innerHTML = quote.lines.length === 0
        ? '<div class="muted" style="font-size:0.86rem;">اختار قاعة أو بند عشان يبدأ الحساب.</div>'
        : quote.lines.map((line) => `
            <div class="rg-line">
              <span class="rg-line-label">${escapeHtml(line.label)}</span>
              <span class="rg-line-amount tabular">${fmt(line.amount)}</span>
            </div>`).join('');
      box.querySelector('.rg-total-rows').innerHTML = `
        <div class="rg-total-row"><span>الإجمالي قبل الضريبة</span><strong class="tabular">${fmt(quote.subtotal)}</strong></div>
        <div class="rg-total-row"><span>ضريبة القيمة المضافة ${quote.vatRate}%</span><strong class="tabular">${fmt(quote.vat)}</strong></div>
        <div class="rg-total-row is-grand"><span>الإجمالي النهائي</span><strong class="tabular">${fmt(quote.total)}</strong></div>`;
    }

    function wire() {
      container.querySelectorAll('[data-rg-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextTab = btn.getAttribute('data-rg-tab');
          if (nextTab === 'publish') {
            state.pkgDraft = { id: null, nameAr: '', nameEn: '', venueId: '', pricingMode: 'fixed', price: 0, notesAr: '', items: {} };
            state.publishDraft = { imageData: '', eventDate: '', timeSlot: '', capacity: '', chairsCount: '', photographyPrice: '0', audience: 'mixed' };
            state.search = '';
          }
          state.tab = nextTab;
          render();
        });
      });

      if (state.tab === 'request') {
        q('confirm')?.addEventListener('click', confirmOrder);
        q('venue')?.addEventListener('change', (e) => { state.request.venueId = e.target.value; refreshTotals(); });
        q('daytype')?.addEventListener('change', (e) => { state.request.dayType = e.target.value; refreshTotals(); });
        q('tier')?.addEventListener('change', (e) => { state.request.tier = e.target.value; refreshTotals(); });
        q('pax')?.addEventListener('input', (e) => { state.request.pax = Math.max(0, Number(e.target.value) || 0); refreshTotals(); });
        q('pkgload')?.addEventListener('change', (e) => {
          const pkg = (state.catalog.packages || []).find((p) => String(p.id) === String(e.target.value));
          if (!pkg) return;
          if (pkg.venueId) state.request.venueId = String(pkg.venueId);
          state.request.items = {};
          pkg.items.forEach((it) => { state.request.items[it.itemId] = it.qty; });
          render();
          showToast(`تم تحميل باقة «${pkg.nameAr}» في الطلب.`, 'success');
        });
        q('reset')?.addEventListener('click', () => {
          state.request = { venueId: '', dayType: 'half', tier: 'none', pax: 50, items: {} };
          render();
        });
        q('pdf')?.addEventListener('click', async () => {
          const payload = {
            venueId: state.request.venueId,
            dayType: state.request.dayType,
            tier: state.request.tier,
            pax: state.request.pax,
            items: Object.keys(state.request.items).map((key) => ({ id: Number(key), qty: money(state.request.items[key]) }))
          };
          const ok = await postPdfDownload('/api/rg/quote/pdf', payload, 'royal-gate-quote.pdf');
          if (!ok) showToast('مش قادر أطلع الـ PDF — اختار بند واحد على الأقل.', 'error');
        });
      }

        if (state.tab === 'package') {
        q('pkg-name')?.addEventListener('input', (e) => { state.pkgDraft.nameAr = e.target.value; });
        q('pkg-venue')?.addEventListener('change', (e) => { state.pkgDraft.venueId = e.target.value; });
        q('pkg-mode')?.addEventListener('change', (e) => { state.pkgDraft.pricingMode = e.target.value; });
        q('pkg-price')?.addEventListener('input', (e) => { state.pkgDraft.price = Number(e.target.value) || 0; });
        q('pkg-notes')?.addEventListener('input', (e) => { state.pkgDraft.notesAr = e.target.value; });
        q('pkg-save')?.addEventListener('click', savePackage);
        q('pkg-cancel')?.addEventListener('click', () => { state.pkgDraft = { id:null,nameAr:'',nameEn:'',venueId:'',pricingMode:'per_person',price:0,notesAr:'',items:{} }; render(); });
        container.querySelectorAll('[data-pkg-use]').forEach((btn) => btn.addEventListener('click', () => {
          const pkg=(state.catalog.packages||[]).find((p)=>String(p.id)===btn.getAttribute('data-pkg-use')); if(!pkg)return;
          if(pkg.venueId)state.request.venueId=String(pkg.venueId);state.request.items={};pkg.items.forEach((it)=>{state.request.items[it.itemId]=it.qty;});state.tab='request';render();showToast(`تم تحميل باقة «${pkg.nameAr}» في الطلب المخصص.`, 'success');
        }));
        container.querySelectorAll('[data-pkg-edit]').forEach((btn)=>btn.addEventListener('click',()=>{const pkg=(state.catalog.packages||[]).find((p)=>String(p.id)===btn.getAttribute('data-pkg-edit'));if(!pkg)return;const items={};pkg.items.forEach((it)=>{items[it.itemId]=it.qty;});state.pkgDraft={id:pkg.id,nameAr:pkg.nameAr,nameEn:pkg.nameEn||'',venueId:pkg.venueId?String(pkg.venueId):'',pricingMode:pkg.pricingMode,price:pkg.price,notesAr:pkg.notesAr||'',items};render();}));
        container.querySelectorAll('[data-pkg-del]').forEach((btn)=>btn.addEventListener('click',async()=>{try{await api(`/api/rg/packages/${btn.getAttribute('data-pkg-del')}`,{method:'DELETE'});showToast('تم حذف الباقة.','success');await load();}catch(err){showToast(err.message,'error');}}));
      }

      if (state.tab === 'publish') {
        q('pkg-name')?.addEventListener('input',(e)=>{state.pkgDraft.nameAr=e.target.value;});
        q('pkg-venue')?.addEventListener('change',(e)=>{state.pkgDraft.venueId=e.target.value;});
        q('pkg-notes')?.addEventListener('input',(e)=>{state.pkgDraft.notesAr=e.target.value;});
        q('pub-price-display')?.addEventListener('input',(e)=>{state.pkgDraft.price=Number(e.target.value)||0;});
        q('pub-date')?.addEventListener('input',(e)=>{state.publishDraft.eventDate=e.target.value;});
        q('pub-time')?.addEventListener('input',(e)=>{state.publishDraft.timeSlot=e.target.value;});
        q('pub-capacity')?.addEventListener('input',(e)=>{state.publishDraft.capacity=e.target.value;});
        q('pub-chairs')?.addEventListener('input',(e)=>{state.publishDraft.chairsCount=e.target.value;});
        q('pub-photo-price')?.addEventListener('input',(e)=>{state.publishDraft.photographyPrice=e.target.value;});
        q('pub-audience')?.addEventListener('change',(e)=>{state.publishDraft.audience=e.target.value;});
        q('pub-image')?.addEventListener('change',()=>{const input=q('pub-image');const file=input&&input.files&&input.files[0];if(!file){state.publishDraft.imageData='';return;}if(!file.type.startsWith('image/')||file.size>6*1024*1024){showToast('اختار صورة صالحة وحجمها أقل من 6 ميجابايت.','error');input.value='';return;}const reader=new FileReader();reader.onload=()=>{state.publishDraft.imageData=String(reader.result||'');const preview=q('pub-image-preview');if(preview){preview.src=state.publishDraft.imageData;preview.classList.remove('hidden');}};reader.readAsDataURL(file);});
        q('pkg-save')?.addEventListener('click',publishPackage);
        q('pkg-cancel')?.addEventListener('click',()=>{state.pkgDraft={id:null,nameAr:'',nameEn:'',venueId:'',pricingMode:'fixed',price:0,notesAr:'',items:{}};state.publishDraft={imageData:'',eventDate:'',timeSlot:'',capacity:'',chairsCount:'',photographyPrice:'0',audience:'mixed'};render();});
        container.querySelectorAll('[data-pkg-toggle]').forEach((box)=>box.addEventListener('change',()=>{const itemId=box.getAttribute('data-pkg-toggle');const qty=container.querySelector(`[data-pkg-qty="${itemId}"]`);if(box.checked){const item=(state.catalog.items||[]).find(i=>String(i.id)===String(itemId));state.pkgDraft.items[itemId]=money(qty&&qty.value)||(item&&item.perPax?50:1);if(qty)qty.value=state.pkgDraft.items[itemId];box.closest('.rg-item-row')?.classList.add('is-on');}else{delete state.pkgDraft.items[itemId];if(qty)qty.value='';box.closest('.rg-item-row')?.classList.remove('is-on');}}));
        container.querySelectorAll('[data-pkg-qty]').forEach((input)=>input.addEventListener('input',()=>{const itemId=input.getAttribute('data-pkg-qty');const qty=money(input.value);const box=container.querySelector(`[data-pkg-toggle="${itemId}"]`);if(qty>0){state.pkgDraft.items[itemId]=qty;if(box)box.checked=true;}else{delete state.pkgDraft.items[itemId];if(box)box.checked=false;}}));
        container.querySelectorAll('[data-item-edit]').forEach((btn)=>btn.addEventListener('click',()=>{const item=(state.catalog.items||[]).find(i=>String(i.id)===btn.getAttribute('data-item-edit'));if(item)openItemEditor(item.category,item);}));
        q('search')?.addEventListener('input',(e)=>{state.search=e.target.value;applyCatalogSearch();});q('search-clear')?.addEventListener('click',()=>{state.search='';q('search').value='';applyCatalogSearch();});
      }

      if (state.tab === 'prices') {
        q('venues-save')?.addEventListener('click', async () => {
          const rows = Array.from(container.querySelectorAll('[data-venue-price]'));
          try {
            for (const row of rows) {
              const venueId = row.getAttribute('data-venue-price');
              const payload = {};
              row.querySelectorAll('[data-vfield]').forEach((input) => {
                payload[input.getAttribute('data-vfield')] = input.value === '' ? null : Number(input.value);
              });
              await api(`/api/rg/venues/${venueId}`, { method: 'PATCH', body: payload });
            }
            showToast('تم حفظ أسعار القاعات.', 'success');
            await load();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
        q('items-save')?.addEventListener('click', async () => {
          const rows = Array.from(container.querySelectorAll('[data-item-price]'));
          try {
            for (const row of rows) {
              const input = row.querySelector('[data-iprice]');
              if (!input) continue;
              await api(`/api/rg/items/${row.getAttribute('data-item-price')}`, {
                method: 'PATCH',
                body: { price: Number(input.value) || 0 }
              });
            }
            showToast('تم حفظ أسعار البنود.', 'success');
            await load();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }

      // Item editor: both roles add a new catalogue item or edit an existing one.
      container.querySelectorAll('[data-item-add]').forEach((btn) => {
        btn.addEventListener('click', () => openItemEditor(btn.getAttribute('data-item-add'), null));
      });
      container.querySelectorAll('[data-item-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = (state.catalog.items || []).find((i) => String(i.id) === btn.getAttribute('data-item-edit'));
          if (item) openItemEditor(item.category, item);
        });
      });
      q('ie-name')?.addEventListener('input', (e) => { state.itemEditor.nameAr = e.target.value; });
      q('ie-name-en')?.addEventListener('input', (e) => { state.itemEditor.nameEn = e.target.value; });
      q('ie-price')?.addEventListener('input', (e) => { state.itemEditor.price = e.target.value; });
      q('ie-unit')?.addEventListener('input', (e) => { state.itemEditor.unitAr = e.target.value; });
      q('ie-cat')?.addEventListener('change', (e) => { state.itemEditor.category = e.target.value; });
      q('ie-desc')?.addEventListener('input', (e) => { state.itemEditor.descriptionAr = e.target.value; });
      q('ie-perpax')?.addEventListener('change', (e) => { state.itemEditor.perPax = e.target.checked; });
      q('ie-save')?.addEventListener('click', saveItem);
      q('ie-cancel')?.addEventListener('click', closeItemEditor);
      q('ie-del')?.addEventListener('click', deleteItem);
      container.querySelector('[data-item-editor]')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) closeItemEditor();
      });

      // item toggles and quantities, shared by both panels
      container.querySelectorAll('[data-req-toggle]').forEach((box) => {
        box.addEventListener('change', () => {
          const itemId = box.getAttribute('data-req-toggle');
          const qtyInput = container.querySelector(`[data-req-qty="${itemId}"]`);
          if (box.checked) {
            const item = (state.catalog.items || []).find((i) => String(i.id) === String(itemId));
            const suggested = item && item.perPax ? Math.max(1, state.request.pax) : 1;
            state.request.items[itemId] = money(qtyInput && qtyInput.value) || suggested;
            if (qtyInput) qtyInput.value = state.request.items[itemId];
            box.closest('.rg-item-row')?.classList.add('is-on');
          } else {
            delete state.request.items[itemId];
            if (qtyInput) qtyInput.value = '';
            box.closest('.rg-item-row')?.classList.remove('is-on');
          }
          refreshTotals();
        });
      });
      container.querySelectorAll('[data-req-qty]').forEach((input) => {
        input.addEventListener('input', () => {
          const itemId = input.getAttribute('data-req-qty');
          const qty = money(input.value);
          const box = container.querySelector(`[data-req-toggle="${itemId}"]`);
          if (qty > 0) {
            state.request.items[itemId] = qty;
            if (box) box.checked = true;
            input.closest('.rg-item-row')?.classList.add('is-on');
          } else {
            delete state.request.items[itemId];
            if (box) box.checked = false;
            input.closest('.rg-item-row')?.classList.remove('is-on');
          }
          refreshTotals();
        });
      });

      container.querySelectorAll('[data-pkg-toggle]').forEach((box) => {
        box.addEventListener('change', () => {
          const itemId = box.getAttribute('data-pkg-toggle');
          const qtyInput = container.querySelector(`[data-pkg-qty="${itemId}"]`);
          if (box.checked) {
            const item = (state.catalog.items || []).find((i) => String(i.id) === String(itemId));
            const suggested = item && item.perPax ? Math.max(1, state.request.pax) : 1;
            state.pkgDraft.items[itemId] = money(qtyInput && qtyInput.value) || suggested;
            if (qtyInput) qtyInput.value = state.pkgDraft.items[itemId];
            box.closest('.rg-item-row')?.classList.add('is-on');
          } else {
            delete state.pkgDraft.items[itemId];
            if (qtyInput) qtyInput.value = '';
            box.closest('.rg-item-row')?.classList.remove('is-on');
          }
        });
      });
      container.querySelectorAll('[data-pkg-qty]').forEach((input) => {
        input.addEventListener('input', () => {
          const itemId = input.getAttribute('data-pkg-qty');
          const qty = money(input.value);
          const box = container.querySelector(`[data-pkg-toggle="${itemId}"]`);
          if (qty > 0) {
            state.pkgDraft.items[itemId] = qty;
            if (box) box.checked = true;
            input.closest('.rg-item-row')?.classList.add('is-on');
          } else {
            delete state.pkgDraft.items[itemId];
            if (box) box.checked = false;
            input.closest('.rg-item-row')?.classList.remove('is-on');
          }
        });
      });

      // بحث في كتالوج Royal Gate: بيفلتر الثلاث أعمدة مع بعض
      const searchInput = q('search');
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          state.search = e.target.value;
          applyCatalogSearch();
        });
        searchInput.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            state.search = '';
            searchInput.value = '';
            applyCatalogSearch();
          }
        });
        q('search-clear')?.addEventListener('click', () => {
          state.search = '';
          searchInput.value = '';
          applyCatalogSearch();
          searchInput.focus();
        });
        applyCatalogSearch();
      }
    }

    function openItemEditor(category, item) {
      state.itemEditor = item
        ? {
          open: true,
          id: item.id,
          category: item.category,
          nameAr: item.nameAr,
          nameEn: item.nameEn || '',
          price: String(item.price),
          unitAr: item.unitAr || '',
          descriptionAr: item.descriptionAr || '',
          perPax: Boolean(item.perPax)
        }
        : {
          open: true,
          id: null,
          category: category || 'equipment',
          nameAr: '',
          nameEn: '',
          price: '',
          unitAr: '',
          descriptionAr: '',
          perPax: false
        };
      render();
      const field = q('ie-name');
      if (field) field.focus();
    }

    function closeItemEditor() {
      state.itemEditor = emptyItemEditor();
      render();
    }

    async function saveItem() {
      const ed = state.itemEditor;
      const nameAr = String(ed.nameAr || '').trim();
      if (nameAr.length < 2) {
        showToast('اكتب اسم البند الأول.', 'error');
        return;
      }
      const payload = {
        category: ed.category,
        nameAr,
        nameEn: String(ed.nameEn || '').trim() || nameAr,
        price: money(ed.price),
        unitAr: String(ed.unitAr || '').trim(),
        unitEn: String(ed.unitAr || '').trim(),
        descriptionAr: String(ed.descriptionAr || '').trim(),
        perPax: Boolean(ed.perPax)
      };
      try {
        if (ed.id) {
          await api(`/api/rg/items/${ed.id}`, { method: 'PATCH', body: payload });
          showToast('تم حفظ تعديل البند.', 'success');
        } else {
          await api('/api/rg/items', { method: 'POST', body: payload });
          showToast('تمت إضافة البند، وهتلاقيه في القوائم على طول.', 'success');
        }
        state.itemEditor = emptyItemEditor();
        await load();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    async function deleteItem() {
      const ed = state.itemEditor;
      if (!ed.id) return;
      try {
        await api(`/api/rg/items/${ed.id}`, { method: 'DELETE' });
        delete state.request.items[ed.id];
        delete state.pkgDraft.items[ed.id];
        state.itemEditor = emptyItemEditor();
        showToast('تم حذف البند من القوائم.', 'success');
        await load();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    async function savePackage() {
      const draft = state.pkgDraft;
      if (!draft.nameAr || draft.nameAr.trim().length < 2) {
        showToast('اكتب اسم الباقة الأول.', 'error');
        return;
      }
      const payload = {
        nameAr: draft.nameAr.trim(),
        nameEn: draft.nameEn,
        venueId: draft.venueId || null,
        pricingMode: draft.pricingMode,
        price: money(draft.price),
        notesAr: draft.notesAr,
        items: Object.keys(draft.items).map((key) => ({ id: Number(key), qty: money(draft.items[key]) }))
      };
      try {
        if (draft.id) {
          await api(`/api/rg/packages/${draft.id}`, { method: 'PATCH', body: payload });
          showToast('تم حفظ تعديل الباقة.', 'success');
        } else {
          await api('/api/rg/packages', { method: 'POST', body: payload });
          showToast('تم حفظ الباقة، وهتلاقيها في قائمة الباقات.', 'success');
        }
        state.pkgDraft = { id: null, nameAr: '', nameEn: '', venueId: '', pricingMode: 'per_person', price: 0, notesAr: '', items: {} };
        await load();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    async function publishPackage() {
      const draft = state.pkgDraft;
      const publication = state.publishDraft;
      if (!draft.nameAr || draft.nameAr.trim().length < 2) {
        showToast('اكتب اسم الباقة الأول.', 'error');
        return;
      }
      const venue = (state.catalog.venues || []).find((v) => String(v.id) === String(draft.venueId));
      if (!venue) { showToast('اختار القاعة المرتبطة بالباقة.', 'error'); return; }
      const payload = {
        package: {
          nameAr: draft.nameAr.trim(), nameEn: draft.nameEn,
          venueId: draft.venueId, pricingMode: 'fixed', price: money(draft.price),
          notesAr: draft.notesAr,
          items: Object.keys(draft.items).map((key) => ({ id: Number(key), qty: money(draft.items[key]) }))
        },
        publish: {
          eventDate: q('pub-date')?.value || '', timeSlot: q('pub-time')?.value.trim() || '',
          capacity: Number(q('pub-capacity')?.value), chairsCount: Number(q('pub-chairs')?.value || 0),
          photographyPrice: Number(q('pub-photo-price')?.value || 0),
          audience: q('pub-audience')?.value || 'mixed', imageData: publication.imageData || '',
          description: draft.notesAr
        }
      };
      try {
        const result = await api('/api/rg/published-packages', { method: 'POST', body: payload });
        state.pkgDraft = { id: null, nameAr: '', nameEn: '', venueId: '', pricingMode: 'per_person', price: 0, notesAr: '', items: {} };
        state.publishDraft = { imageData: '', eventDate: '', timeSlot: '', capacity: '', chairsCount: '', photographyPrice: '0', audience: 'mixed' };
        state.tab = 'package';
        await load();
        showToast(`تم نشر الباقة للعميل. رقم العرض ${result.event.id}.`, 'success');
      } catch (err) {
        showToast(err.message || 'تعذر نشر الباقة.', 'error');
      }
    }

    async function load() {
      container.innerHTML = '<div class="muted">جاري تحميل قوائم رويال جيت…</div>';
      try {
        const data = await api('/api/rg/catalog');
        state.catalog = data;
        if (!state.request.venueId && data.venues && data.venues[0]) {
          state.request.venueId = String(data.venues[0].id);
        }
        render();
      } catch (err) {
        container.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      }
    }

    load();
    return { reload: load };
  }

  root.LayaliRG = { mount };

  function mountOrdersLog(options) {
    const opts = options || {};
    const list = document.getElementById(opts.listId);
    const filter = document.getElementById(opts.filterId);
    if (!list || !root.LayaliUI) return null;
    const { api, escapeHtml } = root.LayaliUI;
    const fmtTime = (value) => {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ar-EG');
    };
    const fmtMoney = (value) => `${money(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م`;
    const field = (data, key, fallback = '') => (data && data[key] != null && data[key] !== '' ? data[key] : fallback);
    const load = async () => {
      list.innerHTML = '<div class="muted">جاري تحميل سجل الحجوزات…</div>';
      try {
        const type = filter ? filter.value : 'all';
        const data = await api(`/api/rg/site-bookings?type=${encodeURIComponent(type)}`);
        const rows = Array.isArray(data.bookings) ? data.bookings : [];
        if (!rows.length) {
          list.innerHTML = '<div class="muted">لا توجد حجوزات في هذا السجل.</div>';
          return;
        }
        list.innerHTML = rows.map((row) => {
          const details = row.details || {};
          const summary = row.source === 'quote'
            ? `${field(details, 'requestedDate', '')}${details.pax ? ` · ${details.pax} فرد` : ''}${details.dayType ? ` · ${details.dayType === 'full' ? 'يوم كامل' : 'نصف يوم'}` : ''}`
            : `${field(details, 'venue', '')}${details.requestedDate ? ` · ${details.requestedDate}` : ''}${details.ticketCount ? ` · ${details.ticketCount} تذكرة` : (details.guestCount ? ` · ${details.guestCount} فرد` : '')}${details.chairsCount ? ` · ${details.chairStyle} × ${details.chairsCount}` : ''}${details.soundCount ? ` · نظام صوت × ${details.soundCount}` : ''}${details.wantsPhotography ? ` · تصوير ${fmtMoney(details.photographyPrice)}` : ''}`;
          return `<article class="card-subtle stack-sm" data-site-booking-id="${escapeHtml(row.source)}-${Number(row.id)}">
            <div class="row-between"><strong>${escapeHtml(row.typeLabel)} · ${escapeHtml(row.reference || `#${row.id}`)}</strong><span class="muted">${escapeHtml(fmtTime(row.createdAt))}</span></div>
            <div class="row-between"><span>${escapeHtml(row.customerName || (row.source === 'quote' ? `مسجل بواسطة ${row.createdByName || ''}` : 'غير محدد'))}${row.customerPhone ? ` · ${escapeHtml(row.customerPhone)}` : ''}</span><span class="badge badge-orange">${escapeHtml(row.statusLabel || '')}</span></div>
            <div><strong>${escapeHtml(row.title || '')}</strong></div>
            <div class="muted">${escapeHtml(summary)}${row.itemsSummary ? ` · ${escapeHtml(row.itemsSummary)}` : ''}</div>
            <div class="row-between"><span class="muted">${escapeHtml(row.createdByName || '')}</span><strong class="tabular">${fmtMoney(row.total)}</strong></div>
          </article>`;
        }).join('');
      } catch (err) {
        list.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message || 'تعذر تحميل سجل الحجوزات.')}</div>`;
      }
    };
    filter?.addEventListener('change', load);
    load();
    return { reload: load };
  }

  root.LayaliRGOrders = { mount: mountOrdersLog };
})(window);
