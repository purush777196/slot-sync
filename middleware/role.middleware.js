const defaultDb = require('../database');
const { logSecurityAudit } = require('../services/auth/audit.service');

/**
 * Middleware factory enforcing that the authenticated user holds at least one
 * of the allowed roles.
 * @param {string[]} allowedRoles
 * @param {import('better-sqlite3').Database} [db]
 */
function requireRole(allowedRoles = [], db = defaultDb) {
  const normalizedAllowed = new Set(allowedRoles.map(r => String(r).trim().toUpperCase()));

  return function roleGuard(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    }

    const userRoles = Array.isArray(req.user.roles) && req.user.roles.length > 0
      ? req.user.roles.map(r => String(r).trim().toUpperCase())
      : [String(req.user.role || '').trim().toUpperCase()];

    if (userRoles.some(r => normalizedAllowed.has(r))) {
      return next();
    }

    logSecurityAudit(db, {
      actorUserId: req.user.id ?? null,
      actorEmail: req.user.email ?? null,
      action: 'ROLE_ACCESS_DENIED',
      resourceType: 'api',
      resourceId: req.originalUrl,
      outcome: 'denied',
      ipAddress: req.ip,
      details: `Role(s) [${userRoles.join(',')}] denied on ${req.method} ${req.originalUrl}; required [${[...normalizedAllowed].join(',')}]`,
    });

    return res.status(403).json({
      error: 'Forbidden: insufficient role privileges for this resource.',
      code: 'FORBIDDEN',
    });
  };
}

module.exports = {
  requireRole,
};
