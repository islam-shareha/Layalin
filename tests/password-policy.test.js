'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { hashPassword, verifyPassword, needsRehash, isPasswordValid } = require('../services/auth');

test('passwords need 8+ characters and are stored as bcrypt', () => {
  assert.equal(isPasswordValid('1234567'), false);
  assert.equal(isPasswordValid('12345678'), true);
  const hash = hashPassword('Abcd1234');
  assert.match(hash, /^\$2[aby]\$10\$/);
  assert.equal(verifyPassword('Abcd1234', hash), true);
  assert.equal(verifyPassword('wrong-pass', hash), false);
  assert.equal(needsRehash(hash), false);
});

test('old scrypt hashes still verify and are flagged for upgrade', () => {
  const salt = crypto.randomBytes(16).toString('hex');
  const legacy = `${salt}:${crypto.scryptSync('oldpass', salt, 64).toString('hex')}`;
  assert.equal(verifyPassword('oldpass', legacy), true);
  assert.equal(verifyPassword('nope', legacy), false);
  assert.equal(needsRehash(legacy), true);
});
