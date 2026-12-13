'use strict';

/**
 * One database initialisation per test process, shared by every test file.
 *
 * Node's test runner loads each test file in its own process, so two files that
 * both call initializeDatabase() at the same time run the schema DDL
 * concurrently. db/init.js takes a cluster-wide advisory lock so they take turns
 * instead of deadlocking, and this helper adds one more layer: a single awaited
 * promise per process (so a file's own tests never re-run the DDL), plus a
 * bounded retry for the transient lock errors that can still surface.
 */

const { initializeDatabase } = require('../../db/init');

const RETRYABLE = new Set(['40P01', '40001', '55P03']);

let ready = null;

async function initTestDatabase(attempts = 5) {
  if (!ready) {
    ready = (async () => {
      let lastError = null;
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        try {
          await initializeDatabase();
          return true;
        } catch (err) {
          lastError = err;
          if (!RETRYABLE.has(err && err.code)) throw err;
          await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
        }
      }
      throw lastError;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

module.exports = { initTestDatabase };
