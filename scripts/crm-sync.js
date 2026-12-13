'use strict';

/**
 * One-off catch-up: links every existing booking and every typed CRM row to a
 * customer record, creates the CRM tasks for bookings approved before this
 * feature existed, and fills the reminders queue.
 *
 *   npm run crm:sync
 */

require('dotenv').config();

const { getPool, closePool } = require('../db/pool');
const crm = require('../services/crm');

async function main() {
  const pool = getPool();
  const result = await crm.syncAll(pool);
  console.log(`[crm-sync] bookings linked: ${result.bookings_linked}, CRM rows linked: ${result.tasks_linked}`);
  await closePool();
}

main().catch(async (err) => {
  console.error('[crm-sync] failed:', err && (err.code || 'unexpected error'));
  try { await closePool(); } catch (_e) { /* ignore */ }
  process.exit(1);
});
