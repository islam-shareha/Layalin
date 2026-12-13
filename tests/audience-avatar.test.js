'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { getPool, closePool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');

/**
 * Account gender, the parties it hides, and the profile photo each account
 * uploads for itself.
 *
 * The rule under test: a male account never sees a girls-only party and a
 * female account never sees a boys-only one, on the events list and on the
 * party offers list alike. Anonymous visitors see everything.
 */

const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

async function startServer(t) {
  const prevDb = process.env.PGDATABASE;
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();

  const pool = getPool();
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const cleanups = [];
  t.after(async () => {
    for (const fn of cleanups) await fn();
    server.close();
    await closePool();
    if (prevDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = prevDb;
  });

  return { pool, cleanups, base: `http://127.0.0.1:${server.address().port}` };
}

function jsonHeaders(cookie) {
  return cookie ? { 'Content-Type': 'application/json', cookie } : { 'Content-Type': 'application/json' };
}

async function login(base, username, password, expectedRole) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, expectedRole })
  });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

let counter = 0;

async function register(base, gender) {
  counter += 1;
  const email = `tester${Date.now()}${counter}@example.com`;
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: `مستخدم اختبار عميل ${counter}`,
      phone: `0100000${String(counter).padStart(4, '0')}`,
      email,
      password: '12345678',
      gender
    })
  });
  return { res, cookie: res.headers.get('set-cookie') ? res.headers.get('set-cookie').split(';')[0] : null, email };
}

test('gender is stored on sign-up and decides which parties the account sees', async (t) => {
  const { base, pool, cleanups } = await startServer(t);
  const mgr = await login(base, process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678', 'manager');

  const male = await register(base, 'male');
  assert.equal(male.res.status, 201);
  const maleBody = await male.res.json();
  assert.equal(maleBody.user.gender, 'male');

  const female = await register(base, 'female');
  assert.equal(female.res.status, 201);
  const femaleBody = await female.res.json();
  assert.equal(femaleBody.user.gender, 'female');

  const badGender = await register(base, 'other');
  assert.equal(badGender.res.status, 400);

  cleanups.push(async () => {
    await pool.query('DELETE FROM users WHERE email = ANY($1::text[])', [
      [male.email, female.email]
    ]);
  });

  // One girls-only package and one boys-only package, created by the manager.
  const girlsEvent = await fetch(`${base}/api/events`, {
    method: 'POST',
    headers: jsonHeaders(mgr),
    body: JSON.stringify({
      title: 'حفلة بنات اختبار',
      category: 'حفلة',
      venueName: 'Happy Dolphin',
      capacity: 100,
      chairsCount: 100,
      price: 5000,
      description: 'حفلة للبنات فقط',
      eventDate: '2027-06-01',
      timeSlot: 'ليلية',
      audience: 'girls',
      presetImageUrl: '/photos/HappyDolphen1.jpg'
    })
  });
  assert.equal(girlsEvent.status, 201);
  const girlsEventRow = (await girlsEvent.json()).event;
  assert.equal(girlsEventRow.audience, 'girls');

  const boysEvent = await fetch(`${base}/api/events`, {
    method: 'POST',
    headers: jsonHeaders(mgr),
    body: JSON.stringify({
      title: 'حفلة شباب اختبار',
      category: 'حفلة',
      venueName: 'Happy Dolphin',
      capacity: 100,
      chairsCount: 100,
      price: 5000,
      description: 'حفلة للشباب فقط',
      eventDate: '2027-06-02',
      timeSlot: 'ليلية',
      audience: 'boys',
      presetImageUrl: '/photos/HappyDolphen1.jpg'
    })
  });
  assert.equal(boysEvent.status, 201);
  const boysEventRow = (await boysEvent.json()).event;

  cleanups.push(async () => {
    await pool.query('DELETE FROM events WHERE id = ANY($1::bigint[])', [
      [girlsEventRow.id, boysEventRow.id]
    ]);
  });

  const titlesFor = async (cookie) => {
    const res = await fetch(`${base}/api/events?limit=50`, cookie ? { headers: { cookie } } : {});
    assert.equal(res.status, 200);
    return (await res.json()).events.map((e) => e.title);
  };

  const maleTitles = await titlesFor(male.cookie);
  assert.equal(maleTitles.includes('حفلة بنات اختبار'), false, 'a male account must not see a girls-only package');
  assert.equal(maleTitles.includes('حفلة شباب اختبار'), true);

  const femaleTitles = await titlesFor(female.cookie);
  assert.equal(femaleTitles.includes('حفلة شباب اختبار'), false, 'a female account must not see a boys-only package');
  assert.equal(femaleTitles.includes('حفلة بنات اختبار'), true);

  const anonymousTitles = await titlesFor(null);
  assert.ok(anonymousTitles.includes('حفلة بنات اختبار'));
  assert.ok(anonymousTitles.includes('حفلة شباب اختبار'));

  // The same rule on the party offers list.
  const offerRes = await fetch(`${base}/api/party-offers`, {
    method: 'POST',
    headers: jsonHeaders(mgr),
    body: JSON.stringify({
      venueName: 'Happy Dolphin',
      eventDate: '2027-06-10',
      eventTime: '22:00',
      audience: 'girls',
      ticketPrice: 250,
      imageUrl: '/photos/HappyDolphen2.jpg'
    })
  });
  assert.equal(offerRes.status, 201);
  const offer = (await offerRes.json()).offer;
  cleanups.push(async () => {
    await pool.query('DELETE FROM party_offers WHERE id = $1::bigint', [offer.id]);
  });

  const offersFor = async (cookie) => {
    const res = await fetch(`${base}/api/party-offers`, cookie ? { headers: { cookie } } : {});
    assert.equal(res.status, 200);
    return (await res.json()).offers.map((o) => String(o.id));
  };

  assert.equal((await offersFor(male.cookie)).includes(String(offer.id)), false);
  assert.equal((await offersFor(female.cookie)).includes(String(offer.id)), true);
  assert.equal((await offersFor(null)).includes(String(offer.id)), true);
});

test('the photo chosen on the sign-up form is saved with the account', async (t) => {
  const { base, pool, cleanups } = await startServer(t);
  const created = [];

  counter += 1;
  const email = `withphoto${Date.now()}@example.com`;
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل بصورة تجريبية كامل',
      phone: '01000009999',
      email,
      password: '12345678',
      gender: 'female',
      avatarData: PNG_DATA_URL
    })
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.user.gender, 'female');
  assert.ok(
    body.user.avatar_url && body.user.avatar_url.startsWith('/photos/uploads/'),
    `expected a saved photo, got: ${body.user.avatar_url}`
  );
  created.push(body.user.avatar_url.replace(/^\//, ''));

  cleanups.push(async () => {
    await pool.query('DELETE FROM users WHERE email = $1', [email]);
    for (const file of created) {
      try {
        fs.unlinkSync(path.join(__dirname, '..', file));
      } catch (_err) { /* already gone */ }
    }
  });

  // A broken image is refused before the account is created.
  const broken = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'عميل بصورة غلط تجريبي',
      phone: '01000008888',
      email: `broken${Date.now()}@example.com`,
      password: '12345678',
      gender: 'male',
      avatarData: 'not-an-image'
    })
  });
  assert.equal(broken.status, 400);
});

test('each account uploads and clears its own profile photo', async (t) => {
  const { base, pool, cleanups } = await startServer(t);
  const customer = await register(base, 'male');
  assert.equal(customer.res.status, 201);

  const created = [];
  cleanups.push(async () => {
    await pool.query('DELETE FROM users WHERE email = $1', [customer.email]);
    for (const file of created) {
      try {
        fs.unlinkSync(path.join(__dirname, '..', file));
      } catch (_err) { /* already gone */ }
    }
  });

  const anonymous = await fetch(`${base}/api/me/avatar`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageData: PNG_DATA_URL })
  });
  assert.equal(anonymous.status, 401);

  const bad = await fetch(`${base}/api/me/avatar`, {
    method: 'PUT',
    headers: jsonHeaders(customer.cookie),
    body: JSON.stringify({ imageData: 'not-an-image' })
  });
  assert.equal(bad.status, 400);

  const saved = await fetch(`${base}/api/me/avatar`, {
    method: 'PUT',
    headers: jsonHeaders(customer.cookie),
    body: JSON.stringify({ imageData: PNG_DATA_URL })
  });
  assert.equal(saved.status, 200);
  const url = (await saved.json()).user.avatar_url;
  assert.ok(url && url.startsWith('/photos/uploads/'), `unexpected avatar url: ${url}`);
  created.push(url.replace(/^\//, ''));

  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: customer.cookie } });
  assert.equal(me.status, 200);
  const meUser = (await me.json()).user;
  assert.equal(meUser.avatar_url, url);
  assert.equal(meUser.gender, 'male');

  const cleared = await fetch(`${base}/api/me/avatar`, {
    method: 'DELETE',
    headers: { cookie: customer.cookie }
  });
  assert.equal(cleared.status, 200);
  const after = await fetch(`${base}/api/auth/me`, { headers: { cookie: customer.cookie } });
  assert.equal((await after.json()).user.avatar_url, '');
});
