const crypto = require('crypto');

const WRITE_ROLES = new Set(['admin', 'finance', 'finance_manager']);
const READ_ONLY_ROLES = new Set(['finance_viewer', 'auditor']);

function safeTokenEqual(provided, expected) {
  const providedHash = crypto.createHash('sha256').update(String(provided)).digest();
  const expectedHash = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

/**
 * Enforces authenticated finance/admin authorization and role-based permissions
 * on all /api/finance endpoints.
 *
 * When SlotSync lacks upstream authentication infrastructure (no `req.user`
 * and no explicit `FINANCE_API_TOKEN`), every finance endpoint fails closed with
 * 401 Unauthorized until authorization is configured.
 */
function requireFinanceAccess(req, res, next) {
  const isReadMethod = req.method === 'GET' || req.method === 'HEAD';

  if (req.user && typeof req.user === 'object') {
    const role = typeof req.user.role === 'string' ? req.user.role.trim().toLowerCase() : '';
    const permissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];

    if (WRITE_ROLES.has(role) || permissions.includes('finance:write')) {
      return next();
    }

    if (isReadMethod && (READ_ONLY_ROLES.has(role) || permissions.includes('finance:read'))) {
      return next();
    }

    return res.status(403).json({
      error: isReadMethod
        ? 'Forbidden: finance or admin role required.'
        : 'Forbidden: finance write permission required for this operation.',
      code: 'FORBIDDEN',
    });
  }

  const configuredToken = typeof process.env.FINANCE_API_TOKEN === 'string'
    ? process.env.FINANCE_API_TOKEN.trim()
    : '';

  if (configuredToken) {
    const authHeader = typeof req.headers.authorization === 'string'
      ? req.headers.authorization.trim()
      : '';

    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Authentication required: provide a valid Bearer token.',
        code: 'UNAUTHORIZED',
      });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || !safeTokenEqual(token, configuredToken)) {
      return res.status(403).json({
        error: 'Forbidden: invalid finance authorization token.',
        code: 'FORBIDDEN',
      });
    }

    return next();
  }

  return res.status(401).json({
    error: 'Finance API endpoints are inaccessible until authentication and role-based authorization are configured.',
    code: 'UNAUTHORIZED',
  });
}

module.exports = {
  requireFinanceAccess,
};
