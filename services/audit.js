'use strict';

const logger = require('./logger');

async function recordAudit(db, { actor = null, action, targetType = '', targetId = '', details = {}, ipAddress = '' }) {
  if (!db || !action) return null;
  try {
    const actorId = actor && actor.id ? Number(actor.id) : null;
    const actorUsername = actor ? String(actor.username || actor.full_name || '').trim() : '';
    const actorRole = actor ? String(actor.role || '').trim() : '';
    const inserted = await db.query(
      `INSERT INTO audit_logs (actor_id, actor_username, actor_role, action, target_type, target_id, details, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
       RETURNING id, created_at`,
      [
        actorId,
        actorUsername,
        actorRole,
        String(action),
        String(targetType || ''),
        String(targetId == null ? '' : targetId),
        JSON.stringify(details || {}),
        String(ipAddress || '')
      ]
    );
    return inserted.rows[0] || null;
  } catch (err) {
    logger.warn({ err, action }, 'Failed to persist audit log');
    return null;
  }
}

async function listAuditLogs(db, { limit = 50, action = '' } = {}) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const cleanAction = String(action || '').trim();
  const params = [];
  let where = '';
  if (cleanAction) {
    params.push(cleanAction);
    where = `WHERE action = $${params.length}`;
  }
  params.push(safeLimit);
  const rows = await db.query(
    `SELECT id, actor_id, actor_username, actor_role, action, target_type, target_id,
            details, ip_address, created_at
       FROM audit_logs
       ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT $${params.length}`,
    params
  );
  return rows.rows;
}

module.exports = {
  recordAudit,
  listAuditLogs
};
