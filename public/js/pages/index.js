(function () {
  'use strict';

  const { escapeHtml, formatCurrency, formatDateTime, statusBadge, showToast, api, triggerPdfDownload, renderLoadMoreControl } = window.LayaliUI;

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

  let eventsList = [];
  let eventsNextCursor = null;
  let eventsHasMore = false;
  let eventsLoading = false;
  let eventsRequestSeq = 0;
  let activeCategoryFilter = 'all';
  let activeSearchQuery = '';
  let selectedEventId = null;
  let customPdfExtrasCtrl = null;
  let bookingMode = 'package';
  let currentUser = null;
  let pendingBookingPayload = null;
  let notifPollTimer = null;

  let myBookingsList = [];
  let myBookingsNextCursor = null;
  let myBookingsHasMore = false;
  let myBookingsLoading = false;

  let myNotificationsList = [];
  let notifsNextCursor = null;
  let notifsHasMore = false;
  let notifsLoading = false;

  function showSection(sectionId) {
    ['events-view', 'bookings-view'].forEach((id) => {
      document.getElementById(id).classList.toggle('hidden', id !== sectionId);
    });
    document.querySelectorAll('[data-section]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-section') === sectionId);
    });
    if (sectionId === 'bookings-view' && currentUser) {
      loadMyBookings();
      loadNotifications();
    }
  }

  function updateAuthUI() {
    const isCustomer = currentUser && currentUser.role === 'customer';
    document.getElementById('nav-login-btn').classList.toggle('hidden', Boolean(isCustomer));
    document.getElementById('nav-user-chip').classList.toggle('hidden', !isCustomer);
    document.getElementById('nav-bookings-btn').classList.toggle('hidden', !isCustomer);

    if (isCustomer) {
      document.getElementById('nav-username-label').textContent = currentUser.full_name || currentUser.username;
      loadNotifications();
      if (!notifPollTimer) {
        notifPollTimer = setInterval(() => {
          if (currentUser) loadNotifications({ poll: true });
        }, 12000);
      }
    } else {
      if (notifPollTimer) {
        clearInterval(notifPollTimer);
        notifPollTimer = null;
      }
      showSection('events-view');
    }
  }

  function getCustomBookingState() {
    const customVenue = document.getElementById('custom-venue').value || 'Alegria';
    const wantsChairs = document.querySelector('input[name="wantsChairs"]:checked')?.value === 'yes';
    const chairStyle = document.getElementById('chair-style').value;
    const chairsCount = wantsChairs ? Math.max(1, Number(document.getElementById('chairs-count').value || 1)) : 0;
    const wantsSoundSystem = document.querySelector('input[name="wantsSound"]:checked')?.value === 'yes';
    const soundSystemCount = wantsSoundSystem ? Math.max(1, Number(document.getElementById('sound-count').value || 1)) : 0;
    const wantsPhotography = document.querySelector('input[name="wantsPhotography"]:checked')?.value === 'yes';

    const venueMeta = CUSTOM_VENUE_META[customVenue] || CUSTOM_VENUE_META.Alegria;
    const chairMeta = CHAIR_STYLE_META[chairStyle] || CHAIR_STYLE_META['كراسي شيفاري ذهبي'];
    const chairUnit = chairMeta.price;
    const guestsCount = Number(document.getElementById('booking-guests')?.value || 40);
    const pdfExtras = customPdfExtrasCtrl ? customPdfExtrasCtrl.getState(customVenue, guestsCount) : null;
    const baseVenuePrice = pdfExtras && pdfExtras.venuePriceOverride != null ? pdfExtras.venuePriceOverride : venueMeta.price;
    const venueImage = (pdfExtras && pdfExtras.venueImageOverride) || venueMeta.image;
    const totalPrice =
      baseVenuePrice +
      (pdfExtras ? pdfExtras.extrasPrice : 0) +
      (wantsChairs ? chairsCount * chairUnit : 0) +
      (wantsSoundSystem ? soundSystemCount * SOUND_SYSTEM_UNIT_PRICE : 0) +
      (wantsPhotography ? PHOTOGRAPHY_DEFAULT_PRICE : 0);

    return {
      customVenue,
      venueImage,
      wantsChairs,
      chairStyle,
      chairImage: chairMeta.image,
      chairsCount,
      wantsSoundSystem,
      soundSystemCount,
      wantsPhotography,
      customDurationPackage: pdfExtras ? pdfExtras.customDurationPackage : 'half_none',
      customCoffeeBreakId: pdfExtras ? pdfExtras.customCoffeeBreakId : 'none',
      customMealId: pdfExtras ? pdfExtras.customMealId : 'none',
      customEquipmentIds: pdfExtras ? pdfExtras.customEquipmentIds : [],
      totalPrice
    };
  }

  function updateCustomBookingUI() {
    if (bookingMode !== 'custom') return;
    const state = getCustomBookingState();
    document.getElementById('chairs-details-group').classList.toggle('hidden', !state.wantsChairs);
    document.getElementById('sound-details-group').classList.toggle('hidden', !state.wantsSoundSystem);
    document.getElementById('custom-venue-img').src = state.venueImage;
    document.getElementById('custom-venue-name-overlay').textContent = state.customVenue;
    const chairImg = document.getElementById('chair-style-img');
    const chairOverlay = document.getElementById('chair-style-name-overlay');
    if (chairImg) chairImg.src = state.chairImage;
    if (chairOverlay) chairOverlay.textContent = state.chairStyle;
    const photoLabel = document.getElementById('booking-photo-price-label');
    if (photoLabel) photoLabel.textContent = `(+${formatCurrency(PHOTOGRAPHY_DEFAULT_PRICE)})`;
    document.getElementById('booking-price-preview').textContent = formatCurrency(state.totalPrice);

    const chairsSummary = state.wantsChairs ? `${state.chairStyle} (${state.chairsCount})` : 'بدون كراسي';
    const soundSummary = state.wantsSoundSystem ? `ساوند سيستيم (${state.soundSystemCount})` : 'بدون ساوند سيستيم';
    const photoSummary = state.wantsPhotography ? `تصوير (+${formatCurrency(PHOTOGRAPHY_DEFAULT_PRICE)})` : 'بدون تصوير';
    document.getElementById('selected-event-box').innerHTML = `
      <div class="row-between">
        <strong>حجز خاص — ${escapeHtml(state.customVenue)}</strong>
        <span class="badge badge-staff">تجهيز مخصص</span>
      </div>
      <div class="muted" style="font-size:0.84rem; margin-top:4px;">${escapeHtml(chairsSummary)} · ${escapeHtml(soundSummary)} · ${escapeHtml(photoSummary)}</div>
    `;
  }

  function updatePackagePricePreview() {
    if (bookingMode !== 'package') return;
    const ev = eventsList.find((e) => Number(e.id) === Number(selectedEventId));
    const base = ev ? Number(ev.price) : 0;
    const photoUnit = ev && ev.photography_price != null ? Number(ev.photography_price) : PHOTOGRAPHY_DEFAULT_PRICE;
    const wantsPhotography = document.querySelector('input[name="wantsPhotography"]:checked')?.value === 'yes';
    const photoLabel = document.getElementById('booking-photo-price-label');
    if (photoLabel) photoLabel.textContent = `(+${formatCurrency(photoUnit)})`;
    document.getElementById('booking-price-preview').textContent = formatCurrency(base + (wantsPhotography ? photoUnit : 0));
  }

  function enableCustomBooking() {
    bookingMode = 'custom';
    selectedEventId = null;
    document.getElementById('booking-mode').value = 'custom';
    document.getElementById('booking-event-id').value = '';
    document.getElementById('custom-booking-options').classList.remove('hidden');
    document.getElementById('confirm-booking-btn').disabled = false;
    document.getElementById('booking-guests').removeAttribute('max');
    if (!document.getElementById('booking-title').value) {
      document.getElementById('booking-title').value = 'حجز خاص';
    }
    document.querySelectorAll('#events-grid .event-card').forEach((card) => {
      card.classList.remove('selected');
    });
    updateCustomBookingUI();
  }

  function selectEvent(id, shouldFillTitle) {
    const ev = eventsList.find((e) => Number(e.id) === Number(id));
    const box = document.getElementById('selected-event-box');
    const hiddenId = document.getElementById('booking-event-id');
    const submitBtn = document.getElementById('confirm-booking-btn');

    if (!ev) {
      if (bookingMode === 'custom') return;
      selectedEventId = null;
      hiddenId.value = '';
      box.innerHTML = `<span class="muted">لا توجد باقات محملة حالياً.</span>`;
      document.getElementById('booking-price-preview').textContent = '0 ج.م';
      submitBtn.disabled = true;
      return;
    }

    bookingMode = 'package';
    document.getElementById('booking-mode').value = 'package';
    document.getElementById('custom-booking-options').classList.add('hidden');
    selectedEventId = Number(ev.id);
    hiddenId.value = String(ev.id);
    submitBtn.disabled = false;
    box.innerHTML = `
      <div class="row-between">
        <strong>${escapeHtml(ev.title)}</strong>
        <span class="badge badge-approved tabular">سعة ${ev.capacity}</span>
      </div>
      <div class="muted" style="font-size:0.84rem; margin-top:4px;">${escapeHtml(ev.venue_name)} · ${escapeHtml(ev.time_slot)} · ${formatCurrency(ev.price)}</div>
    `;

    updatePackagePricePreview();
    document.getElementById('booking-guests').max = String(ev.capacity);
    document.getElementById('booking-date').value = ev.event_date;
    if (shouldFillTitle) {
      document.getElementById('booking-title').value = ev.title;
    }

    document.querySelectorAll('#events-grid .event-card').forEach((card) => {
      card.classList.toggle('selected', Number(card.getAttribute('data-event-id')) === Number(ev.id));
    });
  }

  function renderEvents(loadErrorMsg) {
    const grid = document.getElementById('events-grid');

    if (loadErrorMsg) {
      grid.innerHTML = `
        <div class="alert alert-error" style="grid-column: 1 / -1;">
          <strong>تعذر الاتصال بقاعدة بيانات PostgreSQL ("ليالي"):</strong>
          <div style="margin-top:4px;">تأكد من وضع كلمة مرور Postgres الصحيحة في ملف <code>.env</code> (سطر <code>PGPASSWORD</code>) ثم أعد تشغيل السيرفر <code>npm start</code>.</div>
        </div>
      `;
      selectEvent(null, false);
      return;
    }

    if (eventsList.length === 0) {
      grid.innerHTML = `<div class="card muted" style="grid-column: 1 / -1;">${activeSearchQuery || activeCategoryFilter !== 'all' ? 'لا توجد باقات مطابقة للبحث أو التصنيف المحدد.' : 'لا توجد إيفينتات متاحة حالياً.'}</div>`;
      if (renderLoadMoreControl) renderLoadMoreControl('events-pagination', { hasMore: false });
      selectEvent(null, false);
      return;
    }

    grid.innerHTML = eventsList.map((ev) => `
      <article class="card event-card" data-event-id="${ev.id}">
        <div class="stack-sm">
          ${ev.image_url ? `
            <div class="event-card-media">
              <img src="${escapeHtml(ev.image_url)}" alt="${escapeHtml(ev.title)}" loading="lazy">
            </div>
          ` : ''}
          <div class="row-between">
            <span class="badge badge-staff">${escapeHtml(ev.category)}</span>
            <strong class="tabular ly-price-highlight">${formatCurrency(ev.price)}</strong>
          </div>
          <h3 class="card-title" style="margin:0;">${escapeHtml(ev.title)}</h3>
          <div><span class="cafe-highlight-badge">${escapeHtml(ev.venue_name)}</span></div>
          <p class="muted" style="margin:0; font-size:0.9rem;">${escapeHtml(ev.description)}</p>
          <div class="muted tabular" style="font-size:0.84rem;">
            السعة ${ev.capacity} فرد${ev.chairs_count > 0 ? ` · ${ev.chairs_count} كرسي` : ''} · ${escapeHtml(ev.time_slot)}
          </div>
          <div class="muted tabular" style="font-size:0.82rem;">
            التصوير متاح (+${formatCurrency(ev.photography_price ?? PHOTOGRAPHY_DEFAULT_PRICE)})
          </div>
        </div>
        <button type="button" class="btn btn-secondary select-event-btn" data-id="${ev.id}">اختيار وطلب حجز</button>
      </article>
    `).join('');

    grid.querySelectorAll('.select-event-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectEvent(Number(btn.getAttribute('data-id')), true);
        document.getElementById('booking-form-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    const nextId = eventsList.some((e) => Number(e.id) === Number(selectedEventId))
      ? selectedEventId
      : eventsList[0].id;
    selectEvent(nextId, false);
    if (renderLoadMoreControl) {
      renderLoadMoreControl('events-pagination', {
        hasMore: eventsHasMore,
        isLoading: eventsLoading,
        onLoadMore: () => loadEvents({ append: true })
      });
    }
  }

  async function loadEvents(opts) {
    const append = Boolean(opts && opts.append);
    if (append && (!eventsHasMore || !eventsNextCursor || eventsLoading)) return;
    const reqId = ++eventsRequestSeq;
    eventsLoading = true;
    if (append && renderLoadMoreControl) {
      renderLoadMoreControl('events-pagination', { hasMore: eventsHasMore, isLoading: true });
    }
    try {
      const params = new URLSearchParams();
      if (activeSearchQuery.trim()) params.set('q', activeSearchQuery.trim());
      if (activeCategoryFilter && activeCategoryFilter !== 'all') params.set('category', activeCategoryFilter);
      if (append && eventsNextCursor) params.set('cursor', eventsNextCursor);
      const qs = params.toString();
      const eventsRes = await api(`/api/events${qs ? `?${qs}` : ''}`);
      if (reqId !== eventsRequestSeq) return;
      const incoming = eventsRes.events || [];
      eventsList = append ? [...eventsList, ...incoming] : incoming;
      eventsNextCursor = eventsRes.pagination ? eventsRes.pagination.nextCursor : null;
      eventsHasMore = Boolean(eventsRes.pagination && eventsRes.pagination.hasMore);
      eventsLoading = false;
      renderEvents();
    } catch (err) {
      if (reqId !== eventsRequestSeq) return;
      eventsLoading = false;
      if (!append) {
        renderEvents(err.message);
      } else {
        showToast(err.message, 'error');
        renderEvents();
      }
    }
  }

  async function submitPendingOrFormBooking(payload) {
    const msgEl = document.getElementById('booking-form-msg');
    msgEl.classList.add('hidden');
    try {
      const data = await api('/api/bookings', { method: 'POST', body: payload });
      pendingBookingPayload = null;
      showToast(`تم إرسال طلب الحجز (${data.booking.booking_code}) للمدير بنجاح.`, 'success');
      if (payload.bookingType === 'custom' && data.booking && data.booking.id && triggerPdfDownload) {
        triggerPdfDownload(`/api/bookings/${data.booking.id}/summary-pdf`, `layalin-request-${data.booking.booking_code}.pdf`);
      }
      document.getElementById('booking-form').reset();
      if (eventsList[0]) selectEvent(selectedEventId || eventsList[0].id, false);
      await loadMyBookings();
      showSection('bookings-view');
    } catch (err) {
      msgEl.className = 'alert alert-error';
      msgEl.textContent = err.message;
      msgEl.classList.remove('hidden');
    }
  }

  function renderMyBookings() {
    const container = document.getElementById('my-bookings-list');
    if (myBookingsList.length === 0) {
      container.innerHTML = `<div class="card-subtle muted">لم تقم بتقديم أي طلبات حجز بعد.</div>`;
      if (renderLoadMoreControl) renderLoadMoreControl('my-bookings-pagination', { hasMore: false });
      return;
    }

    container.innerHTML = myBookingsList.map((b) => {
      const passesHtml = (b.passes || []).length > 0
        ? `<div class="stack-sm" style="margin-top:10px;">
             <strong style="font-size:0.92rem;">تذاكر المدعوين الجاهزة للتحميل (PDF):</strong>
             ${b.passes.map((p) => `
               <div class="pass-card">
                 <div style="display:flex; align-items:center; gap:12px;">
                   <img class="pass-thumb" src="/api/passes/${p.id}/qr.png" alt="QR">
                   <div>
                     <div style="font-weight:700;">${escapeHtml(p.guest_name)}</div>
                     <div class="token-code">${escapeHtml(p.qr_token)}</div>
                     <div class="muted tabular" style="font-size:0.8rem;">مرات المسح: ${p.scan_count}</div>
                   </div>
                 </div>
                 <div style="display:flex; gap:6px;">
                   <a class="btn btn-primary btn-sm" href="${escapeHtml(p.pdfUrl)}">تحميل PDF</a>
                   <a class="btn btn-secondary btn-sm" href="${escapeHtml(p.pdfUrl)}?inline=1" target="_blank">معاينة</a>
                 </div>
               </div>
             `).join('')}
           </div>`
        : b.status === 'approved'
          ? `<div class="alert alert-info" style="margin-top:8px;">تمت الموافقة على حجزك، وبانتظار إصدار الموظف لتذاكر الـ QR PDF.</div>`
          : '';

      const managerNote = b.manager_note
        ? `<div class="alert ${b.status === 'rejected' ? 'alert-error' : 'alert-info'}" style="margin-top:8px;">
             <strong>ملاحظة المدير:</strong> ${escapeHtml(b.manager_note)}
           </div>`
        : '';

      return `
        <article class="order-item">
          <div class="row-between">
            <div>
              <strong>${escapeHtml(b.party_title)}</strong>
              <span class="muted tabular">(${escapeHtml(b.booking_code)})</span>
            </div>
            ${statusBadge(b.status)}
          </div>
          <div class="muted tabular" style="font-size:0.86rem; margin-top:4px;">
            ${escapeHtml(b.venue_name)} · التاريخ: ${escapeHtml(b.requested_date)} · المدعوين: ${b.guest_count} · ${formatCurrency(b.total_price)}
          </div>
          ${managerNote}
          ${passesHtml}
        </article>
      `;
    }).join('');

    if (renderLoadMoreControl) {
      renderLoadMoreControl('my-bookings-pagination', {
        hasMore: myBookingsHasMore,
        isLoading: myBookingsLoading,
        onLoadMore: () => loadMyBookings({ append: true })
      });
    }
  }

  async function loadMyBookings(opts) {
    const append = Boolean(opts && opts.append);
    if (append && (!myBookingsHasMore || !myBookingsNextCursor || myBookingsLoading)) return;
    const container = document.getElementById('my-bookings-list');
    myBookingsLoading = true;
    if (append && renderLoadMoreControl) {
      renderLoadMoreControl('my-bookings-pagination', { hasMore: myBookingsHasMore, isLoading: true });
    }
    try {
      const qs = append && myBookingsNextCursor ? `?cursor=${encodeURIComponent(myBookingsNextCursor)}` : '';
      const data = await api(`/api/bookings/mine${qs}`);
      const incoming = data.bookings || [];
      myBookingsList = append ? [...myBookingsList, ...incoming] : incoming;
      myBookingsNextCursor = data.pagination ? data.pagination.nextCursor : null;
      myBookingsHasMore = Boolean(data.pagination && data.pagination.hasMore);
      myBookingsLoading = false;
      renderMyBookings();
    } catch (err) {
      myBookingsLoading = false;
      if (!append) {
        container.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      } else {
        showToast(err.message, 'error');
        renderMyBookings();
      }
    }
  }

  function renderNotifications() {
    const listEl = document.getElementById('notifications-list');
    if (myNotificationsList.length === 0) {
      listEl.innerHTML = `<div class="card-subtle muted">لا توجد إشعارات حالياً.</div>`;
      if (renderLoadMoreControl) renderLoadMoreControl('notifications-pagination', { hasMore: false });
      return;
    }

    listEl.innerHTML = myNotificationsList.map((n) => `
      <div class="notif-item ${n.is_read ? '' : 'unread'}" data-notif-id="${n.id}">
        <div class="row-between">
          <strong style="font-size:0.92rem;">${escapeHtml(n.title)}</strong>
          <span class="muted tabular" style="font-size:0.78rem;">${formatDateTime(n.created_at)}</span>
        </div>
        <p style="margin:4px 0 0; font-size:0.88rem;">${escapeHtml(n.message)}</p>
      </div>
    `).join('');

    if (renderLoadMoreControl) {
      renderLoadMoreControl('notifications-pagination', {
        hasMore: notifsHasMore,
        isLoading: notifsLoading,
        onLoadMore: () => loadNotifications({ append: true })
      });
    }
  }

  async function loadNotifications(opts) {
    const append = Boolean(opts && opts.append);
    const isBackgroundPoll = Boolean(opts && opts.poll);
    if (append && (!notifsHasMore || !notifsNextCursor || notifsLoading)) return;
    const badge = document.getElementById('nav-notif-badge');
    notifsLoading = true;
    if (append && renderLoadMoreControl) {
      renderLoadMoreControl('notifications-pagination', { hasMore: notifsHasMore, isLoading: true });
    }
    try {
      const qs = append && notifsNextCursor ? `?cursor=${encodeURIComponent(notifsNextCursor)}` : '';
      const data = await api(`/api/notifications${qs}`);
      if (data.unreadCount > 0) {
        badge.textContent = String(data.unreadCount);
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }

      if (isBackgroundPoll && myNotificationsList.length > (data.notifications || []).length) {
        notifsLoading = false;
        return;
      }

      const incoming = data.notifications || [];
      myNotificationsList = append ? [...myNotificationsList, ...incoming] : incoming;
      notifsNextCursor = data.pagination ? data.pagination.nextCursor : null;
      notifsHasMore = Boolean(data.pagination && data.pagination.hasMore);
      notifsLoading = false;
      renderNotifications();
    } catch (_err) {
      notifsLoading = false;
    }
  }

  let lastAuthTrigger = null;

  function getModalFocusableElements(modal) {
    return Array.from(
      modal.querySelectorAll('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
    ).filter((el) => !el.closest('.hidden') && el.offsetParent !== null);
  }

  function handleAuthModalKeydown(e) {
    const modal = document.getElementById('auth-modal');
    if (!modal || modal.classList.contains('hidden')) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      closeAuthModal();
      return;
    }

    if (e.key === 'Tab') {
      const focusable = getModalFocusableElements(modal);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  // Auth Modal
  function openAuthModal(withPendingBanner) {
    const modal = document.getElementById('auth-modal');
    const banner = document.getElementById('pending-booking-banner');
    lastAuthTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (withPendingBanner && pendingBookingPayload) {
      banner.textContent = `لإتمام حجز "${pendingBookingPayload.partyTitle}"، أنشئ حساباً جديداً أو سجل الدخول.`;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
    modal.classList.remove('hidden');
    document.addEventListener('keydown', handleAuthModalKeydown);
    const focusable = getModalFocusableElements(modal);
    const firstInput = focusable.find((el) => el.tagName === 'INPUT') || focusable[0];
    if (firstInput) firstInput.focus();
  }

  function closeAuthModal() {
    const modal = document.getElementById('auth-modal');
    modal.classList.add('hidden');
    document.removeEventListener('keydown', handleAuthModalKeydown);
    if (lastAuthTrigger && typeof lastAuthTrigger.focus === 'function' && lastAuthTrigger.isConnected) {
      lastAuthTrigger.focus();
    }
    lastAuthTrigger = null;
  }

  function switchAuthTab(mode) {
    const isReg = mode === 'register';
    document.getElementById('tab-register-btn').classList.toggle('active', isReg);
    document.getElementById('tab-login-btn').classList.toggle('active', !isReg);
    document.getElementById('register-form').classList.toggle('hidden', !isReg);
    document.getElementById('login-form').classList.toggle('hidden', isReg);
  }

  function initPhotosGallerySlider() {
    const card = document.getElementById('photos-gallery-card');
    const track = document.getElementById('photos-gallery-grid');
    const prevBtn = document.getElementById('gallery-prev-btn');
    const nextBtn = document.getElementById('gallery-next-btn');
    const dotsWrap = document.getElementById('gallery-dots');
    if (!card || !track) return;

    const items = Array.from(track.querySelectorAll('.gallery-item'));
    if (items.length === 0) return;

    let isPaused = false;
    let isDragging = false;
    let dragStartX = 0;
    let dragStartScroll = 0;
    let pageCount = 1;

    const getMaxScroll = () => Math.max(0, track.scrollWidth - track.clientWidth);

    const getStepWidth = () => {
      const first = items[0];
      if (!first) return 240;
      const styles = window.getComputedStyle(track);
      const gap = parseFloat(styles.columnGap || styles.gap || '14') || 14;
      return first.getBoundingClientRect().width + gap;
    };

    const updateActiveDot = () => {
      if (!dotsWrap) return;
      const dots = Array.from(dotsWrap.querySelectorAll('.gallery-dot'));
      if (dots.length === 0) return;
      const maxScroll = getMaxScroll();
      const ratio = maxScroll > 0 ? track.scrollLeft / maxScroll : 0;
      const activeIdx = Math.min(dots.length - 1, Math.max(0, Math.round(ratio * (dots.length - 1))));
      dots.forEach((dot, idx) => dot.classList.toggle('active', idx === activeIdx));
    };

    const buildDots = () => {
      if (!dotsWrap) return;
      const step = getStepWidth();
      const visibleCount = Math.max(1, Math.floor((track.clientWidth + 14) / step));
      pageCount = Math.max(1, Math.ceil(items.length / visibleCount));
      dotsWrap.innerHTML = '';

      if (pageCount <= 1) return;

      for (let i = 0; i < pageCount; i += 1) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'gallery-dot' + (i === 0 ? ' active' : '');
        dot.setAttribute('aria-label', `عرض المجموعة ${i + 1}`);
        dot.addEventListener('click', () => {
          const maxScroll = getMaxScroll();
          const target = pageCount > 1 ? (i / (pageCount - 1)) * maxScroll : 0;
          track.scrollTo({ left: target, behavior: 'smooth' });
        });
        dotsWrap.appendChild(dot);
      }
      updateActiveDot();
    };

    const slideBy = (direction) => {
      const maxScroll = getMaxScroll();
      if (maxScroll <= 0) return;
      const step = getStepWidth();
      if (direction > 0) {
        const nextLeft = track.scrollLeft >= maxScroll - 8 ? 0 : Math.min(maxScroll, track.scrollLeft + step);
        track.scrollTo({ left: nextLeft, behavior: 'smooth' });
      } else {
        const prevLeft = track.scrollLeft <= 8 ? maxScroll : Math.max(0, track.scrollLeft - step);
        track.scrollTo({ left: prevLeft, behavior: 'smooth' });
      }
    };

    if (prevBtn) prevBtn.addEventListener('click', () => slideBy(-1));
    if (nextBtn) nextBtn.addEventListener('click', () => slideBy(1));

    track.addEventListener('scroll', updateActiveDot, { passive: true });
    window.addEventListener('resize', buildDots);

    track.addEventListener('mousedown', (e) => {
      isDragging = true;
      dragStartX = e.pageX;
      dragStartScroll = track.scrollLeft;
      track.classList.add('is-dragging');
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      e.preventDefault();
      track.scrollLeft = dragStartScroll - (e.pageX - dragStartX);
    });

    const stopDrag = () => {
      if (!isDragging) return;
      isDragging = false;
      track.classList.remove('is-dragging');
    };
    window.addEventListener('mouseup', stopDrag);
    window.addEventListener('blur', stopDrag);

    card.addEventListener('mouseenter', () => { isPaused = true; });
    card.addEventListener('mouseleave', () => { isPaused = false; });
    card.addEventListener('touchstart', () => { isPaused = true; }, { passive: true });
    card.addEventListener('touchend', () => { isPaused = false; }, { passive: true });
    card.addEventListener('focusin', () => { isPaused = true; });
    card.addEventListener('focusout', () => { isPaused = false; });

    buildDots();

    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReducedMotion) {
      setInterval(() => {
        if (!isPaused && !isDragging && !document.hidden) {
          slideBy(1);
        }
      }, 3000);
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    initPhotosGallerySlider();
    document.querySelectorAll('[data-section]').forEach((btn) => {
      btn.addEventListener('click', () => showSection(btn.getAttribute('data-section')));
    });

    document.getElementById('nav-login-btn').addEventListener('click', () => openAuthModal(false));
    document.getElementById('close-auth-modal').addEventListener('click', closeAuthModal);
    document.getElementById('auth-modal').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeAuthModal();
    });
    document.getElementById('tab-register-btn').addEventListener('click', () => switchAuthTab('register'));
    document.getElementById('tab-login-btn').addEventListener('click', () => switchAuthTab('login'));

    document.getElementById('nav-logout-btn').addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' });
      currentUser = null;
      updateAuthUI();
      showToast('تم تسجيل الخروج.', 'info');
    });

    document.getElementById('open-custom-booking-btn').addEventListener('click', () => {
      enableCustomBooking();
      document.getElementById('booking-form-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    document.getElementById('sidebar-custom-booking-btn').addEventListener('click', () => {
      enableCustomBooking();
    });

    customPdfExtrasCtrl = window.LayaliCRM && window.LayaliCRM.mountCustomPdfExtras
      ? window.LayaliCRM.mountCustomPdfExtras({
          containerId: 'cust-custom-pdf-extras',
          prefix: 'cust',
          onChange: updateCustomBookingUI
        })
      : null;

    document.getElementById('custom-venue').addEventListener('change', updateCustomBookingUI);
    document.getElementById('chair-style').addEventListener('change', updateCustomBookingUI);
    document.getElementById('chairs-count').addEventListener('input', updateCustomBookingUI);
    document.getElementById('sound-count').addEventListener('input', updateCustomBookingUI);
    document.getElementById('booking-guests').addEventListener('input', updateCustomBookingUI);
    document.querySelectorAll('input[name="wantsChairs"], input[name="wantsSound"]').forEach((radio) => {
      radio.addEventListener('change', updateCustomBookingUI);
    });
    document.querySelectorAll('input[name="wantsPhotography"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        if (bookingMode === 'custom') updateCustomBookingUI();
        else updatePackagePricePreview();
      });
    });

    document.getElementById('booking-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      let payload;

      if (bookingMode === 'custom') {
        const state = getCustomBookingState();
        payload = {
          bookingType: 'custom',
          customVenue: state.customVenue,
          customDurationPackage: state.customDurationPackage,
          customCoffeeBreakId: state.customCoffeeBreakId,
          customMealId: state.customMealId,
          customEquipmentIds: state.customEquipmentIds,
          wantsChairs: state.wantsChairs,
          chairStyle: state.chairStyle,
          chairsCount: state.chairsCount,
          wantsSoundSystem: state.wantsSoundSystem,
          soundSystemCount: state.soundSystemCount,
          wantsPhotography: state.wantsPhotography,
          partyTitle: document.getElementById('booking-title').value,
          requestedDate: document.getElementById('booking-date').value,
          guestCount: Number(document.getElementById('booking-guests').value),
          customerNotes: document.getElementById('booking-notes').value
        };
      } else {
        const eventId = Number(document.getElementById('booking-event-id').value);
        if (!eventId) {
          showToast('يرجى اختيار باقة إيفينت أو الضغط على حجز خاص.', 'error');
          return;
        }
        payload = {
          bookingType: 'package',
          eventId,
          wantsPhotography: document.querySelector('input[name="wantsPhotography"]:checked')?.value === 'yes',
          partyTitle: document.getElementById('booking-title').value,
          requestedDate: document.getElementById('booking-date').value,
          guestCount: Number(document.getElementById('booking-guests').value),
          customerNotes: document.getElementById('booking-notes').value
        };
      }

      if (!currentUser || currentUser.role !== 'customer') {
        pendingBookingPayload = payload;
        openAuthModal(true);
        return;
      }
      await submitPendingOrFormBooking(payload);
    });

    document.getElementById('register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('reg-error');
      errEl.classList.add('hidden');
      try {
        const res = await api('/api/auth/register', {
          method: 'POST',
          body: {
            fullName: document.getElementById('reg-fullname').value,
            phone: document.getElementById('reg-phone').value,
            email: document.getElementById('reg-email').value,
            password: document.getElementById('reg-password').value
          }
        });
        currentUser = res.user;
        closeAuthModal();
        updateAuthUI();
        showToast('تم إنشاء الحساب وتسجيل الدخول.', 'success');
        if (pendingBookingPayload) {
          await submitPendingOrFormBooking(pendingBookingPayload);
        }
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('login-error');
      errEl.classList.add('hidden');
      try {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: {
            email: document.getElementById('login-email').value,
            password: document.getElementById('login-password').value,
            expectedRole: 'customer'
          }
        });
        currentUser = res.user;
        closeAuthModal();
        updateAuthUI();
        showToast('مرحباً بك في Layalin.', 'success');
        if (pendingBookingPayload) {
          await submitPendingOrFormBooking(pendingBookingPayload);
        }
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });

    document.getElementById('refresh-bookings-btn').addEventListener('click', () => {
      loadMyBookings();
      loadNotifications();
    });

    document.getElementById('mark-all-read-btn').addEventListener('click', async () => {
      await api('/api/notifications/read-all', { method: 'POST' });
      loadNotifications();
    });

    let searchDebounceTimer = null;
    const searchInput = document.getElementById('events-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        activeSearchQuery = searchInput.value;
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => {
          loadEvents({ append: false });
        }, 220);
      });
    }
    const catBar = document.getElementById('events-category-bar');
    if (catBar) {
      catBar.querySelectorAll('.ly-cat-pill').forEach((pill) => {
        pill.addEventListener('click', () => {
          clearTimeout(searchDebounceTimer);
          activeCategoryFilter = pill.getAttribute('data-cat') || 'all';
          catBar.querySelectorAll('.ly-cat-pill').forEach((p) => p.classList.toggle('active', p === pill));
          loadEvents({ append: false });
        });
      });
    }

    try {
      const [meRes] = await Promise.all([api('/api/auth/me'), loadEvents({ append: false })]);
      currentUser = meRes.user && meRes.user.role === 'customer' ? meRes.user : null;
      updateAuthUI();
    } catch (err) {
      renderEvents(err.message);
      showToast('تعذر تحميل البيانات من الخادم: ' + err.message, 'error');
    }
  });
})();
