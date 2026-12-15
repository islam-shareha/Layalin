'use strict';

const { getPool } = require('../db/pool');
const { getPortalVisibility } = require('../services/portal-visibility');

const VISIBILITY_BLOCKED_MSG = 'هذا القسم غير متاح حالياً بقرار الإدارة.';

function isClientViewer(req) {
  return !req.user || req.user.role === 'customer';
}

function isStaffRole(req) {
  return Boolean(req.user && req.user.role === 'staff');
}

function isCustomerRole(req) {
  return Boolean(req.user && req.user.role === 'customer');
}

async function checkVisibility(db, group, key) {
  const vis = await getPortalVisibility(db);
  return Boolean(vis[group] && vis[group][key]);
}

/**
 * Guard a route based on global portal visibility settings.
 * Never blocks `manager` (only applies to `roles`, defaulting to `[staff]` for
 * `staff` group or `[customer]` for `client` group).
 */
function requireVisibility(group, key, options) {
  const opts = options || {};
  const targetRoles = Array.isArray(opts.roles)
    ? opts.roles
    : [group === 'staff' ? 'staff' : 'customer'];
  const message = opts.message || VISIBILITY_BLOCKED_MSG;

  return async (req, res, next) => {
    try {
      if (!req.user || !targetRoles.includes(req.user.role)) {
        return next();
      }
      const vis = await getPortalVisibility(getPool());
      let allowed;
      if (Array.isArray(opts.anyOf) && opts.anyOf.length > 0) {
        allowed = opts.anyOf.some(([g, k]) => Boolean(vis[g] && vis[g][k]));
      } else {
        allowed = Boolean(vis[group] && vis[group][key]);
      }
      if (!allowed) {
        return res.status(403).json({ error: message });
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  VISIBILITY_BLOCKED_MSG,
  isClientViewer,
  isStaffRole,
  isCustomerRole,
  checkVisibility,
  requireVisibility
};
