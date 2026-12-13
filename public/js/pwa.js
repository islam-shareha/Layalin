/* Install prompt stays hidden until Chromium reports an installable app. */
(function () {
  'use strict';
  let deferredPrompt = null;

  function showInstallButton() {
    document.querySelectorAll('#pwa-install-btn').forEach((button) => button.classList.remove('hidden'));
  }

  function hideInstallButtons() {
    document.querySelectorAll('#pwa-install-btn').forEach((button) => button.classList.add('hidden'));
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    showInstallButton();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    document.getElementById('pwa-install-btn')?.classList.add('hidden');
  });

    document.addEventListener('DOMContentLoaded', () => {
    if ('serviceWorker' in navigator && window.isSecureContext) {
      fetch('/build-version', { cache: 'no-store', credentials: 'same-origin' })
        .then((response) => { if (!response.ok) throw new Error('build version unavailable'); return response.json(); })
        .then(({ version }) => {
          if (!/^[a-f0-9]{16}$/.test(String(version || ''))) return;
          const workerUrl = `/service-worker.js?v=${encodeURIComponent(version)}`;
          return navigator.serviceWorker.register(workerUrl, { scope: '/', updateViaCache: 'none' });
        })
        .catch(() => {});
    }

    const installBtn = document.getElementById('pwa-install-btn');
    const iosHint = document.getElementById('pwa-ios-hint');
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    if (iosHint && isIOS && !isStandalone) iosHint.classList.remove('hidden');
    if (installBtn) installBtn.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      installBtn.disabled = true;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      installBtn.classList.add('hidden');
    });

    if (iosHint) {
      const close = iosHint.querySelector('[data-pwa-ios-close]');
      close?.addEventListener('click', () => {
        iosHint.classList.add('hidden');
        try { sessionStorage.setItem('layalin-ios-install-hint-dismissed', '1'); } catch (_) {}
      });
      try {
        if (sessionStorage.getItem('layalin-ios-install-hint-dismissed') === '1') iosHint.classList.add('hidden');
      } catch (_) {}
    }
  });
})();
