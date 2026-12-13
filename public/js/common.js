(function (root) {
  'use strict';

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatCurrency(val) {
    return `${Number(val || 0).toLocaleString('en-US')} ج.م`;
  }

  function formatDateTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return escapeHtml(iso);
    try {
      return d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
    } catch (_err) {
      return iso.slice(0, 16);
    }
  }

  function statusBadge(status) {
    const map = {
      pending_manager: { text: 'بانتظار موافقة المدير', cls: 'badge-review' },
      approved: { text: 'موافق عليه', cls: 'badge-approved' },
      completed: { text: 'تم تنفيذها', cls: 'badge-approved' },
      cancelled: { text: 'ملغي', cls: 'badge-rejected' },
      rejected: { text: 'مرفوض', cls: 'badge-rejected' }
    };
    const meta = map[status] || { text: status, cls: 'badge-staff' };
    return `<span class="badge ${meta.cls}">${escapeHtml(meta.text)}</span>`;
  }

  function showToast(msg, type) {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = `toast ${type || 'info'}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3600);
  }

  // بديل لـ confirm/alert بتاع المتصفح: نافذة من نفس شكل الموقع، بتتلوّن مع الوضع
  function confirmDialog(options) {
    const opts = typeof options === 'string' ? { message: options } : (options || {});
    return new Promise((resolve) => {
      const previousFocus = document.activeElement;
      const backdrop = document.createElement('div');
      backdrop.className = 'ui-dialog-backdrop';

      const dialog = document.createElement('div');
      dialog.className = 'ui-dialog';
      dialog.setAttribute('role', 'alertdialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('dir', document.documentElement.dir || 'rtl');

      const message = document.createElement('p');
      message.className = 'ui-dialog-msg';
      message.textContent = opts.message || '';
      dialog.appendChild(message);

      const actions = document.createElement('div');
      actions.className = 'ui-dialog-actions';

      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'btn btn-primary btn-sm ui-dialog-ok' + (opts.danger ? ' is-danger' : '');
      okBtn.textContent = opts.confirmLabel || 'تأكيد';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-secondary btn-sm ui-dialog-cancel';
      cancelBtn.textContent = opts.cancelLabel || 'إلغاء';

      actions.appendChild(okBtn);
      actions.appendChild(cancelBtn);
      dialog.appendChild(actions);
      backdrop.appendChild(dialog);
      document.body.appendChild(backdrop);

      const finish = (result) => {
        document.removeEventListener('keydown', onKey, true);
        backdrop.remove();
        if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
        resolve(result);
      };

      function onKey(event) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          finish(true);
        }
      }

      okBtn.addEventListener('click', () => finish(true));
      cancelBtn.addEventListener('click', () => finish(false));
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) finish(false);
      });
      document.addEventListener('keydown', onKey, true);
      okBtn.focus();
    });
  }

  async function api(url, options) {
    const opts = Object.assign({ credentials: 'same-origin', headers: {} }, options || {});
    if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(url, opts);
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : null;
    if (!res.ok) {
      const err = new Error((data && data.error) || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function initQrScanner() {
    let camStream = null;
    let camRafId = null;
    let lastScannedToken = '';
    let lastScannedAt = 0;

    const startBtn = document.getElementById('start-cam-btn');
    const stopBtn = document.getElementById('stop-cam-btn');
    const video = document.getElementById('cam-video');
    const canvas = document.getElementById('cam-canvas');
    const placeholder = document.getElementById('cam-placeholder');
    const warn = document.getElementById('cam-warning');
    const verdictBox = document.getElementById('scan-verdict-container');
    const manualForm = document.getElementById('manual-verify-form');
    const manualInput = document.getElementById('manual-qr-input');
    const fileInput = document.getElementById('qr-image-file');

    if (!startBtn || !stopBtn || !video || !canvas) {
      return { stopCamera: () => {} };
    }

    function stopCamera() {
      if (camRafId) {
        cancelAnimationFrame(camRafId);
        camRafId = null;
      }
      if (camStream) {
        camStream.getTracks().forEach((t) => t.stop());
        camStream = null;
      }
      video.srcObject = null;
      video.classList.add('hidden');
      placeholder.classList.remove('hidden');
      startBtn.classList.remove('hidden');
      stopBtn.classList.add('hidden');
    }

    async function verifyQrToken(qrToken) {
      const clean = String(qrToken || '').trim();
      if (!clean) return;
      try {
        const res = await api('/api/passes/verify', {
          method: 'POST',
          body: { qrToken: clean }
        });

        if (res.verdict === 'accepted') {
          verdictBox.innerHTML = `
            <div class="verdict-box accepted stack-sm">
              <div class="verdict-title">ACCEPTED</div>
              <div style="font-size:1.15rem; font-weight:700;">مرحباً بالمدعو: ${escapeHtml(res.guestName)}</div>
              <div>الحفل: ${escapeHtml(res.partyTitle)} (${escapeHtml(res.venueName)})</div>
              <div class="tabular">رقم الحجز: ${escapeHtml(res.bookingCode)} · عدد مرات المسح: ${res.scanCount}</div>
            </div>
          `;
          showToast(`ACCEPTED — ${res.guestName}`, 'success');
        } else {
          verdictBox.innerHTML = `
            <div class="verdict-box rejected stack-sm">
              <div class="verdict-title">REJECTED</div>
              <div>${escapeHtml(res.reason || 'المستخدم غير موجود في قاعدة البيانات')}</div>
              <div class="token-code">${escapeHtml(clean)}</div>
            </div>
          `;
          showToast('REJECTED — الكود غير موجود أو غير صالح', 'error');
        }
      } catch (err) {
        verdictBox.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      }
    }

    async function startCamera() {
      warn.classList.add('hidden');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        warn.textContent = 'الكاميرا غير متاحة في هذا المتصفح. يمكنك رفع صورة QR أو إدخال الكود يدوياً.';
        warn.classList.remove('hidden');
        return;
      }

      try {
        camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        video.srcObject = camStream;
        await video.play();

        video.classList.remove('hidden');
        placeholder.classList.add('hidden');
        startBtn.classList.add('hidden');
        stopBtn.classList.remove('hidden');

        const tick = async () => {
          if (!camStream) return;
          if (video.readyState === video.HAVE_ENOUGH_DATA && typeof root.jsQR === 'function') {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = root.jsQR(imgData.data, imgData.width, imgData.height);
            if (code && code.data) {
              const now = Date.now();
              if (code.data !== lastScannedToken || now - lastScannedAt > 2500) {
                lastScannedToken = code.data;
                lastScannedAt = now;
                await verifyQrToken(code.data);
              }
            }
          }
          if (camStream) camRafId = requestAnimationFrame(tick);
        };
        camRafId = requestAnimationFrame(tick);
      } catch (_err) {
        stopCamera();
        warn.textContent = 'تعذر فتح الكاميرا. تأكد من منح الإذن للمتصفح أو استخدم رفع الصورة.';
        warn.classList.remove('hidden');
      }
    }

    startBtn.addEventListener('click', startCamera);
    stopBtn.addEventListener('click', stopCamera);

    if (manualForm && manualInput) {
      manualForm.addEventListener('submit', (e) => {
        e.preventDefault();
        verifyQrToken(manualInput.value);
      });
    }

    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        const label = document.querySelector(`[data-file-name-for="${fileInput.id}"]`);
        if (label) label.textContent = file ? 'صورة محددة' : 'لم يتم اختيار صورة';
        if (!file || typeof root.jsQR !== 'function') return;
        const img = new Image();
        img.onload = () => {
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0);
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = root.jsQR(data.data, data.width, data.height);
          if (code && code.data) {
            verifyQrToken(code.data);
          } else {
            verifyQrToken('INVALID-QR-IMAGE');
          }
          URL.revokeObjectURL(img.src);
        };
        img.src = URL.createObjectURL(file);
      });
    }

    return { stopCamera };
  }

  const CUSTOM_VENUE_META = {
    Alegria: { price: 8000, image: '/photos/Screenshot 2026-12-03 182709.png' },
    RoyalGate: { price: 10000, image: '/photos/Screenshot 2026-12-03 182858.png' },
    'Happy Dolphin': { price: 9000, image: '/photos/HappyDolphen1.jpg' }
  };

  const CHAIR_STYLE_PRICES = {
    'كراسي شيفاري ذهبي': 60,
    'كراسي أبيض مبطن': 50,
    'كراسي VIP لاونج': 85,
    'كراسي مسرح / مؤتمرات': 40,
    'كراسي حرف L': 65,
    'كراسي حرف V': 65,
    'كراسي حرف W': 70
  };

  // Fallbacks used before /api/price-settings answers (and if it ever fails).
  // The manager edits the real numbers; the server charges what this returns.
  const DEFAULT_PRICE_SETTINGS = {
    photography: 2000,
    soundSystem: 2500,
    chairs: Object.assign({}, CHAIR_STYLE_PRICES)
  };

  let priceSettingsCache = null;

  async function loadPriceSettings() {
    try {
      const data = await api('/api/price-settings');
      const settings = data && data.settings;
      if (!settings) return getPriceSettings();
      // The manager owns the chair list now: the server's rows are the truth, and
      // the built-in names are only the fallback when it has none.
      const chairs = {};
      (settings.chairs || []).forEach((row) => {
        if (row && row.style) chairs[row.style] = Number(row.price);
      });
      if (Object.keys(chairs).length === 0) Object.assign(chairs, CHAIR_STYLE_PRICES);
      priceSettingsCache = {
        photography: Number(settings.photography),
        soundSystem: Number(settings.soundSystem),
        chairs
      };
      refreshChairStyleSelects(settings.chairs);
    } catch (_err) {
      // Keep the last known values; the server still charges its own numbers.
    }
    return getPriceSettings();
  }

  function getPriceSettings() {
    return priceSettingsCache || DEFAULT_PRICE_SETTINGS;
  }

  // The chair types come from the manager's price settings, so a renamed or new
  // type shows up here without touching the markup. The static <option> list
  // stays as the fallback when the request fails.
  function refreshChairStyleSelects(rows) {
    const names = (rows || [])
      .map((row) => (row && row.style ? String(row.style).trim() : ''))
      .filter(Boolean);
    if (names.length === 0) return;
    ['chair-style', 'staff-chair-style', 'mgr-chair-style'].forEach((id) => {
      const select = document.getElementById(id);
      if (!select) return;
      const current = select.value;
      while (select.firstChild) select.removeChild(select.firstChild);
      names.forEach((name) => {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        select.appendChild(opt);
      });
      if (names.indexOf(current) !== -1) select.value = current;
      select.dispatchEvent(new Event('change'));
    });
  }

  function initPortalBookingForm({ prefix, submitUrl, onSuccess }) {
    const form = document.getElementById(`${prefix}-booking-form`);
    if (!form) return;

    const modeSelect = document.getElementById(`${prefix}-booking-mode`);
    const pkgGroup = document.getElementById(`${prefix}-package-group`);
    const customGroup = document.getElementById(`${prefix}-custom-group`);
    const eventSelect = document.getElementById(`${prefix}-event-select`);
    const venueSelect = document.getElementById(`${prefix}-custom-venue`);
    const chairStyleSelect = document.getElementById(`${prefix}-chair-style`);
    const chairsCountInput = document.getElementById(`${prefix}-chairs-count`);
    const chairsDetails = document.getElementById(`${prefix}-chairs-details`);
    const soundCountInput = document.getElementById(`${prefix}-sound-count`);
    const soundDetails = document.getElementById(`${prefix}-sound-details`);
    const pricePreview = document.getElementById(`${prefix}-price-preview`);
    const msgBox = document.getElementById(`${prefix}-booking-msg`);

    let events = [];

    function updatePreview() {
      const mode = modeSelect.value;
      const isCustom = mode === 'custom';
      pkgGroup.classList.toggle('hidden', isCustom);
      customGroup.classList.toggle('hidden', !isCustom);

      if (!isCustom) {
        const ev = events.find((e) => Number(e.id) === Number(eventSelect.value));
        pricePreview.textContent = formatCurrency(ev ? ev.price : 0);
        return;
      }

      const wantsChairs = form.querySelector(`input[name="${prefix}WantsChairs"]:checked`)?.value === 'yes';
      const wantsSound = form.querySelector(`input[name="${prefix}WantsSound"]:checked`)?.value === 'yes';
      chairsDetails.classList.toggle('hidden', !wantsChairs);
      soundDetails.classList.toggle('hidden', !wantsSound);

      const venueMeta = CUSTOM_VENUE_META[venueSelect.value] || CUSTOM_VENUE_META.Alegria;
      const prices = getPriceSettings();
      const chairUnit = prices.chairs[chairStyleSelect.value] || 50;
      const chairsCount = wantsChairs ? Math.max(1, Number(chairsCountInput.value || 1)) : 0;
      const soundCount = wantsSound ? Math.max(1, Number(soundCountInput.value || 1)) : 0;
      const total =
        venueMeta.price +
        (wantsChairs ? chairsCount * chairUnit : 0) +
        (wantsSound ? soundCount * prices.soundSystem : 0);

      pricePreview.textContent = formatCurrency(total);
    }

    async function loadEvents() {
      try {
        await loadPriceSettings();
        events = await fetchAllEvents();
        eventSelect.innerHTML = events.map((ev) => (
          `<option value="${ev.id}">${escapeHtml(ev.title)} — ${escapeHtml(ev.venue_name)} (${formatCurrency(ev.price)})</option>`
        )).join('');
        updatePreview();
      } catch (_err) {
        eventSelect.innerHTML = '<option value="">تعذر تحميل الباقات</option>';
      }
    }

    form.addEventListener('change', updatePreview);
    form.addEventListener('input', updatePreview);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      msgBox.classList.add('hidden');
      const mode = modeSelect.value;
      const wantsChairs = form.querySelector(`input[name="${prefix}WantsChairs"]:checked`)?.value === 'yes';
      const wantsSound = form.querySelector(`input[name="${prefix}WantsSound"]:checked`)?.value === 'yes';

      const payload = {
        bookingType: mode,
        eventId: mode === 'package' ? Number(eventSelect.value) : null,
        customVenue: mode === 'custom' ? venueSelect.value : '',
        wantsChairs: mode === 'custom' ? wantsChairs : false,
        chairStyle: mode === 'custom' && wantsChairs ? chairStyleSelect.value : '',
        chairsCount: mode === 'custom' && wantsChairs ? Number(chairsCountInput.value) : 0,
        wantsSoundSystem: mode === 'custom' ? wantsSound : false,
        soundSystemCount: mode === 'custom' && wantsSound ? Number(soundCountInput.value) : 0,
        customerName: document.getElementById(`${prefix}-client-name`).value.trim(),
        customerPhone: document.getElementById(`${prefix}-client-phone`).value.trim(),
        partyTitle: document.getElementById(`${prefix}-party-title`).value.trim(),
        requestedDate: document.getElementById(`${prefix}-party-date`).value,
        guestCount: Number(document.getElementById(`${prefix}-party-guests`).value),
        customerNotes: document.getElementById(`${prefix}-party-notes`).value.trim()
      };

      try {
        const res = await api(submitUrl, { method: 'POST', body: payload });
        msgBox.className = 'alert alert-success';
        msgBox.textContent = `تم إنشاء الحجز بنجاح (${res.booking.booking_code}) وإرسال الإشعار.`;
        msgBox.classList.remove('hidden');
        showToast(`تم إنشاء الحجز (${res.booking.booking_code})`, 'success');
        form.reset();
        updatePreview();
        if (typeof onSuccess === 'function') await onSuccess(res.booking);
      } catch (err) {
        msgBox.className = 'alert alert-error';
        msgBox.textContent = err.message;
        msgBox.classList.remove('hidden');
      }
    });

    loadEvents();
  }

  function initPackageOfferForm({ prefix, onCreated, onCancelEdit }) {
    const form = document.getElementById(`${prefix}-offer-form`);
    const fileInput = document.getElementById(`${prefix}-offer-image-file`);
    const previewBox = document.getElementById(`${prefix}-offer-image-preview-box`);
    const previewImg = document.getElementById(`${prefix}-offer-image-preview`);
    const editIdInput = document.getElementById(`${prefix}-offer-edit-id`);
    const submitBtn = document.getElementById(`${prefix}-offer-submit-btn`) || (form && form.querySelector('button[type="submit"]'));
    const cancelBtn = document.getElementById(`${prefix}-offer-cancel-edit-btn`);
    const categorySelect = document.getElementById(`${prefix}-offer-category`);
    const addCategoryBtn = document.getElementById(`${prefix}-add-category-btn`);
    const editCategoryBtn = document.getElementById(`${prefix}-edit-category-btn`);
    const categoryEditor = document.getElementById(`${prefix}-category-editor`);
    const categoryInput = document.getElementById(`${prefix}-category-custom-input`);
    const saveCategoryBtn = document.getElementById(`${prefix}-save-category-btn`);
    const cancelCategoryBtn = document.getElementById(`${prefix}-cancel-category-btn`);
    if (!form || !fileInput) return null;

    const CATEGORIES_STORAGE_KEY = 'layali_custom_categories_v1';
    const VENUES_STORAGE_KEY = 'layali_crm_custom_venues_v1';
    const venueSelect = document.getElementById(`${prefix}-offer-venue`);
    const addVenueBtn = document.getElementById(`${prefix}-add-venue-btn`);
    const editVenueBtn = document.getElementById(`${prefix}-edit-venue-btn`);
    const venueEditor = document.getElementById(`${prefix}-venue-editor`);
    const venueInput = document.getElementById(`${prefix}-venue-custom-input`);
    const saveVenueBtn = document.getElementById(`${prefix}-save-venue-btn`);
    const cancelVenueBtn = document.getElementById(`${prefix}-cancel-venue-btn`);
    let uploadedImageData = '';
    let categoryEditorMode = 'add';
    let venueEditorMode = 'add';

    function setTimeSlotValue(value) {
      const sel = document.getElementById(`${prefix}-offer-time`);
      if (!sel) return;
      const clean = String(value || '').trim() || 'حسب الاتفاق';
      if (!Array.from(sel.options).some((opt) => opt.value === clean)) {
        const opt = document.createElement('option');
        opt.value = clean;
        opt.textContent = clean;
        sel.appendChild(opt);
      }
      sel.value = clean;
    }

    function ensureVenueOption(name) {
      if (!venueSelect || !name) return;
      const clean = String(name).trim();
      if (!clean) return;
      if (venueSelect.tagName === 'SELECT') {
        const exists = Array.from(venueSelect.options).some((opt) => opt.value === clean);
        if (!exists) {
          const opt = document.createElement('option');
          opt.value = clean;
          opt.textContent = clean;
          venueSelect.appendChild(opt);
        }
      }
      venueSelect.value = clean;
    }

    // The venue list is the manager's (venues table), so the offer form reads it
    // from the server; the markup list stays as the fallback.
    loadVenueOptions(venueSelect);

    if (addVenueBtn && venueEditor && venueInput) {
      addVenueBtn.addEventListener('click', () => {
        venueEditorMode = 'add';
        venueInput.value = '';
        venueEditor.classList.remove('hidden');
        venueInput.focus();
      });
    }
    if (editVenueBtn && venueEditor && venueInput && venueSelect) {
      editVenueBtn.addEventListener('click', () => {
        venueEditorMode = 'edit';
        venueInput.value = venueSelect.value || '';
        venueEditor.classList.remove('hidden');
        venueInput.focus();
      });
    }
    if (cancelVenueBtn && venueEditor && venueInput) {
      cancelVenueBtn.addEventListener('click', () => {
        venueEditor.classList.add('hidden');
        venueInput.value = '';
      });
    }
    if (saveVenueBtn && venueEditor && venueInput) {
      saveVenueBtn.addEventListener('click', async () => {
        const name = venueInput.value.trim();
        if (!name) {
          showToast('يرجى كتابة اسم المكان أو القاعة.', 'error');
          return;
        }
        const oldName = venueEditorMode === 'edit' && venueSelect ? String(venueSelect.value || '') : '';
        if (oldName && oldName === name) {
          showToast('اسم المكان لم يتغير.', 'info');
          return;
        }
        try {
          if (oldName) {
            const data = await api('/api/manager/venues');
            const row = (data && Array.isArray(data.venues) ? data.venues : []).find((v) => String(v.name) === oldName);
            if (!row) throw new Error('المكان غير موجود في القائمة. أعد تحميل الصفحة.');
            await api(`/api/manager/venues/${row.id}`, { method: 'PATCH', body: { name } });
          } else {
            await api('/api/manager/venues', { method: 'POST', body: { name } });
          }
          await loadVenueOptions(venueSelect);
          ensureVenueOption(name);
          showToast(oldName ? 'تم تعديل اسم المكان / القاعة.' : 'تمت إضافة المكان / القاعة الجديدة.', 'success');
          venueInput.value = '';
          venueEditor.classList.add('hidden');
        } catch (err) {
          showToast(err && err.message ? err.message : 'تعذر حفظ المكان / القاعة.', 'error');
        }
      });
    }

    loadTimeSlotOptions(`${prefix}-offer-time`);

    function saveCategoriesToStorage() {
      if (!categorySelect) return;
      try {
        const list = Array.from(categorySelect.options).map((opt) => opt.value);
        localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(list));
      } catch (_err) {
        // ignore storage errors
      }
    }

    function ensureCategoryOption(name) {
      if (!categorySelect || !name) return;
      const exists = Array.from(categorySelect.options).some((opt) => opt.value === name);
      if (!exists) {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        categorySelect.appendChild(opt);
      }
    }

    function loadSavedCategories() {
      if (!categorySelect) return;
      try {
        const raw = localStorage.getItem(CATEGORIES_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          categorySelect.innerHTML = '';
          parsed.forEach((cat) => {
            const clean = String(cat || '').trim();
            if (clean) ensureCategoryOption(clean);
          });
        }
      } catch (_err) {
        // ignore parse errors
      }
    }

    loadSavedCategories();

    function closeCategoryEditor() {
      if (categoryEditor) categoryEditor.classList.add('hidden');
      if (categoryInput) categoryInput.value = '';
    }

    if (addCategoryBtn && categoryEditor && categoryInput) {
      addCategoryBtn.addEventListener('click', () => {
        categoryEditorMode = 'add';
        categoryInput.value = '';
        categoryEditor.classList.remove('hidden');
        categoryInput.focus();
      });
    }

    if (editCategoryBtn && categoryEditor && categoryInput && categorySelect) {
      editCategoryBtn.addEventListener('click', () => {
        categoryEditorMode = 'edit';
        categoryInput.value = categorySelect.value || '';
        categoryEditor.classList.remove('hidden');
        categoryInput.focus();
      });
    }

    if (cancelCategoryBtn) {
      cancelCategoryBtn.addEventListener('click', closeCategoryEditor);
    }

    if (saveCategoryBtn && categorySelect && categoryInput) {
      saveCategoryBtn.addEventListener('click', () => {
        const newName = categoryInput.value.trim();
        if (!newName) {
          showToast('يرجى كتابة اسم نوع المناسبة.', 'error');
          return;
        }
        if (categoryEditorMode === 'edit') {
          const selectedOpt = categorySelect.options[categorySelect.selectedIndex];
          if (selectedOpt) {
            selectedOpt.value = newName;
            selectedOpt.textContent = newName;
          } else {
            ensureCategoryOption(newName);
          }
          categorySelect.value = newName;
          showToast('تم تعديل نوع المناسبة.', 'success');
        } else {
          ensureCategoryOption(newName);
          categorySelect.value = newName;
          showToast('تمت إضافة نوع المناسبة.', 'success');
        }
        saveCategoriesToStorage();
        closeCategoryEditor();
      });
    }

    function resetToCreate() {
      form.reset();
      if (editIdInput) editIdInput.value = '';
      const presetHidden = document.getElementById(`${prefix}-offer-preset-image`);
      if (presetHidden) presetHidden.value = '';
      uploadedImageData = '';
      closeCategoryEditor();
      if (previewBox) previewBox.classList.add('hidden');
      if (cancelBtn) cancelBtn.classList.add('hidden');
      if (submitBtn) submitBtn.textContent = 'حفظ ونشر عرض الباقة';
    }

    function startEdit(ev) {
      if (!ev) return;
      if (editIdInput) editIdInput.value = String(ev.id);
      document.getElementById(`${prefix}-offer-title`).value = ev.title || '';
      ensureVenueOption(ev.venue_name || '');
      document.getElementById(`${prefix}-offer-price`).value = ev.price != null ? ev.price : 0;
      document.getElementById(`${prefix}-offer-capacity`).value = ev.capacity != null ? ev.capacity : 100;
      document.getElementById(`${prefix}-offer-chairs`).value = ev.chairs_count != null ? ev.chairs_count : 0;
      const photoInput = document.getElementById(`${prefix}-offer-photo-price`);
      if (photoInput) photoInput.value = ev.photography_price != null ? ev.photography_price : 2000;
      const evCategory = ev.category || 'عرض خاص';
      ensureCategoryOption(evCategory);
      if (categorySelect) categorySelect.value = evCategory;
      setTimeSlotValue(ev.time_slot);
      document.getElementById(`${prefix}-offer-description`).value = ev.description || '';
      uploadedImageData = '';
      fileInput.value = '';
      if (ev.image_url && previewImg && previewBox) {
        previewImg.src = ev.image_url;
        previewBox.classList.remove('hidden');
      } else if (previewBox) {
        previewBox.classList.add('hidden');
      }
      if (cancelBtn) cancelBtn.classList.remove('hidden');
      if (submitBtn) submitBtn.textContent = 'حفظ التعديلات';
    }

    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        resetToCreate();
        if (typeof onCancelEdit === 'function') onCancelEdit();
      });
    }

    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      const label = document.querySelector(`[data-file-name-for="${fileInput.id}"]`);
      if (label) label.textContent = file ? 'صورة محددة' : 'لم يتم اختيار صورة';
      if (!file) {
        uploadedImageData = '';
        return;
      }
      if (!file.type.startsWith('image/')) {
        showToast('يرجى اختيار ملف صورة صالح.', 'error');
        fileInput.value = '';
        if (label) label.textContent = 'لم يتم اختيار صورة';
        return;
      }
      if (file.size > 6 * 1024 * 1024) {
        showToast('حجم الصورة يجب أن لا يتجاوز 6 ميجابايت.', 'error');
        fileInput.value = '';
        if (label) label.textContent = 'لم يتم اختيار صورة';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        uploadedImageData = String(reader.result || '');
        if (previewImg && previewBox) {
          previewImg.src = uploadedImageData;
          previewBox.classList.remove('hidden');
        }
      };
      reader.readAsDataURL(file);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = editIdInput ? Number(editIdInput.value) : 0;
      const isEditing = Number.isInteger(editId) && editId > 0;
      const presetHidden = document.getElementById(`${prefix}-offer-preset-image`);
      const presetImageUrl = presetHidden ? presetHidden.value.trim() : '';

      if (!isEditing && !uploadedImageData && !presetImageUrl) {
        showToast('يرجى رفع صورة للمكان أو اختيار قاعة من كتالوج الـ PDF.', 'error');
        return;
      }

      if (submitBtn) submitBtn.disabled = true;

      try {
        const photoInput = document.getElementById(`${prefix}-offer-photo-price`);
        const body = {
          title: document.getElementById(`${prefix}-offer-title`).value.trim(),
          venueName: document.getElementById(`${prefix}-offer-venue`).value.trim(),
          price: Number(document.getElementById(`${prefix}-offer-price`).value),
          capacity: Number(document.getElementById(`${prefix}-offer-capacity`).value),
          chairsCount: Number(document.getElementById(`${prefix}-offer-chairs`).value),
          photographyPrice: photoInput ? Number(photoInput.value) : 2000,
          category: document.getElementById(`${prefix}-offer-category`).value,
          timeSlot: document.getElementById(`${prefix}-offer-time`).value.trim() || 'حسب الاتفاق',
          description: document.getElementById(`${prefix}-offer-description`).value.trim()
        };
        if (uploadedImageData) {
          body.imageData = uploadedImageData;
        } else if (presetImageUrl) {
          body.presetImageUrl = presetImageUrl;
        }

        const res = await api(isEditing ? `/api/events/${editId}` : '/api/events', {
          method: isEditing ? 'PUT' : 'POST',
          body
        });
        showToast(
          isEditing ? 'تم تحديث بيانات الباقة بنجاح.' : 'تم إضافة عرض الباقة بنجاح وظهوره في الباقات.',
          'success'
        );
        if (!isEditing && res.event && res.event.id) {
          triggerPdfDownload(`/api/events/${res.event.id}/summary-pdf`, `layalin-offer-${res.event.id}.pdf`);
        }
        resetToCreate();
        if (typeof onCreated === 'function') await onCreated(res.event);
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    const offerPdfBtn = document.getElementById(`${prefix}-offer-pdf-btn`);
    if (offerPdfBtn) {
      offerPdfBtn.addEventListener('click', async () => {
        const photoInput = document.getElementById(`${prefix}-offer-photo-price`);
        const payload = {
          title: document.getElementById(`${prefix}-offer-title`).value.trim(),
          venueName: document.getElementById(`${prefix}-offer-venue`).value.trim(),
          price: Number(document.getElementById(`${prefix}-offer-price`).value || 0),
          capacity: Number(document.getElementById(`${prefix}-offer-capacity`).value || 0),
          chairsCount: Number(document.getElementById(`${prefix}-offer-chairs`).value || 0),
          photographyPrice: photoInput ? Number(photoInput.value || 0) : 2000,
          category: document.getElementById(`${prefix}-offer-category`).value,
          timeSlot: document.getElementById(`${prefix}-offer-time`).value,
          description: document.getElementById(`${prefix}-offer-description`).value.trim()
        };
        offerPdfBtn.disabled = true;
        const ok = await postPdfDownload('/api/pdf/offer-draft', payload, 'layalin-offer-draft.pdf');
        offerPdfBtn.disabled = false;
        if (!ok) showToast('تعذر إنشاء ملف الـ PDF.', 'error');
      });
    }

    return { startEdit, resetToCreate };
  }

  async function triggerPdfDownload(url, fallbackFilename) {
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (!res.ok) return false;
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fallbackFilename || 'layalin-document.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
      return true;
    } catch (_err) {
      return false;
    }
  }

  // Same download flow as triggerPdfDownload, for the draft documents: the form is
  // posted as JSON and the response body is the PDF, so nothing is stored server side.
  async function postPdfDownload(url, payload, fallbackFilename) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload || {})
      });
      if (!res.ok) return false;
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fallbackFilename || 'layalin-document.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
      return true;
    } catch (_err) {
      return false;
    }
  }

  const DEFAULT_TIME_SLOTS = [
    'حسب الاتفاق',
    'صباحية (9:00 ص - 1:00 م)',
    'ظهرية (1:00 م - 5:00 م)',
    'مسائية (5:00 م - 10:00 م)',
    'ليلية (8:00 م - 1:00 ص)',
    'يوم كامل (9:00 ص - 10:00 م)'
  ];

  // The picker offers the standard periods plus every slot already used by a saved
  // package, so the list grows with the data instead of being typed by hand.
  async function loadTimeSlotOptions(selectId) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const keep = sel.value;
    let slots = DEFAULT_TIME_SLOTS.slice();
    try {
      const data = await api('/api/time-slots');
      if (data && Array.isArray(data.slots)) {
        const fromData = data.slots.map((s) => String(s || '').trim()).filter(Boolean);
        slots = Array.from(new Set([...DEFAULT_TIME_SLOTS, ...fromData]));
      }
    } catch (_err) {
      // keep the standard list
    }
    sel.innerHTML = slots.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    sel.value = slots.includes(keep) ? keep : slots[0];
  }

  /**
   * Fill a «القاعة / الكافيه» select from the venue list the manager keeps in
   * the database. The options already in the markup stay as the fallback, so the
   * form keeps working if the list cannot be read.
   */
  async function loadVenueOptions(selectEl) {
    const sel = typeof selectEl === 'string' ? document.getElementById(selectEl) : selectEl;
    if (!sel || sel.tagName !== 'SELECT') return null;
    const keep = sel.value;
    const isEn = root.LayaliI18n && typeof root.LayaliI18n.getLang === 'function' && root.LayaliI18n.getLang() === 'en';
    let venues = null;
    try {
      const data = await api('/api/venues');
      if (data && Array.isArray(data.venues)) venues = data.venues;
    } catch (_err) {
      venues = null;
    }
    if (!venues || !venues.length) return null;
    sel.innerHTML = venues.map((v) => {
      const name = String((v && v.name) || '');
      const cap = Number(v && v.capacity) > 0 ? ` (${Number(v.capacity)} ${isEn ? 'guests' : 'فرد'})` : '';
      return `<option value="${escapeHtml(name)}">${escapeHtml(name + cap)}</option>`;
    }).join('');
    if (keep && venues.some((v) => String(v && v.name) === keep)) sel.value = keep;
    return venues;
  }

  // The draft button posts whatever is in the form right now; the server answers
  // with a PDF and stores nothing.
  async function downloadBookingDraftPdf(payload, button) {
    if (!payload) return false;
    if (button) button.disabled = true;
    const ok = await postPdfDownload('/api/pdf/booking-draft', payload, 'layalin-request-draft.pdf');
    if (button) button.disabled = false;
    if (!ok) showToast('تعذر إنشاء ملف الـ PDF.', 'error');
    return ok;
  }

  function initThemeToggle() {
    const THEME_KEY = 'layali_theme';
    function applyTheme(theme) {
      const valid = theme === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', valid);
      try {
        localStorage.setItem(THEME_KEY, valid);
      } catch (_err) {
        // ignore
      }
      const btn = document.getElementById('theme-toggle-btn');
      if (btn) {
        btn.textContent = valid === 'light' ? '🌙 داكن' : '☀️ فاتح';
        btn.setAttribute('aria-pressed', valid === 'light' ? 'true' : 'false');
      }
    }

    let saved = 'dark';
    try {
      saved = localStorage.getItem(THEME_KEY) || 'dark';
    } catch (_err) {
      saved = 'dark';
    }
    applyTheme(saved);

    document.addEventListener('DOMContentLoaded', () => {
      applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');
      const btn = document.getElementById('theme-toggle-btn');
      if (btn) {
        btn.addEventListener('click', () => {
          const curr = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
          applyTheme(curr === 'light' ? 'dark' : 'light');
        });
      }
      document.querySelectorAll('[data-menu-toggle]').forEach((toggle) => {
        toggle.addEventListener('click', () => {
          const header = toggle.closest('.navbar-inner');
          const open = toggle.getAttribute('aria-expanded') !== 'true';
          toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
          header?.classList.toggle('menu-open', open);
        });
      });
    });
  }

  initThemeToggle();

  function initEmailSenderPanel(prefix) {
    const form = document.getElementById(`${prefix}-email-form`);
    if (!form) return null;

    const customInput = document.getElementById(`${prefix}-email-custom`);
    const regSelect = document.getElementById(`${prefix}-email-registered`);
    const subjectInput = document.getElementById(`${prefix}-email-subject`);
    const bodyInput = document.getElementById(`${prefix}-email-body`);
    const historyEl = document.getElementById(`${prefix}-email-history`);
    const smtpResult = document.getElementById(`${prefix}-email-smtp-result`);
    const submitBtn = document.getElementById(`${prefix}-email-send-btn`) || form.querySelector('button[type="submit"]');

    // The staff form still offers the registered/custom choice; the manager form
    // has a single address field, so this only runs where those elements exist.
    const regWrap = document.getElementById(`${prefix}-email-reg-wrap`);
    const customWrap = document.getElementById(`${prefix}-email-custom-wrap`);
    const targetRadios = form.querySelectorAll(`input[name="${prefix}EmailTargetMode"]`);
    function applyTargetMode() {
      if (!regWrap && !customWrap) return;
      const picked = form.querySelector(`input[name="${prefix}EmailTargetMode"]:checked`);
      const mode = picked ? picked.value : 'custom';
      if (regWrap) regWrap.classList.toggle('hidden', mode !== 'registered');
      if (customWrap) customWrap.classList.toggle('hidden', mode !== 'custom');
    }
    targetRadios.forEach((r) => r.addEventListener('change', applyTargetMode));
    applyTargetMode();

    function renderSmtpResult(kind, html) {
      if (!smtpResult) return;
      smtpResult.className = `alert ${kind === 'ok' ? 'alert-success' : 'alert-error'}`;
      smtpResult.innerHTML = html;
      smtpResult.classList.remove('hidden');
    }

    let recipients = [];

    async function loadEmailData() {
      try {
        const data = await api('/api/emails/recipients');
        recipients = data.recipients || [];
        // The manager form types the address directly; the staff form still
        // offers its list of known recipients.
        if (regSelect) {
          regSelect.innerHTML = recipients.length > 0
            ? recipients.map((u) => {
                const roleLabel = u.role === 'saved' ? 'محفوظ من المراسلات' : u.role;
                const displayName = u.full_name && u.full_name !== u.email
                  ? `${u.full_name} (${u.email})`
                  : u.email;
                return `<option value="${escapeHtml(u.email)}">${escapeHtml(displayName)} — ${escapeHtml(roleLabel)}</option>`;
              }).join('')
            : `<option value="">لا يوجد مستخدمون أو إيميلات محفوظة بعد</option>`;
        }
        if (historyEl) {
          const history = data.history || [];
          historyEl.innerHTML = history.length === 0
            ? `<div class="muted" style="font-size:0.86rem;">لم يتم إرسال أي رسائل بريد إلكتروني بعد.</div>`
            : history.slice(0, 6).map((m) => `
              <div class="order-item" style="padding:10px 12px;">
                <div class="row-between">
                  <strong>${escapeHtml(m.subject)}</strong>
                  <span class="badge ${m.delivery_status === 'sent' ? 'badge-approved' : m.delivery_status === 'failed' ? 'badge-rejected' : 'badge-orange'}">${escapeHtml(m.delivery_status)}</span>
                </div>
                <div class="muted tabular" style="font-size:0.8rem; margin-top:4px;">إلى: ${escapeHtml(m.recipient_email)} · بواسطة: ${escapeHtml(m.sender_name || '')}</div>
              </div>
            `).join('');
        }
      } catch (_err) {
        // ignore if not logged in yet
      }
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const typed = customInput ? customInput.value.trim() : '';
      const recipientEmail = typed || (regSelect ? regSelect.value.trim() : '');

      if (!recipientEmail) {
        renderSmtpResult('err', 'اختار مستلم أو اكتب بريد إلكتروني صالح.');
        showToast('يرجى اختيار مستلم أو كتابة البريد الإلكتروني.', 'error');
        return;
      }
      if (!subjectInput || !subjectInput.value.trim() || !bodyInput || !bodyInput.value.trim()) {
        renderSmtpResult('err', 'اكتب عنوان الرسالة ونصها الأول.');
        showToast('اكتب عنوان الرسالة ونصها.', 'error');
        return;
      }

      const matched = recipients.find((u) => String(u.email).toLowerCase() === recipientEmail.toLowerCase());
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await api('/api/emails/send', {
          method: 'POST',
          body: {
            recipientEmail,
            recipientName: matched ? matched.full_name : '',
            subject: subjectInput.value.trim(),
            message: bodyInput.value.trim()
          }
        });
        const path = (res.delivery && res.delivery.transport) || res.transport || 'smtp';
        const pathLabel = path === 'resend' ? 'Resend' : 'خادم البريد (SMTP)';
        if (res.sent) {
          renderSmtpResult('ok', `<strong>تم الإرسال فعلاً</strong> إلى ${escapeHtml(recipientEmail)} عبر ${escapeHtml(pathLabel)}.`);
          showToast('تم إرسال الإيميل بنجاح!', 'success');
        } else {
          const problem = (res.delivery && res.delivery.problem)
            || (path === 'smtp' ? (res.smtp && res.smtp.problem) : null)
            || res.info
            || 'الإرسال الحقيقي مقفول.';
          renderSmtpResult('err', `<strong>لم يتم الإرسال.</strong> ${escapeHtml(problem)} الرسالة اتحفظت في السجل بس.`);
          showToast('الرسالة اتسجلت في السجل بس — مش اتبعتت فعلاً.', 'error');
        }
        subjectInput.value = '';
        bodyInput.value = '';
        if (customInput) customInput.value = '';
        await loadEmailData();
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    return { loadEmailData };
  }

  async function fetchAllEvents() {
    const collected = [];
    let cursor = null;
    let guard = 0;
    do {
      const params = new URLSearchParams({ limit: '50' });
      if (cursor) params.set('cursor', cursor);
      const data = await api(`/api/events?${params.toString()}`);
      collected.push(...(data.events || []));
      cursor = data.pagination && data.pagination.hasMore ? data.pagination.nextCursor : null;
      guard += 1;
    } while (cursor && guard < 20);
    return collected;
  }

  function renderLoadMoreControl(containerId, opts) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const { hasMore, isLoading, onLoadMore } = opts || {};
    if (!hasMore) {
      el.innerHTML = '';
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    const isEn = root.LayaliI18n && root.LayaliI18n.getLang && root.LayaliI18n.getLang() === 'en';
    const label = isLoading
      ? (isEn ? 'Loading...' : 'جاري التحميل...')
      : (isEn ? 'Load More' : 'عرض المزيد');
    el.innerHTML = `<button type="button" class="btn btn-secondary btn-load-more" ${isLoading ? 'disabled aria-busy="true"' : ''}>${escapeHtml(label)}</button>`;
    const btn = el.querySelector('button');
    if (btn && typeof onLoadMore === 'function') {
      btn.addEventListener('click', onLoadMore);
    }
  }


  // A profile photo for the signed-in account. The photo is chosen when the
  // account is created or by using the avatar control in any portal navbar.
  function initAvatarUpload() {
    const slot = document.querySelector('[data-avatar-slot]');
    const img = slot && slot.querySelector('[data-avatar-img]');
    const btn = slot && slot.querySelector('[data-avatar-button]');
    const input = slot && slot.querySelector('[data-avatar-input]');
    const fileLabel = slot && slot.querySelector('[data-avatar-file-label]');
    const clearBtn = slot && slot.querySelector('[data-avatar-clear]');
    const brandAvatar = document.querySelector('[data-brand-avatar]');

    const show = (url) => {
      if (img) {
        if (url) {
          img.src = url;
          img.classList.remove('hidden');
          if (clearBtn) clearBtn.classList.remove('hidden');
        } else {
          img.classList.add('hidden');
          img.removeAttribute('src');
          if (clearBtn) clearBtn.classList.add('hidden');
        }
      }
      if (brandAvatar) {
        if (url) {
          brandAvatar.src = url;
          brandAvatar.classList.remove('hidden');
        } else {
          brandAvatar.classList.add('hidden');
          brandAvatar.removeAttribute('src');
        }
      }
      if (slot && !btn) slot.classList.toggle('hidden', !url);
    };

    fetch('/api/auth/me', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.user) show(data.user.avatar_url);
      })
      .catch(() => {});

    if (!btn || !input) return;
    btn.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (fileLabel) fileLabel.textContent = file ? 'صورة محددة' : 'لم يتم اختيار صورة';
      if (!file) return;
      if (file.size > 6 * 1024 * 1024) {
        showToast('حجم الصورة أكبر من 6 ميجابايت.', 'error');
        input.value = '';
        if (fileLabel) fileLabel.textContent = 'لم يتم اختيار صورة';
        return;
      }
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      try {
        const res = await api('/api/me/avatar', { method: 'PUT', body: { imageData: dataUrl } });
        show(res.user && res.user.avatar_url);
        showToast('تم حفظ صورتك.', 'success');
      } catch (err) {
        showToast(err && err.message ? err.message : 'تعذر رفع الصورة.', 'error');
      }
      input.value = '';
    });
    if (clearBtn) clearBtn.addEventListener('click', async () => {
      try {
        const res = await api('/api/me/avatar', { method: 'DELETE' });
        show(res.user && res.user.avatar_url);
        showToast('تمت إزالة الصورة الشخصية.', 'success');
      } catch (err) {
        showToast(err && err.message ? err.message : 'تعذر إزالة الصورة.', 'error');
      }
    });
  }

  // Copyright year in the login footers, so the line never goes stale.
  document.querySelectorAll('[data-copyright-year]').forEach((el) => {
    el.textContent = String(new Date().getFullYear());
  });

  initAvatarUpload();

  root.LayaliUI = {
    escapeHtml,
    formatCurrency,
    formatDateTime,
    statusBadge,
    showToast,
    confirmDialog,
    api,
    triggerPdfDownload,
    postPdfDownload,
    downloadBookingDraftPdf,
    loadTimeSlotOptions,
    loadVenueOptions,
    initQrScanner,
    initPortalBookingForm,
    loadPriceSettings,
    getPriceSettings,
    initPackageOfferForm,
    initEmailSenderPanel,
    fetchAllEvents,
    renderLoadMoreControl,
    initAvatarUpload
  };
})(window);
