(function () {
  'use strict';

  const { escapeHtml, formatCurrency, formatDateTime, statusBadge, showToast, api, triggerPdfDownload, downloadBookingDraftPdf, initPackageOfferForm, initEmailSenderPanel, fetchAllEvents, renderLoadMoreControl, loadPriceSettings, getPriceSettings, loadVenueOptions, confirmDialog } = window.LayaliUI;

  const CUSTOM_VENUE_META = {
    Alegria: { price: 8000, image: '/photos/Screenshot 2026-12-03 182709.png' },
    RoyalGate: { price: 10000, image: '/photos/Screenshot 2026-12-03 182858.png' },
    'Happy Dolphin': { price: 9000, image: '/photos/HappyDolphen1.jpg' }
  };

  // Prices come from the manager settings (the same rows the server charges).
  const CHAIR_STYLE_META = {
    'كراسي شيفاري ذهبي': { image: '/images/chair-chiavari-gold.jpg' },
    'كراسي أبيض مبطن': { image: '/images/chair-white-padded.jpg' },
    'كراسي VIP لاونج': { image: '/images/chair-vip-lounge.jpg' },
    'كراسي مسرح / مؤتمرات': { image: '/images/chair-theater.jpg' },
    'كراسي حرف L': { image: '/images/chair-shape-l.jpg' },
    'كراسي حرف V': { image: '/images/chair-shape-v.jpg' },
    'كراسي حرف W': { image: '/images/chair-shape-w.jpg' }
  };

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
  let mgrRgCtrl = null;
  let mgrRegisterCtrl = null;
  let mgrPartyOffersCtrl = null;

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

  // Chair styles with their prices, straight from the manager settings.
  function renderMgrChairOptions() {
    const select = document.getElementById('mgr-chair-style');
    if (!select) return;
    const prices = getPriceSettings();
    const current = select.value;
    select.innerHTML = Object.keys(prices.chairs).map((style) => {
      const price = prices.chairs[style] != null ? prices.chairs[style] : 0;
      return `<option value="${escapeHtml(style)}">${escapeHtml(style)} — ${formatCurrency(price)}</option>`;
    }).join('');
    if (current && prices.chairs[current] != null) select.value = current;
  }

  function updateMgrBookingPreview() {
    const priceEl = document.getElementById('mgr-booking-price-preview');
    const wantsPhotography = document.querySelector('input[name="mgrWantsPhotography"]:checked')?.value === 'yes';
    const photoLabel = document.getElementById('mgr-photo-price-label');

    if (mgrBookingMode === 'package') {
      const evId = Number(document.getElementById('mgr-event-select').value);
      const ev = allEvents.find((e) => Number(e.id) === evId);
      const photoUnit = ev && ev.photography_price != null ? Number(ev.photography_price) : getPriceSettings().photography;
      if (photoLabel) photoLabel.textContent = `(${formatCurrency(photoUnit)})`;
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
    const venue = document.getElementById('mgr-custom-venue').value
      || (document.getElementById('mgr-custom-venue').options[0] || {}).value
      || '';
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
    const prices = getPriceSettings();
    const chairUnitPrice = prices.chairs[chairStyle] != null ? prices.chairs[chairStyle] : 0;
    if (photoLabel) photoLabel.textContent = `(${formatCurrency(prices.photography)})`;
    const chairPriceLabel = document.getElementById('mgr-chair-price-label');
    if (chairPriceLabel) chairPriceLabel.textContent = `(${formatCurrency(chairUnitPrice)} للكرسي)`;
    const soundUnitLabel = document.getElementById('mgr-sound-unit-label');
    if (soundUnitLabel) soundUnitLabel.textContent = `(${formatCurrency(prices.soundSystem)} للواحد)`;

    const total =
      baseVenuePrice +
      (pdfExtras ? pdfExtras.extrasPrice : 0) +
      (wantsChairs ? chairsCount * chairUnitPrice : 0) +
      (wantsSound ? soundCount * prices.soundSystem : 0) +
      (wantsPhotography ? prices.photography : 0);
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
      const manager = data.manager || null;

      const managerBlock = manager ? `
        <div class="order-item stack-sm">
          <div class="row-between">
            <div>
              <strong>${escapeHtml(manager.full_name || manager.username)}</strong>
              <span class="muted tabular">(@${escapeHtml(manager.username)})</span>
            </div>
            <span class="badge">حسابك</span>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input class="form-control" id="manager-own-name" type="text" value="${escapeHtml(manager.full_name || '')}" style="flex:1; min-width:170px;">
            <button type="button" class="btn btn-secondary btn-sm" id="save-manager-name-btn">تعديل اسمي</button>
          </div>
        </div>` : '';

      const staffBlocks = staff.map((s) => `
        <div class="order-item stack-sm">
          <div class="row-between">
            <div>
              <strong>${escapeHtml(s.full_name)}</strong>
              <span class="muted tabular">(@${escapeHtml(s.username)})</span>
            </div>
            <span class="badge badge-staff">${escapeHtml(s.phone || 'بدون هاتف')}</span>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input class="form-control" id="staff-name-${s.id}" type="text" value="${escapeHtml(s.full_name || '')}" style="flex:1; min-width:170px;">
            <button type="button" class="btn btn-secondary btn-sm rename-staff-btn" data-id="${s.id}">تعديل الاسم</button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input class="form-control" id="staff-new-pass-${s.id}" type="password" minlength="8" placeholder="كلمة السر الجديدة (8 خانات+)" style="flex:1; min-width:170px;">
            <button type="button" class="btn btn-secondary btn-sm change-staff-pass-btn" data-id="${s.id}">تغيير كلمة السر</button>
          </div>
        </div>
      `).join('');

      container.innerHTML = managerBlock
        + (staff.length ? staffBlocks : '<div class="muted">لا يوجد موظفون مسجلون حالياً.</div>');

      const managerSaveBtn = document.getElementById('save-manager-name-btn');
      if (managerSaveBtn) {
        managerSaveBtn.addEventListener('click', async () => {
          const nameInput = document.getElementById('manager-own-name');
          try {
            const res = await api('/api/manager/profile/name', {
              method: 'PATCH',
              body: { fullName: nameInput.value }
            });
            applyUserLabel(res.manager.full_name || res.manager.username, res.manager.username);
            showToast('تم تحديث اسمك، والاسم الجديد هيظهر في التقارير وملفات PDF.', 'success');
            await loadStaffList();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }

      container.querySelectorAll('.rename-staff-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.getAttribute('data-id'));
          const nameInput = document.getElementById(`staff-name-${id}`);
          try {
            await api(`/api/manager/staff/${id}/name`, {
              method: 'PATCH',
              body: { fullName: nameInput.value }
            });
            showToast('تم تحديث اسم الموظف.', 'success');
            await loadStaffList();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });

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
          <div class="tabular"><strong>المدفوع:</strong> <span style="color:var(--status-approved);">${formatCurrency(b.paid_amount || 0)}</span></div>
          <div class="tabular"><strong>المتبقي:</strong> <span style="color:var(--accent-primary);">${formatCurrency(b.remaining_amount || 0)}</span></div>
          <div class="tabular"><strong>تذاكر QR صادرة:</strong> ${b.passes_count}</div>
          <div><strong>الموظف المسؤول:</strong> ${escapeHtml(b.assigned_staff_name || 'غير محدد')}</div>
        </div>

        ${b.customer_notes ? `<div class="muted" style="font-size:0.88rem;"><strong>ملاحظات العميل:</strong> ${escapeHtml(b.customer_notes)}</div>` : ''}

        <details class="card-subtle">
          <summary style="cursor:pointer; font-weight:600;">التحصيل وإسناد الموظف</summary>
          <div class="stack-sm" style="margin-top:10px;">
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="pay-amount-${b.id}">قيمة الدفعة</label>
                <input class="form-control tabular" id="pay-amount-${b.id}" type="number" min="1" step="0.01" placeholder="8000">
              </div>
              <div class="form-group">
                <label class="form-label" for="pay-kind-${b.id}">النوع</label>
                <select class="form-control" id="pay-kind-${b.id}">${paymentKindOptions('deposit')}</select>
              </div>
              <div class="form-group">
                <label class="form-label" for="pay-method-${b.id}">طريقة الدفع</label>
                <select class="form-control" id="pay-method-${b.id}">${paymentMethodOptions('cash')}</select>
              </div>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              <button type="button" class="btn btn-primary btn-sm pay-btn" data-id="${b.id}">تسجيل الدفعة</button>
              <select class="form-control" id="assign-staff-${b.id}" style="width:auto; min-width:180px;">${staffOptions(b.assigned_staff_id)}</select>
              <button type="button" class="btn btn-secondary btn-sm assign-btn" data-id="${b.id}">إسناد الموظف</button>
              ${b.customer_id ? `<button type="button" class="btn btn-secondary btn-sm open-customer-btn" data-customer-id="${b.customer_id}">ملف العميل</button>` : ''}
            </div>
          </div>
        </details>

        <div class="form-group">
          <label class="form-label" for="note-${b.id}">ملاحظة المدير (تُرسل للعميل ومطلوبة عند الرفض)</label>
          <input class="form-control" id="note-${b.id}" type="text" value="${escapeHtml(b.manager_note || '')}" placeholder="اكتب ملاحظة أو سبب الرفض...">
        </div>

        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary decide-btn" data-id="${b.id}" data-decision="approved">قبول الحفلة وإرسال إشعار</button>
          <button type="button" class="btn btn-danger decide-btn" data-id="${b.id}" data-decision="rejected">رفض الحفلة</button>
          <a class="btn btn-secondary" href="/api/bookings/${b.id}/summary-pdf">تحميل PDF</a>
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

    listEl.querySelectorAll('.pay-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-id'));
        const amount = Number(document.getElementById(`pay-amount-${id}`).value);
        if (!amount || amount <= 0) return showToast('اكتب قيمة الدفعة أولاً.', 'error');
        try {
          const result = await api(`/api/bookings/${id}/payments`, {
            method: 'POST',
            body: {
              amount,
              kind: document.getElementById(`pay-kind-${id}`).value,
              method: document.getElementById(`pay-method-${id}`).value
            }
          });
          const balance = (result && result.balance) || {};
          showToast(`تم تسجيل الدفعة. المتبقي: ${formatCurrency(balance.remaining || 0)}`, 'success');
          await Promise.all([loadBookings({ append: false }), loadReminders(), loadCustomers()]);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    listEl.querySelectorAll('.assign-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-id'));
        const staffId = Number(document.getElementById(`assign-staff-${id}`).value);
        if (!staffId) return showToast('اختر الموظف أولاً.', 'error');
        try {
          await api(`/api/manager/bookings/${id}/assign-staff`, { method: 'POST', body: { staffId } });
          showToast('تم إسناد الحجز للموظف وإشعاره.', 'success');
          await Promise.all([loadBookings({ append: false }), loadCrmTasks({ append: false })]);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    listEl.querySelectorAll('.open-customer-btn').forEach((btn) => {
      btn.addEventListener('click', () => openCustomer(Number(btn.getAttribute('data-customer-id'))));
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
        ? allCrmStaff.map((s) => `<option value="${s.id}">${escapeHtml(s.username)}</option>`).join('')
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
  const CRM_VENUES_SEEDED_KEY = 'layali_crm_custom_venues_seeded_v1';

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
    const allNames = (() => {
      let seeded = false;
      try {
        seeded = localStorage.getItem(CRM_VENUES_SEEDED_KEY) === '1';
      } catch (_err) {
        seeded = false;
      }
      if (seeded && extra.length > 0) return extra;
      const merged = Array.from(new Set([...extra, ...baseVenues, 'قاعة جراند ستار - أسيوط']));
      try {
        localStorage.setItem(CRM_VENUES_KEY, JSON.stringify(merged));
        localStorage.setItem(CRM_VENUES_SEEDED_KEY, '1');
      } catch (_err) {
        // ignore
      }
      return merged;
    })();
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
    document.getElementById('mgr-crm-partner1').value = [t.partner_1, t.partner_2].filter(Boolean).join(' · ');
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
          if (!(await confirmDialog({ message: 'هل تريد حذف سجل الـ CRM هذه نهائياً؟', danger: true }))) return;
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
      if (!append) renderBookings();
    } catch (_err) {
      if (reqSeq !== crmRequestSeq) return;
      crmLoading = false;
    }
  }

  // ---------------------------------------------------------------------
  // CRM hub: reminders, customer files, deposits and balances
  // ---------------------------------------------------------------------
  let mgrReminders = { due: [], upcoming: [], counts: { due: 0, upcoming: 0 } };
  let mgrCustomers = [];
  let mgrCustomersHasMore = false;
  let mgrActiveCustomerId = null;

  function crmDeleteErrorMessage(err, subject) {
    const prefix = subject || 'حذف ملف العميل';
    if (err && err.message === 'الصفحة المطلوبة غير موجودة.') {
      return `تعذر ${prefix}: مسار الحذف غير متاح على الخادم. لم يتأكد حذف أي بيانات.`;
    }
    const detail = err && err.message ? err.message : 'حدث خطأ غير معروف';
    return `تعذر ${prefix}: ${detail}`;
  }

  const REMINDER_KIND_LABEL = {
    pre_event: 'قبل الحفلة بيوم',
    post_event: 'متابعة بعد الحفلة',
    deposit_due: 'تحصيل العربون',
    follow_up: 'متابعة CRM'
  };
  const PAYMENT_KIND_LABEL = { deposit: 'عربون', installment: 'قسط', final: 'دفعة أخيرة', refund: 'استرداد' };
  const PAYMENT_METHOD_LABEL = {
    cash: 'كاش', instapay: 'إنستا باي', vodafone_cash: 'فودافون كاش',
    bank_transfer: 'تحويل بنكي', card: 'كارت', other: 'أخرى'
  };

  function paymentKindOptions(selected) {
    return Object.entries(PAYMENT_KIND_LABEL)
      .map(([value, label]) => `<option value="${value}" ${value === (selected || 'deposit') ? 'selected' : ''}>${label}</option>`)
      .join('');
  }

  function paymentMethodOptions(selected) {
    return Object.entries(PAYMENT_METHOD_LABEL)
      .map(([value, label]) => `<option value="${value}" ${value === (selected || 'cash') ? 'selected' : ''}>${label}</option>`)
      .join('');
  }

  function reminderCard(r) {
    const overdue = new Date(r.due_at).getTime() <= Date.now();
    return `
      <article class="card-subtle stack-sm" data-reminder-id="${r.id}" style="border-inline-start:3px solid ${overdue ? 'var(--status-rejected)' : 'var(--accent-primary)'};">
        <div class="row-between">
          <div>
            <span class="badge badge-staff">${escapeHtml(REMINDER_KIND_LABEL[r.kind] || r.kind)}</span>
            <strong style="margin-inline-start:8px;">${escapeHtml(r.title)}</strong>
          </div>
          <span class="muted tabular" style="font-size:0.82rem;">${formatDateTime(r.due_at)}</span>
        </div>
        <div class="muted" style="font-size:0.88rem;">${escapeHtml(r.body || '')}</div>
        <div class="row-between">
          <span class="muted tabular" style="font-size:0.82rem;">${escapeHtml(r.customer_phone || '')}${r.assigned_staff_name ? ` · ${escapeHtml(r.assigned_staff_name)}` : ''}</span>
          <div style="display:flex; gap:6px;">
            ${r.customer_id ? `<button type="button" class="btn btn-secondary btn-xs reminder-open-btn" data-customer-id="${r.customer_id}">ملف العميل</button>` : ''}
            <button type="button" class="btn btn-primary btn-xs reminder-done-btn" data-reminder-id="${r.id}">تم</button>
          </div>
        </div>
      </article>`;
  }

  function bindReminderButtons(scope) {
    scope.querySelectorAll('.reminder-done-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/crm/reminders/${btn.getAttribute('data-reminder-id')}`, { method: 'PATCH', body: { status: 'done' } });
          showToast('تم إغلاق التنبيه.', 'success');
          await loadReminders();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
    scope.querySelectorAll('.reminder-open-btn').forEach((btn) => {
      btn.addEventListener('click', () => openCustomer(Number(btn.getAttribute('data-customer-id'))));
    });
  }

  async function loadReminders() {
    try {
      const data = await api('/api/crm/reminders');
      mgrReminders = {
        due: data.due || [],
        upcoming: data.upcoming || [],
        counts: data.counts || { due: 0, upcoming: 0 }
      };
      renderReminders();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderReminders() {
    const summaryEl = document.getElementById('mgr-reminders-summary');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <span class="crm-meta-chip">مستحق الآن: <strong class="tabular">${mgrReminders.counts.due || 0}</strong></span>
        <span class="crm-meta-chip">قادم: <strong class="tabular">${mgrReminders.counts.upcoming || 0}</strong></span>`;
    }
    const dueEl = document.getElementById('mgr-reminders-due');
    if (dueEl) {
      dueEl.innerHTML = mgrReminders.due.length
        ? mgrReminders.due.map(reminderCard).join('')
        : '<div class="card-subtle muted">لا توجد تنبيهات مستحقة الآن.</div>';
      bindReminderButtons(dueEl);
    }
    const upEl = document.getElementById('mgr-reminders-upcoming');
    if (upEl) {
      upEl.innerHTML = mgrReminders.upcoming.length
        ? mgrReminders.upcoming.map(reminderCard).join('')
        : '<div class="card-subtle muted">لا توجد تنبيهات قادمة.</div>';
      bindReminderButtons(upEl);
    }
  }

  async function loadCustomers(query) {
    try {
      const q = query === undefined
        ? (document.getElementById('mgr-customer-search')?.value || '')
        : query;
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (document.getElementById('mgr-customer-orphans-only')?.checked) params.set('orphansOnly', 'true');
      params.set('limit', '20');
      const data = await api(`/api/crm/customers?${params.toString()}`);
      mgrCustomers = data.customers || [];
      mgrCustomersHasMore = Boolean(data.pagination && data.pagination.hasMore);
      renderCustomerList();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderCustomerList() {
    const el = document.getElementById('mgr-customer-list');
    if (!el) return;
    if (!mgrCustomers.length) {
      el.innerHTML = '<div class="card-subtle muted">لا يوجد عملاء مطابقون. يُضاف العميل تلقائياً عند اعتماد حجز.</div>';
      return;
    }
    el.innerHTML = `
      <div class="crm-sheet-scroll">
        <table class="crm-xlsx-table">
          <thead>
            <tr>
              <th>العميل</th>
              <th>الموبايل</th>
              <th>المنطقة</th>
              <th>الحجوزات</th>
              <th>إجمالي التعاقدات</th>
              <th>المحصّل</th>
              <th>المتبقي</th>
              <th>الحساب</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            ${mgrCustomers.map((c) => `
              <tr>
                <td class="crm-sticky-name"><strong>${escapeHtml(c.full_name)}</strong></td>
                <td class="tabular">${escapeHtml(c.phone_raw || c.phone || '-')}</td>
                <td>${escapeHtml(c.area || '-')}</td>
                <td class="tabular" style="text-align:center;">${c.bookings_count}</td>
                <td class="tabular">${formatCurrency(c.total_value)}</td>
                <td class="tabular" style="color:var(--status-approved);">${formatCurrency(c.paid_value)}</td>
                <td class="tabular" style="color:var(--accent-primary);">${formatCurrency(c.remaining_value)}</td>
                <td><span class="badge ${c.has_account ? 'badge-approved' : 'badge-rejected'}">${c.has_account ? 'نشط' : 'بدون حساب'}</span></td>
                <td><div style="display:flex;gap:4px;flex-wrap:wrap;"><button type="button" class="btn btn-secondary btn-xs customer-open-btn" data-customer-id="${c.id}">ملف العميل</button><button type="button" class="btn btn-danger btn-xs customer-file-delete-btn" data-customer-id="${c.id}" data-name="${escapeHtml(c.full_name)}" data-linked="${c.has_account ? 'true' : 'false'}">حذف</button></div></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      ${mgrCustomersHasMore ? '<div class="muted" style="font-size:0.82rem; margin-top:6px;">تظهر أحدث 20 عميلاً. استخدم البحث للوصول لعميل أقدم.</div>' : ''}
    `;
    el.querySelectorAll('.customer-open-btn').forEach((btn) => {
      btn.addEventListener('click', () => openCustomer(Number(btn.getAttribute('data-customer-id'))));
    });
    el.querySelectorAll('.customer-file-delete-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-customer-id'));
        const name = btn.getAttribute('data-name') || '';
        const linked = btn.getAttribute('data-linked') === 'true';
        const ok = await confirmDialog({
          danger: true,
          message: `حذف ملف العميل (${name}) نهائياً؟\n\nسيتم حذف الحجوزات والتذاكر والمدفوعات والـ QR والملاحظات والمتابعات والتنبيهات المرتبطة${linked ? '، وحساب الدخول وكل بياناته أيضاً' : ''}. لا يمكن التراجع عن هذا.`
        });
        if (!ok) return;
        try {
          let result;
          try {
            result = await api(`/api/crm/customers/${id}`, { method: 'DELETE' });
          } catch (deleteErr) {
            if (deleteErr.status !== 409 || !deleteErr.data?.can_force) throw deleteErr;
            const confirmAll = await confirmDialog({
              danger: true,
              message: `الحساب المرتبط عليه ${deleteErr.data.bookings_count} حجز و${deleteErr.data.passes_count} تذكرة QR. هل تؤكد الحذف النهائي لكل البيانات؟`,
              confirmLabel: 'حذف نهائي'
            });
            if (!confirmAll) return;
            result = await api(`/api/manager/customers/${deleteErr.data.id}?force=true`, { method: 'DELETE' });
          }
          showToast(`تم حذف ملف العميل وكل بياناته (${result.bookings_count || 0} حجز، ${result.payments_count || 0} دفعة).`, 'info');
          if (mgrActiveCustomerId === id) {
            mgrActiveCustomerId = null;
            document.getElementById('mgr-customer-panel').innerHTML = '';
          }
          await Promise.all([loadCustomers(), loadAccounts(), loadBookings({ append: false }), loadReminders()]);
        } catch (err) {
          showToast(crmDeleteErrorMessage(err), 'error');
        }
      });
    });
  }

  function renderCustomerPanel(data) {
    const c = data.customer;
    const totals = data.totals || { bookings: 0, total_value: 0, paid: 0, remaining: 0 };
    const bookingOptions = (data.bookings || [])
      .map((b) => `<option value="${b.id}">${escapeHtml(b.booking_code)} — ${escapeHtml(b.party_title)} (متبقي ${formatCurrency(b.remaining)})</option>`)
      .join('');
    const bookingsRows = (data.bookings || []).map((b) => `
      <tr>
        <td class="tabular">${escapeHtml(b.booking_code)}</td>
        <td>${escapeHtml(b.party_title)}</td>
        <td class="tabular">${escapeHtml(b.requested_date || '-')}</td>
        <td>${statusBadge(b.status)}</td>
        <td class="tabular">${formatCurrency(b.total_price)}</td>
        <td class="tabular" style="color:var(--status-approved);">${formatCurrency(b.paid)}</td>
        <td class="tabular" style="color:var(--accent-primary);">${formatCurrency(b.remaining)}</td>
        <td>${escapeHtml(b.assigned_staff_name || 'غير محدد')}</td>
      </tr>`).join('');
    const paymentsRows = (data.payments || []).map((p) => `
      <tr>
        <td class="tabular">${formatDateTime(p.paid_at)}</td>
        <td>${escapeHtml(PAYMENT_KIND_LABEL[p.kind] || p.kind)}</td>
        <td class="tabular">${formatCurrency(p.amount)}</td>
        <td>${escapeHtml(PAYMENT_METHOD_LABEL[p.method] || p.method)}</td>
        <td>${escapeHtml(p.reference || '-')}</td>
        <td>${escapeHtml(p.recorded_by_name || '-')}</td>
      </tr>`).join('');
    const interactionsList = (data.interactions || []).map((i) => `
      <li class="card-subtle stack-sm" style="margin-bottom:8px; list-style:none;">
        <div class="row-between">
          <strong>${escapeHtml(i.summary)}</strong>
          <span class="muted tabular" style="font-size:0.8rem;">${formatDateTime(i.occurred_at)}</span>
        </div>
        ${i.outcome ? `<div class="muted" style="font-size:0.86rem;">النتيجة: ${escapeHtml(i.outcome)}</div>` : ''}
        ${i.next_action ? `<div class="muted" style="font-size:0.86rem;">الخطوة القادمة: ${escapeHtml(i.next_action)}${i.next_action_date ? ` (${escapeHtml(i.next_action_date)})` : ''}</div>` : ''}
        <div class="muted" style="font-size:0.78rem;">${escapeHtml(i.created_by_name || '')}</div>
      </li>`).join('');

    return `
      <section class="card-subtle stack-md" id="mgr-customer-file">
        <div class="row-between" style="flex-wrap:wrap; gap:10px;">
          <div>
            <h3 style="margin:0 0 4px;">${escapeHtml(c.full_name)}</h3>
            <div class="crm-meta-pills">
              <span class="crm-meta-chip">MOBILE: <strong class="tabular">${escapeHtml(c.phone_raw || c.phone || '-')}</strong></span>
              <span class="crm-meta-chip">AREA: <strong>${escapeHtml(c.area || '-')}</strong></span>
              ${c.workplace ? `<span class="crm-meta-chip">VENUE: <strong>${escapeHtml(c.workplace)}</strong></span>` : ''}
            </div>
          </div>
          <div class="crm-meta-pills">
            <span class="crm-meta-chip">حجوزات: <strong class="tabular">${totals.bookings}</strong></span>
            <span class="crm-meta-chip">تعاقدات: <strong class="tabular">${formatCurrency(totals.total_value)}</strong></span>
            <span class="crm-meta-chip">محصّل: <strong class="tabular">${formatCurrency(totals.paid)}</strong></span>
            <span class="crm-meta-chip">متبقي: <strong class="tabular">${formatCurrency(totals.remaining)}</strong></span>
          </div>
        </div>

        <div class="crm-sheet-scroll">
          <table class="crm-xlsx-table">
            <thead>
              <tr><th>الكود</th><th>الحفلة</th><th>التاريخ</th><th>الحالة</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>الموظف</th></tr>
            </thead>
            <tbody>${bookingsRows || '<tr><td colspan="8" class="muted">لا توجد حجوزات لهذا العميل.</td></tr>'}</tbody>
          </table>
        </div>

        <div class="form-grid">
          <form class="card-subtle stack-sm" id="mgr-customer-payment-form">
            <strong>تسجيل دفعة</strong>
            <div class="form-group">
              <label class="form-label" for="mgr-pay-booking">الحجز</label>
              <select class="form-control" id="mgr-pay-booking">${bookingOptions || '<option value="">لا يوجد حجز</option>'}</select>
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="mgr-pay-amount">المبلغ</label>
                <input class="form-control tabular" id="mgr-pay-amount" type="number" min="1" step="0.01" required placeholder="8000">
              </div>
              <div class="form-group">
                <label class="form-label" for="mgr-pay-kind">النوع</label>
                <select class="form-control" id="mgr-pay-kind">${paymentKindOptions('deposit')}</select>
              </div>
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="mgr-pay-method">طريقة الدفع</label>
                <select class="form-control" id="mgr-pay-method">${paymentMethodOptions('cash')}</select>
              </div>
              <div class="form-group">
                <label class="form-label" for="mgr-pay-reference">مرجع / إيصال</label>
                <input class="form-control" id="mgr-pay-reference" type="text" placeholder="رقم الإيصال أو التحويل">
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-sm">تسجيل الدفعة</button>
          </form>

          <form class="card-subtle stack-sm" id="mgr-customer-interaction-form">
            <strong>تسجيل متابعة</strong>
            <div class="form-group">
              <label class="form-label" for="mgr-interaction-kind">النوع</label>
              <select class="form-control" id="mgr-interaction-kind">
                <option value="call">مكالمة</option>
                <option value="meeting">مقابلة</option>
                <option value="whatsapp">واتساب</option>
                <option value="email">إيميل</option>
                <option value="note">ملاحظة</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="mgr-interaction-summary">الملخص</label>
              <input class="form-control" id="mgr-interaction-summary" type="text" required placeholder="اتصلت بالعميل بخصوص العربون...">
            </div>
            <div class="form-group">
              <label class="form-label" for="mgr-interaction-outcome">النتيجة</label>
              <input class="form-control" id="mgr-interaction-outcome" type="text" placeholder="موافق / يريد تعديل الباقة...">
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="mgr-interaction-next">الخطوة القادمة</label>
                <input class="form-control" id="mgr-interaction-next" type="text" placeholder="إرسال العقد">
              </div>
              <div class="form-group">
                <label class="form-label" for="mgr-interaction-date">تاريخها</label>
                <input class="form-control tabular" id="mgr-interaction-date" type="date">
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-sm">حفظ المتابعة</button>
          </form>
        </div>

        <div class="stack-sm">
          <strong>سجل المدفوعات</strong>
          <div class="crm-sheet-scroll">
            <table class="crm-xlsx-table">
              <thead><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>الطريقة</th><th>المرجع</th><th>سجّلها</th></tr></thead>
              <tbody>${paymentsRows || '<tr><td colspan="6" class="muted">لا توجد مدفوعات مسجلة.</td></tr>'}</tbody>
            </table>
          </div>
        </div>

        <div class="stack-sm">
          <strong>سجل المتابعات</strong>
          <ul style="padding:0; margin:0;">${interactionsList || '<li class="muted">لا توجد متابعات مسجلة.</li>'}</ul>
        </div>
      </section>
    `;
  }

  function bindCustomerPanel() {
    const payForm = document.getElementById('mgr-customer-payment-form');
    if (payForm) {
      payForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const bookingId = Number(document.getElementById('mgr-pay-booking').value);
        const amount = Number(document.getElementById('mgr-pay-amount').value);
        if (!bookingId) return showToast('اختر الحجز أولاً.', 'error');
        try {
          await api(`/api/bookings/${bookingId}/payments`, {
            method: 'POST',
            body: {
              amount,
              kind: document.getElementById('mgr-pay-kind').value,
              method: document.getElementById('mgr-pay-method').value,
              reference: document.getElementById('mgr-pay-reference').value.trim()
            }
          });
          showToast('تم تسجيل الدفعة وتحديث المتبقي.', 'success');
          await Promise.all([loadBookings({ append: false }), loadCustomers(), loadReminders()]);
          if (mgrActiveCustomerId) await openCustomer(mgrActiveCustomerId);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    const interForm = document.getElementById('mgr-customer-interaction-form');
    if (interForm) {
      interForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api(`/api/crm/customers/${mgrActiveCustomerId}/interactions`, {
            method: 'POST',
            body: {
              kind: document.getElementById('mgr-interaction-kind').value,
              summary: document.getElementById('mgr-interaction-summary').value.trim(),
              outcome: document.getElementById('mgr-interaction-outcome').value.trim(),
              nextAction: document.getElementById('mgr-interaction-next').value.trim(),
              nextActionDate: document.getElementById('mgr-interaction-date').value || null
            }
          });
          showToast('تم حفظ المتابعة.', 'success');
          await openCustomer(mgrActiveCustomerId);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  }

  // ---------------------------------------------------------------------
  // Customer accounts: create, deactivate, delete (manager only)
  // ---------------------------------------------------------------------
  let mgrAccounts = [];
  let mgrAccountsSummary = { total: 0, active: 0, inactive: 0 };

  async function loadAccounts(query) {
    const el = document.getElementById('mgr-accounts-list');
    try {
      const q = query === undefined ? (document.getElementById('mgr-account-search')?.value || '') : query;
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      const data = await api(`/api/manager/customers${q ? `?${params.toString()}` : ''}`);
      mgrAccounts = data.customers || [];
      mgrAccountsSummary = data.summary || mgrAccountsSummary;
      renderAccounts();
    } catch (err) {
      if (el) el.innerHTML = `<div class="card-subtle muted">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderAccounts() {
    const summaryEl = document.getElementById('mgr-accounts-summary');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <span class="crm-meta-chip">إجمالي الحسابات: <strong class="tabular">${mgrAccountsSummary.total || 0}</strong></span>
        <span class="crm-meta-chip">نشطة: <strong class="tabular">${mgrAccountsSummary.active || 0}</strong></span>
        <span class="crm-meta-chip">موقوفة: <strong class="tabular">${mgrAccountsSummary.inactive || 0}</strong></span>`;
    }

    const el = document.getElementById('mgr-accounts-list');
    if (!el) return;
    if (!mgrAccounts.length) {
      el.innerHTML = '<div class="card-subtle muted">لا توجد حسابات عملاء مطابقة.</div>';
      return;
    }

    el.innerHTML = `
      <div class="crm-sheet-scroll">
        <table class="crm-xlsx-table">
          <thead>
            <tr>
              <th>العميل</th>
              <th>البريد الإلكتروني</th>
              <th>الموبايل</th>
              <th>الحجوزات</th>
              <th>تذاكر QR</th>
              <th>الحالة</th>
              <th>إجراءات</th>
            </tr>
          </thead>
          <tbody>
            ${mgrAccounts.map((a) => `
              <tr data-account-id="${a.id}">
                <td class="crm-sticky-name"><strong>${escapeHtml(a.full_name)}</strong></td>
                <td class="tabular">${escapeHtml(a.email || a.username || '-')}</td>
                <td class="tabular">${escapeHtml(a.phone || '-')}</td>
                <td class="tabular" style="text-align:center;">${a.bookings_count}</td>
                <td class="tabular" style="text-align:center;">${a.passes_count}</td>
                <td>${a.is_active ? '<span class="badge badge-approved">نشط</span>' : '<span class="badge badge-rejected">موقوف</span>'}</td>
                <td>
                  <div style="display:flex; gap:4px; flex-wrap:wrap;">
                    <button type="button" class="btn btn-secondary btn-xs account-toggle-btn"
                            data-account-id="${a.id}" data-active="${a.is_active ? 'true' : 'false'}">
                      ${a.is_active ? 'تعطيل' : 'تفعيل'}
                    </button>
                    <button type="button" class="btn btn-danger btn-xs account-delete-btn"
                            data-account-id="${a.id}" data-name="${escapeHtml(a.full_name)}"
                            data-bookings="${a.bookings_count}" data-passes="${a.passes_count}">حذف</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>`;

    el.querySelectorAll('.account-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-account-id'));
        const makeActive = btn.getAttribute('data-active') !== 'true';
        try {
          await api(`/api/manager/customers/${id}/status`, { method: 'PATCH', body: { active: makeActive } });
          showToast(makeActive ? 'تم تفعيل الحساب.' : 'تم تعطيل الحساب وإيقاف جلسته.', 'success');
          await loadAccounts();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    el.querySelectorAll('.account-delete-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-account-id'));
        const name = btn.getAttribute('data-name') || '';
        try {
          const result = await api(`/api/manager/customers/${id}`, { method: 'DELETE' });
          showToast(`تم حذف الحساب (${name}).`, 'success');
          if (result && result.bookings_count) {
            await Promise.all([loadAccounts(), loadCustomers(), loadBookings({ append: false })]);
          } else {
            await loadAccounts();
          }
        } catch (err) {
          if (err.status === 409 && err.data && err.data.can_force) {
            const ok = await confirmDialog({
              danger: true,
              message: `الحساب (${name}) عليه ${err.data.bookings_count} حجز و ${err.data.passes_count} تذكرة QR.\n`
                + 'الحذف النهائي سيمسحها كلها ولا يمكن التراجع عنه.\n\n'
                + 'اضغط «تأكيد» للحذف النهائي، أو «إلغاء» لتعطيل الحساب بدلاً من ذلك.'
            });
            if (!ok) return;
            try {
              const forced = await api(`/api/manager/customers/${id}?force=true`, { method: 'DELETE' });
              showToast(`تم حذف الحساب مع ${forced.bookings_count} حجز و ${forced.passes_count} تذكرة.`, 'info');
              await Promise.all([loadAccounts(), loadCustomers(), loadBookings({ append: false })]);
            } catch (forceErr) {
              showToast(forceErr.message, 'error');
            }
            return;
          }
          showToast(err.message, 'error');
        }
      });
    });
  }

  function staffOptions(selectedId) {
    const opts = ['<option value="">— اختر الموظف —</option>'];
    for (const member of allCrmStaff) {
      const selected = String(member.id) === String(selectedId) ? ' selected' : '';
      opts.push(`<option value="${member.id}"${selected}>${escapeHtml(member.username)}</option>`);
    }
    return opts.join('');
  }

  async function openCustomer(customerId) {
    if (!customerId) return;
    openPanel('crm');
    mgrActiveCustomerId = customerId;
    const panel = document.getElementById('mgr-customer-panel');
    if (!panel) return;
    panel.innerHTML = '<div class="card-subtle muted">جاري تحميل ملف العميل...</div>';
    try {
      const data = await api(`/api/crm/customers/${customerId}`);
      panel.innerHTML = renderCustomerPanel(data);
      bindCustomerPanel();
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      panel.innerHTML = `<div class="card-subtle muted">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderPriceSettingsForm(settings) {
    const photoInput = document.getElementById('mgr-price-photography');
    const soundInput = document.getElementById('mgr-price-sound');
    if (photoInput) photoInput.value = settings.photography;
    if (soundInput) soundInput.value = settings.soundSystem;
    const chairsBox = document.getElementById('mgr-price-chairs');
    if (chairsBox) {
      chairsBox.innerHTML = Object.keys(settings.chairs).map((style) => `
        <div class="form-group">
          <label class="form-label">نوع الكرسي وسعره للفرد (ج.م)</label>
          <div style="display:flex; gap:6px; align-items:center;">
            <input class="form-control" type="text" data-chair-name data-chair-original="${escapeHtml(style)}" value="${escapeHtml(style)}" style="flex:1;">
            <input class="form-control tabular" type="number" min="0" step="0.01" data-chair-style="${escapeHtml(style)}" value="${settings.chairs[style]}" style="width:96px;">
          </div>
        </div>
      `).join('');
    }
  }

  async function loadPriceSettingsPanel() {
    const form = document.getElementById('mgr-price-settings-form');
    if (!form) return;
    try {
      renderPriceSettingsForm(await loadPriceSettings());
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function applyUserLabel(name, username) {
    const el = document.getElementById('mgr-user-label');
    if (el) {
      el.textContent = username || '';
      el.classList.toggle('hidden', !username);
    }
    const crmEl = document.getElementById('mgr-crm-manager-name');
    if (crmEl && name) crmEl.textContent = name;
  }

  // The header shows the account's current name, so it is re-read from the
  // server when the tab comes back into focus: a rename made elsewhere (or by
  // the account holder on another screen) shows up without a reload.
  async function refreshUserLabel() {
    const workspace = document.getElementById('mgr-workspace');
    if (!workspace || workspace.classList.contains('hidden')) return;
    try {
      const me = await api('/api/auth/me');
      if (me.user) applyUserLabel(me.user.full_name || me.user.username, me.user.username);
    } catch (_err) {
      // Offline or signed out: the badge keeps its last value.
    }
  }

  const VISIBILITY_LABELS = {
    staff: [
      ['bookings', '1. الحجوزات (والباقات)'],
      ['qr', '2. فحص وإصدار QR'],
      ['offers', '3. الحفلات (عروض الحفلات)'],
      ['crm', '4. الـ CRM وتقويم العمليات القادمة'],
      ['quotes', '5. طلب مخصص وباقات رويال جيت'],
      ['quote_orders', '6. سجل الحجوزات'],
      ['reports', '7. لوحة أدائي ومبيعاتي'],
      ['notifications', '8. إشعارات الموظف من المدير'],
      ['email', '9. إرسال بريد إلكتروني'],
      ['tickets', '10. حجز التذاكر']
    ],
    client: [
      ['gallery', 'معرض الصور والحفلات الجاية'],
      ['party_offers', 'عروض الحفلات (وتذاكرها)'],
      ['booking', 'قسم وزرار «احجز مناسبتك معانا» والباقات'],
      ['custom_booking', 'زر وخيارات «حجز خاص»'],
      ['promo_code', 'كود الخصم في الحجز والتذاكر'],
      ['my_bookings', 'تبويب «حجوزاتي والإشعارات»'],
      ['reviews', 'قسم «تقييمات وآراء العملاء»']
    ]
  };

  function renderVisibilityGroup(containerId, group, state) {
    const box = document.getElementById(containerId);
    if (!box) return;
    const items = VISIBILITY_LABELS[group] || [];
    box.innerHTML = items.map(([key, label]) => {
      const checked = !state || state[key] !== false;
      const inputId = `mgr-vis-${group}-${key}`;
      return `
        <label class="visibility-toggle-row" for="${inputId}">
          <span class="visibility-toggle-label">${escapeHtml(label)}</span>
          <span class="visibility-switch">
            <input type="checkbox" id="${inputId}" data-vis-group="${group}" data-vis-key="${key}" ${checked ? 'checked' : ''}>
            <span class="visibility-slider" aria-hidden="true"></span>
          </span>
        </label>`;
    }).join('');
  }

  async function loadPortalVisibilityPanel() {
    const msgEl = document.getElementById('mgr-visibility-msg');
    if (msgEl) msgEl.classList.add('hidden');
    try {
      const res = await api('/api/manager/portal-visibility');
      const vis = (res && res.visibility) || {};
      renderVisibilityGroup('mgr-visibility-staff-list', 'staff', vis.staff || {});
      renderVisibilityGroup('mgr-visibility-client-list', 'client', vis.client || {});
    } catch (err) {
      if (msgEl) {
        msgEl.className = 'alert alert-error';
        msgEl.textContent = err.message || 'تعذر تحميل إعدادات الظهور.';
      }
    }
  }

  function showWorkspace(user) {
    document.getElementById('mgr-login-gate').classList.add('hidden');
    document.getElementById('mgr-workspace').classList.remove('hidden');
    document.getElementById('mgr-nav-session').classList.remove('hidden');
    if (window.LayaliGalleryAdmin) window.LayaliGalleryAdmin.mount('mgr');
    applyUserLabel(user.full_name || user.username, user.username);
    loadBookings();
    loadNotifications();
    loadEvents();
    loadReminders();
    loadCustomers();
    loadAccounts();
    loadStaffList();
    loadCrmTasks();
    loadPriceSettingsPanel();
    if (mgrEmailCtrl) mgrEmailCtrl.loadEmailData();
    loadPortalVisibilityPanel();
  }

  function showLoginGate() {
    document.getElementById('mgr-workspace').classList.add('hidden');
    document.getElementById('mgr-nav-session').classList.add('hidden');
    window.location.replace('/login');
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
            identifier: document.getElementById('mgr-username').value,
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
      try {
        await api('/api/auth/logout', { method: 'POST' });
      } catch (err) {
        // The session is cleared on the server either way; go to the login page.
      }
      window.location.replace('/login');
    });

    // ---------- صفحة الأزرار أولاً، وكل قسم لوحده ----------
    const PANEL_TITLES = {
      bookings: 'الحجوزات',
      crm: 'نظام الـ CRM وتوزيع المهام والتقويم',
      quotes: 'طلبات مخصصة وباقات رويال جيت',
      'quote-orders': 'سجل الحجوزات',
      customers: 'حسابات العملاء',
      notifications: 'إشعارات المدير',
      offers: 'الحفلات',
      prices: 'إعدادات الأسعار',
      staff: 'الموظفون وكلمات السر',
      email: 'إرسال بريد إلكتروني',
      qr: 'فحص وإصدار QR',
      gallery: 'معرض الصور',
      venues: 'الأماكن والقاعات',
      reports: 'تقارير الموظفين والأرباح',
      tickets: 'حجز التذاكر',
      register: 'سجل التذاكر',
      visibility: 'التحكم في الظهور (Staff & Client)'
    };

    const panelEls = () => Array.from(document.querySelectorAll('#mgr-workspace [data-panel]'));
    const hashPanel = () => (location.hash || '').replace(/^#\/?/, '').trim();

    let mgrBookingsLogCtrl = null;

    function openPanel(slug, options) {
      const opts = options || {};
      const wanted = slug || '';
      const active = panelEls().some((el) => el.getAttribute('data-panel') === wanted) ? wanted : '';
      panelEls().forEach((el) => el.classList.toggle('hidden', el.getAttribute('data-panel') !== active));
      document.getElementById('mgr-cards')?.classList.toggle('hidden', Boolean(active));
      document.getElementById('mgr-panel-bar')?.classList.toggle('hidden', !active);
      const titleBox = document.getElementById('mgr-panel-title');
      if (titleBox) titleBox.textContent = active ? (PANEL_TITLES[active] || '') : '';
      document.querySelectorAll('[data-mgr-open]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-mgr-open') === active);
      });
      if (active === 'reports' && window.LayaliDashboard) window.LayaliDashboard.mount('manager');
      if (active === 'quote-orders' && window.LayaliRGOrders) {
        if (!mgrBookingsLogCtrl) mgrBookingsLogCtrl = window.LayaliRGOrders.mount({
          prefix: 'mgr', listId: 'mgr-bookings-log-list', filterId: 'mgr-bookings-log-filter'
        });
        else mgrBookingsLogCtrl.reload();
      }
      if (active === 'register' && window.LayaliTickets) {
        if (!mgrRegisterCtrl) {
          mgrRegisterCtrl = window.LayaliTickets.mountRegister('mgr-ticket-register-mount');
        } else {
          mgrRegisterCtrl.reload();
        }
      }
      if (active === 'visibility') {
        loadPortalVisibilityPanel();
      }
      if (!opts.fromHash) {
        const nextHash = active ? `#/${active}` : '';
        if ((location.hash || '') !== nextHash) {
          history.pushState({ panel: active }, '', nextHash || (location.pathname + location.search));
        }
      }
      if (active && !opts.keepScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    document.querySelectorAll('[data-mgr-open]').forEach((btn) => {
      btn.addEventListener('click', () => openPanel(btn.getAttribute('data-mgr-open')));
    });
    document.getElementById('mgr-back-btn')?.addEventListener('click', () => openPanel(''));
    document.getElementById('mgr-dash-close-btn')?.addEventListener('click', () => openPanel(''));
    window.addEventListener('popstate', () => openPanel(hashPanel(), { fromHash: true }));
    openPanel(hashPanel(), { fromHash: true, keepScroll: true });

    if (window.LayaliRG) {
      mgrRgCtrl = window.LayaliRG.mount({
        prefix: 'mgr',
        containerId: 'mgr-rg-mount',
        canEditPrices: true,
        canEditPackages: true,
        canEditItems: true,
        canDeleteItems: true
      });
      const rgRefreshBtn = document.getElementById('mgr-rg-refresh-btn');
      if (rgRefreshBtn && mgrRgCtrl) rgRefreshBtn.addEventListener('click', () => mgrRgCtrl.reload());
    }

    if (window.LayaliTickets) {
      window.LayaliTickets.mountDesk({ prefix: 'mgr', containerId: 'mgr-tickets-mount', canManageSettings: true });
    }

    document.getElementById('mgr-refresh-btn').addEventListener('click', () => {
      loadBookings();
      loadNotifications();
      loadStaffList();
      loadCrmTasks();
      if (mgrRegisterCtrl) mgrRegisterCtrl.reload();
    });

    document.getElementById('mgr-mark-read-btn').addEventListener('click', async () => {
      await api('/api/notifications/read-all', { method: 'POST' });
      loadNotifications();
    });

    await loadPriceSettings();
    renderMgrChairOptions();
    window.addEventListener('focus', refreshUserLabel);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refreshUserLabel();
    });

    document.getElementById('mgr-price-settings-reload-btn').addEventListener('click', () => loadPriceSettingsPanel());

    const addChairBtn = document.getElementById('mgr-add-chair-style-btn');
    if (addChairBtn) {
      addChairBtn.addEventListener('click', () => {
        const box = document.getElementById('mgr-price-chairs');
        if (!box) return;
        const group = document.createElement('div');
        group.className = 'form-group';
        group.innerHTML = '<label class="form-label">نوع كرسي جديد</label>'
          + '<div style="display:flex; gap:6px; align-items:center;">'
          + '<input class="form-control" type="text" data-chair-name data-chair-original="" placeholder="اكتب اسم نوع الكرسي..." style="flex:1;">'
          + '<input class="form-control tabular" type="number" min="0" step="0.01" data-chair-style="" value="0" style="width:96px;">'
          + '</div>';
        box.appendChild(group);
        const input = group.querySelector('input[data-chair-name]');
        if (input) input.focus();
      });
    }

    document.getElementById('mgr-price-settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('mgr-price-settings-msg');
      msg.classList.add('hidden');
      const rows = [];
      document.querySelectorAll('#mgr-price-chairs input[data-chair-name]').forEach((nameInput) => {
        const group = nameInput.closest('.form-group');
        const priceInput = group ? group.querySelector('input[data-chair-style]') : null;
        rows.push({
          original: nameInput.getAttribute('data-chair-original') || '',
          name: String(nameInput.value || '').trim(),
          price: priceInput ? priceInput.value : ''
        });
      });
      try {
        // a renamed type keeps its row and its price; past bookings keep the name
        // they were saved with, so only the list the forms offer changes
        for (const row of rows) {
          if (row.original && row.name && row.name !== row.original) {
            await api('/api/chair-styles/rename', {
              method: 'POST',
              body: { from: row.original, to: row.name }
            });
          }
        }
        const chairs = {};
        rows.forEach((row) => {
          if (row.name) chairs[row.name] = row.price;
        });
        const res = await api('/api/price-settings', {
          method: 'PUT',
          body: {
            photography: document.getElementById('mgr-price-photography').value,
            soundSystem: document.getElementById('mgr-price-sound').value,
            chairs
          }
        });
        renderPriceSettingsForm({
          photography: res.settings.photography,
          soundSystem: res.settings.soundSystem,
          chairs: (res.settings.chairs || []).reduce((acc, row) => {
            acc[row.style] = row.price;
            return acc;
          }, {})
        });
        await loadPriceSettings();
        msg.className = 'alert alert-success';
        msg.textContent = 'تم حفظ الأسعار، وأي حجز جديد هيتحسب بالأرقام دي.';
        msg.classList.remove('hidden');
        showToast('تم حفظ الأسعار.', 'success');
      } catch (err) {
        msg.className = 'alert alert-error';
        msg.textContent = err.message;
        msg.classList.remove('hidden');
        showToast(err.message, 'error');
      }
    });

    // Party offers: «عرض حفلة جديدة»
    const mgrPartyOfferSection = document.getElementById('mgr-party-offer-section');
    const mgrPartyOfferBtn = document.getElementById('mgr-party-offer-btn');
    if (mgrPartyOfferBtn && mgrPartyOfferSection) {
      mgrPartyOfferBtn.addEventListener('click', () => {
        const isHidden = mgrPartyOfferSection.classList.contains('hidden');
        mgrPartyOfferSection.classList.toggle('hidden', !isHidden);
        mgrPartyOfferBtn.classList.toggle('active', isHidden);
        if (isHidden) mgrPartyOfferSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    const mgrPartyOfferCloseBtn = document.getElementById('mgr-party-offer-close-btn');
    if (mgrPartyOfferCloseBtn && mgrPartyOfferSection) {
      mgrPartyOfferCloseBtn.addEventListener('click', () => {
        mgrPartyOfferSection.classList.add('hidden');
        if (mgrPartyOfferBtn) mgrPartyOfferBtn.classList.remove('active');
      });
    }
    if (window.LayaliPartyOffers) {
      mgrPartyOffersCtrl = window.LayaliPartyOffers.mount({
        prefix: 'mgr',
        formContainerId: 'mgr-party-offer-form',
        listContainerId: 'mgr-party-offers-list',
        canEdit: true
      });
      const mgrPartyRefreshBtn = document.getElementById('mgr-party-offers-refresh-btn');
      if (mgrPartyRefreshBtn && mgrPartyOffersCtrl) mgrPartyRefreshBtn.addEventListener('click', () => mgrPartyOffersCtrl.reload());
      api('/api/rg/catalog').then((data) => {
        if (mgrPartyOffersCtrl && data && Array.isArray(data.venues)) {
          mgrPartyOffersCtrl.setVenueNames(data.venues.map((v) => v.nameAr));
        }
      }).catch(() => {});
    }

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
      window.LayaliCRM.initPdfEventPresetBuilder('mgr', { canEditItems: true, canDeleteItems: true });
    }
    if (window.LayaliCRM && window.LayaliCRM.mountCustomPdfExtras) {
      mgrCustomPdfExtrasCtrl = window.LayaliCRM.mountCustomPdfExtras({
        containerId: 'mgr-custom-pdf-extras',
        prefix: 'mgr',
        onChange: updateMgrBookingPreview,
        canEditItems: true,
        canDeleteItems: true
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
      if (!ev) return;
      if (!(await confirmDialog({ message: `هل تريد حذف الباقة "${ev.title}"؟`, danger: true }))) return;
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
    loadVenueOptions('mgr-custom-venue').then((list) => { if (list) updateMgrBookingPreview(); });
    document.getElementById('mgr-chair-style').addEventListener('change', updateMgrBookingPreview);
    document.getElementById('mgr-chairs-count').addEventListener('input', updateMgrBookingPreview);
    document.getElementById('mgr-sound-count').addEventListener('input', updateMgrBookingPreview);
    document.querySelectorAll('input[name="mgrWantsChairs"], input[name="mgrWantsSound"], input[name="mgrWantsPhotography"]').forEach((r) => {
      r.addEventListener('change', updateMgrBookingPreview);
    });

    // The submit button and the draft PDF button read the form through this builder,
    // so the downloaded file always matches the request that would be sent.
    function buildMgrBookingPayload() {
      const payload = {
        bookingType: mgrBookingMode,
        wantsPhotography: document.querySelector('input[name="mgrWantsPhotography"]:checked')?.value === 'yes',
        customerName: document.getElementById('mgr-customer-name').value.trim(),
        customerPhone: document.getElementById('mgr-customer-phone').value.trim(),
        customerEmail: document.getElementById('mgr-customer-email').value.trim(),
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
      return payload;
    }

    document.getElementById('mgr-create-booking-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = buildMgrBookingPayload();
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

    const mgrBookingPdfBtn = document.getElementById('mgr-booking-pdf-btn');
    if (mgrBookingPdfBtn) {
      mgrBookingPdfBtn.addEventListener('click', async () => {
        await downloadBookingDraftPdf(buildMgrBookingPayload(), mgrBookingPdfBtn);
      });
    }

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
    const editVenueBtn = document.getElementById('mgr-crm-edit-venue-btn');
    const newVenueBox = document.getElementById('mgr-crm-new-venue-box');
    const newVenueInput = document.getElementById('mgr-crm-new-venue-input');
    const saveVenueBtn = document.getElementById('mgr-crm-save-venue-btn');
    const cancelVenueBtn = document.getElementById('mgr-crm-cancel-venue-btn');
    const crmVenueSelect = document.getElementById('mgr-crm-workplace');
    let crmVenueMode = 'add';

    if (addVenueBtn && newVenueBox && newVenueInput) {
      addVenueBtn.addEventListener('click', () => {
        crmVenueMode = 'add';
        newVenueInput.value = '';
        newVenueBox.classList.remove('hidden');
        newVenueInput.focus();
      });
    }
    if (editVenueBtn && newVenueBox && newVenueInput && crmVenueSelect) {
      editVenueBtn.addEventListener('click', () => {
        crmVenueMode = 'edit';
        newVenueInput.value = crmVenueSelect.value || '';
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
          if (crmVenueMode === 'edit' && crmVenueSelect) {
            const oldName = crmVenueSelect.value;
            if (oldName && oldName !== val) {
              const option = Array.from(crmVenueSelect.options).find((o) => o.value === oldName);
              if (option) {
                option.value = val;
                option.textContent = val;
              }
              const safeList = Array.isArray(list) ? list : [];
              const at = safeList.indexOf(oldName);
              if (at >= 0) safeList.splice(at, 1);
              if (!safeList.includes(val)) safeList.push(val);
              localStorage.setItem(CRM_VENUES_KEY, JSON.stringify(safeList));
              crmVenueSelect.value = val;
              showToast('تم تعديل اسم المكان / القاعة.', 'success');
            } else {
              showToast('اسم المكان لم يتغير.', 'info');
            }
          } else {
            if (Array.isArray(list) && !list.includes(val)) {
              list.push(val);
              localStorage.setItem(CRM_VENUES_KEY, JSON.stringify(list));
            }
            ensureCrmWorkplaceOption(val);
            showToast('تمت إضافة المكان / القاعة الجديدة للقائمة.', 'success');
          }
        } catch (_err) {
          if (crmVenueMode !== 'edit') ensureCrmWorkplaceOption(val);
        }
        newVenueInput.value = '';
        newVenueBox.classList.add('hidden');
      });
    }

    // Client categories stay on their own list (English codes like Conferences),
    // separate from the Arabic offer categories.
    const CRM_CATEGORIES_KEY = 'layali_crm_client_categories_v1';
    const crmCategorySelect = document.getElementById('mgr-crm-category');
    const addCategoryBtn = document.getElementById('mgr-crm-add-category-btn');
    const editCategoryBtn = document.getElementById('mgr-crm-edit-category-btn');
    const categoryEditor = document.getElementById('mgr-crm-category-editor');
    const categoryInput = document.getElementById('mgr-crm-category-input');
    const saveCategoryBtn = document.getElementById('mgr-crm-save-category-btn');
    const cancelCategoryBtn = document.getElementById('mgr-crm-cancel-category-btn');
    let crmCategoryMode = 'add';

    function saveCrmCategories() {
      if (!crmCategorySelect) return;
      try {
        // keep the visible label with the stored code so the Arabic gloss survives a reload
        const list = Array.from(crmCategorySelect.options).map((o) => ({ v: o.value, l: o.textContent }));
        localStorage.setItem(CRM_CATEGORIES_KEY, JSON.stringify(list));
      } catch (_err) {
        // ignore
      }
    }

    function loadCrmCategories() {
      if (!crmCategorySelect) return;
      try {
        const raw = localStorage.getItem(CRM_CATEGORIES_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) return;
        const current = crmCategorySelect.value;
        const items = parsed
          .map((c) => {
            if (c && typeof c === 'object') {
              const value = String(c.v || '').trim();
              return { value, label: String(c.l || value).trim() || value };
            }
            const text = String(c || '').trim();
            return { value: text, label: text };
          })
          .filter((c) => c.value);
        if (items.length === 0) return;
        crmCategorySelect.innerHTML = items
          .map((c) => `<option value="${escapeHtml(c.value)}">${escapeHtml(c.label)}</option>`)
          .join('');
        if (current && Array.from(crmCategorySelect.options).some((o) => o.value === current)) {
          crmCategorySelect.value = current;
        }
      } catch (_err) {
        // ignore
      }
    }

    function ensureCrmCategoryOption(name) {
      if (!crmCategorySelect || !name) return;
      if (!Array.from(crmCategorySelect.options).some((o) => o.value === name)) {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        crmCategorySelect.appendChild(opt);
      }
      crmCategorySelect.value = name;
    }

    loadCrmCategories();

    function closeCrmCategoryEditor() {
      if (categoryEditor) categoryEditor.classList.add('hidden');
      if (categoryInput) categoryInput.value = '';
    }

    if (addCategoryBtn && categoryEditor && categoryInput) {
      addCategoryBtn.addEventListener('click', () => {
        crmCategoryMode = 'add';
        categoryInput.value = '';
        categoryEditor.classList.remove('hidden');
        categoryInput.focus();
      });
    }
    if (editCategoryBtn && categoryEditor && categoryInput && crmCategorySelect) {
      editCategoryBtn.addEventListener('click', () => {
        crmCategoryMode = 'edit';
        categoryInput.value = crmCategorySelect.value || '';
        categoryEditor.classList.remove('hidden');
        categoryInput.focus();
      });
    }
    if (cancelCategoryBtn) cancelCategoryBtn.addEventListener('click', closeCrmCategoryEditor);
    if (saveCategoryBtn && crmCategorySelect && categoryInput) {
      saveCategoryBtn.addEventListener('click', () => {
        const name = categoryInput.value.trim();
        if (!name) {
          showToast('يرجى كتابة اسم التصنيف.', 'error');
          return;
        }
        if (crmCategoryMode === 'edit') {
          const option = crmCategorySelect.options[crmCategorySelect.selectedIndex];
          if (option) {
            option.value = name;
            option.textContent = name;
          }
          crmCategorySelect.value = name;
          showToast('تم تعديل التصنيف.', 'success');
        } else {
          ensureCrmCategoryOption(name);
          showToast('تمت إضافة التصنيف.', 'success');
        }
        saveCrmCategories();
        closeCrmCategoryEditor();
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

    // -----------------------------------------------------------------------
    // Venue list («القاعة / الكافيه»): add, rename and delete the options the
    // manager keeps. A delete only hides a venue from the dropdowns; the
    // bookings and offers that already name it keep their text.
    // -----------------------------------------------------------------------
    const venueAddForm = document.getElementById('mgr-venue-add-form');
    const venuesListEl = document.getElementById('mgr-venues-list');
    const venueErrEl = document.getElementById('mgr-venue-error');
    let allVenues = [];

    function showVenueError(msg) {
      if (!venueErrEl) return;
      if (msg) {
        venueErrEl.textContent = msg;
        venueErrEl.classList.remove('hidden');
      } else {
        venueErrEl.textContent = '';
        venueErrEl.classList.add('hidden');
      }
    }

    async function refreshVenueSelects() {
      for (const id of ['mgr-custom-venue', 'mgr-offer-venue']) {
        const sel = document.getElementById(id);
        if (sel) await loadVenueOptions(sel);
      }
    }

    function renderVenues() {
      if (!venuesListEl) return;
      if (!allVenues.length) {
        venuesListEl.innerHTML = '<p class="muted">مفيش أماكن مضافة لسه.</p>';
        return;
      }
      venuesListEl.innerHTML = allVenues.map((v) => {
        const cap = Number(v.capacity) > 0 ? `${Number(v.capacity)} فرد` : 'السعة غير محددة';
        const prices = `${formatCurrency(Number(v.price_half) || 0)} نصف يوم · ${formatCurrency(Number(v.price_full) || 0)} يوم كامل`;
        return `
          <div class="card-subtle stack-sm" data-venue-id="${v.id}">
            <div class="row-between" style="gap:10px; flex-wrap:wrap;">
              <div>
                <strong>${escapeHtml(v.name)}</strong>
                ${v.is_active ? '' : '<span class="badge" style="margin-inline-start:6px;">محذوف</span>'}
                <div class="muted" style="font-size:0.82rem;">${escapeHtml(cap)} · ${escapeHtml(prices)}</div>
              </div>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" data-venue-edit="${v.id}">تعديل</button>
                ${v.is_active
                  ? `<button type="button" class="btn btn-danger btn-sm" data-venue-delete="${v.id}">حذف</button>`
                  : `<button type="button" class="btn btn-secondary btn-sm" data-venue-restore="${v.id}">إرجاع</button>`}
              </div>
            </div>
            <div class="form-grid hidden" data-venue-editor="${v.id}">
              <div class="form-group">
                <label class="form-label">اسم المكان / القاعة</label>
                <input class="form-control" data-venue-name="${v.id}" type="text" value="${escapeHtml(v.name)}">
              </div>
              <div class="form-group">
                <label class="form-label">السعة (فرد)</label>
                <input class="form-control tabular" data-venue-capacity="${v.id}" type="number" min="0" value="${v.capacity == null ? '' : Number(v.capacity)}">
              </div>
              <div class="form-group">
                <label class="form-label">سعر نصف اليوم (ج.م)</label>
                <input class="form-control tabular" data-venue-half="${v.id}" type="number" min="0" step="50" value="${Number(v.price_half) || 0}">
              </div>
              <div class="form-group">
                <label class="form-label">سعر اليوم الكامل (ج.م)</label>
                <input class="form-control tabular" data-venue-full="${v.id}" type="number" min="0" step="50" value="${Number(v.price_full) || 0}">
              </div>
              <div class="form-group" style="align-self:end; display:flex; gap:6px;">
                <button type="button" class="btn btn-primary btn-sm" data-venue-save="${v.id}">حفظ</button>
                <button type="button" class="btn btn-secondary btn-sm" data-venue-cancel="${v.id}">إلغاء</button>
              </div>
            </div>
          </div>`;
      }).join('');
    }

    async function loadVenuesAdmin() {
      if (!venuesListEl) return;
      try {
        const data = await api('/api/manager/venues');
        allVenues = Array.isArray(data.venues) ? data.venues : [];
      } catch (err) {
        venuesListEl.innerHTML = '';
        showVenueError(err.message);
        return;
      }
      showVenueError('');
      renderVenues();
    }

    if (venueAddForm) {
      venueAddForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        showVenueError('');
        const name = document.getElementById('mgr-venue-new-name').value.trim();
        const capacity = document.getElementById('mgr-venue-new-capacity').value.trim();
        const priceHalf = document.getElementById('mgr-venue-new-half').value.trim();
        const priceFull = document.getElementById('mgr-venue-new-full').value.trim();
        if (!name) return showVenueError('اكتب اسم المكان أو القاعة الأول.');
        try {
          await api('/api/manager/venues', { method: 'POST', body: { name, capacity, priceHalf, priceFull } });
          venueAddForm.reset();
          showToast('تمت إضافة المكان، وبقى ظاهر في كل قوائم الحجز.', 'success');
          await loadVenuesAdmin();
          await refreshVenueSelects();
        } catch (err) {
          showVenueError(err.message);
        }
      });
    }

    if (venuesListEl) {
      venuesListEl.addEventListener('click', async (ev) => {
        const target = ev.target.closest('button');
        if (!target) return;
        const editId = target.getAttribute('data-venue-edit');
        const saveId = target.getAttribute('data-venue-save');
        const cancelId = target.getAttribute('data-venue-cancel');
        const deleteId = target.getAttribute('data-venue-delete');
        const restoreId = target.getAttribute('data-venue-restore');
        const editor = (id) => venuesListEl.querySelector(`[data-venue-editor="${id}"]`);

        if (editId) {
          const box = editor(editId);
          if (box) box.classList.toggle('hidden');
          return;
        }
        if (cancelId) {
          const box = editor(cancelId);
          if (box) box.classList.add('hidden');
          return;
        }
        if (saveId) {
          const name = venuesListEl.querySelector(`[data-venue-name="${saveId}"]`).value.trim();
          const capacity = venuesListEl.querySelector(`[data-venue-capacity="${saveId}"]`).value.trim();
          const priceHalf = venuesListEl.querySelector(`[data-venue-half="${saveId}"]`).value.trim();
          const priceFull = venuesListEl.querySelector(`[data-venue-full="${saveId}"]`).value.trim();
          if (!name) return showVenueError('اكتب اسم المكان أو القاعة الأول.');
          try {
            await api(`/api/manager/venues/${saveId}`, { method: 'PATCH', body: { name, capacity, priceHalf, priceFull } });
            showToast('تم تعديل المكان.', 'success');
            showVenueError('');
            await loadVenuesAdmin();
            await refreshVenueSelects();
          } catch (err) {
            showVenueError(err.message);
          }
          return;
        }
        if (deleteId) {
          try {
            await api(`/api/manager/venues/${deleteId}`, { method: 'DELETE' });
            showToast('اتحذف من القوائم. الحجوزات القديمة زي ما هي.', 'success');
            showVenueError('');
            await loadVenuesAdmin();
            await refreshVenueSelects();
          } catch (err) {
            showVenueError(err.message);
          }
          return;
        }
        if (restoreId) {
          try {
            await api(`/api/manager/venues/${restoreId}`, { method: 'PATCH', body: { isActive: true } });
            showToast('رجع للقوائم تاني.', 'success');
            showVenueError('');
            await loadVenuesAdmin();
            await refreshVenueSelects();
          } catch (err) {
            showVenueError(err.message);
          }
        }
      });
      loadVenuesAdmin();
    }

    const accountAddToggle = document.getElementById('mgr-account-add-toggle');
    const accountForm = document.getElementById('mgr-account-form');
    const accountCancel = document.getElementById('mgr-account-cancel');
    if (accountAddToggle && accountForm) {
      accountAddToggle.addEventListener('click', () => accountForm.classList.toggle('hidden'));
    }
    if (accountCancel && accountForm) {
      accountCancel.addEventListener('click', () => accountForm.classList.add('hidden'));
    }
    if (accountForm) {
      accountForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('mgr-account-error');
        const showFormError = (msg) => {
          if (errEl) {
            errEl.textContent = msg;
            errEl.classList.remove('hidden');
          }
          showToast(msg, 'error');
        };
        if (errEl) {
          errEl.textContent = '';
          errEl.classList.add('hidden');
        }
        const nameValue = document.getElementById('mgr-account-name').value.trim();
        const phoneValue = document.getElementById('mgr-account-phone').value.trim();
        const emailValue = document.getElementById('mgr-account-email').value.trim();
        // The same rules sign-up uses (public/js/validators.js mirrors
        // services/validation.js); the server checks them again.
        const rules = window.LayaliValidate;
        if (rules && !rules.isValidFullName(nameValue)) return showFormError(rules.MESSAGES.name);
        if (rules && !rules.isValidPhone(phoneValue)) return showFormError(rules.MESSAGES.phone);
        if (rules && !rules.isValidEmail(emailValue)) return showFormError(rules.MESSAGES.email);
        try {
          await api('/api/manager/customers', {
            method: 'POST',
            body: {
              fullName: nameValue,
              phone: phoneValue,
              email: emailValue,
              password: document.getElementById('mgr-account-password').value
            }
          });
          showToast('تم إنشاء حساب العميل وملفه في الـ CRM.', 'success');
          accountForm.reset();
          accountForm.classList.add('hidden');
          await Promise.all([loadAccounts(), loadCustomers()]);
        } catch (err) {
          if (errEl) {
            errEl.textContent = err.message;
            errEl.classList.remove('hidden');
          }
          showToast(err.message, 'error');
        }
      });
    }

    const accountSearchBtn = document.getElementById('mgr-account-search-btn');
    const accountSearchInput = document.getElementById('mgr-account-search');
    if (accountSearchBtn) accountSearchBtn.addEventListener('click', () => loadAccounts());
    if (accountSearchInput) {
      accountSearchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          loadAccounts();
        }
      });
    }

    const remindersRefreshBtn = document.getElementById('mgr-reminders-refresh-btn');
    if (remindersRefreshBtn) remindersRefreshBtn.addEventListener('click', () => loadReminders());

    const customerSearchBtn = document.getElementById('mgr-customer-search-btn');
    const customerSearchInput = document.getElementById('mgr-customer-search');
    if (customerSearchBtn) customerSearchBtn.addEventListener('click', () => loadCustomers());
    if (customerSearchInput) {
      customerSearchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          loadCustomers();
        }
      });
    }
    const customerOrphansOnly = document.getElementById('mgr-customer-orphans-only');
    if (customerOrphansOnly) customerOrphansOnly.addEventListener('change', () => loadCustomers());
    const deleteOrphansBtn = document.getElementById('mgr-delete-orphans-btn');
    if (deleteOrphansBtn) {
      deleteOrphansBtn.addEventListener('click', async () => {
        try {
          const preview = await api('/api/crm/customers?orphansOnly=true&limit=100');
          const count = (preview.customers || []).length;
          if (!count) {
            showToast('لا توجد ملفات عملاء بدون حساب للحذف.', 'info');
            return;
          }
          const ok = await confirmDialog({
            danger: true,
            message: `سيتم حذف ${count} ملف عميل بدون حساب نهائياً مع بياناتهم غير المرتبطة بحساب دخول. هل تؤكد؟`
          });
          if (!ok) return;
          const result = await api('/api/crm/orphans', { method: 'DELETE' });
          showToast(`تم حذف ${result.deleted} ملفاً بدون حساب.`, 'info');
          await Promise.all([loadCustomers(), loadBookings({ append: false }), loadReminders()]);
        } catch (err) {
          showToast(crmDeleteErrorMessage(err, 'حذف ملفات العملاء بدون حساب'), 'error');
        }
      });
    }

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
          partner2: '',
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
    if (window.LayaliPasswordReset) window.LayaliPasswordReset.mount('mgr');

    function collectVisibilityFormState() {
      const payload = { staff: {}, client: {} };
      document.querySelectorAll('[data-vis-group][data-vis-key]').forEach((input) => {
        const g = input.getAttribute('data-vis-group');
        const k = input.getAttribute('data-vis-key');
        if (payload[g]) payload[g][k] = Boolean(input.checked);
      });
      return payload;
    }

    async function savePortalVisibilityPanel(payload) {
      const msgEl = document.getElementById('mgr-visibility-msg');
      const saveBtn = document.getElementById('mgr-visibility-save-btn');
      if (saveBtn) saveBtn.disabled = true;
      try {
        const res = await api('/api/manager/portal-visibility', {
          method: 'PUT',
          body: payload
        });
        const vis = (res && res.visibility) || payload;
        renderVisibilityGroup('mgr-visibility-staff-list', 'staff', vis.staff || {});
        renderVisibilityGroup('mgr-visibility-client-list', 'client', vis.client || {});
        if (msgEl) {
          msgEl.className = 'alert alert-success';
          msgEl.textContent = 'تم حفظ إعدادات الظهور وتطبيقها على الموظفين والعملاء.';
        }
        showToast('تم حفظ إعدادات الظهور بنجاح.', 'success');
      } catch (err) {
        if (msgEl) {
          msgEl.className = 'alert alert-error';
          msgEl.textContent = err.message || 'تعذر حفظ إعدادات الظهور.';
        }
        showToast(err.message || 'تعذر حفظ إعدادات الظهور.', 'error');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    }

    document.getElementById('mgr-visibility-save-btn')?.addEventListener('click', () => {
      savePortalVisibilityPanel(collectVisibilityFormState());
    });
    document.getElementById('mgr-visibility-reset-btn')?.addEventListener('click', () => {
      document.querySelectorAll('[data-vis-group][data-vis-key]').forEach((input) => {
        input.checked = true;
      });
      savePortalVisibilityPanel(collectVisibilityFormState());
    });
  });
})();
