'use strict';

const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const AUTH_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS_PER_PERSON = 3;

function extractPersonIdentifier(req) {
  const body = (req && req.body) || {};
  const raw = body.identifier
    || body.email
    || body.username
    || body.phone
    || body.mobile
    || body.login
    || body.usernameOrEmail
    || '';
  return String(raw).trim().toLowerCase();
}

function createAuthRateLimiter({
  limit = MAX_ATTEMPTS_PER_PERSON,
  windowMs = AUTH_WINDOW_MS,
  skipSuccessfulRequests = false
} = {}) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => {
      const ip = ipKeyGenerator(req.ip || req.socket?.remoteAddress || '');
      const person = extractPersonIdentifier(req);
      return person ? `${ip}:${person}` : ip;
    },
    handler: (_req, res) => {
      res.status(429).json({
        error: `تجاوزت الحد المسموح من المحاولات (${limit} محاولات). حاول مرة أخرى بعد 15 دقيقة.`
      });
    }
  });
}

// 3 attempts per person (IP + account identifier) on sensitive auth endpoints.
const loginLimiter = createAuthRateLimiter({ skipSuccessfulRequests: true });
const registerLimiter = createAuthRateLimiter();
const passwordResetLimiter = createAuthRateLimiter();

module.exports = {
  AUTH_WINDOW_MS,
  MAX_ATTEMPTS_PER_PERSON,
  createAuthRateLimiter,
  loginLimiter,
  registerLimiter,
  passwordResetLimiter
};
