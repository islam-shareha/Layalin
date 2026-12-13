(function () {
  'use strict';

  const HOME_BY_ROLE = { manager: '/manager', staff: '/staff', customer: '/' };
  const PASSWORD_ERROR = 'كلمة المرور يجب أن لا تقل عن 8 خانات.';

  async function call(url, options) {
    const res = await fetch(url, Object.assign({
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin'
    }, options || {}));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'حدث خطأ، حاول مرة أخرى.');
    return data;
  }

  // After signing in, go back to the page the visitor was heading to, as long as
  // it is a local path; otherwise fall back to their role's home page.
  function safeNextTarget() {
    try {
      const next = new URLSearchParams(window.location.search).get('next') || '';
      if (!next.startsWith('/') || next.startsWith('//')) return '';
      if (next === '/login' || next.startsWith('/login?')) return '';
      return next;
    } catch (_err) {
      return '';
    }
  }

  function goHome(user) {
    const next = safeNextTarget();
    window.location.replace(next || HOME_BY_ROLE[user.role] || '/');
  }

  function showError(el, message) {
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
  }

  function hideError(el) {
    if (el) el.classList.add('hidden');
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const loginForm = document.getElementById('login-form');
    const signupForm = document.getElementById('signup-form');
    const signupToggle = document.getElementById('signup-toggle-btn');
    const signupBack = document.getElementById('signup-back-btn');

    try {
      const me = await call('/api/auth/me');
      if (me.user) return goHome(me.user);
    } catch (_err) {
      // not signed in, show the form
    }

    // The sign-up form lives only on this screen, and only while nobody is
    // signed in; every other page keeps its own role gate.
    if (signupToggle && signupForm && loginForm) {
      signupToggle.addEventListener('click', () => {
        loginForm.classList.add('hidden');
        signupForm.classList.remove('hidden');
        var heading = document.getElementById('login-heading-block');
        if (heading) heading.classList.add('hidden');
        hideError(document.getElementById('login-error'));
        const first = document.getElementById('signup-name');
        if (first) first.focus();
      });
    }
    if (signupBack && signupForm && loginForm) {
      signupBack.addEventListener('click', () => {
        signupForm.classList.add('hidden');
        loginForm.classList.remove('hidden');
        var headingBack = document.getElementById('login-heading-block');
        if (headingBack) headingBack.classList.remove('hidden');
        hideError(document.getElementById('signup-error'));
        const first = document.getElementById('login-username');
        if (first) first.focus();
      });
    }

    const photoInput = document.getElementById('signup-photo');
    const photoPreview = document.getElementById('signup-photo-preview');
    if (photoInput && photoPreview) {
      photoInput.addEventListener('change', () => {
        const file = photoInput.files && photoInput.files[0];
        const photoName = document.querySelector('[data-file-name-for="signup-photo"]');
        if (photoName) photoName.textContent = file ? 'صورة محددة' : 'لم يتم اختيار صورة';
        if (file && file.size > 6 * 1024 * 1024) {
          photoInput.value = '';
          if (photoName) photoName.textContent = 'لم يتم اختيار صورة';
          const signupError = document.getElementById('signup-error');
          showError(signupError, 'حجم الصورة يجب أن لا يتجاوز 6 ميجابايت.');
          return;
        }
        if (!file) {
          photoPreview.classList.add('hidden');
          photoPreview.removeAttribute('src');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          photoPreview.src = reader.result;
          photoPreview.classList.remove('hidden');
        };
        reader.readAsDataURL(file);
      });
    }

    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('login-error');
        hideError(errEl);
        try {
          const res = await call('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({
              identifier: document.getElementById('login-username').value.trim(),
              username: document.getElementById('login-username').value.trim(),
              email: document.getElementById('login-username').value.trim(),
              mobile: document.getElementById('login-username').value.trim(),
              password: document.getElementById('login-password').value
            })
          });
          goHome(res.user);
        } catch (err) {
          showError(errEl, err.message);
        }
      });
    }

    if (signupForm) {
      signupForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('signup-error');
        hideError(errEl);

        const fullName = document.getElementById('signup-name').value.trim();
        const phone = document.getElementById('signup-phone').value.trim();
        const email = document.getElementById('signup-email').value.trim();
        const password = document.getElementById('signup-password').value;
        const confirm = document.getElementById('signup-password-confirm').value;
        const gender = document.getElementById('signup-gender').value;

        // Same rules the server applies (services/validation.js); this copy is
        // only here so the message appears before the request goes out.
        const rules = window.LayaliValidate;
        if (rules && !rules.isValidFullName(fullName)) return showError(errEl, rules.MESSAGES.name);
        if (rules && !rules.isValidPhone(phone)) return showError(errEl, rules.MESSAGES.phone);
        if (rules && !rules.isValidEmail(email)) return showError(errEl, rules.MESSAGES.email);
        if (!gender) return showError(errEl, 'يرجى اختيار النوع (ذكر أو أنثى).');
        if (password.length < 8) return showError(errEl, PASSWORD_ERROR);
        if (password !== confirm) return showError(errEl, 'كلمتا المرور غير متطابقتين.');

        // The photo is optional; it is read here and saved with the account.
        let avatarData = '';
        const photoInput = document.getElementById('signup-photo');
        const file = photoInput && photoInput.files && photoInput.files[0];
        if (file) {
          if (file.size > 6 * 1024 * 1024) return showError(errEl, 'حجم الصورة أكبر من 6 ميجابايت.');
          avatarData = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        }

        const submitBtn = signupForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const res = await call('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({
              fullName,
              phone: rules ? rules.normalizePhone(phone) : phone,
              email,
              password,
              gender,
              avatarData
            })
          });
          goHome(res.user);
        } catch (err) {
          showError(errEl, err.message);
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    if (window.LayaliPasswordReset) window.LayaliPasswordReset.mount('login');
  });

})();
