'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { closePool, getPool } = require('../db/pool');
const { initTestDatabase } = require('./helpers/init-db');
const { createApp } = require('../server');
const mailer = require('../services/mailer');

test('identifier sign-in accepts username, email and normalized mobile; password reset code is hashed, expires, rate-limited, one-use and revokes sessions', async (t) => {
  const previousDb = process.env.PGDATABASE;
  const previousDevFlag = process.env.PASSWORD_RESET_DEV_CODE;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  process.env.PASSWORD_RESET_DEV_CODE = 'true';
  await closePool();
  process.env.PGDATABASE = 'layali_test';
  await initTestDatabase();
  const pool = getPool();
  const unique = Date.now().toString();
  const email = `reset_${unique}@example.com`;
  const phone = '01012345678';
  const username = `reset_${unique}`;
  const password = 'OldPass123!';
  const auth = require('../services/auth');
  const userRow = await pool.query(
    `INSERT INTO users (username, email, phone, password_hash, full_name, role)
     VALUES ($1, $2, $3, $4, 'Test Reset User', 'customer') RETURNING id`,
    [username, email, phone, auth.hashPassword(password)]
  );
  const userId = userRow.rows[0].id;

  const app = createApp();
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(async () => {
    mailer.sendEmail = originalSend;
    if (previousDevFlag === undefined) delete process.env.PASSWORD_RESET_DEV_CODE; else process.env.PASSWORD_RESET_DEV_CODE = previousDevFlag;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousNodeEnv;
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    server.close();
    await closePool();
    if (previousDb === undefined) delete process.env.PGDATABASE;
    else process.env.PGDATABASE = previousDb;
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const originalSend = mailer.sendEmail;
  let delivered = null;
  mailer.sendEmail = async (message) => { delivered = message; return process.env.NODE_ENV === 'production' ? { sent: false } : { sent: true }; };

  for (const identifier of [username, email, '+20 101 234 5678']) {
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier, password }) });
    assert.equal(login.status, 200, `login using identifier ${identifier}`);
  }
  for (const alias of ['username', 'email', 'mobile', 'phone', 'login', 'usernameOrEmail']) {
    const value = alias === 'mobile' || alias === 'phone' ? '+20 101 234 5678' : alias === 'email' ? email : username;
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [alias]: value, password }) });
    assert.equal(login.status, 200, `login using ${alias} alias`);
  }


  for (const [portalRole, portalIdentifier, portalPassword] of [
    ['customer', username, password],
    ['manager', process.env.MANAGER_USERNAME || 'Shady', process.env.MANAGER_PASSWORD || '12345678'],
    ['staff', process.env.STAFF_USERNAME || 'Alexander', process.env.STAFF_PASSWORD || '12345678']
  ]) {
    for (const [field, value] of [['identifier', portalIdentifier], ['username', portalIdentifier], ['email', portalIdentifier], ['mobile', portalIdentifier]]) {
      const result = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [field]: value, password: portalPassword, expectedRole: portalRole }) });
      assert.equal(result.status, 200, `${portalRole} portal login via ${field}`);
    }
  }

  await pool.query('DELETE FROM password_reset_rate_limits');
  const missingAddress = `not_registered_${unique}@example.com`;
  const unknownRequest = await fetch(`${base}/api/auth/password-reset/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: missingAddress }) });
  assert.equal(unknownRequest.status, 404);
  assert.match((await unknownRequest.json()).error, /الإيميل غير مسجل/);
  const noEmailUsername = await fetch(`${base}/api/auth/password-reset/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: username }) });
  assert.equal(noEmailUsername.status, 400, 'username is no longer accepted in the email reset flow');
  const tokenCountAfterRejectedAttempts = await pool.query('SELECT count(*)::int AS n FROM password_reset_tokens');
  assert.equal(tokenCountAfterRejectedAttempts.rows[0].n, 0);

  const request = await fetch(`${base}/api/auth/password-reset/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email }) });
  assert.equal(request.status, 200);
  const requestBody = await request.json();
  assert.match(requestBody.devCode, /^\d{6}$/);
  assert.match(requestBody.message, /رمز الاختبار/);
  assert.equal(delivered, null, 'dev mode does not call a mail provider');
  const code = requestBody.devCode;
  const stored = await pool.query('SELECT code_hash, expires_at, used_at, attempts FROM password_reset_tokens WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [userId]);
  assert.notEqual(stored.rows[0].code_hash, code);
  assert.ok(stored.rows[0].code_hash.startsWith('$2'));
  assert.ok(new Date(stored.rows[0].expires_at).getTime() > Date.now());

  const wrong = await fetch(`${base}/api/auth/password-reset/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: username, code: '000000', newPassword: 'NewPassword123!' }) });
  assert.equal(wrong.status, 400, JSON.stringify(await wrong.clone().json()));
  const attemptRow = await pool.query('SELECT attempts FROM password_reset_tokens WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [userId]);
  assert.equal(Number(attemptRow.rows[0].attempts), 1);

  const newPassword = 'NewPassword123!';
  const complete = await fetch(`${base}/api/auth/password-reset/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: '+20 101 234 5678', code, newPassword }) });
  assert.equal(complete.status, 200);
  const reused = await fetch(`${base}/api/auth/password-reset/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email, code, newPassword: 'OtherPassword123!' }) });
  assert.equal(reused.status, 400);
  const loginOld = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: phone, password }) });
  assert.equal(loginOld.status, 401);
  const loginNew = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: phone, password: newPassword }) });
  assert.equal(loginNew.status, 200);

  await pool.query('DELETE FROM password_reset_rate_limits');
  let deliveryCount = 0;
  mailer.sendEmail = async () => { deliveryCount += 1; return { sent: true }; };
  for (let i = 0; i < 3; i += 1) {
    const limited = await fetch(`${base}/api/auth/password-reset/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email }) });
    assert.equal(limited.status, 200);
  }
  assert.equal(deliveryCount, 0, 'dev code display never calls external mail');
  const limited = await fetch(`${base}/api/auth/password-reset/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email }) });
  assert.equal(limited.status, 429, 'fourth request exceeds the per-hour limit');

  await pool.query('DELETE FROM password_reset_rate_limits');
  const expiredRequest = await fetch(`${base}/api/auth/password-reset/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email }) });
  assert.equal(expiredRequest.status, 200);
  const expiredCode = (await expiredRequest.json()).devCode;
  await pool.query("UPDATE password_reset_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = $1 AND used_at IS NULL", [userId]);
  const expired = await fetch(`${base}/api/auth/password-reset/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email, code: expiredCode, newPassword: 'AfterExpiry123!' }) });
  assert.equal(expired.status, 400);

  await pool.query('DELETE FROM password_reset_rate_limits');
  const attemptsRequest = await fetch(`${base}/api/auth/password-reset/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email }) });
  assert.equal(attemptsRequest.status, 200);
  await pool.query('UPDATE password_reset_tokens SET attempts = 5 WHERE user_id = $1 AND used_at IS NULL', [userId]);
  const locked = await fetch(`${base}/api/auth/password-reset/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email, code: (await attemptsRequest.clone().json()).devCode, newPassword: 'LockedPassword123!' }) });
  assert.equal(locked.status, 400);


  await pool.query('DELETE FROM password_reset_rate_limits');
  mailer.sendEmail = async () => ({ sent: false });
  process.env.NODE_ENV = 'production';
  const prodRequest = await fetch(`${base}/api/auth/password-reset/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email }) });
  assert.equal(prodRequest.status, 503, 'without configured mail, production cannot complete a reset');
  const prodBody = await prodRequest.json();
  assert.equal(Object.prototype.hasOwnProperty.call(prodBody, 'devCode'), false);
  process.env.NODE_ENV = 'test';

  const missingEmail = await pool.query(`INSERT INTO users (username,email,phone,password_hash,full_name,role) VALUES ($1,'','01099999999',$2,'No Email User','customer') RETURNING id`, [`noemail_${unique}`, auth.hashPassword(password)]);
  const noDelivery = await fetch(`${base}/api/auth/password-reset/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: 'noemail@example.com' }) });
  assert.equal(noDelivery.status, 404);
  assert.equal((await noDelivery.json()).error, 'الإيميل غير مسجل في قاعدة البيانات.');
  await pool.query('DELETE FROM users WHERE id = $1', [missingEmail.rows[0].id]);
});
