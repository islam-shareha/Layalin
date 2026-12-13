'use strict';

/**
 * Generates the CRM reminders (day-before event, week-after follow-up, deposit
 * chase, CRM task follow-ups) and prints what is due.
 *
 * Run it from cron / Task Scheduler once a day, for example:
 *   0 8 * * *  cd /path/to/layalin && /usr/bin/node scripts/crm-reminders.js
 *
 * The reminders themselves are what the manager and staff see in the portal
 * ("مهام اليوم"); this script only keeps the queue up to date.
 */

require('dotenv').config();

const { getPool, closePool } = require('../db/pool');
const crm = require('../services/crm');

async function main() {
  const pool = getPool();
  await crm.generateReminders(pool, {});
  const due = await pool.query(
    `SELECT r.kind, r.title, r.due_at
       FROM crm_reminders r
      WHERE r.status = 'pending' AND r.due_at <= now()
      ORDER BY r.due_at ASC
      LIMIT 50`
  );
  const upcoming = await pool.query(
    `SELECT COUNT(*)::int AS count
       FROM crm_reminders
      WHERE status = 'pending' AND due_at > now()`
  );
  console.log(`[crm-reminders] due now: ${due.rowCount}, upcoming: ${upcoming.rows[0].count}`);
  for (const row of due.rows) {
    console.log(`  - ${row.kind} | ${row.due_at.toISOString()}`);
  }
  await closePool();
}

main().catch(async (err) => {
  console.error('[crm-reminders] failed:', err && (err.code || 'unexpected error'));
  try { await closePool(); } catch (_e) { /* ignore */ }
  process.exit(1);
});
