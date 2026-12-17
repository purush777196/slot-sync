const defaultDb = require('../database');
const { logSecurityAudit } = require('../services/auth/audit.service');

/**
 * Middleware factory enforcing fine-grained permission checks on `req.user.permissions`.
 * @param {string[]} requiredPermissions
 * @param {import('better-sqlite3').Database} [db]
 */
function requirePermission(requiredPermissions = [], db = defaultDb) {
  return function permissionGuard(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    }

    const userRoles = Array.isArray(req.user.roles) ? req.user.roles : [String(req.user.role || '').toUpperCase()];
    if (userRoles.includes('ADMIN')) return next();

    const userPerms = new Set(Array.isArray(req.user.permissions) ? req.user.permissions : []);
    const hasAll = requiredPermissions.every(p => userPerms.has(p));
    if (hasAll) return next();

    logSecurityAudit(db, {
      actorUserId: req.user.id ?? null,
      actorEmail: req.user.email ?? null,
      action: 'PERMISSION_DENIED',
      resourceType: 'api',
      resourceId: req.originalUrl,
      outcome: 'denied',
      ipAddress: req.ip,
      details: `Missing required permission(s): ${requiredPermissions.join(', ')}`,
    });

    return res.status(403).json({
      error: 'Forbidden: missing required permission.',
      code: 'FORBIDDEN',
    });
  };
}

module.exports = {
  requirePermission,
};
