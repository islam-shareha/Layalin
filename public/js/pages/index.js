(function () {
  'use strict';

  const { escapeHtml, formatCurrency, formatDateTime, statusBadge, showToast, api, triggerPdfDownload, downloadBookingDraftPdf, renderLoadMoreControl, loadPriceSettings, getPriceSettings, loadVenueOptions } = window.LayaliUI;

  // Same date rule as the ticket dialog: use the calendar day the API sent, so
  // the card and the dialog always agree and the day never shifts by timezone.
  function offerDateLabel(value) {
    if (!value) return '';
    const text = String(value).slice(0, 10);
    const parts = text.split('-');
    if (parts.length === 3) {
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
      }
    }
    return text;
  }

  // The offer title usually already carries the audience, so only print it when
  // the venue name does not already say it.
  function offerAudienceLabel(audience, venueName) {
    const value = String(audience || '').trim();
    if (!value) return '';
    const name = String(venueName || '');
    const words = value.split(/\s+/).filter(Boolean);
    const alreadyThere = words.length > 0 && words.every((word) => name.includes(word));
    return alreadyThere ? '' : value;
  }

  const CUSTOM_VENUE_META = {
    Alegria: { price: 8000, image: '/photos/Screenshot 2026-12-03 182709.png' },
    RoyalGate: { price: 10000, image: '/photos/Screenshot 2026-12-03 182858.png' },
    'Happy Dolphin': { price: 9000, image: '/photos/HappyDolphen1.jpg' }
  };

  // Prices are not hardcoded here: the manager edits them and the server charges
  // the same numbers. These entries only carry the chair pictures.
  const CHAIR_STYLE_META = {
    'كراسي شيفاري ذهبي': { image: '/images/chair-chiavari-gold.jpg' },
    'كراسي أبيض مبطن': { image: '/images/chair-white-padded.jpg' },
    'كراسي VIP لاونج': { image: '/images/chair-vip-lounge.jpg' },
    'كراسي مسرح / مؤتمرات': { image: '/images/chair-theater.jpg' },
    'كراسي حرف L': { image: '/images/chair-shape-l.jpg' },
    'كراسي حرف V': { image: '/images/chair-shape-v.jpg' },
    'كراسي حرف W': { image: '/images/chair-shape-w.jpg' }
  };

  let eventsList = [];
  let eventsNextCursor = null;
  let eventsHasMore = false;
  let eventsLoading = false;
  let eventsRequestSeq = 0;
  let eventsSearchRequestSeq = 0;
  let activeCategoryFilter = 'all';
  let activeSearchQuery = '';
  let selectedEventId = null;
  let customPdfExtrasCtrl = null;
  let bookingMode = 'package';
  let currentUser = null;
  let pendingBookingPayload = null;
  let notifPollTimer = null;
  let eventsPollTimer = null;
  let bookingGateOpen = false;
  let customerTicketsCtrl = null;
  let clientBooted = false;
  let clientVisibility = {
    gallery: true,
    party_offers: true,
    booking: true,
    custom_booking: true,
    promo_code: true,
    my_bookings: true,
    reviews: true
  };
  window.__layaliPortalVisibility = window.__layaliPortalVisibility || { client: Object.assign({}, clientVisibility) };

  function applyClientVisibility(vis) {
    const prev = Object.assign({}, clientVisibility);
    if (vis && typeof vis === 'object') {
      Object.keys(clientVisibility).forEach((k) => {
        if (typeof vis[k] === 'boolean') clientVisibility[k] = vis[k];
      });
    }
    window.__layaliPortalVisibility = Object.assign({}, window.__layaliPortalVisibility, {
      client: Object.assign({}, clientVisibility)
    });

    const galleryCard = document.getElementById('photos-gallery-card');
    if (galleryCard) galleryCard.classList.toggle('hidden', !clientVisibility.gallery);

    const partyOffersSec = document.getElementById('party-offers-section');
    if (partyOffersSec && !clientVisibility.party_offers) {
      partyOffersSec.classList.add('hidden');
      const track = document.getElementById('photos-gallery-grid');
      if (track) {
        const offerSlides = track.querySelectorAll('.gallery-item.is-offer');
        if (offerSlides.length > 0) {
          offerSlides.forEach((el) => el.remove());
          if (galleryCard && typeof galleryCard.__refreshGallery === 'function') galleryCard.__refreshGallery();
        }
      }
    }

    const navEventsBtn = document.querySelector('[data-section="events-view"]');
    if (navEventsBtn) navEventsBtn.classList.toggle('hidden', !clientVisibility.booking);
    const cta = document.getElementById('booking-cta');
    const eventsView = document.getElementById('events-view');
    if (!clientVisibility.booking) {
      if (cta) cta.classList.add('hidden');
      if (eventsView) eventsView.classList.add('hidden');
      bookingGateOpen = false;
    } else if (cta && !bookingGateOpen) {
      cta.classList.remove('hidden');
    }

    const customBtns = [
      document.getElementById('open-custom-booking-btn'),
      document.getElementById('sidebar-custom-booking-btn')
    ];
    customBtns.forEach((btn) => { if (btn) btn.classList.toggle('hidden', !clientVisibility.custom_booking); });
    if (!clientVisibility.custom_booking && bookingMode === 'custom') {
      bookingMode = 'package';
      const modeInput = document.getElementById('booking-mode');
      if (modeInput) modeInput.value = 'package';
      document.getElementById('custom-booking-options')?.classList.add('hidden');
      selectEvent(eventsList[0] ? eventsList[0].id : null, false);
    }

    const promoWrap = document.getElementById('booking-promo-wrap');
    if (promoWrap) promoWrap.classList.toggle('hidden', !clientVisibility.promo_code);
    if (!clientVisibility.promo_code) {
      window.__layaliAppliedPromo = '';
      const promoInput = document.getElementById('booking-promo-code');
      if (promoInput) promoInput.value = '';
      const promoMsg = document.getElementById('promo-code-msg');
      if (promoMsg) promoMsg.classList.add('hidden');
    }

    const navBookingsBtn = document.getElementById('nav-bookings-btn');
    const bookingsView = document.getElementById('bookings-view');
    const isCustomer = currentUser && currentUser.role === 'customer';
    if (navBookingsBtn) navBookingsBtn.classList.toggle('hidden', !isCustomer || !clientVisibility.my_bookings);
    if (!clientVisibility.my_bookings && bookingsView && !bookingsView.classList.contains('hidden')) {
      bookingsView.classList.add('hidden');
      if (clientVisibility.booking && bookingGateOpen && eventsView) {
        eventsView.classList.remove('hidden');
      }
    }

    const reviewsSec = document.getElementById('customer-reviews-section');
    if (reviewsSec) reviewsSec.classList.toggle('hidden', !clientVisibility.reviews);

    if (clientBooted) {
      if (!prev.party_offers && clientVisibility.party_offers) {
        if (window.__layaliPublicOffersCtrl) window.__layaliPublicOffersCtrl.reload();
        if (customerTicketsCtrl && customerTicketsCtrl.reload) customerTicketsCtrl.reload();
      }
      if (!prev.gallery && clientVisibility.gallery && customerTicketsCtrl && customerTicketsCtrl.reload) {
        customerTicketsCtrl.reload();
      }
      if ((!prev.gallery && clientVisibility.gallery) || (!prev.party_offers && clientVisibility.party_offers && clientVisibility.gallery) || (!prev.booking && clientVisibility.booking && clientVisibility.gallery)) {
        loadCarouselHighlights();
      }
      if (!prev.booking && clientVisibility.booking) {
        loadEvents({ append: false });
      }
      if (!prev.reviews && clientVisibility.reviews && typeof window.__layaliReloadReviews === 'function') {
        window.__layaliReloadReviews();
      }
    }
  }

  async function loadClientVisibility() {
    try {
      const res = await api('/api/portal-visibility');
      const vis = res && res.visibility && res.visibility.client;
      if (vis) applyClientVisibility(vis);
    } catch (_err) {
      applyClientVisibility();
    }
  }
  window.__layaliVisibilityReady = loadClientVisibility();

  let myBookingsList = [];
  let myBookingsNextCursor = null;
  let myBookingsHasMore = false;
  let myBookingsLoading = false;

  let myNotificationsList = [];
  let notifsNextCursor = null;
  let notifsHasMore = false;
  let notifsLoading = false;

  function showSection(sectionId) {
    if (sectionId === 'bookings-view' && !clientVisibility.my_bookings) return;
    if (sectionId === 'events-view' && !clientVisibility.booking) {
      document.getElementById('events-view')?.classList.add('hidden');
      document.getElementById('bookings-view')?.classList.add('hidden');
      return;
    }
    ['events-view', 'bookings-view'].forEach((id) => {
      document.getElementById(id).classList.toggle('hidden', id !== sectionId);
    });
    if (sectionId === 'bookings-view') {
      const bView = document.getElementById('bookings-view');
      const galleryCard = document.getElementById('photos-gallery-card');
      if (bView && galleryCard && galleryCard.parentNode) {
        galleryCard.parentNode.insertBefore(bView, galleryCard);
        bView.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
    document.querySelectorAll('[data-section]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-section') === sectionId);
    });
    if (sectionId === 'bookings-view' && currentUser && clientVisibility.my_bookings) {
      loadMyBookings();
      loadNotifications();
    }
  }

  function closeCustomerMenu() {
    const header = document.querySelector('.navbar-inner');
    const toggle = header && header.querySelector('[data-menu-toggle]');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
    if (header) header.classList.remove('menu-open');
  }

  function showCustomerPackages() {
    if (!clientVisibility.booking) return;
    const view = document.getElementById('events-view');
    const cta = document.getElementById('booking-cta');
    if (view) view.classList.remove('hidden');
    if (cta) cta.classList.add('hidden');
    bookingGateOpen = true;
    showSection('events-view');
    closeCustomerMenu();
    requestAnimationFrame(() => {
      const target = document.getElementById('events-grid');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function updateAuthUI() {
    const isCustomer = currentUser && currentUser.role === 'customer';
    const headerName = document.getElementById('nav-header-username');
    if (headerName) {
      headerName.textContent = isCustomer ? (currentUser.full_name || currentUser.username || '') : '';
      headerName.classList.toggle('hidden', !isCustomer);
    }
    document.getElementById('nav-user-chip').classList.toggle('hidden', !isCustomer);
    document.getElementById('nav-bookings-btn').classList.toggle('hidden', !isCustomer || !clientVisibility.my_bookings);

    if (isCustomer) {
      if (clientVisibility.my_bookings) loadNotifications();
      if (!notifPollTimer) {
        notifPollTimer = setInterval(() => {
          if (currentUser && clientVisibility.my_bookings) loadNotifications({ poll: true });
        }, 12000);
      }
      if (!eventsPollTimer) {
        eventsPollTimer = setInterval(() => {
          if (currentUser && clientVisibility.booking && document.visibilityState === 'visible') loadEvents({ poll: true });
        }, 15000);
      }
    } else {
      if (notifPollTimer) {
        clearInterval(notifPollTimer);
        notifPollTimer = null;
      }
      if (eventsPollTimer) {
        clearInterval(eventsPollTimer);
        eventsPollTimer = null;
      }
      if (clientVisibility.booking && bookingGateOpen) showSection('events-view');
    }
  }

  function getCustomBookingState() {
    const customVenue = document.getElementById('custom-venue').value
      || (document.getElementById('custom-venue').options[0] || {}).value
      || '';
    const wantsChairs = document.querySelector('input[name="wantsChairs"]:checked')?.value === 'yes';
    const chairStyle = document.getElementById('chair-style').value;
    const chairsCount = wantsChairs ? Math.max(1, Number(document.getElementById('chairs-count').value || 1)) : 0;
    const wantsSoundSystem = document.querySelector('input[name="wantsSound"]:checked')?.value === 'yes';
    const soundSystemCount = wantsSoundSystem ? Math.max(1, Number(document.getElementById('sound-count').value || 1)) : 0;
    const wantsPhotography = document.querySelector('input[name="wantsPhotography"]:checked')?.value === 'yes';

    const prices = getPriceSettings();
    const venueMeta = CUSTOM_VENUE_META[customVenue] || CUSTOM_VENUE_META.Alegria;
    const chairMeta = CHAIR_STYLE_META[chairStyle] || CHAIR_STYLE_META['كراسي شيفاري ذهبي'];
    const chairUnit = prices.chairs[chairStyle] != null ? prices.chairs[chairStyle] : 0;
    const guestsCount = Number(document.getElementById('booking-guests')?.value || 40);
    const pdfExtras = customPdfExtrasCtrl ? customPdfExtrasCtrl.getState(customVenue, guestsCount) : null;
    const baseVenuePrice = pdfExtras && pdfExtras.venuePriceOverride != null ? pdfExtras.venuePriceOverride : venueMeta.price;
    const venueImage = (pdfExtras && pdfExtras.venueImageOverride) || venueMeta.image;
    const totalPrice =
      baseVenuePrice +
      (pdfExtras ? pdfExtras.extrasPrice : 0) +
      (wantsChairs ? chairsCount * chairUnit : 0) +
      (wantsSoundSystem ? soundSystemCount * prices.soundSystem : 0) +
      (wantsPhotography ? prices.photography : 0);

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

  function getDepositState() {
    const amountInput = document.getElementById('booking-deposit-amount');
    const methodInput = document.getElementById('booking-deposit-method');
    const amount = amountInput ? Number(amountInput.value || 0) : 0;
    return {
      amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
      method: methodInput ? methodInput.value : 'cash'
    };
  }

  function updateDepositSummary(total) {
    const box = document.getElementById('booking-deposit-summary');
    if (!box) return;
    const deposit = getDepositState().amount;
    if (!deposit) {
      box.textContent = '';
      return;
    }
    const remaining = Math.round((total - deposit) * 100) / 100;
    box.textContent = remaining >= 0
      ? `العربون: ${formatCurrency(deposit)} · المتبقي: ${formatCurrency(remaining)}`
      : `العربون أكبر من إجمالي الحجز (${formatCurrency(total)})`;
  }

  // Chair styles and their prices come from the manager settings, so a changed
  // price shows here the moment the page loads.
  function renderChairOptions() {
    const select = document.getElementById('chair-style');
    if (!select) return;
    const prices = getPriceSettings();
    const current = select.value;
    select.innerHTML = Object.keys(prices.chairs).map((style) => {
      const price = prices.chairs[style] != null ? prices.chairs[style] : 0;
      return `<option value="${escapeHtml(style)}">${escapeHtml(style)} — ${formatCurrency(price)}</option>`;
    }).join('');
    if (current && prices.chairs[current] != null) select.value = current;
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
    const prices = getPriceSettings();
    const chairUnitPrice = prices.chairs[state.chairStyle] != null ? prices.chairs[state.chairStyle] : 0;
    const photoLabel = document.getElementById('booking-photo-price-label');
    if (photoLabel) photoLabel.textContent = `(${formatCurrency(prices.photography)})`;
    const chairUnitLabel = document.getElementById('booking-chair-unit-label');
    if (chairUnitLabel) chairUnitLabel.textContent = `(${formatCurrency(chairUnitPrice)} للكرسي)`;
    const soundUnitLabel = document.getElementById('booking-sound-unit-label');
    if (soundUnitLabel) soundUnitLabel.textContent = `(${formatCurrency(prices.soundSystem)} للواحد)`;
    document.getElementById('booking-price-preview').textContent = formatCurrency(state.totalPrice);
    updateDepositSummary(state.totalPrice);

    const chairsSummary = state.wantsChairs ? `${state.chairStyle} (${state.chairsCount})` : 'بدون كراسي';
    const soundSummary = state.wantsSoundSystem ? `ساوند سيستيم (${state.soundSystemCount})` : 'بدون ساوند سيستيم';
    const photoSummary = state.wantsPhotography ? `تصوير (${formatCurrency(prices.photography)})` : 'بدون تصوير';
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
    const isRgPackage = ev && ev.category === 'باقات رويال جيت';
    const needsWeddingBooking = !isRgPackage;
    const photoUnit = ev && ev.photography_price != null ? Number(ev.photography_price) : getPriceSettings().photography;
    const photoLabel = document.getElementById('booking-photo-price-label');
    if (isRgPackage) {
      document.querySelector('input[name="wantsPhotography"][value="no"]')?.click();
      document.querySelectorAll('input[name="wantsPhotography"]').forEach((radio) => { radio.disabled = true; });
    } else {
      document.querySelectorAll('input[name="wantsPhotography"]').forEach((radio) => { radio.disabled = false; });
    }
    const wantsPhotography = !isRgPackage && document.querySelector('input[name="wantsPhotography"]:checked')?.value === 'yes';
    if (photoLabel) photoLabel.textContent = needsWeddingBooking ? `(${formatCurrency(photoUnit)})` : '(مش ضمن العرض)';
    const total = base + (wantsPhotography ? photoUnit : 0);
    document.getElementById('booking-price-preview').textContent = formatCurrency(total);
    updateDepositSummary(total);
  }

  function enableCustomBooking() {
    if (!clientVisibility.custom_booking) return;
    bookingMode = 'custom';
    selectedEventId = null;
    document.getElementById('booking-mode').value = 'custom';
    document.getElementById('booking-event-id').value = '';
    document.getElementById('custom-booking-options').classList.remove('hidden');
    document.getElementById('confirm-booking-btn').disabled = false;
    document.querySelectorAll('input[name="wantsPhotography"]').forEach((radio) => { radio.disabled = false; });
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
      ${ev.category === 'باقات رويال جيت' && ev.description ? `<div class="muted" style="font-size:0.84rem; margin-top:4px;">${escapeHtml(ev.description)}</div>` : ''}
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
            التصوير متاح (${formatCurrency(ev.photography_price ?? getPriceSettings().photography)})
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
      params.set('limit', '50');
      params.set('sort', 'recent');
      if (activeSearchQuery.trim()) params.set('q', activeSearchQuery.trim());
      if (activeCategoryFilter && activeCategoryFilter !== 'all') params.set('category', activeCategoryFilter);
      if (append && eventsNextCursor) params.set('cursor', eventsNextCursor);
      const qs = params.toString();
      const eventsRes = await api(`/api/events?${qs}`);
      if (reqId !== eventsRequestSeq) return;
      const incoming = eventsRes.events || [];
      eventsList = append ? [...eventsList, ...incoming] : incoming;
      eventsList.sort((a, b) => String(b.event_date || '').localeCompare(String(a.event_date || '')) || Number(b.id) - Number(a.id));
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
    const promoInput = document.getElementById('booking-promo-code');
    const paymentModeSelect = document.getElementById('booking-payment-mode');
    if (promoInput && promoInput.value.trim() && !payload.promoCode) {
      payload.promoCode = promoInput.value.trim();
    }
    if (paymentModeSelect && !payload.paymentMode) {
      payload.paymentMode = paymentModeSelect.value === 'deposit' ? 'deposit' : 'full';
    }
    try {
      const data = await api('/api/bookings', { method: 'POST', body: payload });
      pendingBookingPayload = null;
      showToast(`تم إرسال طلب الحجز (${data.booking.booking_code}) للمدير بنجاح.`, 'success');
      if (payload.bookingType === 'custom' && data.booking && data.booking.id && triggerPdfDownload) {
        triggerPdfDownload(`/api/bookings/${data.booking.id}/summary-pdf`, `layalin-request-${data.booking.booking_code}.pdf`);
      }
      document.getElementById('booking-form').reset();
      if (eventsList[0]) selectEvent(selectedEventId || eventsList[0].id, false);
      if (clientVisibility.my_bookings) await loadMyBookings();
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
    try {
      sessionStorage.setItem('ly-auth-prompted', '1');
    } catch (err) {
      // Private mode without storage: the prompt just opens again next time.
    }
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

    let items = Array.from(track.querySelectorAll('.gallery-item'));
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

    // A photo whose file is gone leaves a hole in the strip, so the slide goes.
    track.addEventListener('error', (event) => {
      const fig = event.target && event.target.closest ? event.target.closest('.gallery-item') : null;
      if (!fig) return;
      fig.remove();
      if (typeof card.__refreshGallery === 'function') card.__refreshGallery();
    }, true);

    if (prevBtn) prevBtn.addEventListener('click', () => slideBy(-1));
    if (nextBtn) nextBtn.addEventListener('click', () => slideBy(1));

    track.addEventListener('scroll', updateActiveDot, { passive: true });
    window.addEventListener('resize', buildDots);

    // The offers and upcoming parties are added to the same track after the
    // page loads, so the slider has to pick them up and re-measure.
    const refresh = () => {
      items = Array.from(track.querySelectorAll('.gallery-item'));
      buildDots();
    };
    card.__refreshGallery = refresh;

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

  // «احجز مناسبتك معانا» reveals the packages and the booking form.
  function initBookingGate() {
    const btn = document.getElementById('open-booking-btn');
    const view = document.getElementById('events-view');
    const cta = document.getElementById('booking-cta');
    if (!btn || !view) return;

    const keepClosed = () => {
      if (!bookingGateOpen) view.classList.add('hidden');
    };

    btn.addEventListener('click', showCustomerPackages);

    keepClosed();
    setTimeout(keepClosed, 0);
    setTimeout(keepClosed, 400);
  }

  // The carousel at the top carries party offers ahead of venue photos.
  // Offer order is event date DESC, time DESC, then ID DESC.
  const HERO_CAROUSEL_OFFERS_LIMIT = 4;

  function comparePartyDateTimeThenId(a, b, dateKey, timeKey, idKey = 'id') {
    const dateOrder = String(b[dateKey] || '').localeCompare(String(a[dateKey] || ''));
    if (dateOrder) return dateOrder;
    if (timeKey) {
      const timeOrder = String(b[timeKey] || '').localeCompare(String(a[timeKey] || ''));
      if (timeOrder) return timeOrder;
    }
    return Number(b[idKey] || 0) - Number(a[idKey] || 0);
  }

  async function loadCarouselHighlights() {
    if (!clientVisibility.gallery) return;
    const track = document.getElementById('photos-gallery-grid');
    const card = document.getElementById('photos-gallery-card');
    if (!track) return;
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' }[c]));
    const slides = [];
    const shown = new Set();
    const offerBookData = new Map();
    let newestOffers = [];

    // The manager-managed gallery. When it has photos they replace the ones the
    // page ships with, so a photo the manager deleted really is gone.
    let galleryPhotos = [];
    try {
      const galleryRes = await api('/api/gallery');
      galleryPhotos = (galleryRes && galleryRes.photos) || [];
    } catch (_err) { /* the page keeps the photos it shipped with */ }

    if (clientVisibility.party_offers) {
      try {
        const offersRes = await api('/api/party-offers?limit=100');
        // Party priority is chronological: latest event date first, then latest start
        // time on that date, then newest record id as a stable tie-breaker.
        newestOffers = [...(offersRes.offers || [])]
          .sort((a, b) => comparePartyDateTimeThenId(a, b, 'eventDate', 'eventTime'));
        for (const offer of newestOffers.slice(0, HERO_CAROUSEL_OFFERS_LIMIT)) {
          const url = offer.imageUrl || '/photos/HappyDolphen1.jpg';
          const identity = `${offer.id}:${offer.eventDate}:${offer.eventTime}`;
          if (shown.has(identity)) continue;
          shown.add(identity);
          offerBookData.set(String(offer.id), offer);
          slides.push(`<figure class="gallery-item is-offer is-bookable" role="button" tabindex="0"
              data-offer-book="${esc(offer.id)}"
              aria-label="احجز تذكرة ${esc(offer.venueName)}"
              title="اضغط لحجز تذكرة">
            <img src="${esc(url)}" alt="${esc(offer.venueName)}" loading="lazy">
            <figcaption><span class="carousel-meta-line" dir="rtl"><bdi class="carousel-title" dir="rtl">${esc(offer.venueName)}</bdi><bdi class="carousel-date" dir="rtl">${esc(offerDateLabel(offer.eventDate))}</bdi><bdi class="carousel-price" dir="ltr">${esc(formatCurrency(offer.ticketPrice || 0))}</bdi></span><span class="gallery-badge">عرض حفلة</span>${offerAudienceLabel(offer.audienceAr, offer.venueName) ? `<span>${esc(offerAudienceLabel(offer.audienceAr, offer.venueName))}</span>` : ''}
              <span class="offer-book-cta">احجز تذكرة</span>
            </figcaption>
          </figure>`);
        }
        window.__layaliOfferData = offerBookData;
      } catch (_err) { /* the gallery keeps the venue photos */ }
    }

    if (clientVisibility.booking) {
      try {
        // The home carousel uses ticketed party offers above; legacy events remain available in the booking form, not this carousel.
        const eventsRes = await api('/api/events?limit=50');
        const today = new Date().toISOString().slice(0, 10);
        const upcoming = (eventsRes.events || [])
          .filter((ev) => String(ev.event_date || '') >= today)
          .sort((a, b) => String(b.event_date).localeCompare(String(a.event_date)) || Number(b.id) - Number(a.id))
          .slice(0, 4);
        // Only add legacy event cards when no dated ticket offers were returned. This keeps a newest dated party at the first visual card.
        for (const ev of (newestOffers.length ? [] : upcoming)) {
          slides.push(`<figure class="gallery-item is-upcoming">
            <img src="${esc(ev.image_url || '/photos/Screenshot 2026-12-03 182709.png')}" alt="${esc(ev.title)}" loading="lazy">
            <figcaption><span class="carousel-meta-line" dir="rtl"><bdi class="carousel-title" dir="rtl">${esc(ev.title)}</bdi><bdi class="carousel-date" dir="rtl">${esc(offerDateLabel(ev.event_date))}</bdi><bdi class="carousel-price" dir="ltr">${esc(formatCurrency(ev.price))}</bdi></span><span class="gallery-badge">حفلة جاية</span></figcaption>
          </figure>`);
        }
      } catch (_err) { /* same */ }
    }

    if (galleryPhotos.length) {
      track.querySelectorAll('.gallery-item').forEach((el) => el.remove());
      for (const photo of (newestOffers.length ? [] : galleryPhotos)) {
        if (shown.has(photo.imageUrl)) continue;
        shown.add(photo.imageUrl);
        slides.push(`<figure class="gallery-item">
          <img src="${esc(photo.imageUrl)}" alt="${esc(photo.captionAr || 'قاعة من قاعات ليالي')}" loading="lazy">
          <figcaption>${esc(photo.captionAr || '')}</figcaption>
        </figure>`);
      }
    }

    if (!slides.length) return;
    track.querySelectorAll('.gallery-item.is-offer, .gallery-item.is-upcoming').forEach((el) => el.remove());
    track.insertAdjacentHTML('afterbegin', slides.join(''));
    if (card && typeof card.__refreshGallery === 'function') card.__refreshGallery();
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await window.__layaliVisibilityReady;
    clientBooted = true;
    window.addEventListener('focus', loadClientVisibility);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') loadClientVisibility();
    });
    if (window.LayaliTickets) {
      customerTicketsCtrl = window.LayaliTickets.mountCustomer('upcoming-parties-list');
    }
    initPhotosGallerySlider();
    initBookingGate();
    loadCarouselHighlights();
    document.querySelectorAll('[data-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sectionId = btn.getAttribute('data-section');
        if (sectionId === 'events-view') {
          showCustomerPackages();
          return;
        }
        closeCustomerMenu();
        showSection(sectionId);
      });
    });

    document.getElementById('close-auth-modal').addEventListener('click', closeAuthModal);
    document.getElementById('auth-modal').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeAuthModal();
    });
    document.getElementById('tab-register-btn').addEventListener('click', () => switchAuthTab('register'));
    document.getElementById('tab-login-btn').addEventListener('click', () => switchAuthTab('login'));
    if (window.LayaliPasswordReset) window.LayaliPasswordReset.mount('client');

    document.getElementById('nav-logout-btn').addEventListener('click', async () => {
      try {
        await api('/api/auth/logout', { method: 'POST' });
      } catch (err) {
        // The session is cleared on the server either way; go to the login page.
      }
      currentUser = null;
      updateAuthUI();
      window.location.replace('/login');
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
          onChange: updateCustomBookingUI,
          canEditItems: false
        })
      : null;

    await loadPriceSettings();
    renderChairOptions();
    updateCustomBookingUI();
    updatePackagePricePreview();

    document.getElementById('booking-deposit-amount').addEventListener('input', () => {
      if (bookingMode === 'custom') updateCustomBookingUI();
      else updatePackagePricePreview();
    });

    document.getElementById('custom-venue').addEventListener('change', updateCustomBookingUI);
    // The venue list lives in the database, so the manager can add or delete a
    // hall and this dropdown follows without touching the page.
    loadVenueOptions('custom-venue').then((list) => { if (list) updateCustomBookingUI(); });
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

    // One builder feeds both the submit button and the draft PDF button, so the file
    // he downloads is exactly the request this form would send.
    function buildBookingPayload() {
      if (bookingMode === 'custom') {
        const state = getCustomBookingState();
        return {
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
          depositAmount: getDepositState().amount,
          depositMethod: getDepositState().method,
          partyTitle: document.getElementById('booking-title').value,
          requestedDate: document.getElementById('booking-date').value,
          guestCount: Number(document.getElementById('booking-guests').value),
          customerNotes: document.getElementById('booking-notes').value
        };
      }
      const eventId = Number(document.getElementById('booking-event-id').value);
      if (!eventId) return null;
      return {
        bookingType: 'package',
        eventId,
        wantsPhotography: document.querySelector('input[name="wantsPhotography"]:checked')?.value === 'yes',
        depositAmount: getDepositState().amount,
        depositMethod: getDepositState().method,
        partyTitle: document.getElementById('booking-title').value,
        requestedDate: document.getElementById('booking-date').value,
        guestCount: Number(document.getElementById('booking-guests').value),
        customerNotes: document.getElementById('booking-notes').value
      };
    }

    document.getElementById('booking-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = buildBookingPayload();
      if (!payload) {
        showToast('يرجى اختيار باقة إيفينت أو الضغط على حجز خاص.', 'error');
        return;
      }

      if (!currentUser || currentUser.role !== 'customer') {
        pendingBookingPayload = payload;
        openAuthModal(true);
        return;
      }
      await submitPendingOrFormBooking(payload);
    });

    const bookingPdfBtn = document.getElementById('booking-pdf-btn');
    if (bookingPdfBtn) {
      bookingPdfBtn.addEventListener('click', async () => {
        const payload = buildBookingPayload();
        if (!payload) {
          showToast('يرجى اختيار باقة إيفينت أو الضغط على حجز خاص.', 'error');
          return;
        }
        await downloadBookingDraftPdf(payload, bookingPdfBtn);
      });
    }

    // The photo input is invisible, so the chosen file name is shown in its place.
    const regPhotoInput = document.getElementById('reg-photo');
    const regPhotoName = document.querySelector('[data-file-name-for="reg-photo"]');
    if (regPhotoInput && regPhotoName) {
      regPhotoInput.addEventListener('change', () => {
        const file = regPhotoInput.files && regPhotoInput.files[0];
        regPhotoName.textContent = file ? 'صورة محددة' : 'لم يتم اختيار صورة';
        if (file && file.size > 6 * 1024 * 1024) {
          regPhotoInput.value = '';
          regPhotoName.textContent = 'لم يتم اختيار صورة';
          showToast('حجم الصورة أكبر من 6 ميجابايت.', 'error');
        }
      });
    }

    document.getElementById('register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('reg-error');
      errEl.classList.add('hidden');
      // Same rules the server applies (services/validation.js); this copy only
      // decides which message is shown before the request goes out.
      const rules = window.LayaliValidate;
      const typedName = document.getElementById('reg-fullname').value.trim();
      const typedPhone = document.getElementById('reg-phone').value.trim();
      const typedEmail = document.getElementById('reg-email').value.trim();
      const showFieldError = (message) => {
        errEl.textContent = message;
        errEl.classList.remove('hidden');
      };
      if (rules && !rules.isValidFullName(typedName)) return showFieldError(rules.MESSAGES.name);
      if (rules && !rules.isValidPhone(typedPhone)) return showFieldError(rules.MESSAGES.phone);
      if (rules && !rules.isValidEmail(typedEmail)) return showFieldError(rules.MESSAGES.email);
      try {
        let avatarData = '';
        const photoInput = document.getElementById('reg-photo');
        const photoFile = photoInput && photoInput.files && photoInput.files[0];
        if (photoFile) {
          if (photoFile.size > 6 * 1024 * 1024) throw new Error('حجم الصورة أكبر من 6 ميجابايت.');
          avatarData = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(photoFile);
          });
        }
        const res = await api('/api/auth/register', {
          method: 'POST',
          body: {
            fullName: typedName,
            phone: rules ? rules.normalizePhone(typedPhone) : typedPhone,
            email: typedEmail,
            gender: document.getElementById('reg-gender').value,
            avatarData,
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
            identifier: document.getElementById('login-email').value.trim(),
            username: document.getElementById('login-email').value.trim(),
            email: document.getElementById('login-email').value.trim(),
            mobile: document.getElementById('login-email').value.trim(),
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
      const [meRes] = await Promise.all([
        api('/api/auth/me'),
        clientVisibility.booking ? loadEvents({ append: false }) : Promise.resolve()
      ]);
      currentUser = meRes.user && meRes.user.role === 'customer' ? meRes.user : null;
      updateAuthUI();
      // The site asks a visitor for an account as soon as it opens, so the
      // navbar no longer carries a login button. Once per browser session, so
      // closing the dialog does not bring it back on every reload.
      let alreadyPrompted = false;
      try {
        alreadyPrompted = sessionStorage.getItem('ly-auth-prompted') === '1';
      } catch (err) {
        alreadyPrompted = false;
      }
      if (!currentUser && !alreadyPrompted) {
        openAuthModal(false);
      }
    } catch (err) {
      renderEvents(err.message);
      showToast('تعذر تحميل البيانات من الخادم: ' + err.message, 'error');
    }
  });

  // A party-offer card on the home page opens the same ticket dialog, priced from
  // that offer, so the price on the card is the price the customer pays.
  function offerDataFromCard(card) {
    const id = card.getAttribute('data-offer-book');
    const source = window.__layaliOfferData && window.__layaliOfferData.get(id);
    if (source) return source;
    const img = card.querySelector('img');
    return { id, venueName: card.getAttribute('aria-label') || '', imageUrl: img ? img.getAttribute('src') : '' };
  }

  document.addEventListener('click', (event) => {
    const card = event.target.closest('[data-offer-book]');
    if (!card || !window.LayaliTickets || !clientVisibility.party_offers) return;
    event.preventDefault();
    window.LayaliTickets.openOfferBooking(offerDataFromCard(card));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest && event.target.closest('[data-offer-book]');
    if (!card || !window.LayaliTickets || !clientVisibility.party_offers) return;
    event.preventDefault();
    window.LayaliTickets.openOfferBooking(offerDataFromCard(card));
  });
})();
