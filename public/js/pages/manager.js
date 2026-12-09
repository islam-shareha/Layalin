(function () {
  'use strict';

  const { escapeHtml, formatCurrency, formatDateTime, statusBadge, showToast, api, triggerPdfDownload, initPackageOfferForm, initEmailSenderPanel, fetchAllEvents, renderLoadMoreControl } = window.LayaliUI;

  const CUSTOM_VENUE_META = {
    Alegria: { price: 8000, image: '/photos/Screenshot 2026-12-03 182709.png' },
    RoyalGate: { price: 10000, image: '/photos/Screenshot 2026-12-03 182858.png' },
    'Happy Dolphin': { price: 9000, image: '/photos/HappyDolphen1.jpg' }
  };

  const CHAIR_STYLE_META = {
    'كراسي شيفاري ذهبي': { price: 60, image: '/images/chair-chiavari-gold.jpg' },
    'كراسي أبيض مبطن': { price: 50, image: '/images/chair-white-padded.jpg' },
    'كراسي VIP لاونج': { price: 85, image: '/images/chair-vip-lounge.jpg' },
    'كراسي مسرح / مؤتمرات': { price: 40, image: '/images/chair-theater.jpg' },
    'كراسي حرف L': { price: 65, image: '/images/chair-shape-l.jpg' },
    'كراسي حرف V': { price: 65, image: '/images/chair-shape-v.jpg' },
    'كراسي حرف W': { price: 70, image: '/images/chair-shape-w.jpg' }
  };

  const SOUND_SYSTEM_UNIT_PRICE = 2500;
  const PHOTOGRAPHY_DEFAULT_PRICE = 2000;

  let allBookings = [];
  let bookingsNextCursor = null;
  let bookingsHasMore = false;
  let bookingsLoading = false;
  let bookingsRequestSeq = 0;
  let mgrBookingSummary = null;
  let allEvents = [];
  let allCrmTasks = [];
  let allCrmCalendarEvents = [];
  let crmNextCursor = null;
  let crmHasMore = false;
  let crmLoading = false;
  let crmRequestSeq = 0;
  let crmSummary = null;
  let allCrmStaff = [];
  let mgrCalendarMonth = new Date();
  let activeFilter = 'pending_manager';
  let mgrBookingMode = 'package';
  let mgrCustomPdfExtrasCtrl = null;
  let mgrEmailCtrl = null;

  async function loadNotifications() {
    const container = document.getElementById('mgr-notifications');
    try {
      const data = await api('/api/notifications');
      if (!data.notifications || data.notifications.length === 0) {
        container.innerHTML = `<div class="muted" style="font-size:0.9rem;">لا توجد إشعارات حالياً.</div>`;
        return;
      }
      container.innerHTML = data.notifications.slice(0, 6).map((n) => `
        <div class="notif-item ${n.is_read ? '' : 'unread'}">
          <div class="row-between">
            <strong>${escapeHtml(n.title)}</strong>
            <span class="muted tabular" style="font-size:0.78rem;">${formatDateTime(n.created_at)}</span>
          </div>
          <div style="font-size:0.88rem;">${escapeHtml(n.message)}</div>
        </div>
      `).join('');
    } catch (_err) {
      // ignore
    }
  }

  function updateMgrBookingPreview() {
    const priceEl = document.getElementById('mgr-booking-price-preview');
    const wantsPhotography = document.querySelector('input[name="mgrWantsPhotography"]:checked')?.value === 'yes';
    const photoLabel = document.getElementById('mgr-photo-price-label');

    if (mgrBookingMode === 'package') {
      const evId = Number(document.getElementById('mgr-event-select').value);
      const ev = allEvents.find((e) => Number(e.id) === evId);
      const photoUnit = ev && ev.photography_price != null ? Number(ev.photography_price) : PHOTOGRAPHY_DEFAULT_PRICE;
      if (photoLabel) photoLabel.textContent = `(+${formatCurrency(photoUnit)})`;
      const basePrice = ev ? Number(ev.price) : 0;
      priceEl.textContent = formatCurrency(basePrice + (wantsPhotography ? photoUnit : 0));
      const previewImg = document.getElementById('mgr-selected-pkg-img');
      const previewTitle = document.getElementById('mgr-selected-pkg-title');
      const previewMeta = document.getElementById('mgr-selected-pkg-meta');
      if (ev && previewImg && previewTitle && previewMeta) {
        previewImg.src = ev.image_url || '/images/pkg-royal-wedding.jpg';
        previewImg.alt = ev.title;
        previewTitle.textContent = ev.title;
        const chairsLabel = ev.chairs_count > 0 ? ` · ${ev.chairs_count} كرسي` : '';
        previewMeta.textContent = `${ev.venue_name} — ${formatCurrency(ev.price)}${chairsLabel}`;
      }
      document.querySelectorAll('#mgr-package-visual-grid .pkg-visual-card').forEach((card) => {
        card.classList.toggle('active', Number(card.dataset.eventId) === evId);
      });
      return;
    }
    const venue = document.getElementById('mgr-custom-venue').value || 'Alegria';
    const wantsChairs = document.querySelector('input[name="mgrWantsChairs"]:checked')?.value === 'yes';
    const chairStyle = document.getElementById('mgr-chair-style').value;
    const chairsCount = wantsChairs ? Math.max(1, Number(document.getElementById('mgr-chairs-count').value || 1)) : 0;
    const wantsSound = document.querySelector('input[name="mgrWantsSound"]:checked')?.value === 'yes';
    const soundCount = wantsSound ? Math.max(1, Number(document.getElementById('mgr-sound-count').value || 1)) : 0;

    document.getElementById('mgr-chairs-details').classList.toggle('hidden', !wantsChairs);
    document.getElementById('mgr-sound-details').classList.toggle('hidden', !wantsSound);

    const venueMeta = CUSTOM_VENUE_META[venue] || CUSTOM_VENUE_META.Alegria;
    const chairMeta = CHAIR_STYLE_META[chairStyle] || CHAIR_STYLE_META['كراسي شيفاري ذهبي'];
    const guestsCount = Number(document.getElementById('mgr-guest-count')?.value || 40);
    const pdfExtras = mgrCustomPdfExtrasCtrl ? mgrCustomPdfExtrasCtrl.getState(venue, guestsCount) : null;
    const baseVenuePrice = pdfExtras && pdfExtras.venuePriceOverride != null ? pdfExtras.venuePriceOverride : venueMeta.price;
    document.getElementById('mgr-custom-venue-img').src = (pdfExtras && pdfExtras.venueImageOverride) || venueMeta.image;
    document.getElementById('mgr-venue-name-overlay').textContent = venue;
    const chairImg = document.getElementById('mgr-chair-style-img');
    const chairOverlay = document.getElementById('mgr-chair-style-name-overlay');
    if (chairImg) chairImg.src = chairMeta.image;
    if (chairOverlay) chairOverlay.textContent = chairStyle;
    if (photoLabel) photoLabel.textContent = `(+${formatCurrency(PHOTOGRAPHY_DEFAULT_PRICE)})`;

    const total =
      baseVenuePrice +
      (pdfExtras ? pdfExtras.extrasPrice : 0) +
      (wantsChairs ? chairsCount * chairMeta.price : 0) +
      (wantsSound ? soundCount * SOUND_SYSTEM_UNIT_PRICE : 0) +
      (wantsPhotography ? PHOTOGRAPHY_DEFAULT_PRICE : 0);
    priceEl.textContent = formatCurrency(total);
  }

  function setMgrBookingMode(mode) {
    const validMode = mode === 'custom' || mode === 'offer' ? mode : 'package';
    mgrBookingMode = validMode === 'offer' ? 'package' : validMode;
    const isOffer = validMode === 'offer';
    const isCustom = validMode === 'custom';
    document.getElementById('mgr-mode-pkg-btn').classList.toggle('active', validMode === 'package');
    document.getElementById('mgr-mode-custom-btn').classList.toggle('active', isCustom);
    document.getElementById('mgr-mode-offer-btn').classList.toggle('active', isOffer);
    document.getElementById('mgr-create-booking-form').classList.toggle('hidden', isOffer);
    document.getElementById('mgr-offer-form').classList.toggle('hidden', !isOffer);
    document.getElementById('mgr-package-select-group').classList.toggle('hidden', isCustom);
    document.getElementById('mgr-custom-options').classList.toggle('hidden', !isCustom);
    if (!isOffer) updateMgrBookingPreview();
  }

  async function loadEvents() {
    try {
      allEvents = await fetchAllEvents();
      const sel = document.getElementById('mgr-event-select');
      sel.innerHTML = allEvents.map((ev) => `
        <option value="${ev.id}">${escapeHtml(ev.title)} — ${escapeHtml(ev.venue_name)} (${formatCurrency(ev.price)})</option>
      `).join('');
      const visualGrid = document.getElementById('mgr-package-visual-grid');
      if (visualGrid) {
        visualGrid.innerHTML = allEvents.map((ev) => `
          <button type="button" class="pkg-visual-card" data-event-id="${ev.id}">
            <div class="pkg-visual-thumb">
              <img src="${escapeHtml(ev.image_url || '/images/pkg-royal-wedding.jpg')}" alt="${escapeHtml(ev.title)}" loading="lazy" />
            </div>
            <div class="pkg-visual-info">
              <div class="pkg-visual-title">${escapeHtml(ev.title)}</div>
              <div class="pkg-visual-meta">${escapeHtml(ev.venue_name)} · ${formatCurrency(ev.price)}</div>
            </div>
          </button>
        `).join('');
        visualGrid.querySelectorAll('.pkg-visual-card').forEach((btn) => {
          btn.addEventListener('click', () => {
            sel.value = btn.dataset.eventId;
            updateMgrBookingPreview();
          });
        });
      }
      updateMgrBookingPreview();
    } catch (_err) {
      // ignore
    }
  }

  async function loadStaffList() {
    const container = document.getElementById('mgr-staff-list');
    try {
      const data = await api('/api/manager/staff');
      const staff = data.staff || [];
      if (staff.length === 0) {
        container.innerHTML = `<div class="muted">لا يوجد موظفون مسجلون حالياً.</div>`;
        return;
      }
      container.innerHTML = staff.map((s) => `
        <div class="order-item stack-sm">
          <div class="row-between">
            <div>
              <strong>${escapeHtml(s.full_name)}</strong>
              <span class="muted tabular">(@${escapeHtml(s.username)})</span>
            </div>
            <span class="badge badge-staff">${escapeHtml(s.phone || 'بدون هاتف')}</span>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input class="form-control" id="staff-new-pass-${s.id}" type="password" minlength="4" placeholder="كلمة السر الجديدة (4 أحرف+)" style="flex:1; min-width:170px;">
            <button type="button" class="btn btn-secondary btn-sm change-staff-pass-btn" data-id="${s.id}">تغيير كلمة السر</button>
          </div>
        </div>
      `).join('');

      container.querySelectorAll('.change-staff-pass-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.getAttribute('data-id'));
          const passInput = document.getElementById(`staff-new-pass-${id}`);
          const password = passInput.value;
          try {
            await api(`/api/manager/staff/${id}/password`, {
              method: 'POST',
              body: { password }
            });
            passInput.value = '';
            showToast('تم تغيير كلمة سر الموظف بنجاح.', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    } catch (err) {
      container.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderKpis() {
    const counts = mgrBookingSummary || {
      total: allBookings.length,
      pending_manager: allBookings.filter((b) => b.status === 'pending_manager').length,
      approved: allBookings.filter((b) => b.status === 'approved').length,
      rejected: allBookings.filter((b) => b.status === 'rejected').length
    };
    document.getElementById('mgr-kpis').innerHTML = `
      <div class="kpi-card"><div class="kpi-label">إجمالي الطلبات</div><div class="kpi-value tabular">${counts.total}</div></div>
      <div class="kpi-card"><div class="kpi-label">بانتظار قرارك</div><div class="kpi-value tabular" style="color:var(--status-review);">${counts.pending_manager}</div></div>
      <div class="kpi-card"><div class="kpi-label">حفلات مقبولة</div><div class="kpi-value tabular" style="color:var(--status-approved);">${counts.approved}</div></div>
      <div class="kpi-card"><div class="kpi-label">حفلات مرفوضة</div><div class="kpi-value tabular" style="color:var(--status-rejected);">${counts.rejected}</div></div>
    `;
  }

  function renderTabs() {
    const defs = [
      { key: 'pending_manager', label: 'بانتظار القرار' },
      { key: 'approved', label: 'المقبولة' },
      { key: 'rejected', label: 'المرفوضة' },
      { key: 'all', label: 'الكل' }
    ];
    const container = document.getElementById('mgr-tabs');
    container.innerHTML = defs.map((t) => `
      <button type="button" class="tab-btn ${t.key === activeFilter ? 'active' : ''}" data-filter="${t.key}">${t.label}</button>
    `).join('');
    container.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.getAttribute('data-filter');
        loadBookings({ append: false });
      });
    });
  }

  function renderBookings() {
    renderKpis();
    renderTabs();

    const list = allBookings;
    const listEl = document.getElementById('mgr-bookings-list');

    if (list.length === 0) {
      listEl.innerHTML = `<div class="card muted">لا توجد طلبات في هذا القسم حالياً.</div>`;
      if (renderLoadMoreControl) renderLoadMoreControl('mgr-bookings-pagination', { hasMore: false });
      return;
    }

    listEl.innerHTML = list.map((b) => `
      <article class="card stack-sm" data-booking-id="${b.id}">
        <div class="row-between">
          <div>
            <strong style="font-size:1.08rem;">${escapeHtml(b.party_title)}</strong>
            <span class="muted tabular">(${escapeHtml(b.booking_code)})</span>
          </div>
          ${statusBadge(b.status)}
        </div>

        <div class="card-subtle form-grid" style="font-size:0.9rem;">
          <div><strong>العميل:</strong> ${escapeHtml(b.customer_name)} (${escapeHtml(b.customer_username)})</div>
          <div class="tabular"><strong>الهاتف:</strong> ${escapeHtml(b.customer_phone || 'غير مسجل')}</div>
          <div><strong>الباقة / القاعة:</strong> ${escapeHtml(b.event_title)} — ${escapeHtml(b.venue_name)}</div>
          <div class="tabular"><strong>الموعد والعدد:</strong> ${escapeHtml(b.requested_date)} · ${b.guest_count} ضيف</div>
          <div class="tabular"><strong>السعر:</strong> ${formatCurrency(b.total_price)}</div>
          <div class="tabular"><strong>تذاكر QR صادرة:</strong> ${b.passes_count}</div>
        </div>

        ${b.customer_notes ? `<div class="muted" style="font-size:0.88rem;"><strong>ملاحظات العميل:</strong> ${escapeHtml(b.customer_notes)}</div>` : ''}

        <div class="form-group">
          <label class="form-label" for="note-${b.id}">ملاحظة المدير (تُرسل للعميل ومطلوبة عند الرفض)</label>
          <input class="form-control" id="note-${b.id}" type="text" value="${escapeHtml(b.manager_note || '')}" placeholder="اكتب ملاحظة أو سبب الرفض...">
        </div>

        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary decide-btn" data-id="${b.id}" data-decision="approved">قبول الحفلة وإرسال إشعار</button>
          <button type="button" class="btn btn-danger decide-btn" data-id="${b.id}" data-decision="rejected">رفض الحفلة</button>
          <a class="btn btn-secondary" href="/api/bookings/${b.id}/summary-pdf">ملخص PDF إنجليزي</a>
          ${b.decided_at ? `<span class="muted tabular" style="font-size:0.82rem; align-self:center;">آخر قرار: ${formatDateTime(b.decided_at)}</span>` : ''}
        </div>
      </article>
    `).join('');

    listEl.querySelectorAll('.decide-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-id'));
        const decision = btn.getAttribute('data-decision');
        const note = document.getElementById(`note-${id}`).value;
        try {
          await api(`/api/manager/bookings/${id}/decision`, {
            method: 'POST',
            body: { decision, note }
          });
          showToast(
            decision === 'approved' ? 'تم قبول الحفلة وإرسال إشعار للعميل والموظف.' : 'تم رفض الحفلة وإشعار العميل.',
            decision === 'approved' ? 'success' : 'info'
          );
          await loadBookings({ append: false });
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    if (renderLoadMoreControl) {
      renderLoadMoreControl('mgr-bookings-pagination', {
        hasMore: bookingsHasMore,
        isLoading: bookingsLoading,
        onLoadMore: () => loadBookings({ append: true })
      });
    }
  }

  async function loadBookings(opts) {
    const append = Boolean(opts && opts.append);
    if (append && (!bookingsHasMore || !bookingsNextCursor || bookingsLoading)) return;
    const reqSeq = ++bookingsRequestSeq;
    bookingsLoading = true;
    if (append && renderLoadMoreControl) {
      renderLoadMoreControl('mgr-bookings-pagination', { hasMore: bookingsHasMore, isLoading: true });
    }
    try {
      const params = new URLSearchParams();
      if (activeFilter && activeFilter !== 'all') params.set('status', activeFilter);
      if (append && bookingsNextCursor) params.set('cursor', bookingsNextCursor);
      const qs = params.toString();
      const data = await api(`/api/manager/bookings${qs ? `?${qs}` : ''}`);
      if (reqSeq !== bookingsRequestSeq) return;
      const incoming = data.bookings || [];
      allBookings = append ? [...allBookings, ...incoming] : incoming;
      bookingsNextCursor = data.pagination ? data.pagination.nextCursor : null;
      bookingsHasMore = Boolean(data.pagination && data.pagination.hasMore);
      if (!append && data.summary) mgrBookingSummary = data.summary;
      bookingsLoading = false;
      renderBookings();
    } catch (err) {
      if (reqSeq !== bookingsRequestSeq) return;
      bookingsLoading = false;
      showToast(err.message, 'error');
      renderBookings();
    }
  }

  function populateCrmStaffSelects() {
    const assignSel = document.getElementById('mgr-crm-staff');
    const filterSel = document.getElementById('mgr-crm-filter-staff');
    if (assignSel) {
      const prev = assignSel.value;
      assignSel.innerHTML = allCrmStaff.length > 0
        ? allCrmStaff.map((s) => `<option value="${s.id}">${escapeHtml(s.full_name)} (@${escapeHtml(s.username)})</option>`).join('')
        : `<option value="">لا يوجد موظفون — أضف موظفاً أولاً</option>`;
      if (prev && allCrmStaff.some((s) => String(s.id) === String(prev))) {
        assignSel.value = prev;
      }
    }
    if (filterSel) {
      const prevF = filterSel.value;
      filterSel.innerHTML = `<option value="">كل الموظفين (All Agents)</option>` +
        allCrmStaff.map((s) => `<option value="${s.id}">${escapeHtml(s.full_name)}</option>`).join('');
      filterSel.value = prevF;
    }
  }

  const CRM_VENUES_KEY = 'layali_crm_custom_venues_v1';

  function loadCrmWorkplaceOptions() {
    const sel = document.getElementById('mgr-crm-workplace');
    if (!sel) return;
    const baseVenues = (window.LayaliCRM && window.LayaliCRM.PDF_EVENT_CATALOG && window.LayaliCRM.PDF_EVENT_CATALOG.venues)
      ? window.LayaliCRM.PDF_EVENT_CATALOG.venues.map((v) => v.name)
      : ['Royal Gate Conference Hall', 'Alegria Cafe — أسيوط', 'Happy Dolphin — أسيوط'];
    let extra = [];
    try {
      const raw = localStorage.getItem(CRM_VENUES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) extra = parsed.map((x) => String(x || '').trim()).filter(Boolean);
      }
    } catch (_err) {
      // ignore
    }
    const allNames = Array.from(new Set([...baseVenues, 'قاعة جراند ستار - أسيوط', ...extra]));
    const prev = sel.value;
    sel.innerHTML = allNames.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    if (prev && allNames.includes(prev)) sel.value = prev;
  }

  function ensureCrmWorkplaceOption(name) {
    const sel = document.getElementById('mgr-crm-workplace');
    const clean = String(name || '').trim();
    if (!sel || !clean) return;
    if (!Array.from(sel.options).some((o) => o.value === clean)) {
      const opt = document.createElement('option');
      opt.value = clean;
      opt.textContent = clean;
      sel.appendChild(opt);
    }
    sel.value = clean;
  }

  function getSelectedCrmTime() {
    const sel = document.getElementById('mgr-crm-time');
    if (!sel) return '';
    if (sel.value === '__custom__') {
      const s = document.getElementById('mgr-crm-time-start')?.value || '';
      const e = document.getElementById('mgr-crm-time-end')?.value || '';
      return (s && e) ? `${s} - ${e}` : (s || e || '');
    }
    return sel.value;
  }

  function setSelectedCrmTime(val) {
    const sel = document.getElementById('mgr-crm-time');
    const customBox = document.getElementById('mgr-crm-custom-time-box');
    if (!sel) return;
    const clean = String(val || '').trim();
    if (!clean) {
      sel.value = '11:00 - 13:00';
      if (customBox) customBox.classList.add('hidden');
      return;
    }
    const exists = Array.from(sel.options).some((o) => o.value === clean);
    if (exists) {
      sel.value = clean;
      if (customBox) customBox.classList.add('hidden');
    } else {
      const opt = document.createElement('option');
      opt.value = clean;
      opt.textContent = clean;
      sel.insertBefore(opt, sel.querySelector('option[value="__custom__"]'));
      sel.value = clean;
      if (customBox) customBox.classList.add('hidden');
    }
  }

  function resetCrmForm() {
    const form = document.getElementById('mgr-crm-form');
    if (form) form.reset();
    loadCrmWorkplaceOptions();
    setSelectedCrmTime('11:00 - 13:00');
    document.getElementById('mgr-crm-edit-id').value = '';
    document.getElementById('mgr-crm-approved').checked = true;
    document.getElementById('mgr-crm-form-title').textContent = 'إضافة عميل وإسناد مهمة لموظف';
    document.getElementById('mgr-crm-submit-btn').textContent = 'حفظ وإسناد المهمة';
    document.getElementById('mgr-crm-cancel-edit').classList.add('hidden');
    const dateInput = document.getElementById('mgr-crm-date');
    if (dateInput && !dateInput.value) {
      dateInput.value = new Date().toISOString().slice(0, 10);
    }
  }

  function startEditCrmTask(taskId) {
    const t = allCrmTasks.find((x) => Number(x.id) === Number(taskId))
      || allCrmCalendarEvents.find((x) => Number(x.id) === Number(taskId));
    if (!t) return;
    document.getElementById('mgr-crm-edit-id').value = String(t.id);
    document.getElementById('mgr-crm-customer').value = t.customer_name || '';
    document.getElementById('mgr-crm-phone').value = t.contact_number || '';
    document.getElementById('mgr-crm-staff').value = String(t.assigned_staff_id || '');
    document.getElementById('mgr-crm-area').value = t.area || 'Asyut';
    ensureCrmWorkplaceOption(t.workplace || '');
    document.getElementById('mgr-crm-category').value = t.category || 'Conferences';
    document.getElementById('mgr-crm-next-move').value = t.next_move || '';
    document.getElementById('mgr-crm-last-comment').value = t.last_comment || '';
    document.getElementById('mgr-crm-date').value = t.scheduled_date || '';
    setSelectedCrmTime(t.scheduled_time || '');
    document.getElementById('mgr-crm-priority').value = t.priority || 'normal';
    document.getElementById('mgr-crm-status').value = t.status || 'pending';
    document.getElementById('mgr-crm-partner1').value = t.partner_1 || '';
    document.getElementById('mgr-crm-partner2').value = t.partner_2 || '';
    document.getElementById('mgr-crm-approved').checked = Boolean(t.approved_by_management);
    document.getElementById('mgr-crm-form-title').textContent = `تعديل مهمة CRM (${t.customer_code})`;
    document.getElementById('mgr-crm-submit-btn').textContent = 'حفظ تعديلات المهمة';
    document.getElementById('mgr-crm-cancel-edit').classList.remove('hidden');
    document.getElementById('mgr-crm-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderCrmWorkspace() {
    const filtered = allCrmTasks;
    const calTasks = allCrmCalendarEvents.length > 0 ? allCrmCalendarEvents : filtered;

    const kpiEl = document.getElementById('mgr-crm-kpis');
    if (kpiEl) {
      const sum = crmSummary || {
        total: allCrmTasks.length,
        active: allCrmTasks.filter((t) => t.status === 'pending' || t.status === 'in_progress').length,
        completed: allCrmTasks.filter((t) => t.status === 'completed').length,
        approved: allCrmTasks.filter((t) => t.approved_by_management).length
      };
      kpiEl.innerHTML = `
        <div class="kpi-card"><div class="kpi-label">إجمالي عملاء CRM</div><div class="kpi-value tabular">${sum.total}</div></div>
        <div class="kpi-card"><div class="kpi-label">مهام جارية / قادمة</div><div class="kpi-value tabular" style="color:var(--accent-primary);">${sum.active}</div></div>
        <div class="kpi-card"><div class="kpi-label">مهام مكتملة</div><div class="kpi-value tabular" style="color:var(--status-approved);">${sum.completed}</div></div>
        <div class="kpi-card"><div class="kpi-label">معتمدة من الإدارة</div><div class="kpi-value tabular" style="color:var(--status-review);">${sum.approved}</div></div>
      `;
    }

    const wrap = document.getElementById('mgr-crm-table-wrap');
    if (wrap && window.LayaliCRM) {
      wrap.innerHTML = window.LayaliCRM.renderCrmXlsxTable({
        tasks: filtered,
        isManager: true
      });
      wrap.querySelectorAll('.crm-edit-btn').forEach((btn) => {
        btn.addEventListener('click', () => startEditCrmTask(btn.getAttribute('data-task-id')));
      });
      wrap.querySelectorAll('.crm-delete-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.getAttribute('data-task-id'));
          if (!window.confirm('هل تريد حذف سجل الـ CRM هذه نهائياً؟')) return;
          try {
            await api(`/api/crm/tasks/${id}`, { method: 'DELETE' });
            showToast('تم حذف سجل الـ CRM.', 'info');
            await loadCrmTasks({ append: false });
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    }

    if (renderLoadMoreControl) {
      renderLoadMoreControl('mgr-crm-pagination', {
        hasMore: crmHasMore,
        isLoading: crmLoading,
        onLoadMore: () => loadCrmTasks({ append: true })
      });
    }

    if (window.LayaliCRM) {
      window.LayaliCRM.renderOperationsCalendar({
        containerId: 'mgr-crm-calendar',
        tasks: calTasks,
        currentMonthDate: mgrCalendarMonth,
        onMonthChange: (nextDate) => {
          mgrCalendarMonth = nextDate;
          renderCrmWorkspace();
        },
        onSelectTask: (taskId) => startEditCrmTask(taskId),
        onDayClick: (dateStr) => {
          const dInput = document.getElementById('mgr-crm-date');
          if (dInput) dInput.value = dateStr;
        }
      });
    }
  }

  async function loadCrmTasks(opts) {
    const append = Boolean(opts && opts.append);
    if (append && (!crmHasMore || !crmNextCursor || crmLoading)) return;
    const reqSeq = ++crmRequestSeq;
    crmLoading = true;
    if (append && renderLoadMoreControl) {
      renderLoadMoreControl('mgr-crm-pagination', { hasMore: crmHasMore, isLoading: true });
    }
    try {
      const staffFilter = document.getElementById('mgr-crm-filter-staff')?.value || '';
      const statusFilter = document.getElementById('mgr-crm-filter-status')?.value || '';
      const params = new URLSearchParams();
      if (staffFilter) params.set('staffId', staffFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (append && crmNextCursor) params.set('cursor', crmNextCursor);
      const qs = params.toString();

      const data = await api(`/api/crm/tasks${qs ? `?${qs}` : ''}`);
      if (reqSeq !== crmRequestSeq) return;
      const incoming = data.tasks || [];
      allCrmTasks = append ? [...allCrmTasks, ...incoming] : incoming;
      crmNextCursor = data.pagination ? data.pagination.nextCursor : null;
      crmHasMore = Boolean(data.pagination && data.pagination.hasMore);

      if (!append) {
        if (data.staff) allCrmStaff = data.staff;
        if (data.summary) crmSummary = data.summary;
        if (Array.isArray(data.calendarEvents)) allCrmCalendarEvents = data.calendarEvents;
        if (data.manager && document.getElementById('mgr-crm-manager-name')) {
          document.getElementById('mgr-crm-manager-name').textContent = data.manager.full_name || data.manager.username;
        }
        populateCrmStaffSelects();
        const dateInput = document.getElementById('mgr-crm-date');
        if (dateInput && !dateInput.value) {
          dateInput.value = new Date().toISOString().slice(0, 10);
        }
      }
      crmLoading = false;
      renderCrmWorkspace();
    } catch (_err) {
      if (reqSeq !== crmRequestSeq) return;
      crmLoading = false;
    }
  }

  function showWorkspace(user) {
    document.getElementById('mgr-login-gate').classList.add('hidden');
    document.getElementById('mgr-workspace').classList.remove('hidden');
    document.getElementById('mgr-nav-session').classList.remove('hidden');
    document.getElementById('mgr-user-label').textContent = user.full_name || user.username;
    loadBookings();
    loadNotifications();
    loadEvents();
    loadStaffList();
    loadCrmTasks();
    if (mgrEmailCtrl) mgrEmailCtrl.loadEmailData();
  }

  function showLoginGate() {
    document.getElementById('mgr-workspace').classList.add('hidden');
    document.getElementById('mgr-nav-session').classList.add('hidden');
    document.getElementById('mgr-login-gate').classList.remove('hidden');
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const scanner = window.LayaliUI.initQrScanner();
    try {
      const me = await api('/api/auth/me');
      if (me.user && me.user.role === 'manager') {
        showWorkspace(me.user);
      } else {
        showLoginGate();
      }
    } catch (_err) {
      showLoginGate();
    }

    document.getElementById('mgr-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('mgr-login-error');
      errEl.classList.add('hidden');
      try {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: {
            username: document.getElementById('mgr-username').value,
            password: document.getElementById('mgr-password').value,
            expectedRole: 'manager'
          }
        });
        showWorkspace(res.user);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });

    document.getElementById('mgr-logout-btn').addEventListener('click', async () => {
      scanner.stopCamera();
      await api('/api/auth/logout', { method: 'POST' });
      showLoginGate();
    });

    document.querySelectorAll('[data-mgr-half]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-mgr-half');
        document.querySelectorAll('[data-mgr-half]').forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('mgr-half-ops')?.classList.toggle('hidden', target !== 'ops');
        document.getElementById('mgr-half-crm')?.classList.toggle('hidden', target !== 'crm');
      });
    });

    document.getElementById('mgr-refresh-btn').addEventListener('click', () => {
      loadBookings();
      loadNotifications();
      loadStaffList();
      loadCrmTasks();
    });

    document.getElementById('mgr-mark-read-btn').addEventListener('click', async () => {
      await api('/api/notifications/read-all', { method: 'POST' });
      loadNotifications();
    });

    document.getElementById('mgr-mode-pkg-btn').addEventListener('click', () => setMgrBookingMode('package'));
    document.getElementById('mgr-mode-custom-btn').addEventListener('click', () => setMgrBookingMode('custom'));
    document.getElementById('mgr-mode-offer-btn').addEventListener('click', () => {
      if (offerCtrl) offerCtrl.resetToCreate();
      setMgrBookingMode('offer');
    });
    const offerCtrl = initPackageOfferForm({
      prefix: 'mgr',
      onCreated: async (ev) => {
        await loadEvents();
        if (ev && ev.id) {
          document.getElementById('mgr-event-select').value = String(ev.id);
        }
        setMgrBookingMode('package');
      },
      onCancelEdit: () => setMgrBookingMode('package')
    });
    if (window.LayaliCRM && window.LayaliCRM.initPdfEventPresetBuilder) {
      window.LayaliCRM.initPdfEventPresetBuilder('mgr');
    }
    if (window.LayaliCRM && window.LayaliCRM.mountCustomPdfExtras) {
      mgrCustomPdfExtrasCtrl = window.LayaliCRM.mountCustomPdfExtras({
        containerId: 'mgr-custom-pdf-extras',
        prefix: 'mgr',
        onChange: updateMgrBookingPreview
      });
    }
    if (initEmailSenderPanel) {
      mgrEmailCtrl = initEmailSenderPanel('mgr');
    }
    document.getElementById('mgr-guest-count').addEventListener('input', updateMgrBookingPreview);
    document.getElementById('mgr-edit-pkg-btn').addEventListener('click', () => {
      const evId = Number(document.getElementById('mgr-event-select').value);
      const ev = allEvents.find((e) => Number(e.id) === evId);
      if (ev && offerCtrl) {
        offerCtrl.startEdit(ev);
        setMgrBookingMode('offer');
      }
    });
    document.getElementById('mgr-delete-pkg-btn').addEventListener('click', async () => {
      const evId = Number(document.getElementById('mgr-event-select').value);
      const ev = allEvents.find((e) => Number(e.id) === evId);
      if (!ev || !window.confirm(`هل تريد حذف الباقة "${ev.title}"؟`)) return;
      try {
        await api(`/api/events/${ev.id}`, { method: 'DELETE' });
        showToast('تم حذف الباقة بنجاح.', 'success');
        await loadEvents();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
    document.getElementById('mgr-event-select').addEventListener('change', updateMgrBookingPreview);
    document.getElementById('mgr-custom-venue').addEventListener('change', updateMgrBookingPreview);
    document.getElementById('mgr-chair-style').addEventListener('change', updateMgrBookingPreview);
    document.getElementById('mgr-chairs-count').addEventListener('input', updateMgrBookingPreview);
    document.getElementById('mgr-sound-count').addEventListener('input', updateMgrBookingPreview);
    document.querySelectorAll('input[name="mgrWantsChairs"], input[name="mgrWantsSound"], input[name="mgrWantsPhotography"]').forEach((r) => {
      r.addEventListener('change', updateMgrBookingPreview);
    });

    document.getElementById('mgr-create-booking-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        bookingType: mgrBookingMode,
        wantsPhotography: document.querySelector('input[name="mgrWantsPhotography"]:checked')?.value === 'yes',
        customerName: document.getElementById('mgr-customer-name').value.trim(),
        customerPhone: document.getElementById('mgr-customer-phone').value.trim(),
        partyTitle: document.getElementById('mgr-party-title').value.trim(),
        requestedDate: document.getElementById('mgr-requested-date').value,
        guestCount: Number(document.getElementById('mgr-guest-count').value),
        customerNotes: document.getElementById('mgr-booking-notes').value.trim()
      };
      if (mgrBookingMode === 'package') {
        payload.eventId = Number(document.getElementById('mgr-event-select').value);
      } else {
        payload.customVenue = document.getElementById('mgr-custom-venue').value;
        if (mgrCustomPdfExtrasCtrl) {
          const extras = mgrCustomPdfExtrasCtrl.getState(payload.customVenue, payload.guestCount);
          payload.customDurationPackage = extras.customDurationPackage;
          payload.customCoffeeBreakId = extras.customCoffeeBreakId;
          payload.customMealId = extras.customMealId;
          payload.customEquipmentIds = extras.customEquipmentIds;
        }
        payload.wantsChairs = document.querySelector('input[name="mgrWantsChairs"]:checked')?.value === 'yes';
        payload.chairStyle = document.getElementById('mgr-chair-style').value;
        payload.chairsCount = Number(document.getElementById('mgr-chairs-count').value || 0);
        payload.wantsSoundSystem = document.querySelector('input[name="mgrWantsSound"]:checked')?.value === 'yes';
        payload.soundSystemCount = Number(document.getElementById('mgr-sound-count').value || 0);
      }
      try {
        const res = await api('/api/manager/bookings', { method: 'POST', body: payload });
        showToast(`تم إنشاء الحجز (${res.booking.booking_code}) وإرسال إشعار للموظف.`, 'success');
        if (res.booking && res.booking.id && triggerPdfDownload) {
          triggerPdfDownload(`/api/bookings/${res.booking.id}/summary-pdf`, `layalin-booking-${res.booking.booking_code}.pdf`);
        }
        document.getElementById('mgr-create-booking-form').reset();
        setMgrBookingMode('package');
        await loadBookings();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('mgr-add-staff-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/manager/staff', {
          method: 'POST',
          body: {
            fullName: document.getElementById('new-staff-fullname').value.trim(),
            phone: document.getElementById('new-staff-phone').value.trim(),
            username: document.getElementById('new-staff-username').value.trim(),
            password: document.getElementById('new-staff-password').value
          }
        });
        showToast(`تمت إضافة الموظف (${res.staff.full_name}) بنجاح.`, 'success');
        document.getElementById('mgr-add-staff-form').reset();
        await loadStaffList();
        await loadCrmTasks();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    const crmCancelBtn = document.getElementById('mgr-crm-cancel-edit');
    if (crmCancelBtn) crmCancelBtn.addEventListener('click', resetCrmForm);

    loadCrmWorkplaceOptions();

    const addVenueBtn = document.getElementById('mgr-crm-add-venue-btn');
    const newVenueBox = document.getElementById('mgr-crm-new-venue-box');
    const newVenueInput = document.getElementById('mgr-crm-new-venue-input');
    const saveVenueBtn = document.getElementById('mgr-crm-save-venue-btn');
    const cancelVenueBtn = document.getElementById('mgr-crm-cancel-venue-btn');

    if (addVenueBtn && newVenueBox && newVenueInput) {
      addVenueBtn.addEventListener('click', () => {
        newVenueBox.classList.remove('hidden');
        newVenueInput.focus();
      });
    }
    if (cancelVenueBtn && newVenueBox && newVenueInput) {
      cancelVenueBtn.addEventListener('click', () => {
        newVenueBox.classList.add('hidden');
        newVenueInput.value = '';
      });
    }
    if (saveVenueBtn && newVenueBox && newVenueInput) {
      saveVenueBtn.addEventListener('click', () => {
        const val = newVenueInput.value.trim();
        if (!val) {
          showToast('يرجى كتابة اسم المكان أو القاعة.', 'error');
          return;
        }
        try {
          const raw = localStorage.getItem(CRM_VENUES_KEY);
          const list = raw ? JSON.parse(raw) : [];
          if (Array.isArray(list) && !list.includes(val)) {
            list.push(val);
            localStorage.setItem(CRM_VENUES_KEY, JSON.stringify(list));
          }
        } catch (_err) {
          // ignore
        }
        ensureCrmWorkplaceOption(val);
        newVenueInput.value = '';
        newVenueBox.classList.add('hidden');
        showToast('تمت إضافة المكان / القاعة الجديدة للقائمة.', 'success');
      });
    }

    const timeSel = document.getElementById('mgr-crm-time');
    const customTimeBox = document.getElementById('mgr-crm-custom-time-box');
    if (timeSel && customTimeBox) {
      timeSel.addEventListener('change', () => {
        customTimeBox.classList.toggle('hidden', timeSel.value !== '__custom__');
      });
    }

    const crmFilterStaff = document.getElementById('mgr-crm-filter-staff');
    const crmFilterStatus = document.getElementById('mgr-crm-filter-status');
    const crmRefreshBtn = document.getElementById('mgr-crm-refresh-btn');
    if (crmFilterStaff) crmFilterStaff.addEventListener('change', () => loadCrmTasks({ append: false }));
    if (crmFilterStatus) crmFilterStatus.addEventListener('change', () => loadCrmTasks({ append: false }));
    if (crmRefreshBtn) crmRefreshBtn.addEventListener('click', () => loadCrmTasks({ append: false }));

    const crmForm = document.getElementById('mgr-crm-form');
    if (crmForm) {
      crmForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const editId = Number(document.getElementById('mgr-crm-edit-id').value);
        const isEdit = Number.isInteger(editId) && editId > 0;
        const existingTask = isEdit
          ? (allCrmTasks.find((t) => Number(t.id) === editId) || allCrmCalendarEvents.find((t) => Number(t.id) === editId))
          : null;
        const weekSchedule = Object.assign({}, (existingTask && existingTask.week_schedule) || {});

        const weekNum = document.getElementById('mgr-crm-week-num').value;
        const weekDay = document.getElementById('mgr-crm-week-day').value;
        const weekColor = document.getElementById('mgr-crm-week-color').value;
        const schedTime = getSelectedCrmTime();
        if (weekNum && weekDay && schedTime) {
          weekSchedule[`${weekNum}_${weekDay}`] = { time: schedTime, color: weekColor };
        }

        const payload = {
          customerName: document.getElementById('mgr-crm-customer').value.trim(),
          contactNumber: document.getElementById('mgr-crm-phone').value.trim(),
          assignedStaffId: Number(document.getElementById('mgr-crm-staff').value),
          area: document.getElementById('mgr-crm-area').value,
          workplace: document.getElementById('mgr-crm-workplace').value.trim(),
          category: document.getElementById('mgr-crm-category').value,
          nextMove: document.getElementById('mgr-crm-next-move').value.trim(),
          lastComment: document.getElementById('mgr-crm-last-comment').value.trim(),
          scheduledDate: document.getElementById('mgr-crm-date').value,
          scheduledTime: schedTime,
          priority: document.getElementById('mgr-crm-priority').value,
          status: document.getElementById('mgr-crm-status').value,
          partner1: document.getElementById('mgr-crm-partner1').value.trim(),
          partner2: document.getElementById('mgr-crm-partner2').value.trim(),
          approvedByManagement: document.getElementById('mgr-crm-approved').checked,
          weekSchedule
        };

        try {
          await api(isEdit ? `/api/crm/tasks/${editId}` : '/api/crm/tasks', {
            method: isEdit ? 'PUT' : 'POST',
            body: payload
          });
          showToast(isEdit ? 'تم تحديث مهمة الـ CRM.' : 'تم إسناد المهمة للموظف وإضافتها لتقويمه.', 'success');
          resetCrmForm();
          await loadCrmTasks();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  });
})();
