'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { createApp } = require('../server');

function fingerprint(dir) {
  const hash = crypto.createHash('sha256');
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) hash.update(path.relative(dir, full).split(path.sep).join('/')).update('\0').update(fs.readFileSync(full)).update('\0');
    }
  };
  visit(dir);
  return hash.digest('hex').slice(0, 16);
}

test('build-version fingerprints the public tree and worker resources disable intermediary caching', async (t) => {
  const app = createApp();
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const versionResponse = await fetch(`${base}/build-version`, { cache: 'no-store' });
  assert.equal(versionResponse.status, 200);
  assert.match(versionResponse.headers.get('cache-control') || '', /no-store/);
  assert.equal((await versionResponse.json()).version, fingerprint(path.join(__dirname, '..', 'public')));
  const workerResponse = await fetch(`${base}/service-worker.js`);
  assert.match(workerResponse.headers.get('cache-control') || '', /no-store/);
});

test('worker makes navigations network-first and caches only safe public HTML for offline fallback', async () => {
  const listeners = {};
  const entries = new Map();
  const deleted = [];
  const cached = new Map();
  let skipWaitingCalled = false;
  let claimCalled = false;
  const cache = { put: async (key, response) => cached.set(String(key), response), match: async (key) => cached.get(String(key)) || null };
  const sandbox = {
    URL,
    Request,
    Response,
    self: {
      location: { href: 'https://layalin.example/service-worker.js?v=0123456789abcdef', origin: 'https://layalin.example' },
      addEventListener: (type, listener) => { listeners[type] = listener; },
      skipWaiting: async () => { skipWaitingCalled = true; },
      clients: { claim: async () => { claimCalled = true; } }
    },
    caches: {
      open: async (name) => { entries.set(name, cache); return cache; },
      keys: async () => ['layalin-static-v6', 'layalin-static-old', 'unrelated'],
      delete: async (key) => { deleted.push(key); return true; },
      match: async (key) => cached.get(String(key)) || null
    },
    fetch: async () => new Response('network html', { status: 200, headers: { 'Content-Type': 'text/html' } })
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/service-worker.js'), 'utf8'), sandbox);
  const lifecycle = (type) => {
    const waits = [];
    listeners[type]({ waitUntil: (promise) => waits.push(promise) });
    return Promise.all(waits);
  };
  await lifecycle('install');
  assert.equal(skipWaitingCalled, true);
  await lifecycle('activate');
  assert.equal(claimCalled, true);
  assert.deepEqual(deleted.sort(), ['layalin-static-old', 'layalin-static-v6']);

  const navigate = async (pathname, response) => {
    let result;
    const event = {
      request: { url: `https://layalin.example${pathname}`, mode: 'navigate', destination: 'document', method: 'GET' },
      respondWith: (promise) => { result = promise; }
    };
    sandbox.fetch = async () => response;
    listeners.fetch(event);
    return result;
  };
  const noStore = new Response('fresh private page', { status: 200, headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store, private' } });
  const privateResult = await navigate('/login', noStore);
  assert.equal(await privateResult.text(), 'fresh private page');
  assert.equal(cached.has('https://layalin.example/login'), false);

  const publicResult = await navigate('/help', { ok: true, type: 'basic', headers: new Headers({ 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=0' }), clone: () => ({ text: async () => 'public help' }), text: async () => 'public help' });
  assert.equal(await publicResult.text(), 'public help');
  assert.equal(cached.size, 1);

  sandbox.fetch = async () => { throw new Error('offline'); };
  let result;
  const offlineEvent = { request: { url: 'https://layalin.example/help', mode: 'navigate', destination: 'document', method: 'GET' }, respondWith: (promise) => { result = promise; } };
  listeners.fetch(offlineEvent);
  assert.equal(await (await result).text(), 'public help');
});
