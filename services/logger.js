'use strict';

const pino = require('pino');

const defaultLevel = process.env.NODE_ENV === 'test' ? 'silent' : 'info';

const logger = pino({
  level: process.env.LOG_LEVEL || defaultLevel,
  redact: {
    paths: ['req.headers.cookie', 'req.headers.authorization', 'password', 'passwordHash'],
    censor: '[REDACTED]'
  }
});

module.exports = logger;
