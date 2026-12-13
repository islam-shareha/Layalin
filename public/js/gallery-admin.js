'use strict';

/**
 * The manager's control over the photo gallery on the customer home page:
 * add a photo, delete a photo. It reads and writes /api/gallery, which is the
 * same list the customer page renders.
 *
 * Party offers are not managed here. The customer page pulls them from
 * /api/party-offers and shows them in the same carousel, so an offer never has
 * to be uploaded twice.
 */
(function (root) {
  const MAX_BYTES = 6 * 1024 * 1024;
  const wired = {};
  const ui = root.LayaliUI || {};
  const api = ui.api;
  const showToast = ui.showToast || (() => {});

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function els(prefix) {
    return {
      file: document.getElementById(`${prefix}-gallery-file`),
      fileName: document.querySelector(`[data-file-name-for="${prefix}-gallery-file"]`),
      caption: document.getElementById(`${prefix}-gallery-caption`),
      add: document.getElementById(`${prefix}-gallery-add`),
      refresh: document.getElementById(`${prefix}-gallery-refresh`),
      error: document.getElementById(`${prefix}-gallery-error`),
      list: document.getElementById(`${prefix}-gallery-list`)
    };
  }

  function showError(el, message) {
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
  }

  function clearError(el) {
    if (!el) return;
    el.classList.add('hidden');
    el.textContent = '';
  }

  function renderList(listEl, photos) {
    if (!photos.length) {
      listEl.innerHTML = '<p class="muted" style="margin:6px 0;">مفيش صور في المعرض دلوقتي. ارفع أول صورة من فوق.</p>';
      return;
    }
    listEl.innerHTML = photos.map((photo) => `
      <figure class="gallery-admin-item">
        <img src="${esc(photo.imageUrl)}" alt="${esc(photo.captionAr || 'صورة المعرض')}" loading="lazy">
        <figcaption>${esc(photo.captionAr || 'بدون وصف')}</figcaption>
        <button type="button" class="btn btn-secondary btn-sm" data-gallery-delete="${Number(photo.id)}">حذف</button>
      </figure>`).join('');
  }

  async function load(prefix) {
    const e = els(prefix);
    if (!e.list) return;
    try {
      const res = await api('/api/gallery');
      renderList(e.list, (res && res.photos) || []);
    } catch (err) {
      e.list.innerHTML = '<p class="muted" style="margin:6px 0;">تعذّر تحميل صور المعرض.</p>';
    }
  }

  function wire(prefix) {
    if (wired[prefix]) return;
    const e = els(prefix);
    if (!e.list || !e.add || !e.file) return;
    wired[prefix] = true;

    if (e.fileName) {
      e.file.addEventListener('change', () => {
        const file = e.file.files && e.file.files[0];
        e.fileName.textContent = file ? 'صورة محددة' : 'لم يتم اختيار صورة';
        if (file && file.size > MAX_BYTES) {
          e.file.value = '';
          e.fileName.textContent = 'لم يتم اختيار صورة';
        }
      });
    }

    if (e.refresh) {
      e.refresh.addEventListener('click', () => load(prefix));
    }

    e.list.addEventListener('click', async (event) => {
      const btn = event.target.closest('[data-gallery-delete]');
      if (!btn) return;
      const id = btn.getAttribute('data-gallery-delete');
      if (!id) return;
      const askDelete = ui.confirmDialog
        ? await ui.confirmDialog({ message: 'تحذف الصورة دي من معرض الصفحة الرئيسية؟', danger: true })
        : window.confirm('تحذف الصورة دي من معرض الصفحة الرئيسية؟');
      if (!askDelete) return;
      btn.disabled = true;
      try {
        await api(`/api/gallery/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('تم حذف الصورة.', 'success');
        await load(prefix);
      } catch (err) {
        showToast(err && err.message ? err.message : 'تعذّر حذف الصورة.', 'error');
        btn.disabled = false;
      }
    });

    e.add.addEventListener('click', async () => {
      clearError(e.error);
      const file = e.file.files && e.file.files[0];
      if (!file) {
        showError(e.error, 'اختار صورة الأول.');
        return;
      }
      if (file.size > MAX_BYTES) {
        showError(e.error, 'حجم الصورة أكبر من 6 ميجابايت.');
        return;
      }
      const imageData = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      e.add.disabled = true;
      try {
        await api('/api/gallery', {
          method: 'POST',
          body: { imageData, caption: (e.caption && e.caption.value) || '' }
        });
        if (e.caption) e.caption.value = '';
        e.file.value = '';
        if (e.fileName) e.fileName.textContent = 'لم يتم اختيار صورة';
        showToast('تمت إضافة الصورة للمعرض.', 'success');
        await load(prefix);
      } catch (err) {
        showError(e.error, err && err.message ? err.message : 'تعذّر رفع الصورة.');
      } finally {
        e.add.disabled = false;
      }
    });

    load(prefix);
  }

  function mount(prefix) {
    wire(prefix);
  }

  root.LayaliGalleryAdmin = { mount, load };
})(window);
