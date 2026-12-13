(function () {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function reqJson(url, opts) {
    const res = await fetch(url, Object.assign({
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }
    }, opts || {}));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // 1. Venue Availability Checker (Customer & Manager)
  function initVenueAvailability() {
    const dateInput = document.getElementById('booking-date') || document.getElementById('requested-date');
    const venueSelect = document.getElementById('custom-venue');
    const msgEl = document.getElementById('venue-availability-msg');
    if (!dateInput || !msgEl) return;

    async function checkAvailability() {
      const dateVal = String(dateInput.value || '').trim();
      const venueVal = venueSelect ? String(venueSelect.value || '').trim() : '';
      if (!dateVal) {
        msgEl.classList.add('hidden');
        return;
      }
      const month = dateVal.slice(0, 7);
      try {
        const params = new URLSearchParams({ month });
        if (venueVal) params.set('venue', venueVal);
        const data = await reqJson(`/api/venues/availability?${params.toString()}`);
        const booked = (data.bookedDates || []).filter((d) => !venueVal || d.venue_name.toLowerCase() === venueVal.toLowerCase());
        const match = booked.find((d) => d.date === dateVal);
        msgEl.classList.remove('hidden', 'alert-error', 'alert-success', 'alert-info');
        if (match) {
          msgEl.classList.add('alert-error');
          msgEl.textContent = `تنبيه: التاريخ ${dateVal} محجوز بالفعل${venueVal ? ` لقاعة (${venueVal})` : ''}. اختر تاريخاً آخر لتجنب التعارض.`;
        } else {
          msgEl.classList.add('alert-success');
          const busyList = booked.length
            ? ` (تواريخ محجوزة هذا الشهر: ${booked.map((b) => b.date).join('، ')})`
            : '';
          msgEl.textContent = `التاريخ ${dateVal} متاح مبدئياً${busyList}`;
        }
      } catch (_err) {
        msgEl.classList.add('hidden');
      }
    }

    dateInput.addEventListener('change', checkAvailability);
    if (venueSelect) venueSelect.addEventListener('change', checkAvailability);
  }

  // 2. Promo Code Validation (Customer Booking Form)
  function initCustomerPromo() {
    const input = document.getElementById('booking-promo-code');
    const btn = document.getElementById('apply-promo-btn');
    const msgEl = document.getElementById('promo-code-msg');
    const priceEl = document.getElementById('booking-price-preview');
    if (!input || !btn || !msgEl) return;

    btn.addEventListener('click', async () => {
      const code = String(input.value || '').trim();
      if (!code) {
        msgEl.className = 'alert alert-error';
        msgEl.textContent = 'أدخل كود الخصم أولاً.';
        return;
      }
      const rawPrice = priceEl ? Number(String(priceEl.textContent || '0').replace(/[^\d.]/g, '')) : 0;
      try {
        const params = new URLSearchParams({ code, amount: String(rawPrice || 0) });
        const data = await reqJson(`/api/promos/validate?${params.toString()}`);
        msgEl.className = 'alert alert-success';
        msgEl.textContent = `تم تطبيق كود (${data.code}): خصم ${data.discountAmount} ج.م — السعر بعد الخصم: ${data.finalAmount} ج.م`;
        window.__layaliAppliedPromo = data.code;
      } catch (err) {
        msgEl.className = 'alert alert-error';
        msgEl.textContent = err.message;
        window.__layaliAppliedPromo = '';
      }
    });
  }

  // 3. Customer Reviews (Homepage)
  function initCustomerReviews() {
    const listEl = document.getElementById('public-reviews-list');
    const summaryEl = document.getElementById('public-reviews-summary');
    const form = document.getElementById('customer-review-form');
    if (!listEl) return;

    async function loadReviews() {
      try {
        const data = await reqJson('/api/reviews');
        if (summaryEl) {
          summaryEl.textContent = data.count
            ? `متوسط التقييم: ${data.averageRating} / 5 (${data.count} تقييم)`
            : 'كن أول من يقيّم تجربته معنا';
        }
        if (!data.reviews || !data.reviews.length) {
          listEl.innerHTML = '<div class="card-subtle muted">لا توجد تقييمات منشورة بعد.</div>';
          return;
        }
        listEl.innerHTML = data.reviews.map((r) => `
          <article class="card-subtle stack-sm">
            <div class="row-between">
              <strong>${esc(r.customer_name)}</strong>
              <span style="color:#f5b301;">${'★'.repeat(Number(r.rating))}${'☆'.repeat(5 - Number(r.rating))}</span>
            </div>
            ${r.party_type ? `<div class="muted" style="font-size:0.82rem;">${esc(r.party_type)}</div>` : ''}
            <p style="margin:0; font-size:0.92rem;">${esc(r.comment)}</p>
          </article>
        `).join('');
      } catch (_err) {
        listEl.innerHTML = '<div class="card-subtle muted">تعذر تحميل التقييمات حالياً.</div>';
      }
    }

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msgEl = document.getElementById('review-form-msg');
        const rating = Number(document.getElementById('review-rating')?.value || 5);
        const partyType = String(document.getElementById('review-party-type')?.value || '').trim();
        const comment = String(document.getElementById('review-comment')?.value || '').trim();
        try {
          const res = await reqJson('/api/reviews', {
            method: 'POST',
            body: JSON.stringify({ rating, partyType, comment })
          });
          if (msgEl) {
            msgEl.className = 'alert alert-success';
            msgEl.textContent = res.message || 'تم إرسال تقييمك بنجاح.';
          }
          form.reset();
        } catch (err) {
          if (msgEl) {
            msgEl.className = 'alert alert-error';
            msgEl.textContent = err.message;
          }
        }
      });
    }

    loadReviews();
  }

  // 4. Manager Panels: Promos & Reviews Moderation
  function initManagerBusinessPanels() {
    const promoListEl = document.getElementById('mgr-promos-list');
    const promoForm = document.getElementById('mgr-promo-form');
    const reviewsListEl = document.getElementById('mgr-reviews-list');

    async function loadPromos() {
      if (!promoListEl) return;
      try {
        const data = await reqJson('/api/manager/promos');
        const rows = data.promos || [];
        if (!rows.length) {
          promoListEl.innerHTML = '<div class="card-subtle muted">لا توجد أكواد خصم بعد.</div>';
          return;
        }
        promoListEl.innerHTML = rows.map((p) => `
          <div class="card-subtle row-between" style="flex-wrap:wrap; gap:8px;">
            <div>
              <strong>${esc(p.code)}</strong>
              <span class="muted" style="margin-inline-start:8px;">
                ${p.discount_type === 'percent' ? `${p.discount_value}%` : `${p.discount_value} ج.م`}
                · استخدام: ${p.used_count}${p.max_uses ? `/${p.max_uses}` : ''}
              </span>
            </div>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-secondary btn-xs promo-toggle-btn" data-id="${p.id}" data-active="${p.is_active ? 'true' : 'false'}">${p.is_active ? 'تعطيل' : 'تفعيل'}</button>
              <button type="button" class="btn btn-danger btn-xs promo-del-btn" data-id="${p.id}">حذف</button>
            </div>
          </div>
        `).join('');
        promoListEl.querySelectorAll('.promo-toggle-btn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            await reqJson(`/api/manager/promos/${btn.dataset.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ isActive: btn.dataset.active !== 'true' })
            });
            loadPromos();
          });
        });
        promoListEl.querySelectorAll('.promo-del-btn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            await reqJson(`/api/manager/promos/${btn.dataset.id}`, { method: 'DELETE' });
            loadPromos();
          });
        });
      } catch (_err) { /* not signed in as manager yet */ }
    }

    if (promoForm) {
      promoForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msgEl = document.getElementById('mgr-promo-msg');
        try {
          await reqJson('/api/manager/promos', {
            method: 'POST',
            body: JSON.stringify({
              code: document.getElementById('mgr-promo-code').value,
              discountType: document.getElementById('mgr-promo-type').value,
              discountValue: Number(document.getElementById('mgr-promo-value').value),
              maxUses: document.getElementById('mgr-promo-max-uses').value || null
            })
          });
          if (msgEl) {
            msgEl.className = 'alert alert-success';
            msgEl.textContent = 'تم إضافة كود الخصم.';
          }
          promoForm.reset();
          loadPromos();
        } catch (err) {
          if (msgEl) {
            msgEl.className = 'alert alert-error';
            msgEl.textContent = err.message;
          }
        }
      });
    }

    async function loadManagerReviews() {
      if (!reviewsListEl) return;
      try {
        const data = await reqJson('/api/manager/reviews');
        const rows = data.reviews || [];
        if (!rows.length) {
          reviewsListEl.innerHTML = '<div class="card-subtle muted">لا توجد تقييمات بعد.</div>';
          return;
        }
        reviewsListEl.innerHTML = rows.map((r) => `
          <div class="card-subtle row-between" style="flex-wrap:wrap; gap:8px;">
            <div>
              <strong>${esc(r.customer_name)}</strong> (${r.rating}★)
              <div class="muted" style="font-size:0.86rem;">${esc(r.comment)}</div>
            </div>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-secondary btn-xs rev-toggle-btn" data-id="${r.id}" data-approved="${r.is_approved ? 'true' : 'false'}">${r.is_approved ? 'إخفاء' : 'نشر'}</button>
              <button type="button" class="btn btn-danger btn-xs rev-del-btn" data-id="${r.id}">حذف</button>
            </div>
          </div>
        `).join('');
        reviewsListEl.querySelectorAll('.rev-toggle-btn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            await reqJson(`/api/manager/reviews/${btn.dataset.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ isApproved: btn.dataset.approved !== 'true' })
            });
            loadManagerReviews();
          });
        });
        reviewsListEl.querySelectorAll('.rev-del-btn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            await reqJson(`/api/manager/reviews/${btn.dataset.id}`, { method: 'DELETE' });
            loadManagerReviews();
          });
        });
      } catch (_err) { /* ignore until manager logged in */ }
    }

    loadPromos();
    loadManagerReviews();
  }

  document.addEventListener('DOMContentLoaded', () => {
    initVenueAvailability();
    initCustomerPromo();
    initCustomerReviews();
    initManagerBusinessPanels();
  });
})();
