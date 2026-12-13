(function (root) {
  'use strict';
  const PASSWORD_ERROR = 'كلمة المرور يجب أن لا تقل عن 8 خانات.';
  function mount(prefix) {
    const modal = document.querySelector(`[data-password-reset-modal="${prefix}"]`);
    if (!modal) return null;
    const form = modal.querySelector(`[data-password-reset-form="${prefix}"]`);
    const identifier = modal.querySelector('[name="identifier"]');
    const codePanel = modal.querySelector(`[data-password-reset-code-panel="${prefix}"]`);
    const error = modal.querySelector(`[data-password-reset-error="${prefix}"]`);
    const status = modal.querySelector(`[data-password-reset-status="${prefix}"]`);
    const show = (node, message) => { if (node) { node.textContent = message; node.classList.remove('hidden'); } };
    const clear = (node) => { if (node) { node.textContent = ''; node.classList.add('hidden'); } };
    document.querySelectorAll(`[data-password-reset-open="${prefix}"]`).forEach((button) => button.addEventListener('click', () => {
      identifier.value = '';
      modal.classList.remove('hidden'); clear(error); clear(status); codePanel.classList.add('hidden'); identifier.focus();
    }));
    modal.querySelector(`[data-password-reset-close="${prefix}"]`)?.addEventListener('click', () => modal.classList.add('hidden'));
    modal.addEventListener('click', (event) => { if (event.target === modal) modal.classList.add('hidden'); });
    const post = async (url, body) => {
      const response = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'تعذر إكمال الطلب.');
      return data;
    };
    modal.querySelector(`[data-password-reset-send="${prefix}"]`)?.addEventListener('click', async () => {
      clear(error); clear(status);
      if (!identifier.value.trim()) return show(error, 'أدخل البريد الإلكتروني المسجل في قاعدة البيانات.');
      try {
        const result = await post('/api/auth/password-reset/request', { identifier: identifier.value.trim() });
        show(status, result.message || 'تم إرسال رمز التحقق إلى البريد المسجل.');
        if (result.devCode) codePanel.querySelector('[name="code"]').value = result.devCode;
        codePanel.classList.remove('hidden');
        modal.querySelector('[name="code"]')?.focus();
      } catch (err) { show(error, err.message); }
    });
    form?.addEventListener('submit', async (event) => {
      event.preventDefault(); clear(error); clear(status);
      const code = modal.querySelector('[name="code"]').value.trim();
      const newPassword = modal.querySelector('[name="newPassword"]').value;
      const confirmPassword = modal.querySelector('[name="confirmPassword"]').value;
      if (newPassword.length < 8) return show(error, PASSWORD_ERROR);
      if (newPassword !== confirmPassword) return show(error, 'كلمتا المرور غير متطابقتين.');
      try {
        const result = await post('/api/auth/password-reset/complete', { identifier: identifier.value.trim(), code, newPassword });
        form.reset(); codePanel.classList.add('hidden'); show(status, result.message || 'تم تغيير كلمة المرور. سجل الدخول من جديد.');
      } catch (err) { show(error, err.message); }
    });
    return { close: () => modal.classList.add('hidden') };
  }
  root.LayaliPasswordReset = { mount };
})(window);
