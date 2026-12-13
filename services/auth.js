'use strict';

const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');

const BCRYPT_ROUNDS = 10;
const MIN_PASSWORD_LENGTH = 8;
const PASSWORD_ERROR = 'كلمة المرور يجب أن لا تقل عن 8 خانات.';

function isPasswordValid(password) {
  return String(password || '').length >= MIN_PASSWORD_LENGTH;
}

function hashPassword(password) {
  return bcrypt.hashSync(String(password), BCRYPT_ROUNDS);
}

function isBcryptHash(storedHash) {
  return typeof storedHash === 'string' && /^\$2[aby]\$/.test(storedHash);
}

// Old accounts were stored as "salt:scrypt". They still log in, then get
// upgraded to bcrypt (see needsRehash + the login route).
function verifyLegacyScrypt(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function verifyPassword(password, storedHash) {
  if (!storedHash) return false;
  if (isBcryptHash(storedHash)) return bcrypt.compareSync(String(password), storedHash);
  return verifyLegacyScrypt(password, storedHash);
}

function needsRehash(storedHash) {
  return !isBcryptHash(storedHash);
}

function generateToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  PASSWORD_ERROR,
  isPasswordValid,
  hashPassword,
  verifyPassword,
  needsRehash,
  generateToken
};
