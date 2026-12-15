(function (root) {
  'use strict';

  /**
   * Party offers: «عرض حفلة جديدة».
   *
   * One form (manager and staff), a list of the published offers on both
   * portals, and the read-only cards the customer page shows. Everything reads
   * /api/party-offers, so a new offer appears in all three places at once.
   */

  const AUDIENCES = [
    { code: 'mixed', ar: 'للأولاد والبنات', en: 'Boys and girls' },
    { code: 'girls', ar: 'بنات بس', en: 'Girls only' },
    { code: 'boys', ar: 'أولاد بس', en: 'Boys only' },
    { code: 'families', ar: 'عائلات بس', en: 'Families only' }
  ];

  const AUDIENCE_MAP = AUDIENCES.reduce((acc, a) => {
    acc[a.code] = a;
    return acc;
  }, {});

  const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;

  function esc(value) {
    const ui = root.LayaliUI;
    if (ui && ui.escapeHtml) return ui.escapeHtml(value);
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function money(value) {
    const n = Number(value);
    const safe = Number.isFinite(n) ? n : 0;
    return `${safe.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;
  }

  const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  function formatWhen(dateStr, timeStr) {
    const parts = String(dateStr || '').split('-').map(Number);
    if (parts.length !== 3 || !parts[0]) return '';
    const day = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
    const label = `${AR_DAYS[day.getDay()]} ${parts[2]} ${AR_MONTHS[parts[1] - 1]} ${parts[0]}`;
    const time = String(timeStr || '').slice(0, 5);
    if (!time) return label;
    const [hRaw, mRaw] = time.split(':').map(Number);
    const suffix = hRaw >= 12 ? 'م' : 'ص';
    const h12 = hRaw % 12 === 0 ? 12 : hRaw % 12;
    return `${label} · ${h12}:${String(mRaw).padStart(2, '0')} ${suffix}`;
  }

  function audienceLabel(offer) {
    const found = AUDIENCE_MAP[offer.audience];
    return found ? found.ar : offer.audienceAr || offer.audience || '';
  }

  function cardHtml(offer, opts) {
    const options = opts || {};
    const img = offer.imageUrl
      ? `<img class="party-offer-img" src="${esc(offer.imageUrl)}" alt="${esc(offer.venueName)}" loading="lazy">`
      : '<div class="party-offer-img party-offer-img-empty">لا توجد صورة</div>';
    const actions = options.canEdit
      ? `<div class="party-offer-actions">
           <button type="button" class="btn btn-secondary btn-sm" data-party-edit="${offer.id}">تعديل</button>
           <button type="button" class="btn btn-danger btn-sm" data-party-delete="${offer.id}">حذف</button>
         </div>`
      : (options.bookable
        ? `<div class="party-offer-actions">
             <button type="button" class="btn btn-gold btn-sm" data-offer-book-btn="${offer.id}">احجز تذكرة</button>
           </div>`
        : '');
    return `
      <article class="party-offer-card" data-offer-id="${offer.id}">
        ${img}
        <div class="party-offer-body">
          <strong class="party-offer-venue">${esc(offer.venueName)}</strong>
          <span class="party-offer-when">${esc(formatWhen(offer.eventDate, offer.eventTime))}</span>
          <div class="party-offer-tags">
            <span class="party-offer-audience">${esc(audienceLabel(offer))}</span>
            <span class="party-offer-price tabular">${esc(money(offer.ticketPrice))} <small>للتذكرة</small></span>
            ${offer.ticketLimit > 0 ? `<span class="party-offer-limit tabular">${offer.remaining === null || offer.remaining === undefined ? `الحد الأقصى ${esc(offer.ticketLimit)} تذكرة` : `فاضل ${esc(offer.remaining)} من ${esc(offer.ticketLimit)} تذكرة`}</span>` : ''}
          </div>
          ${actions}
        </div>
      </article>`;
  }

  async function fetchOffers() {
    const res = await fetch('/api/party-offers', { credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
    return data.offers || [];
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
      reader.readAsDataURL(file);
    });
  }

  function mount(options) {
    const opts = options || {};
    const prefix = opts.prefix || 'mgr';
    const formBox = document.getElementById(opts.formContainerId || `${prefix}-party-offer-form`);
    const listBox = document.getElementById(opts.listContainerId || `${prefix}-party-offers-list`);
    if (!formBox) return null;

    const canEdit = opts.canEdit !== false;
    const ui = root.LayaliUI || {};
    const api = ui.api;
    const showToast = ui.showToast || (() => {});

    let offers = [];
    let venueNames = Array.isArray(opts.venueNames) ? opts.venueNames.slice() : [];
    let editingId = null;
    let imageData = '';
    let existingImageUrl = '';

    const id = (suffix) => `${prefix}-po-${suffix}`;
    const el = (suffix) => document.getElementById(id(suffix));

    formBox.innerHTML = `
      <form class="stack-sm" id="${id('form')}">
        <input type="hidden" id="${id('edit-id')}" value="">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="${id('venue')}">المكان</label>
            <input class="form-control" id="${id('venue')}" type="text" list="${id('venues')}" placeholder="اسم القاعة أو المكان" required>
            <datalist id="${id('venues')}"></datalist>
          </div>
          <div class="form-group">
            <label class="form-label" for="${id('date')}">التاريخ</label>
            <input class="form-control tabular" id="${id('date')}" type="date" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="${id('time')}">الميعاد</label>
            <input class="form-control tabular" id="${id('time')}" type="time" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="${id('price')}">سعر التذكرة (ج.م)</label>
            <input class="form-control tabular" id="${id('price')}" type="number" min="0" step="1" placeholder="0" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="${id('limit')}">أقصى عدد تذاكر للحفلة</label>
            <input class="form-control tabular" id="${id('limit')}" type="number" min="0" step="1" placeholder="بدون حد">
            <span class="rg-hint">سيبه فاضي يعني بدون حد إضافي. لما تحدد رقم، السيرفر بيرفض أي حجز يعدّيه وبيقول للعميل فاضل كام تذكرة.</span>
          </div>
        </div>

        <div class="form-group">
          <span class="form-label">نوع الجمهور</span>
          <div class="party-audience-row" id="${id('audiences')}">
            ${AUDIENCES.map((a, index) => `
              <label class="party-audience-option">
                <input type="radio" name="${prefix}PartyAudience" value="${a.code}" ${index === 0 ? 'checked' : ''}>
                <span>${esc(a.ar)}</span>
              </label>`).join('')}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="${id('image')}">صورة الحفلة</label>
          <label class="file-pick" for="${id('image')}"><span class="file-pick-btn">اختر صورة</span><span class="file-pick-name" data-file-name-for="${id('image')}">لم يتم اختيار صورة</span><input class="file-pick-input" id="${id('image')}" type="file" accept="image/jpeg,image/png,image/webp,image/gif"></label>
          <span class="rg-hint">JPG أو PNG أو WEBP، حتى 6 ميجابايت.</span>
          <div class="party-offer-preview hidden" id="${id('preview-box')}">
            <img id="${id('preview')}" alt="معاينة الصورة">
          </div>
        </div>

        <div class="alert hidden" id="${id('msg')}"></div>
        <div class="row-between">
          <button type="submit" class="btn btn-primary" id="${id('submit')}">حفظ العرض</button>
          <button type="button" class="btn btn-secondary hidden" id="${id('cancel')}">إلغاء التعديل</button>
        </div>
      </form>
    `;

    const msgBox = el('msg');
    const fileInput = el('image');
    const previewBox = el('preview-box');
    const previewImg = el('preview');
    const submitBtn = el('submit');
    const cancelBtn = el('cancel');
    const venueInput = el('venue');
    const venuesList = el('venues');

    function setMsg(text, kind) {
      if (!msgBox) return;
      if (!text) {
        msgBox.className = 'alert hidden';
        msgBox.textContent = '';
        return;
      }
      msgBox.className = `alert alert-${kind || 'error'}`;
      msgBox.textContent = text;
      msgBox.classList.remove('hidden');
    }

    function selectedAudience() {
      const checked = formBox.querySelector(`input[name="${prefix}PartyAudience"]:checked`);
      return checked ? checked.value : AUDIENCES[0].code;
    }

    function setAudience(code) {
      formBox.querySelectorAll(`input[name="${prefix}PartyAudience"]`).forEach((radio) => {
        radio.checked = radio.value === code;
      });
    }

    function showPreview(src) {
      if (!previewBox || !previewImg) return;
      if (!src) {
        previewBox.classList.add('hidden');
        previewImg.removeAttribute('src');
        return;
      }
      previewImg.src = src;
      previewBox.classList.remove('hidden');
    }

    function resetForm() {
      editingId = null;
      imageData = '';
      existingImageUrl = '';
      const form = el('form');
      if (form) form.reset();
      setAudience(AUDIENCES[0].code);
      showPreview('');
      if (cancelBtn) cancelBtn.classList.add('hidden');
      if (submitBtn) submitBtn.textContent = 'حفظ العرض';
      setMsg('');
    }

    function startEdit(offer) {
      editingId = offer.id;
      imageData = '';
      existingImageUrl = offer.imageUrl || '';
      venueInput.value = offer.venueName || '';
      el('date').value = offer.eventDate || '';
      el('time').value = offer.eventTime || '';
      el('price').value = offer.ticketPrice === null || offer.ticketPrice === undefined ? '' : offer.ticketPrice;
      el('limit').value = offer.ticketLimit ? offer.ticketLimit : '';
      setAudience(offer.audience);
      showPreview(existingImageUrl);
      if (cancelBtn) cancelBtn.classList.remove('hidden');
      if (submitBtn) submitBtn.textContent = 'حفظ التعديل';
      setMsg('');
      formBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function fillVenueOptions() {
      if (!venuesList) return;
      const seen = new Set();
      offers.forEach((offer) => {
        if (offer.venueName) seen.add(offer.venueName);
      });
      venueNames.forEach((name) => {
        if (name) seen.add(name);
      });
      venuesList.innerHTML = Array.from(seen).map((name) => `<option value="${esc(name)}"></option>`).join('');
    }

    function renderList() {
      if (!listBox) return;
      offers.sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')) || String(b.eventTime || '').localeCompare(String(a.eventTime || '')) || Number(b.id) - Number(a.id));
      if (offers.length === 0) {
        listBox.innerHTML = '<div class="card-subtle muted">مفيش عروض حفلات منشورة بعد.</div>';
        return;
      }
      listBox.innerHTML = offers.map((offer) => cardHtml(offer, { canEdit })).join('');
      listBox.querySelectorAll('[data-party-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const offer = offers.find((o) => String(o.id) === btn.getAttribute('data-party-edit'));
          if (offer) startEdit(offer);
        });
      });
      listBox.querySelectorAll('[data-party-delete]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const offerId = btn.getAttribute('data-party-delete');
          const offer = offers.find((o) => String(o.id) === offerId);
          if (!offer) return;
          const askDelete = ui.confirmDialog
            ? await ui.confirmDialog({ message: `هل تريد حذف عرض «${offer.venueName}»؟`, danger: true })
            : root.confirm(`هل تريد حذف عرض «${offer.venueName}»؟`);
          if (!askDelete) return;
          try {
            await api(`/api/party-offers/${offerId}`, { method: 'DELETE' });
            showToast('تم حذف العرض.', 'success');
            await load();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    }

    async function load() {
      try {
        offers = await fetchOffers();
        fillVenueOptions();
        renderList();
      } catch (err) {
        if (listBox) listBox.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
      }
    }

    if (fileInput) {
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        const name = document.querySelector(`[data-file-name-for="${fileInput.id}"]`);
        if (name) name.textContent = file ? 'صورة محددة' : 'لم يتم اختيار صورة';
        if (!file) return;
        if (file.size > MAX_UPLOAD_BYTES) {
          fileInput.value = '';
          if (name) name.textContent = 'لم يتم اختيار صورة';
          setMsg('حجم الصورة يجب أن لا يتجاوز 6 ميجابايت.');
          return;
        }
        try {
          imageData = await readFileAsDataUrl(file);
          showPreview(imageData);
          setMsg('');
        } catch (err) {
          setMsg(err.message);
        }
      });
    }

    if (cancelBtn) cancelBtn.addEventListener('click', resetForm);

    const form = el('form');
    if (form) {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        setMsg('');
        const payload = {
          venueName: venueInput.value.trim(),
          eventDate: el('date').value,
          eventTime: el('time').value,
          audience: selectedAudience(),
          ticketPrice: Number(el('price').value),
          ticketLimit: String(el('limit').value || '').trim() === '' ? 0 : Number(el('limit').value)
        };
        if (imageData) payload.imageData = imageData;
        else if (editingId && existingImageUrl) payload.imageUrl = existingImageUrl;

        if (!payload.venueName || !payload.eventDate || !payload.eventTime) {
          setMsg('كمّل المكان والتاريخ والميعاد.');
          return;
        }
        if (!Number.isFinite(payload.ticketPrice) || payload.ticketPrice < 0) {
          setMsg('اكتب سعر تذكرة صحيح.');
          return;
        }
        if (!Number.isInteger(payload.ticketLimit) || payload.ticketLimit < 0) {
          setMsg('الحد الأقصى للتذاكر لازم يكون رقم صحيح، أو سيبه فاضي.');
          return;
        }
        if (!editingId && !payload.imageData) {
          setMsg('ارفع صورة للحفلة.');
          return;
        }

        if (submitBtn) submitBtn.disabled = true;
        try {
          if (editingId) {
            await api(`/api/party-offers/${editingId}`, { method: 'PATCH', body: payload });
            showToast('تم حفظ تعديل العرض.', 'success');
          } else {
            await api('/api/party-offers', { method: 'POST', body: payload });
            showToast('تم نشر العرض، وهتلاقيه عند المدير والموظف وفي صفحة العملاء.', 'success');
          }
          resetForm();
          await load();
          if (typeof opts.onSaved === 'function') opts.onSaved();
        } catch (err) {
          setMsg(err.message);
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    load();
    return {
      reload: load,
      reset: resetForm,
      setVenueNames(list) {
        venueNames = Array.isArray(list) ? list.filter(Boolean) : [];
        fillVenueOptions();
      }
    };
  }

  function mountPublic(options) {
    const opts = options || {};
    const grid = document.getElementById(opts.gridId || 'party-offers-grid');
    if (!grid) return null;
    const section = opts.sectionId ? document.getElementById(opts.sectionId) : null;
    let offerMap = new Map();

    grid.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-offer-book-btn]');
      if (!btn) return;
      const id = btn.getAttribute('data-offer-book-btn');
      const offer = offerMap.get(String(id));
      if (offer && root.LayaliTickets && root.LayaliTickets.openOfferBooking) {
        root.LayaliTickets.openOfferBooking(offer);
      }
    });

    async function load() {
      if (root.__layaliVisibilityReady) {
        try { await root.__layaliVisibilityReady; } catch (_err) { /* keep default */ }
      }
      const clientVis = root.__layaliPortalVisibility && root.__layaliPortalVisibility.client;
      if (clientVis && clientVis.party_offers === false) {
        grid.innerHTML = '';
        if (section) section.classList.add('hidden');
        return;
      }
      try {
        const list = await fetchOffers();
        offerMap = new Map(list.map((o) => [String(o.id), o]));
        if (list.length === 0) {
          grid.innerHTML = '';
          if (section) section.classList.add('hidden');
          return;
        }
        if (section) section.classList.remove('hidden');
        const bookable = Boolean(root.LayaliTickets && root.LayaliTickets.openOfferBooking);
        grid.innerHTML = list.map((offer) => cardHtml(offer, { canEdit: false, bookable })).join('');
      } catch (_err) {
        grid.innerHTML = '';
        if (section) section.classList.add('hidden');
      }
    }

    load();
    const ctrl = { reload: load };
    root.__layaliPublicOffersCtrl = ctrl;
    return ctrl;
  }

  root.LayaliPartyOffers = { mount, mountPublic, AUDIENCES, formatWhen };

  // The customer page has no page script hook for this, so mount it when its grid exists.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (document.getElementById('party-offers-grid')) {
        mountPublic({ gridId: 'party-offers-grid', sectionId: 'party-offers-section' });
      }
    });
  } else if (document.getElementById('party-offers-grid')) {
    mountPublic({ gridId: 'party-offers-grid', sectionId: 'party-offers-section' });
  }
})(window);
