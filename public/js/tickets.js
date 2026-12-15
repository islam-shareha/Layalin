(function (root) {
  'use strict';

  /**
   * Ticket booking UI for upcoming parties.
   * Customer side: «الحفلات الجاية» cards plus a booking step (tickets, price,
   * payment method, InstaPay transfer screenshot).
   * Desk side (manager / staff): the same flow for a chosen customer, the payment
   * settings, and the pending payments the manager confirms to issue the QR.
   */

  const ui = root.LayaliUI || {};
  const esc = ui.escapeHtml || ((value) => String(value == null ? '' : value));
  const api = ui.api;
  const showToast = ui.showToast || (() => {});

  const METHOD_LABELS = { instapay: 'انستا باي', fawry: 'فوري', paymob: 'باي موب' };

  function fmt(value) {
    const n = Number(value) || 0;
    return `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م`;
  }

  // Date-only: take the calendar day the API sent and build it locally, so the
  // day never shifts with the viewer's timezone.
  function dateLabel(value) {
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

  function readImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve('');
      if (!/^image\//i.test(file.type)) return reject(new Error('ارفع صورة بصيغة JPG أو PNG.'));
      if (file.size > 6 * 1024 * 1024) return reject(new Error('حجم الصورة أكبر من 6 ميجابايت.'));
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('مش قادر أقرأ الصورة.'));
      reader.readAsDataURL(file);
    });
  }

  // Fawry is only offered when a real merchant account is wired; otherwise the
  // customer would get a code that cannot be paid at any Fawry branch.
  function methodRadios(name, settings, selected, options) {
    const opts = options || {};
    const fawryLive = Boolean(opts.fawryLive);
    const showFawry = fawryLive || opts.demoFawry;
    const fawryNote = fawryLive
      ? 'بيتولد كود دفع تروح تدفع بيه في أي فرع فوري'
      : 'نسخة تجريبية: كود محلي مش للدفع في الفرع';
    return `
      <div class="ticket-methods">
        ${opts.paymobConfigured ? `
        <label class="ticket-method">
          <input type="radio" name="${esc(name)}" value="paymob" ${selected === 'paymob' ? 'checked' : ''}>
          <span><strong>باي موب</strong><small>دفع إلكتروني آمن عبر صفحة Paymob</small></span>
        </label>` : ''}
        <label class="ticket-method">
          <input type="radio" name="${esc(name)}" value="instapay" ${selected === 'instapay' ? 'checked' : ''}>
          <span>
            <strong>انستا باي</strong>
            <small>تحويل على ${esc(settings.instapayNumber || 'رقم لسه مش متحدد')} + صورة التحويل</small>
          </span>
        </label>
        ${showFawry ? `
        <label class="ticket-method">
          <input type="radio" name="${esc(name)}" value="fawry" ${selected === 'fawry' ? 'checked' : ''}>
          <span>
            <strong>فوري${fawryLive ? '' : ' (تجريبي)'}</strong>
            <small>${fawryLabelSafe(fawryNote)}</small>
          </span>
        </label>` : ''}
      </div>
      ${fawryLive ? '' : '<p class="muted" style="font-size:0.8rem;margin:6px 0 0;">فوري مش متاح للدفع دلوقتي. الدفع المتاح حالياً انستا باي مع صورة التحويل وتأكيد المدير.</p>'}`;
  }

  function fawryLabelSafe(value) {
    return esc(value);
  }

  // ---------------------------------------------------------------- customer
  function mountCustomer(containerId) {
    const box = document.getElementById(containerId);
    if (!box || !api) return null;
    let state = { events: [], settings: {}, payable: { instapay: true, fawry: false, paymob: false } };

    function card(event) {
      const soldOut = event.remaining <= 0;
      return `
        <article class="ticket-card ${soldOut ? 'is-soldout' : ''}" data-ticket-event="${event.id}">
          <div class="ticket-card-media">
            ${event.imageUrl
              ? `<img src="${esc(event.imageUrl)}" alt="${esc(event.title)}" loading="lazy">`
              : '<span class="ticket-card-placeholder">حفلة</span>'}
          </div>
          <div class="ticket-card-body">
            <h3 class="ticket-card-title">${esc(event.title)}</h3>
            <p class="ticket-card-meta"><bdi dir="auto">${esc(event.venueName || '')}</bdi> · <bdi dir="auto">${esc(dateLabel(event.eventDate))}</bdi>${event.timeSlot ? ` · <bdi dir="auto">${esc(event.timeSlot)}</bdi>` : ''}</p>
            <div class="ticket-card-foot" dir="rtl">
              <strong class="tabular"><bdi dir="ltr">${fmt(event.ticketPrice)}</bdi></strong>
              <span class="muted">${soldOut ? 'خلصت التذاكر' : `فاضل ${event.remaining} تذكرة`}</span>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-ticket-book="${event.id}" ${soldOut ? 'disabled' : ''}>احجز تذكرة</button>
          </div>
        </article>`;
    }

    function render() {
      if (!state.events.length) {
        box.innerHTML = '<div class="card-subtle muted">مفيش حفلات متاحة للتذاكر دلوقتي.</div>';
        return;
      }
      box.innerHTML = `<div class="ticket-grid">${state.events.map(card).join('')}</div>`;
    }

    async function load() {
      const clientVis = root.__layaliPortalVisibility && root.__layaliPortalVisibility.client;
      if (clientVis && clientVis.gallery === false && clientVis.party_offers === false) {
        state.events = [];
        render();
        return;
      }
      try {
        const data = await api('/api/tickets/upcoming');
        state = {
          events: ((data && data.events) || []).sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')) || Number(b.id) - Number(a.id)),
          settings: (data && data.settings) || {},
          payable: (data && data.payableMethods) || { instapay: true, fawry: false, paymob: false }
        };
        render();
      } catch (err) {
        box.innerHTML = `<div class="card-subtle muted">${esc(err.message)}</div>`;
      }
    }

    function openBooking(event) {
      // The number on the card and the server's ceiling are the same figure: when
      // the server sent a remaining count, the dialog cannot ask for more than it.
      const remainingKnown = event.remaining !== null && event.remaining !== undefined && Number.isFinite(Number(event.remaining));
      const remaining = remainingKnown ? Math.max(0, Number(event.remaining)) : null;
      if (remaining !== null && remaining <= 0) {
        showToast('الحفلة دي مفيش تذاكر فاضلة فيها.', 'error');
        return;
      }
      const cap = remaining !== null ? remaining : 20;
      const overlay = document.createElement('div');
      overlay.className = 'ui-dialog-backdrop';
      overlay.innerHTML = `
        <div class="ui-dialog ticket-dialog" role="dialog" aria-modal="true">
          <h3 class="ticket-dialog-title">${esc(event.title)}</h3>
          <p class="muted ticket-dialog-meta"><bdi dir="auto">${esc(event.venueName || '')}</bdi> · <bdi dir="auto">${esc(dateLabel(event.eventDate))}</bdi>${event.timeSlot ? ` · <bdi dir="auto">${esc(event.timeSlot)}</bdi>` : ''}</p>
          <div class="form-group">
            <label class="form-label">عدد التذاكر</label>
            <input class="form-control tabular" id="ticket-count" type="number" min="1" max="${cap}" value="1">
            ${remaining !== null ? `<span class="muted" style="font-size:0.8rem;">فاضل ${remaining} تذكرة للحفلة دي.</span>` : ''}
          </div>
          ${methodRadios('ticket-method', state.settings, 'instapay', { fawryLive: state.payable.fawry, paymobConfigured: state.payable.paymob })}
          <div class="form-group" id="ticket-transfer-box">
            <label class="form-label">صورة تحويل انستا باي (مطلوبة)</label>
            <label class="file-pick" for="ticket-transfer"><span class="file-pick-btn">اختر صورة التحويل</span><span class="file-pick-name" data-file-name-for="ticket-transfer">لم يتم اختيار صورة</span><input class="file-pick-input" id="ticket-transfer" type="file" accept="image/*"></label>
          </div>
          ${!(root.__layaliPortalVisibility && root.__layaliPortalVisibility.client && root.__layaliPortalVisibility.client.promo_code === false) ? `
          <div class="form-group">
            <label class="form-label" for="ticket-promo-code">كود الخصم (اختياري)</label>
            <div style="display:flex; gap:8px;">
              <input class="form-control" id="ticket-promo-code" placeholder="أدخل كود الخصم" style="flex:1;">
              <button type="button" class="btn btn-secondary btn-sm" id="ticket-promo-apply">تطبيق</button>
            </div>
            <div id="ticket-promo-msg" class="muted" style="font-size:0.82rem; margin-top:4px;"></div>
          </div>` : ''}
          <div class="form-group">
            <label class="form-label" for="ticket-referral-code">كود دعوة صديق (اختياري)</label>
            <div style="display:flex; gap:8px;">
              <input class="form-control" id="ticket-referral-code" placeholder="مثال: LAYALI-XXXXXX" style="flex:1;">
              <button type="button" class="btn btn-secondary btn-sm" id="ticket-referral-apply">تحقق</button>
            </div>
            <div id="ticket-referral-msg" class="muted" style="font-size:0.82rem; margin-top:4px;"></div>
          </div>
          <div class="form-group">
            <label class="form-label" for="ticket-redeem-points">استبدال نقاط الولاء (اختياري)</label>
            <input class="form-control tabular" id="ticket-redeem-points" type="number" min="0" value="0" placeholder="عدد النقاط">
          </div>
          <div class="ticket-total-row">
            <span>الإجمالي</span>
            <strong class="tabular" id="ticket-total">${fmt(event.ticketPrice)}</strong>
          </div>
          <div class="ui-dialog-actions" style="margin-top:14px;">
            <button type="button" class="btn btn-primary btn-sm" id="ticket-submit">تأكيد الحجز</button>
            <button type="button" class="btn btn-secondary btn-sm" id="ticket-cancel">إلغاء</button>
          </div>
          <div id="ticket-result" class="ticket-result hidden"></div>
        </div>`;
      document.body.appendChild(overlay);

      const countInput = overlay.querySelector('#ticket-count');
      const totalBox = overlay.querySelector('#ticket-total');
      const promoInput = overlay.querySelector('#ticket-promo-code');
      const promoApplyBtn = overlay.querySelector('#ticket-promo-apply');
      const promoMsg = overlay.querySelector('#ticket-promo-msg');
      const referralInput = overlay.querySelector('#ticket-referral-code');
      const referralApplyBtn = overlay.querySelector('#ticket-referral-apply');
      const referralMsg = overlay.querySelector('#ticket-referral-msg');
      const redeemInput = overlay.querySelector('#ticket-redeem-points');
      let appliedPromo = null;
      let appliedReferral = null;
      const transferBox = overlay.querySelector('#ticket-transfer-box');
      const transferInput = overlay.querySelector('#ticket-transfer');
      const transferLabel = overlay.querySelector('[data-file-name-for="ticket-transfer"]');
      transferInput.addEventListener('change', () => {
        const file = transferInput.files && transferInput.files[0];
        if (transferLabel) transferLabel.textContent = file ? 'صورة محددة' : 'لم يتم اختيار صورة';
        if (file && file.size > 6 * 1024 * 1024) {
          transferInput.value = '';
          if (transferLabel) transferLabel.textContent = 'لم يتم اختيار صورة';
          showToast('حجم الصورة أكبر من 6 ميجابايت.', 'error');
        }
      });
      const resultBox = overlay.querySelector('#ticket-result');

      const close = () => overlay.remove();
      overlay.querySelector('#ticket-cancel').addEventListener('click', close);
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close();
      });

      const computeCurrentBaseTotal = () => {
        const n = Math.max(1, Math.min(cap, Number(countInput.value) || 1));
        countInput.value = n;
        return n * Number(event.ticketPrice);
      };

      const renderTotal = () => {
        const base = computeCurrentBaseTotal();
        let current = base;
        if (appliedPromo) {
          const discount = appliedPromo.discountType === 'percent'
            ? (current * Number(appliedPromo.discountValue)) / 100
            : Number(appliedPromo.discountValue);
          current = Math.max(0, current - Math.min(current, discount));
        }
        if (appliedReferral) {
          const refDisc = Math.min(50, Math.round(current * 0.25));
          current = Math.max(0, current - Math.min(current, refDisc));
        }
        const pts = Math.max(0, Math.floor(Number(redeemInput && redeemInput.value) || 0));
        if (pts > 0) {
          current = Math.max(0, current - Math.min(current, pts));
        }
        const finalVal = Math.round(current * 100) / 100;
        if (finalVal < base) {
          totalBox.textContent = `${fmt(finalVal)} (بدلاً من ${fmt(base)})`;
        } else {
          totalBox.textContent = fmt(base);
        }
      };

      const syncTotal = () => {
        renderTotal();
      };
      countInput.addEventListener('input', syncTotal);
      if (redeemInput) redeemInput.addEventListener('input', syncTotal);

      if (referralApplyBtn && referralInput) {
        referralApplyBtn.addEventListener('click', async () => {
          const code = String(referralInput.value || '').trim();
          if (!code) {
            appliedReferral = null;
            if (referralMsg) {
              referralMsg.style.color = 'var(--status-rejected)';
              referralMsg.textContent = 'أدخل كود الدعوة أولاً.';
            }
            renderTotal();
            return;
          }
          try {
            const check = await api('/api/loyalty/validate-referral', {
              method: 'POST',
              body: { code, orderAmount: computeCurrentBaseTotal() }
            });
            appliedReferral = check;
            if (referralMsg) {
              referralMsg.style.color = 'var(--status-approved)';
              referralMsg.textContent = `كود دعوة صحيح (${check.code}): خصم ${fmt(check.discountAmount)}`;
            }
            renderTotal();
          } catch (err) {
            appliedReferral = null;
            if (referralMsg) {
              referralMsg.style.color = 'var(--status-rejected)';
              referralMsg.textContent = err.message;
            }
            renderTotal();
          }
        });
      }

      if (promoApplyBtn && promoInput) {
        promoApplyBtn.addEventListener('click', async () => {
          const code = String(promoInput.value || '').trim();
          if (!code) {
            appliedPromo = null;
            if (promoMsg) {
              promoMsg.style.color = 'var(--status-rejected)';
              promoMsg.textContent = 'أدخل كود الخصم أولاً.';
            }
            renderTotal();
            return;
          }
          try {
            const base = computeCurrentBaseTotal();
            const check = await api(`/api/promos/validate?code=${encodeURIComponent(code)}&amount=${encodeURIComponent(String(base))}`);
            appliedPromo = check;
            if (promoMsg) {
              promoMsg.style.color = 'var(--status-approved)';
              promoMsg.textContent = `تم تطبيق (${check.code}): خصم ${fmt(check.discountAmount)}`;
            }
            renderTotal();
          } catch (err) {
            appliedPromo = null;
            if (promoMsg) {
              promoMsg.style.color = 'var(--status-rejected)';
              promoMsg.textContent = err.message;
            }
            renderTotal();
          }
        });
      }
      overlay.querySelectorAll('input[name="ticket-method"]').forEach((radio) => {
        radio.addEventListener('change', () => {
          const method = overlay.querySelector('input[name="ticket-method"]:checked').value;
          transferBox.classList.toggle('hidden', method !== 'instapay');
        });
      });

      overlay.querySelector('#ticket-submit').addEventListener('click', async (evt) => {
        const btn = evt.currentTarget;
        const method = overlay.querySelector('input[name="ticket-method"]:checked').value;
        btn.disabled = true;
        try {
          let transferImage = '';
          if (method === 'instapay') {
            transferImage = await readImageFile(transferInput.files && transferInput.files[0]);
            if (!transferImage) throw new Error('ارفع صورة التحويل الأول.');
          }
          const promoCodeValue = promoInput ? String(promoInput.value || '').trim() : '';
          const referralCodeValue = referralInput ? String(referralInput.value || '').trim() : '';
          const redeemPointsValue = redeemInput ? Math.max(0, Math.floor(Number(redeemInput.value) || 0)) : 0;
          const data = await api('/api/tickets', {
            method: 'POST',
            body: {
              eventId: event.id || undefined,
              offerId: event.offerId || undefined,
              tickets: Number(countInput.value),
              method,
              transferImage,
              promoCode: promoCodeValue || undefined,
              referralCode: referralCodeValue || undefined,
              redeemPoints: redeemPointsValue || undefined
            }
          });
          const lines = (data.payment && data.payment.instructions && data.payment.instructions.lines) || [];
          resultBox.classList.remove('hidden');
          if (data.payment && data.payment.redirectUrl) {
            resultBox.innerHTML = `<p>تم تسجيل الحجز. جارٍ التحويل إلى Paymob لإتمام الدفع...</p><a class="btn btn-primary" href="${esc(data.payment.redirectUrl)}">الانتقال إلى Paymob للدفع</a>`;
            window.location.assign(data.payment.redirectUrl);
          } else {
            resultBox.innerHTML = `
            <h4>${esc((data.payment.instructions && data.payment.instructions.title) || 'خطوات الدفع')}</h4>
            <p class="tabular">كود الحجز: <strong>${esc(data.booking.booking_code)}</strong></p>
            <ul>${lines.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
            <p class="muted">الطلب متسجل «بانتظار تأكيد الدفع». التذكرة بالـ QR بتطلع بعد ما المدير يأكد الدفع.</p>`;
          }
          btn.classList.add('hidden');
          await load();
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });

      syncTotal();
    }

    box.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-ticket-book]');
      if (!btn) return;
      const id = Number(btn.getAttribute('data-ticket-book'));
      const found = state.events.find((item) => Number(item.id) === id);
      if (found) openBooking(found);
    });

    load();
    const controller = { reload: load, openItem: openBooking };
    box.__ticketCtrl = controller;
    return controller;
  }

  // ------------------------------------------------------------- manager/staff
  function mountDesk(options) {
    const opts = options || {};
    const box = document.getElementById(opts.containerId);
    if (!box || !api) return null;
    const prefix = opts.prefix || 'tkt';
    const canManage = Boolean(opts.canManageSettings);
    const id = (suffix) => `${prefix}-tkt-${suffix}`;

    let state = {
      events: [],
      settings: {},
      providers: { fawry: { live: false }, instapay: { live: false }, paymob: { configured: false, mode: 'test', needs: [] } },
      customers: [],
      selectedCustomer: null,
      pending: [],
      settled: []
    };

    function render() {
      box.innerHTML = `
        ${canManage ? `
        <section class="card stack-sm">
          <h3 class="card-title" style="margin:0;">إعدادات الدفع</h3>
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="${id('instapay')}">رقم انستا باي</label>
              <input class="form-control tabular" id="${id('instapay')}" type="text" value="${esc(state.settings.instapayNumber || '')}" placeholder="01xxxxxxxxx">
            </div>
            <div class="form-group">
              <label class="form-label" for="${id('fawry')}">كود الخدمة في فوري</label>
              <input class="form-control" id="${id('fawry')}" type="text" value="${esc(state.settings.fawryCode || '')}" placeholder="اختياري">
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="${id('save-settings')}">حفظ إعدادات الدفع</button>
          <p class="muted" style="font-size:0.8rem;margin:8px 0 0;">
            الربط الحقيقي بفوري وانستا باي بيتفعّل بمفاتيح التاجر في إعدادات السيرفر. لحد ما تتضاف، الدفع بيتسجل «بانتظار التأكيد» وأنت اللي بتأكده.
          </p>
        </section>` : ''}

        <section class="card stack-sm">
          <h3 class="card-title" style="margin:0;">تذكرة جديدة لعميل</h3>
          <p class="muted" style="font-size:0.8rem;margin:0 0 8px;">
            فوري: ${state.providers.fawry.live ? 'مفعّل بمفاتيح التاجر' : 'يدوي (نسخة تجريبية، الكود مش للدفع في الفرع)'} ·
            انستا باي: ${state.providers.instapay.live ? 'مفعّل بجيت واي' : 'يدوي (صورة التحويل + تأكيد المدير)'} ·
            Paymob: ${state.providers.paymob.configured ? `مفعّل (${state.providers.paymob.mode === 'live' ? 'Live' : 'Test'})` : 'غير مفعّل'}
          </p>
          ${canManage && state.providers.paymob.configured ? `<p class="muted" style="font-size:0.8rem;">Paymob configured in ${state.providers.paymob.mode === 'live' ? 'Live' : 'Test'} mode. Keys are hidden.</p>` : ''}
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="${id('event')}">الحفلة</label>
              <select class="form-control" id="${id('event')}">
                ${state.events.map((event) => `<option value="${event.id}">${esc(event.title)} · ${esc(dateLabel(event.eventDate))} · ${fmt(event.ticketPrice)}</option>`).join('') || '<option value="">مفيش حفلات متاحة</option>'}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="${id('customer-search')}">العميل</label>
              <input class="form-control" id="${id('customer-search')}" type="search" placeholder="ابحث بالاسم أو الموبايل">
              <div class="ticket-customer-results" id="${id('customers')}"></div>
            </div>
            <div class="form-group">
              <label class="form-label" for="${id('tickets')}">عدد التذاكر</label>
              <input class="form-control tabular" id="${id('tickets')}" type="number" min="1" value="1">
            </div>
          </div>
          ${methodRadios(`${prefix}-tkt-method`, state.settings, 'instapay', { fawryLive: state.providers.fawry.live, demoFawry: true, paymobConfigured: false })}
          <div class="form-group" id="${id('transfer-box')}">
            <label class="form-label">صورة تحويل انستا باي (مطلوبة للانستا باي)</label>
            <label class="file-pick" for="${id('transfer')}"><span class="file-pick-btn">اختر صورة التحويل</span><span class="file-pick-name" data-file-name-for="${id('transfer')}">لم يتم اختيار صورة</span><input class="file-pick-input" id="${id('transfer')}" type="file" accept="image/*"></label>
          </div>
          <div class="row-between" style="gap:10px;flex-wrap:wrap;">
            <strong class="tabular" id="${id('total')}">—</strong>
            <button type="button" class="btn btn-primary btn-sm" id="${id('collect')}">تسجيل الدفع وإصدار التذكرة</button>
          </div>
          <div id="${id('result')}" class="ticket-result hidden"></div>
        </section>

        <section class="card stack-sm">
          <h3 class="card-title" style="margin:0;">دفعات تذاكر بانتظار التأكيد</h3>
          <div id="${id('pending')}"></div>
        </section>`;

      wire();
    }

    function renderCustomers() {
      const listBox = document.getElementById(id('customers'));
      if (!listBox) return;
      if (!state.customers.length) {
        listBox.innerHTML = '<div class="muted" style="font-size:0.82rem;">اكتب اسم أو موبايل العميل.</div>';
        return;
      }
      listBox.innerHTML = state.customers.map((customer) => `
        <button type="button" class="ticket-customer-btn ${state.selectedCustomer && state.selectedCustomer.id === customer.id ? 'is-on' : ''}" data-ticket-customer="${customer.id}">
          <strong>${esc(customer.name)}</strong>
          <span class="muted">${esc(customer.phone || '')}</span>
        </button>`).join('');
    }

    function renderPending() {
      const listBox = document.getElementById(id('pending'));
      if (!listBox) return;
      const settledBlock = state.settled.length ? `
        <h4 class="card-title" style="margin:16px 0 6px; font-size:0.95rem;">اتأكدت مؤخراً</h4>
        <div>${state.settled.map((row) => `
          <div class="ticket-pending-row">
            <div>
              <strong>${esc(row.party_title)}</strong>
              <span class="muted"> · ${esc(row.client_name || '')} · ${row.ticket_count} تذكرة · ${fmt(row.total_price)}</span>
              <div class="muted" style="font-size:0.8rem;">كود: ${esc(row.booking_code)} · اتأكد عن طريق: <strong>${esc(row.settledByLabel || '—')}</strong>${row.settled_at ? ` · ${esc(ui.formatDateTime ? ui.formatDateTime(row.settled_at) : '')}` : ''}</div>
            </div>
          </div>`).join('')}</div>` : '';
      if (!state.pending.length) {
        listBox.innerHTML = '<div class="muted" style="font-size:0.85rem;">مفيش دفعات بانتظار التأكيد.</div>' + settledBlock;
        return;
      }
      listBox.innerHTML = state.pending.map((row) => `
        <div class="ticket-pending-row">
          <div>
            <strong>${esc(row.party_title)}</strong>
            <span class="muted"> · ${esc(row.client_name || '')} · ${row.ticket_count} تذكرة · ${fmt(row.total_price)} · ${esc(METHOD_LABELS[row.payment_method] || row.payment_method)}</span>
            <div class="muted" style="font-size:0.8rem;">كود: ${esc(row.booking_code)} · المبلغ: ${fmt(row.total_price)}${row.payment_reference ? ` · مرجع: ${esc(row.payment_reference)}` : ''}</div>
          </div>
          <div class="ticket-pending-actions">
            ${row.transfer_image ? `<a class="btn btn-secondary btn-sm" href="${esc(row.transfer_image)}" target="_blank" rel="noopener">صورة التحويل</a>` : ''}
            <input class="form-control tabular" style="max-width:200px;" type="text" data-ticket-ref="${row.id}" placeholder="رقم عملية التحويل">
            <button type="button" class="btn btn-primary btn-sm" data-ticket-confirm="${row.id}">تأكيد الدفع وإصدار QR</button>
          </div>
        </div>`).join('') + settledBlock;
    }

    function syncTotal() {
      const eventSelect = document.getElementById(id('event'));
      const countInput = document.getElementById(id('tickets'));
      const totalBox = document.getElementById(id('total'));
      if (!eventSelect || !countInput || !totalBox) return;
      const event = state.events.find((item) => String(item.id) === String(eventSelect.value));
      const tickets = Math.max(1, Number(countInput.value) || 1);
      totalBox.textContent = event ? fmt(tickets * Number(event.ticketPrice)) : '—';
    }

    function wire() {
      const imageInput = document.getElementById(id('transfer'));
      imageInput?.addEventListener('change', () => {
        const label = document.querySelector(`[data-file-name-for="${id('transfer')}"]`);
        const file = imageInput.files && imageInput.files[0];
        if (label) label.textContent = file ? 'صورة محددة' : 'لم يتم اختيار صورة';
        if (file && file.size > 6 * 1024 * 1024) {
          imageInput.value = '';
          if (label) label.textContent = 'لم يتم اختيار صورة';
          showToast('حجم الصورة أكبر من 6 ميجابايت.', 'error');
        }
      });
      const searchInput = document.getElementById(id('customer-search'));
      if (searchInput) {
        let timer = null;
        searchInput.addEventListener('input', () => {
          clearTimeout(timer);
          timer = setTimeout(async () => {
            try {
              const data = await api(`/api/tickets/customers?q=${encodeURIComponent(searchInput.value || '')}`);
              state.customers = (data && data.customers) || [];
              renderCustomers();
            } catch (err) {
              showToast(err.message, 'error');
            }
          }, 250);
        });
      }

      document.getElementById(id('customers'))?.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-ticket-customer]');
        if (!btn) return;
        const found = state.customers.find((item) => String(item.id) === btn.getAttribute('data-ticket-customer'));
        state.selectedCustomer = found || null;
        renderCustomers();
      });

      document.getElementById(id('event'))?.addEventListener('change', syncTotal);
      document.getElementById(id('tickets'))?.addEventListener('input', syncTotal);

      box.querySelectorAll(`input[name="${prefix}-tkt-method"]`).forEach((radio) => {
        radio.addEventListener('change', () => {
          const checked = box.querySelector(`input[name="${prefix}-tkt-method"]:checked`);
          document.getElementById(id('transfer-box'))?.classList.toggle('hidden', !checked || checked.value !== 'instapay');
        });
      });

      document.getElementById(id('save-settings'))?.addEventListener('click', async () => {
        try {
          await api('/api/tickets/settings', {
            method: 'PATCH',
            body: {
              instapayNumber: document.getElementById(id('instapay')).value,
              fawryCode: document.getElementById(id('fawry')).value
            }
          });
          showToast('تم حفظ إعدادات الدفع.', 'success');
          await load();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      document.getElementById(id('collect'))?.addEventListener('click', async (evt) => {
        const btn = evt.currentTarget;
        if (!state.selectedCustomer) {
          showToast('اختر العميل الأول.', 'error');
          return;
        }
        const checked = box.querySelector(`input[name="${prefix}-tkt-method"]:checked`);
        const method = checked ? checked.value : 'instapay';
        if (method === 'paymob') {
          showToast('Paymob is for online customer checkout, not desk collection.', 'error');
          return;
        }
        btn.disabled = true;
        try {
          let transferImage = '';
          if (method === 'instapay') {
            const input = document.getElementById(id('transfer'));
            const label = document.querySelector(`[data-file-name-for="${id('transfer')}"]`);
            if (label) label.textContent = input && input.files && input.files[0] ? 'صورة محددة' : 'لم يتم اختيار صورة';
            transferImage = await readImageFile(input && input.files && input.files[0]);
            if (!transferImage) throw new Error('ارفع صورة التحويل الأول.');
          }
          const data = await api('/api/tickets/collect', {
            method: 'POST',
            body: {
              eventId: Number(document.getElementById(id('event')).value),
              customerId: state.selectedCustomer.id,
              tickets: Number(document.getElementById(id('tickets')).value),
              method,
              transferImage
            }
          });
          const passes = (data && data.passes) || [];
          const resultBox = document.getElementById(id('result'));
          resultBox.classList.remove('hidden');
          resultBox.innerHTML = `
            <h4>تم تسجيل الدفع وإصدار ${passes.length} تذكرة</h4>
            <p class="tabular">كود الحجز: <strong>${esc(data.booking.booking_code)}</strong></p>
            <ul>${passes.map((pass) => `<li>${esc(pass.guest_name)} · <a href="${esc(pass.pdfUrl)}" target="_blank" rel="noopener">تذكرة PDF</a></li>`).join('')}</ul>`;
          showToast('تم إصدار التذاكر.', 'success');
          await load();
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });

      document.getElementById(id('pending'))?.addEventListener('click', async (event) => {
        const btn = event.target.closest('[data-ticket-confirm]');
        if (!btn) return;
        const rowId = btn.getAttribute('data-ticket-confirm');
        const refInput = box.querySelector(`[data-ticket-ref="${rowId}"]`);
        const reference = refInput ? String(refInput.value || '').trim() : '';
        if (!reference) {
          showToast('اكتب رقم عملية التحويل من البنك الأول.', 'error');
          return;
        }
        const okToConfirm = ui.confirmDialog
          ? await ui.confirmDialog({ message: `تأكيد استلام الدفع برقم العملية ${reference} وإصدار تذاكر الـ QR؟` })
          : true;
        if (!okToConfirm) return;
        btn.disabled = true;
        try {
          await api(`/api/tickets/${rowId}/confirm`, { method: 'POST', body: { reference } });
          showToast('تم تأكيد الدفع وإصدار التذاكر.', 'success');
          await load();
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });

      renderCustomers();
      renderPending();
      syncTotal();
    }

    async function load() {
      const clientVis = root.__layaliPortalVisibility && root.__layaliPortalVisibility.client;
      if (clientVis && clientVis.gallery === false && clientVis.party_offers === false) {
        state.events = [];
        render();
        return;
      }
      try {
        const [upcoming, pending] = await Promise.all([
          api('/api/tickets/upcoming'),
          api('/api/tickets/pending')
        ]);
        state.events = (upcoming && upcoming.events) || [];
        state.settings = (upcoming && upcoming.settings) || {};
        state.providers = (upcoming && upcoming.providers) || state.providers;
        state.pending = (pending && pending.tickets) || [];
        state.settled = (pending && pending.settled) || [];
        render();
      } catch (err) {
        box.innerHTML = `<div class="card-subtle muted">${esc(err.message)}</div>`;
      }
    }

    load();
    return { reload: load };
  }

  // ------------------------------------------------------------ manager register
  // Every ticket ever booked, in one place: the door uses it to find a booking by
  // code or customer and open the QR pass, and reconciliation uses it to match a
  // transfer. It is read-only on purpose: a payment is confirmed from the pending
  // list, never from here.
  function mountRegister(containerId) {
    const box = document.getElementById(containerId);
    if (!box || !api) return null;

    const state = {
      q: '',
      status: '',
      party: '',
      limit: 100,
      offset: 0,
      tickets: [],
      total: 0,
      summary: {},
      parties: []
    };

    function payBadge(row) {
      if (row.status === 'cancelled') return '<span class="badge badge-rejected">ملغي</span>';
      if (row.payment_status === 'paid') return '<span class="badge badge-approved">مدفوع</span>';
      return '<span class="badge badge-review">بانتظار التأكيد</span>';
    }

    function passesHtml(row) {
      if (!row.passes || !row.passes.length) {
        return '<span class="muted" style="font-size:0.8rem;">مفيش QR لسه — الدفع مش متأكد.</span>';
      }
      return row.passes.map((pass) => `
        <a class="ticket-register-pass" href="${esc(pass.pdfUrl)}" target="_blank" rel="noopener" title="تحميل تذكرة ${esc(pass.guest_name)}">
          <img class="pass-thumb" src="${esc(pass.qrUrl)}" alt="QR" loading="lazy">
          <span class="token-code">${esc(pass.qr_token)}</span>
        </a>`).join('');
    }

    function rowHtml(row) {
      const partyLine = [dateLabel(row.event_date || row.requested_date), row.time_slot, row.venue_name]
        .filter(Boolean).join(' · ');
      return `
        <article class="ticket-register-row" data-register-booking="${row.id}">
          <div class="ticket-register-main">
            <div class="ticket-register-head">
              <strong>${esc(row.party_title)}</strong>
              ${partyLine ? `<span class="muted" style="font-size:0.8rem;">${esc(partyLine)}</span>` : ''}
            </div>
            <div class="ticket-register-meta">
              <span>العميل: <strong>${esc(row.client_name || '—')}</strong>${row.client_phone ? ` · ${esc(row.client_phone)}` : ''}</span>
              <span>التذاكر: <strong class="tabular">${Number(row.ticket_count) || 0}</strong></span>
              <span>المبلغ: <strong class="tabular">${fmt(row.total_price)}</strong></span>
              <span>الدفع: ${esc(METHOD_LABELS[row.payment_method] || row.payment_method || '—')} ${payBadge(row)}</span>
              <span>كود الحجز: <strong class="tabular">${esc(row.booking_code)}</strong></span>
              <span>اتسجل في: ${esc(ui.formatDateTime ? ui.formatDateTime(row.created_at) : String(row.created_at || ''))}</span>
              ${row.payment_reference ? `<span>مرجع الدفع: <strong class="tabular">${esc(row.payment_reference)}</strong></span>` : ''}
              ${row.settledByLabel && row.payment_status === 'paid' ? `<span>اتأكد عن طريق: <strong>${esc(row.settledByLabel)}</strong></span>` : ''}
            </div>
            <div class="ticket-register-passes">${passesHtml(row)}</div>
          </div>
          <div class="ticket-pending-actions">
            ${row.transfer_image ? `<a class="btn btn-secondary btn-sm" href="${esc(row.transfer_image)}" target="_blank" rel="noopener">صورة التحويل</a>` : ''}
          </div>
        </article>`;
    }

    function renderSummary() {
      const s = state.summary || {};
      const el = document.getElementById('mgr-register-summary');
      if (!el) return;
      el.innerHTML = `
        <div class="kpi-card"><div class="kpi-label">حجوزات تذاكر</div><div class="kpi-value tabular">${Number(s.bookings) || 0}</div></div>
        <div class="kpi-card"><div class="kpi-label">تذاكر متدفوعة</div><div class="kpi-value tabular">${Number(s.ticketsPaid) || 0}</div></div>
        <div class="kpi-card"><div class="kpi-label">إجمالي المحصّل</div><div class="kpi-value tabular">${fmt(s.collected)}</div></div>
        <div class="kpi-card"><div class="kpi-label">بانتظار التأكيد</div><div class="kpi-value tabular">${Number(s.awaiting) || 0}</div></div>`;
    }

    function renderParties() {
      const select = document.getElementById('mgr-register-party');
      if (!select) return;
      select.innerHTML = '<option value="">كل الحفلات</option>' + state.parties.map((party) =>
        `<option value="${esc(party.key)}"${party.key === state.party ? ' selected' : ''}>${esc(party.title)}${party.date ? ` · ${esc(dateLabel(party.date))}` : ''}</option>`
      ).join('');
    }

    function renderList() {
      const listBox = document.getElementById('mgr-register-list');
      const moreBox = document.getElementById('mgr-register-more');
      if (!listBox) return;
      if (!state.tickets.length) {
        listBox.innerHTML = '<div class="card-subtle muted">مفيش تذاكر مطابقة للبحث ده.</div>';
      } else {
        listBox.innerHTML = state.tickets.map(rowHtml).join('');
      }
      const shown = state.offset + state.tickets.length;
      if (moreBox) {
        const remaining = Math.max(0, state.total - shown);
        moreBox.innerHTML = remaining > 0
          ? `<button type="button" class="btn btn-secondary btn-sm" id="mgr-register-more-btn">عرض المزيد (${remaining} باقي)</button>`
          : `<span class="muted" style="font-size:0.82rem;">عرض ${shown} من ${state.total} تذكرة.</span>`;
      }
    }

    function render() {
      box.innerHTML = `
        <div class="ticket-register-toolbar">
          <div class="form-group" style="flex:1 1 240px;margin:0;">
            <input class="form-control" id="mgr-register-search" type="search" placeholder="ابحث باسم العميل أو كود الحجز أو الموبايل" value="${esc(state.q)}">
          </div>
          <div class="form-group" style="margin:0;">
            <select class="form-control" id="mgr-register-status">
              <option value="">كل حالات الدفع</option>
              <option value="paid">مدفوع</option>
              <option value="pending">بانتظار التأكيد</option>
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <select class="form-control" id="mgr-register-party"></select>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="mgr-register-reset">مسح الفلاتر</button>
        </div>
        <div class="kpi-grid" id="mgr-register-summary"></div>
        <div id="mgr-register-list" class="stack-sm"></div>
        <div id="mgr-register-more" class="row-between"></div>
        <p class="muted" style="font-size:0.8rem;margin:8px 0 0;">
          السجل للعرض بس. تأكيد الدفع وإصدار الـ QR لسه بيتم من «دفعات تذاكر بانتظار التأكيد» في قسم حجز التذاكر.
        </p>`;
      renderParties();
      renderSummary();
      renderList();
      wire();
    }

    async function load(options) {
      const opts = options || {};
      if (opts.reset) state.offset = 0;
      const params = new URLSearchParams();
      if (state.q) params.set('q', state.q);
      if (state.status) params.set('status', state.status);
      if (state.party) params.set('party', state.party);
      params.set('limit', String(state.limit));
      params.set('offset', String(state.offset));
      try {
        const data = await api(`/api/tickets/register?${params.toString()}`);
        state.summary = (data && data.summary) || {};
        state.parties = (data && data.parties) || [];
        state.total = Number(data && data.total) || 0;
        const rows = (data && data.tickets) || [];
        state.tickets = opts.append ? state.tickets.concat(rows) : rows;
        render();
      } catch (err) {
        box.innerHTML = `<div class="card-subtle muted">${esc(err.message)}</div>`;
      }
    }

    function wire() {
      const search = document.getElementById('mgr-register-search');
      const status = document.getElementById('mgr-register-status');
      const party = document.getElementById('mgr-register-party');
      if (status) status.value = state.status;
      let timer = null;
      search?.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          state.q = String(search.value || '').trim();
          load({ reset: true });
        }, 300);
      });
      status?.addEventListener('change', () => {
        state.status = status.value;
        load({ reset: true });
      });
      party?.addEventListener('change', () => {
        state.party = party.value;
        load({ reset: true });
      });
      document.getElementById('mgr-register-reset')?.addEventListener('click', () => {
        state.q = '';
        state.status = '';
        state.party = '';
        load({ reset: true });
      });
      document.getElementById('mgr-register-more-btn')?.addEventListener('click', () => {
        state.offset = state.tickets.length;
        load({ append: true });
      });
    }

    load({ reset: true });
    return { reload: () => load({ reset: true }) };
  }

  function openOfferBooking(offer) {
    const box = document.getElementById('upcoming-parties-list');
    const ctrl = box && box.__ticketCtrl;
    if (!ctrl || !ctrl.openItem) return false;
    ctrl.openItem({
      offerId: Number(offer.id),
      title: offer.venueName || offer.title || 'عرض حفلة',
      venueName: offer.venueName || '',
      eventDate: offer.eventDate || '',
      timeSlot: offer.eventTime ? String(offer.eventTime).slice(0, 5) : '',
      ticketPrice: Number(offer.ticketPrice || offer.ticket_price || 0),
      remaining: offer.remaining === undefined || offer.remaining === null ? null : Number(offer.remaining),
      imageUrl: offer.imageUrl || ''
    });
    return true;
  }

  root.LayaliTickets = { mountCustomer, mountDesk, mountRegister, openOfferBooking };
})(window);
