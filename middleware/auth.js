'use strict';

const { getPool } = require('../db/pool');

const COOKIE_NAME = 'layali_sid';

async function attachUser(req, _res, next) {
  try {
    const token = req.cookies && req.cookies[COOKIE_NAME];
    if (!token) {
      req.user = null;
      return next();
    }

    const pool = getPool();
    const result = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.phone, u.role,
              u.gender, u.avatar_url
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = $1 AND s.expires_at > now() AND u.is_active = true`,
      [token]
    );

    req.user = result.rowCount > 0 ? result.rows[0] : null;
    req.sessionToken = result.rowCount > 0 ? token : null;
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً.' });
    }
    if (roles.length > 0 && !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'غير مصرح لك بالوصول لهذه العملية.' });
    }
    return next();
  };
}

module.exports = {
  COOKIE_NAME,
  attachUser,
  requireRole
};
