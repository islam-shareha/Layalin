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
  let allEvents = [];
  let myCrmTasks = [];
  let staffCrmCalendarEvents = [];
  let crmNextCursor = null;
  let crmHasMore = false;
  let crmLoading = false;
  let crmRequestSeq = 0;
  let selectedCrmTaskId = null;
  let staffCalendarMonth = new Date();
  let activeFilter = 'all';
  let staffBookingMode = 'package';
  let selectedBookingId = null;
  let staffCustomPdfExtrasCtrl = null;
  let staffEmailCtrl = null;

  async function loadNotifications() {
    const container = document.getElementById('staff-notifications');
    try {
      const data = await api('/api/notifications');
      if (data.notifications.length === 0) {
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

  function renderTabs() {
    const defs = [
      { key: 'all', label: 'الكل' },
      { key: 'pending_manager', label: 'بانتظار القرار' },
      { key: 'approved', label: 'المعتمدة (إصدار QR)' },
      { key: 'rejected', label: 'المرفوضة' }
    ];
    const container = document.getElementById('staff-tabs');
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

  function renderGeneratorPanel() {
    const panel = document.getElementById('staff-generator-panel');
    const booking = allBookings.find((b) => Number(b.id) === Number(selectedBookingId));
    if (!booking) {
      panel.innerHTML = `<div class="muted">اختر حجزاً من القائمة لقبوله/رفضه أو لتوليد تذاكر الـ QR.</div>`;
      return;
    }

    const passesHtml = (booking.passes || []).length > 0
      ? booking.passes.map((p) => `
          <div class="pass-card">
            <div style="display:flex; align-items:center; gap:10px;">
              <img class="pass-thumb" src="/api/passes/${p.id}/qr.png" alt="QR">
              <div>
                <div style="font-weight:700;">${escapeHtml(p.guest_name)}</div>
                <div class="token-code">${escapeHtml(p.qr_token)}</div>
                <div class="muted tabular" style="font-size:0.8rem;">حالة المسح: ${p.scan_count > 0 ? `تم المسح (${p.scan_count})` : 'لم يُمسح بعد'}</div>
              </div>
            </div>
            <div style="display:flex; gap:6px;">
              <a class="btn btn-primary btn-sm" href="${escapeHtml(p.pdfUrl)}">تحميل PDF</a>
              <a class="btn btn-secondary btn-sm" href="${escapeHtml(p.pdfUrl)}?inline=1" target="_blank">عرض</a>
            </div>
          </div>
        `).join('')
      : `<div class="card-subtle muted">لم يتم توليد تذاكر QR لهذا الحجز بعد.</div>`;

    const decisionSection = `
      <div class="card-subtle stack-sm">
        <div class="form-group">
          <label class="form-label" for="staff-decision-note">قرار الموظف / ملاحظة (مطلوبة عند الرفض)</label>
          <input class="form-control" id="staff-decision-note" type="text" value="${escapeHtml(booking.manager_note || '')}" placeholder="اكتب ملاحظة أو سبب الرفض...">
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm staff-decide-btn" data-decision="approved">قبول الطلب</button>
          <button type="button" class="btn btn-danger btn-sm staff-decide-btn" data-decision="rejected">رفض الطلب</button>
        </div>
      </div>
    `;

    const qrSection = booking.status === 'approved'
      ? `
        <form id="generate-passes-form" class="stack-sm">
          <label class="form-label" for="guest-names-input">أسماء المدعوين (اكتب كل اسم في سطر مستقل لتوليد PDF خاص لكل مدعو)</label>
          <textarea class="form-control" id="guest-names-input" rows="4" required placeholder="أحمد علي&#10;سارة محمود&#10;كريم حسن"></textarea>
          <button type="submit" class="btn btn-gold btn-block">توليد أكواد QR وملفات PDF وإرسالها للعميل</button>
        </form>

        <div class="stack-sm">
          <strong class="tabular">التذاكر الصادرة (${(booking.passes || []).length})</strong>
          ${passesHtml}
        </div>
      `
      : `<div class="alert alert-info">يجب قبول الطلب أولاً لتتمكن من توليد تذاكر الـ QR.</div>`;

    panel.innerHTML = `
      <div class="stack-md">
        <div>
          <div class="row-between">
            ${statusBadge(booking.status)}
            <span class="cafe-highlight-badge">${escapeHtml(booking.venue_name)}</span>
          </div>
          <h2 class="card-title" style="margin:6px 0 2px;">${escapeHtml(booking.party_title)}</h2>
          <div class="muted tabular" style="font-size:0.86rem;">
            ${escapeHtml(booking.booking_code)} · العميل: ${escapeHtml(booking.customer_name)} (${escapeHtml(booking.customer_phone || '')}) · ${formatCurrency(booking.total_price)}
          </div>
          ${booking.customer_notes ? `<div class="muted" style="font-size:0.84rem; margin-top:4px;">${escapeHtml(booking.customer_notes)}</div>` : ''}
          <div style="margin-top:8px;">
            <a class="btn btn-secondary btn-sm" href="/api/bookings/${booking.id}/summary-pdf">ملخص PDF إنجليزي</a>
          </div>
        </div>

        ${decisionSection}
        ${qrSection}
      </div>
    `;

    panel.querySelectorAll('.staff-decide-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const decision = btn.getAttribute('data-decision');
        const note = document.getElementById('staff-decision-note').value;
        try {
          await api(`/api/staff/bookings/${booking.id}/decision`, {
            method: 'POST',
            body: { decision, note }
          });
          showToast(
            decision === 'approved' ? 'تم قبول الطلب وإشعار العميل والمدير.' : 'تم رفض الطلب وإشعار العميل والمدير.',
            decision === 'approved' ? 'success' : 'info'
          );
          await loadBookings();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    const genForm = document.getElementById('generate-passes-form');
    if (genForm) {
      genForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const raw = document.getElementById('guest-names-input').value;
        const guestNames = raw
          .split(/\r?\n|,|،/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0);

        if (guestNames.length === 0) {
          showToast('أدخل اسماً واحداً على الأقل.', 'error');
          return;
        }

        const submitBtn = genForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const res = await api(`/api/staff/bookings/${booking.id}/passes`, {
            method: 'POST',
            body: { guestNames }
          });
          showToast(`تم توليد ${res.passes.length} ملف QR PDF وإخطار العميل.`, 'success');
          await loadBookings();
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
  }

  function renderBookingsList() {
    renderTabs();
    const list = allBookings;
    const listEl = document.getElementById('staff-bookings-list');
    if (list.length === 0) {
      listEl.innerHTML = `<div class="card muted">لا توجد حجوزات في هذا القسم حالياً.</div>`;
      if (renderLoadMoreControl) renderLoadMoreControl('staff-bookings-pagination', { hasMore: false });
      renderGeneratorPanel();
      return;
    }

    if (!selectedBookingId || !list.some((b) => Number(b.id) === Number(selectedBookingId))) {
      selectedBookingId = Number(list[0].id);
    }

    listEl.innerHTML = list.map((b) => `
      <article class="order-item clickable ${Number(b.id) === Number(selectedBookingId) ? 'selected' : ''}" data-booking-id="${b.id}">
        <div class="row-between">
          <strong>${escapeHtml(b.party_title)}</strong>
          ${statusBadge(b.status)}
        </div>
        <div class="row-between" style="margin-top:6px;">
          <span class="cafe-highlight-badge">${escapeHtml(b.venue_name)}</span>
          <span class="badge badge-approved tabular">${(b.passes || []).length} QR PDF</span>
        </div>
        <div class="muted tabular" style="font-size:0.86rem; margin-top:4px;">
          ${escapeHtml(b.booking_code)} · العميل: ${escapeHtml(b.customer_name)} · ${escapeHtml(b.requested_date)}
        </div>
      </article>
    `).join('');

    listEl.querySelectorAll('.order-item').forEach((card) => {
      card.addEventListener('click', () => {
        selectedBookingId = Number(card.getAttribute('data-booking-id'));
        renderBookingsList();
      });
    });

    if (renderLoadMoreControl) {
      renderLoadMoreControl('staff-bookings-pagination', {
        hasMore: bookingsHasMore,
        isLoading: bookingsLoading,
        onLoadMore: () => loadBookings({ append: true })
      });
    }

    renderGeneratorPanel();
  }

  async function loadBookings(opts) {
    const append = Boolean(opts && opts.append);
    if (append && (!bookingsHasMore || !bookingsNextCursor || bookingsLoading)) return;
    const reqSeq = ++bookingsRequestSeq;
    bookingsLoading = true;
    if (append && renderLoadMoreControl) {
      renderLoadMoreControl('staff-bookings-pagination', { hasMore: bookingsHasMore, isLoading: true });
    }
    try {
      const params = new URLSearchParams();
      if (activeFilter && activeFilter !== 'all') params.set('status', activeFilter);
      if (append && bookingsNextCursor) params.set('cursor', bookingsNextCursor);
      const qs = params.toString();
      const data = await api(`/api/staff/bookings${qs ? `?${qs}` : ''}`);
      if (reqSeq !== bookingsRequestSeq) return;
      const incoming = data.bookings || [];
      allBookings = append ? [...allBookings, ...incoming] : incoming;
      bookingsNextCursor = data.pagination ? data.pagination.nextCursor : null;
      bookingsHasMore = Boolean(data.pagination && data.pagination.hasMore);
      bookingsLoading = false;
      renderBookingsList();
    } catch (err) {
      if (reqSeq !== bookingsRequestSeq) return;
      bookingsLoading = false;
      showToast(err.message, 'error');
      renderBookingsList();
    }
  }

  function updateStaffBookingPreview() {
    const priceEl = document.getElementById('staff-booking-price-preview');
    const wantsPhotography = document.querySelector('input[name="staffWantsPhotography"]:checked')?.value === 'yes';
    const photoLabel = document.getElementById('staff-photo-price-label');

    if (staffBookingMode === 'package') {
      const evId = Number(document.getElementById('staff-event-select').value);
      const ev = allEvents.find((e) => Number(e.id) === evId);
      const photoUnit = ev && ev.photography_price != null ? Number(ev.photography_price) : PHOTOGRAPHY_DEFAULT_PRICE;
      if (photoLabel) photoLabel.textContent = `(+${formatCurrency(photoUnit)})`;
      const basePrice = ev ? Number(ev.price) : 0;
      priceEl.textContent = formatCurrency(basePrice + (wantsPhotography ? photoUnit : 0));
      const previewImg = document.getElementById('staff-selected-pkg-img');
      const previewTitle = document.getElementById('staff-selected-pkg-title');
      const previewMeta = document.getElementById('staff-selected-pkg-meta');
      if (ev && previewImg && previewTitle && previewMeta) {
        previewImg.src = ev.image_url || '/images/pkg-royal-wedding.jpg';
        previewImg.alt = ev.title;
        previewTitle.textContent = ev.title;
        const chairsLabel = ev.chairs_count > 0 ? ` · ${ev.chairs_count} كرسي` : '';
        previewMeta.textContent = `${ev.venue_name} — ${formatCurrency(ev.price)}${chairsLabel}`;
      }
      document.querySelectorAll('#staff-package-visual-grid .pkg-visual-card').forEach((card) => {
        card.classList.toggle('active', Number(card.dataset.eventId) === evId);
      });
      return;
    }
    const venue = document.getElementById('staff-custom-venue').value || 'Alegria';
    const wantsChairs = document.querySelector('input[name="staffWantsChairs"]:checked')?.value === 'yes';
    const chairStyle = document.getElementById('staff-chair-style').value;
    const chairsCount = wantsChairs ? Math.max(1, Number(document.getElementById('staff-chairs-count').value || 1)) : 0;
    const wantsSound = document.querySelector('input[name="staffWantsSound"]:checked')?.value === 'yes';
    const soundCount = wantsSound ? Math.max(1, Number(document.getElementById('staff-sound-count').value || 1)) : 0;

    document.getElementById('staff-chairs-details').classList.toggle('hidden', !wantsChairs);
    document.getElementById('staff-sound-details').classList.toggle('hidden', !wantsSound);

    const venueMeta = CUSTOM_VENUE_META[venue] || CUSTOM_VENUE_META.Alegria;
    const chairMeta = CHAIR_STYLE_META[chairStyle] || CHAIR_STYLE_META['كراسي شيفاري ذهبي'];
    const guestsCount = Number(document.getElementById('staff-guest-count')?.value || 40);
    const pdfExtras = staffCustomPdfExtrasCtrl ? staffCustomPdfExtrasCtrl.getState(venue, guestsCount) : null;
    const baseVenuePrice = pdfExtras && pdfExtras.venuePriceOverride != null ? pdfExtras.venuePriceOverride : venueMeta.price;
    document.getElementById('staff-custom-venue-img').src = (pdfExtras && pdfExtras.venueImageOverride) || venueMeta.image;
    document.getElementById('staff-venue-name-overlay').textContent = venue;
    const chairImg = document.getElementById('staff-chair-style-img');
    const chairOverlay = document.getElementById('staff-chair-style-name-overlay');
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

  function setStaffBookingMode(mode) {
    const validMode = mode === 'custom' || mode === 'offer' ? mode : 'package';
    staffBookingMode = validMode === 'offer' ? 'package' : validMode;
    const isOffer = validMode === 'offer';
    const isCustom = validMode === 'custom';
    document.getElementById('staff-mode-pkg-btn').classList.toggle('active', validMode === 'package');
    document.getElementById('staff-mode-custom-btn').classList.toggle('active', isCustom);
    document.getElementById('staff-mode-offer-btn').classList.toggle('active', isOffer);
    document.getElementById('staff-create-booking-form').classList.toggle('hidden', isOffer);
    document.getElementById('staff-offer-form').classList.toggle('hidden', !isOffer);
    document.getElementById('staff-package-select-group').classList.toggle('hidden', isCustom);
    document.getElementById('staff-custom-options').classList.toggle('hidden', !isCustom);
    if (!isOffer) updateStaffBookingPreview();
  }

  async function loadEvents() {
    try {
      allEvents = await fetchAllEvents();
      const sel = document.getElementById('staff-event-select');
      sel.innerHTML = allEvents.map((ev) => `
        <option value="${ev.id}">${escapeHtml(ev.title)} — ${escapeHtml(ev.venue_name)} (${formatCurrency(ev.price)})</option>
      `).join('');
      const visualGrid = document.getElementById('staff-package-visual-grid');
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
            updateStaffBookingPreview();
          });
        });
      }
      updateStaffBookingPreview();
    } catch (_err) {
      // ignore
    }
  }

  // ---------------------------------------------------------------------
  // Today's reminders for this staff member (day-before event, follow-ups)
  // ---------------------------------------------------------------------
  const STAFF_REMINDER_LABEL = {
    pre_event: 'قبل الحفلة بيوم',
    post_event: 'متابعة بعد الحفلة',
    deposit_due: 'تحصيل العربون',
    follow_up: 'متابعة CRM'
  };

  async function loadStaffReminders() {
    const el = document.getElementById('staff-reminders-due');
    if (!el) return;
    try {
      const data = await api('/api/crm/reminders');
      const due = (data.due || []).slice(0, 20);
      if (!due.length) {
        el.innerHTML = '<div class="card-subtle muted">لا توجد تنبيهات مستحقة اليوم.</div>';
        return;
      }
      el.innerHTML = due.map((r) => `
        <article class="card-subtle stack-sm" data-reminder-id="${r.id}" style="border-inline-start:3px solid var(--accent-primary);">
          <div class="row-between">
            <div>
              <span class="badge badge-staff">${escapeHtml(STAFF_REMINDER_LABEL[r.kind] || r.kind)}</span>
              <strong style="margin-inline-start:8px;">${escapeHtml(r.title)}</strong>
            </div>
            <span class="muted tabular" style="font-size:0.82rem;">${formatDateTime(r.due_at)}</span>
          </div>
          <div class="muted" style="font-size:0.88rem;">${escapeHtml(r.body || '')}</div>
          <div class="row-between">
            <span class="muted tabular" style="font-size:0.82rem;">${escapeHtml(r.customer_phone || '')}</span>
            <button type="button" class="btn btn-primary btn-xs staff-reminder-done-btn" data-reminder-id="${r.id}">تم</button>
          </div>
        </article>
      `).join('');
      el.querySelectorAll('.staff-reminder-done-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await api(`/api/crm/reminders/${btn.getAttribute('data-reminder-id')}`, { method: 'PATCH', body: { status: 'done' } });
            showToast('تم إغلاق التنبيه.', 'success');
            await loadStaffReminders();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    } catch (err) {
      el.innerHTML = `<div class="card-subtle muted">${escapeHtml(err.message)}</div>`;
    }
  }

  // Read-only deposit / balance line for the booking behind a CRM task.
  async function renderTaskBookingBalance(bookingId) {
    const box = document.getElementById('staff-task-balance');
    if (!box || !bookingId) return;
    try {
      const data = await api(`/api/bookings/${bookingId}/payments`);
      const b = data.balance || {};
      box.innerHTML = `
        <div class="card-subtle" style="padding:10px 12px;">
          <div class="row-between">
            <strong>التحصيل</strong>
            <span class="muted tabular" style="font-size:0.8rem;">${escapeHtml((data.booking && data.booking.booking_code) || '')}</span>
          </div>
          <div class="tabular" style="font-size:0.85rem; margin-top:4px;">
            الإجمالي: ${formatCurrency(b.total)} · المدفوع: ${formatCurrency(b.paid)} ·
            <strong style="color:var(--accent-primary);">المتبقي: ${formatCurrency(b.remaining)}</strong>
          </div>
          ${b.deposit_required ? `<div class="muted tabular" style="font-size:0.8rem;">العربون المطلوب: ${formatCurrency(b.deposit_required)}</div>` : ''}
        </div>`;
    } catch (_err) {
      box.innerHTML = '';
    }
  }

  function renderStaffTaskDetailPanel() {
    const panel = document.getElementById('staff-task-detail-panel');
    if (!panel) return;
    const t = myCrmTasks.find((x) => Number(x.id) === Number(selectedCrmTaskId))
      || staffCrmCalendarEvents.find((x) => Number(x.id) === Number(selectedCrmTaskId));
    if (!t) {
      panel.innerHTML = `<div class="muted">اختر مهمة من التقويم أو جدول الـ CRM لعرض تفاصيل العميل وتحديث التقدم.</div>`;
      return;
    }

    const { crmStatusBadge, crmPriorityBadge } = window.LayaliCRM || {};
    panel.innerHTML = `
      <div class="stack-sm">
        <div class="row-between">
          <span class="tabular token-code">${escapeHtml(t.customer_code)}</span>
          ${crmStatusBadge ? crmStatusBadge(t.status) : ''}
        </div>
        <h3 style="margin:2px 0;">${escapeHtml(t.customer_name)}</h3>
        <div class="muted" style="font-size:0.85rem;">
          <strong>الهاتف:</strong> <span class="tabular">${escapeHtml(t.contact_number || 'غير مسجل')}</span> ·
          <strong>المنطقة:</strong> ${escapeHtml(t.area)}
        </div>
        <div class="muted" style="font-size:0.85rem;">
          <strong>المكان:</strong> ${escapeHtml(t.workplace || '-')} · <strong>التصنيف:</strong> ${escapeHtml(t.category || '-')}
        </div>
        <div class="card-subtle" style="padding:10px 12px;">
          <div class="row-between">
            <strong>المهمة المطلوبة (Next Move):</strong>
            ${crmPriorityBadge ? crmPriorityBadge(t.priority) : ''}
          </div>
          <div style="margin-top:4px;">${escapeHtml(t.next_move)}</div>
          <div class="muted tabular" style="font-size:0.82rem; margin-top:6px;">
            الموعد: ${escapeHtml(t.scheduled_date || '-')} ${t.scheduled_time ? `(${escapeHtml(t.scheduled_time)})` : ''}
          </div>
        </div>
        ${(t.partner_1 || t.partner_2) ? `
          <div class="muted" style="font-size:0.82rem;">
            <strong>المراجع / التجهيزات:</strong> ${escapeHtml([t.partner_1, t.partner_2].filter(Boolean).join(' · '))}
          </div>` : ''}

        <div id="staff-task-balance"></div>

        <form id="staff-crm-update-form" class="stack-sm">
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="staff-crm-status-input">حالة التنفيذ</label>
              <select class="form-control" id="staff-crm-status-input">
                <option value="pending" ${t.status === 'pending' ? 'selected' : ''}>مجدول / قيد الانتظار</option>
                <option value="in_progress" ${t.status === 'in_progress' ? 'selected' : ''}>جاري التنفيذ</option>
                <option value="completed" ${t.status === 'completed' ? 'selected' : ''}>تم التنفيذ</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="staff-crm-meetings-input">عدد المقابلات</label>
              <input class="form-control tabular" id="staff-crm-meetings-input" type="number" min="0" value="${Number(t.meetings_count || 0)}">
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="staff-crm-comment-input">تقرير / آخر تعليق (Last Comment)</label>
            <textarea class="form-control" id="staff-crm-comment-input" rows="3" placeholder="اكتب ما تم مع العميل...">${escapeHtml(t.last_comment || '')}</textarea>
          </div>

          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="staff-crm-week-num">تسجيل في جدول الأسبوع</label>
              <select class="form-control" id="staff-crm-week-num">
                <option value="">بدون تحديث أسبوعي</option>
                <option value="w1">Week 1</option>
                <option value="w2">Week 2</option>
                <option value="w3">Week 3</option>
                <option value="w4">Week 4</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="staff-crm-week-day">اليوم واللون</label>
              <div style="display:flex; gap:6px;">
                <select class="form-control" id="staff-crm-week-day" style="flex:1;">
                  <option value="S1">S</option>
                  <option value="S2">S</option>
                  <option value="M">M</option>
                  <option value="T">T</option>
                  <option value="W">W</option>
                  <option value="R">R</option>
                  <option value="F">F</option>
                </select>
                <select class="form-control" id="staff-crm-week-color" style="flex:1;">
                  <option value="green">أخضر (تم)</option>
                  <option value="blue">أزرق (متابعة)</option>
                  <option value="red">أحمر (عاجل)</option>
                </select>
              </div>
            </div>
          </div>

          <button type="submit" class="btn btn-primary btn-block">حفظ التحديث وإشعار المدير</button>
        </form>
      </div>
    `;

    if (t.booking_id) renderTaskBookingBalance(t.booking_id);

    const updForm = document.getElementById('staff-crm-update-form');
    if (updForm) {
      updForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const weekNum = document.getElementById('staff-crm-week-num').value;
        const weekDay = document.getElementById('staff-crm-week-day').value;
        const weekColor = document.getElementById('staff-crm-week-color').value;
        const nextWeekSchedule = Object.assign({}, t.week_schedule || {});
        if (weekNum && weekDay) {
          nextWeekSchedule[`${weekNum}_${weekDay}`] = {
            time: t.scheduled_time || 'تم',
            color: weekColor
          };
        }

        try {
          await api(`/api/crm/tasks/${t.id}/staff-update`, {
            method: 'PATCH',
            body: {
              status: document.getElementById('staff-crm-status-input').value,
              meetingsCount: Number(document.getElementById('staff-crm-meetings-input').value || 0),
              lastComment: document.getElementById('staff-crm-comment-input').value.trim(),
              weekSchedule: nextWeekSchedule
            }
          });
          showToast('تم تحديث المهمة وإرسال إشعار للمدير.', 'success');
          await loadStaffCrmTasks();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  }

  function renderStaffCrmWorkspace() {
    const calTasks = staffCrmCalendarEvents.length > 0 ? staffCrmCalendarEvents : myCrmTasks;
    if (!selectedCrmTaskId || (!myCrmTasks.some((t) => Number(t.id) === Number(selectedCrmTaskId)) && !calTasks.some((t) => Number(t.id) === Number(selectedCrmTaskId)))) {
      selectedCrmTaskId = myCrmTasks.length > 0 ? Number(myCrmTasks[0].id) : null;
    }

    const wrap = document.getElementById('staff-crm-table-wrap');
    if (wrap && window.LayaliCRM) {
      wrap.innerHTML = window.LayaliCRM.renderCrmXlsxTable({
        tasks: myCrmTasks,
        isManager: false
      });
      wrap.querySelectorAll('.crm-staff-open-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedCrmTaskId = Number(btn.getAttribute('data-task-id'));
          renderStaffTaskDetailPanel();
          document.getElementById('staff-task-detail-panel').scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      });
    }

    if (renderLoadMoreControl) {
      renderLoadMoreControl('staff-crm-pagination', {
        hasMore: crmHasMore,
        isLoading: crmLoading,
        onLoadMore: () => loadStaffCrmTasks({ append: true })
      });
    }

    if (window.LayaliCRM) {
      window.LayaliCRM.renderOperationsCalendar({
        containerId: 'staff-operations-calendar',
        tasks: calTasks,
        currentMonthDate: staffCalendarMonth,
        onMonthChange: (nextDate) => {
          staffCalendarMonth = nextDate;
          renderStaffCrmWorkspace();
        },
        onSelectTask: (taskId) => {
          selectedCrmTaskId = Number(taskId);
          renderStaffTaskDetailPanel();
        }
      });
    }

    renderStaffTaskDetailPanel();
  }

  async function loadStaffCrmTasks(opts) {
    const append = Boolean(opts && opts.append);
    if (append && (!crmHasMore || !crmNextCursor || crmLoading)) return;
    const reqSeq = ++crmRequestSeq;
    crmLoading = true;
    if (append && renderLoadMoreControl) {
      renderLoadMoreControl('staff-crm-pagination', { hasMore: crmHasMore, isLoading: true });
    }
    try {
      const qs = append && crmNextCursor ? `?cursor=${encodeURIComponent(crmNextCursor)}` : '';
      const data = await api(`/api/crm/tasks${qs}`);
      if (reqSeq !== crmRequestSeq) return;
      const incoming = data.tasks || [];
      myCrmTasks = append ? [...myCrmTasks, ...incoming] : incoming;
      crmNextCursor = data.pagination ? data.pagination.nextCursor : null;
      crmHasMore = Boolean(data.pagination && data.pagination.hasMore);
      if (!append) {
        if (Array.isArray(data.calendarEvents)) staffCrmCalendarEvents = data.calendarEvents;
        if (data.manager && document.getElementById('staff-crm-manager-name')) {
          document.getElementById('staff-crm-manager-name').textContent = data.manager.full_name || data.manager.username;
        }
      }
      crmLoading = false;
      renderStaffCrmWorkspace();
    } catch (_err) {
      if (reqSeq !== crmRequestSeq) return;
      crmLoading = false;
    }
  }

  function showWorkspace(user) {
    document.getElementById('staff-login-gate').classList.add('hidden');
    document.getElementById('staff-workspace').classList.remove('hidden');
    document.getElementById('staff-nav-session').classList.remove('hidden');
    document.getElementById('staff-user-label').textContent = user.full_name || user.username;
    const agentEl = document.getElementById('staff-crm-agent-name');
    if (agentEl) agentEl.textContent = user.full_name || user.username;
    loadNotifications();
    loadBookings();
    loadEvents();
    loadStaffCrmTasks();
    loadStaffReminders();
    if (staffEmailCtrl) staffEmailCtrl.loadEmailData();
  }

  function showLoginGate() {
    document.getElementById('staff-workspace').classList.add('hidden');
    document.getElementById('staff-nav-session').classList.add('hidden');
    document.getElementById('staff-login-gate').classList.remove('hidden');
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const scanner = window.LayaliUI.initQrScanner();
    try {
      const me = await api('/api/auth/me');
      if (me.user && (me.user.role === 'staff' || me.user.role === 'manager')) {
        showWorkspace(me.user);
      } else {
        showLoginGate();
      }
    } catch (_err) {
      showLoginGate();
    }

    document.getElementById('staff-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('staff-login-error');
      errEl.classList.add('hidden');
      try {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: {
            username: document.getElementById('staff-username').value,
            password: document.getElementById('staff-password').value,
            expectedRole: 'staff'
          }
        });
        showWorkspace(res.user);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });

    document.getElementById('staff-logout-btn').addEventListener('click', async () => {
      scanner.stopCamera();
      await api('/api/auth/logout', { method: 'POST' });
      showLoginGate();
    });

    document.querySelectorAll('[data-staff-half]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-staff-half');
        document.querySelectorAll('[data-staff-half]').forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('staff-half-ops')?.classList.toggle('hidden', target !== 'ops');
        document.getElementById('staff-half-crm')?.classList.toggle('hidden', target !== 'crm');
      });
    });

    document.getElementById('staff-refresh-btn').addEventListener('click', () => {
      loadNotifications();
      loadBookings();
      loadStaffCrmTasks();
    });

    const staffRemindersRefreshBtn = document.getElementById('staff-reminders-refresh-btn');
    if (staffRemindersRefreshBtn) staffRemindersRefreshBtn.addEventListener('click', () => loadStaffReminders());

    const staffCrmRefreshBtn = document.getElementById('staff-crm-refresh-btn');
    if (staffCrmRefreshBtn) staffCrmRefreshBtn.addEventListener('click', () => loadStaffCrmTasks({ append: false }));

    document.getElementById('staff-mark-read-btn').addEventListener('click', async () => {
      await api('/api/notifications/read-all', { method: 'POST' });
      loadNotifications();
    });

    document.getElementById('staff-mode-pkg-btn').addEventListener('click', () => setStaffBookingMode('package'));
    document.getElementById('staff-mode-custom-btn').addEventListener('click', () => setStaffBookingMode('custom'));
    document.getElementById('staff-mode-offer-btn').addEventListener('click', () => {
      if (offerCtrl) offerCtrl.resetToCreate();
      setStaffBookingMode('offer');
    });
    const offerCtrl = initPackageOfferForm({
      prefix: 'staff',
      onCreated: async (ev) => {
        await loadEvents();
        if (ev && ev.id) {
          document.getElementById('staff-event-select').value = String(ev.id);
        }
        setStaffBookingMode('package');
      },
      onCancelEdit: () => setStaffBookingMode('package')
    });
    if (window.LayaliCRM && window.LayaliCRM.initPdfEventPresetBuilder) {
      window.LayaliCRM.initPdfEventPresetBuilder('staff');
    }
    if (window.LayaliCRM && window.LayaliCRM.mountCustomPdfExtras) {
      staffCustomPdfExtrasCtrl = window.LayaliCRM.mountCustomPdfExtras({
        containerId: 'staff-custom-pdf-extras',
        prefix: 'staff',
        onChange: updateStaffBookingPreview
      });
    }
    if (initEmailSenderPanel) {
      staffEmailCtrl = initEmailSenderPanel('staff');
    }
    document.getElementById('staff-guest-count').addEventListener('input', updateStaffBookingPreview);
    document.getElementById('staff-edit-pkg-btn').addEventListener('click', () => {
      const evId = Number(document.getElementById('staff-event-select').value);
      const ev = allEvents.find((e) => Number(e.id) === evId);
      if (ev && offerCtrl) {
        offerCtrl.startEdit(ev);
        setStaffBookingMode('offer');
      }
    });
    document.getElementById('staff-delete-pkg-btn').addEventListener('click', async () => {
      const evId = Number(document.getElementById('staff-event-select').value);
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
    document.getElementById('staff-event-select').addEventListener('change', updateStaffBookingPreview);
    document.getElementById('staff-custom-venue').addEventListener('change', updateStaffBookingPreview);
    document.getElementById('staff-chair-style').addEventListener('change', updateStaffBookingPreview);
    document.getElementById('staff-chairs-count').addEventListener('input', updateStaffBookingPreview);
    document.getElementById('staff-sound-count').addEventListener('input', updateStaffBookingPreview);
    document.querySelectorAll('input[name="staffWantsChairs"], input[name="staffWantsSound"], input[name="staffWantsPhotography"]').forEach((r) => {
      r.addEventListener('change', updateStaffBookingPreview);
    });

    document.getElementById('staff-create-booking-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        bookingType: staffBookingMode,
        wantsPhotography: document.querySelector('input[name="staffWantsPhotography"]:checked')?.value === 'yes',
        customerName: document.getElementById('staff-customer-name').value.trim(),
        customerPhone: document.getElementById('staff-customer-phone').value.trim(),
        partyTitle: document.getElementById('staff-party-title').value.trim(),
        requestedDate: document.getElementById('staff-requested-date').value,
        guestCount: Number(document.getElementById('staff-guest-count').value),
        customerNotes: document.getElementById('staff-booking-notes').value.trim()
      };
      if (staffBookingMode === 'package') {
        payload.eventId = Number(document.getElementById('staff-event-select').value);
      } else {
        payload.customVenue = document.getElementById('staff-custom-venue').value;
        if (staffCustomPdfExtrasCtrl) {
          const extras = staffCustomPdfExtrasCtrl.getState(payload.customVenue, payload.guestCount);
          payload.customDurationPackage = extras.customDurationPackage;
          payload.customCoffeeBreakId = extras.customCoffeeBreakId;
          payload.customMealId = extras.customMealId;
          payload.customEquipmentIds = extras.customEquipmentIds;
        }
        payload.wantsChairs = document.querySelector('input[name="staffWantsChairs"]:checked')?.value === 'yes';
        payload.chairStyle = document.getElementById('staff-chair-style').value;
        payload.chairsCount = Number(document.getElementById('staff-chairs-count').value || 0);
        payload.wantsSoundSystem = document.querySelector('input[name="staffWantsSound"]:checked')?.value === 'yes';
        payload.soundSystemCount = Number(document.getElementById('staff-sound-count').value || 0);
      }
      try {
        const res = await api('/api/staff/bookings', { method: 'POST', body: payload });
        showToast(`تم إرسال طلب الحجز (${res.booking.booking_code}) وإخطار المدير.`, 'success');
        if (res.booking && res.booking.id && triggerPdfDownload) {
          triggerPdfDownload(`/api/bookings/${res.booking.id}/summary-pdf`, `layalin-booking-${res.booking.booking_code}.pdf`);
        }
        document.getElementById('staff-create-booking-form').reset();
        setStaffBookingMode('package');
        await loadBookings();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
})();
