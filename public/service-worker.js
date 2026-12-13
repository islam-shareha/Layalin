/* Layalin PWA worker: network-first documents with versioned static fallbacks only. */
'use strict';
const BUILD_VERSION = new URL(self.location.href).searchParams.get('v') || 'development';
const CACHE_PREFIX = 'layalin-static-';
const CACHE_NAME = `${CACHE_PREFIX}${BUILD_VERSION}`;
const OFFLINE_URL = '/offline.html';
const STATIC_ASSETS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/js/pwa.js',
  '/css/styles.css',
  '/js/common.js',
  '/js/validators.js',
  '/js/i18n.js',
  '/images/layalin-logo.jpg',
  '/images/layalin-logo-mark.png',
  '/images/icon-192.png',
  '/images/apple-splash-1170x2532.png',
  '/images/icon-512.png',
  '/images/icon-192-maskable.png',
  '/images/icon-512-maskable.png',
  '/images/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(STATIC_ASSETS.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (response.ok && response.type === 'basic') await cache.put(url, response);
      } catch (_) { /* optional asset offline during install */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

function isStaticAssetPath(pathname) {
  if (pathname.startsWith('/photos/uploads/')) return false;
  return /^\/(?:css|js|images|vendor|photos)\/[^/]+(?:\/[^/]+)*\.[a-z0-9]{2,8}$/i.test(pathname);
}

function isNeverCachePath(pathname) {
  return pathname === '/' || pathname === '/index.html' || pathname === '/login' || pathname.startsWith('/api/') || pathname === '/manager' || pathname === '/staff' || pathname === '/manager.html' || pathname === '/staff.html';
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== 'GET') return;

  if (request.mode === 'navigate' || request.destination === 'document') {
    // Network every page request. Do not cache authenticated responses or redirects.
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        const cacheControl = response.headers.get('Cache-Control') || '';
        const contentType = response.headers.get('Content-Type') || '';
        const isSafeHtml = response.ok && response.type === 'basic'
          && contentType.toLowerCase().includes('text/html')
          && !/no-store|private/i.test(cacheControl)
          && !isNeverCachePath(url.pathname);
        if (isSafeHtml) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      } catch (_) {
        const cachedPage = await caches.match(request);
        const offline = await caches.match(OFFLINE_URL);
        return cachedPage || offline || new Response('غير متصل بالإنترنت', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  if (url.pathname === '/manifest.webmanifest') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        return response;
      } catch (_) {
        const cached = await caches.match(request);
        return cached || new Response('{}', { status: 503, headers: { 'Content-Type': 'application/manifest+json' } });
      }
    })());
    return;
  }

  if (isNeverCachePath(url.pathname)) return;
  if (!isStaticAssetPath(url.pathname)) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (_) {
      const cached = await caches.match(request);
      return cached || new Response('', { status: 504 });
    }
  })());
});
