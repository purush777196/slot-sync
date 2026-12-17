const crypto = require('crypto');

const ALLOWED_ROLES = new Set(['admin', 'analytics', 'analytics_manager']);

/**
 * Constant-time string comparison using SHA-256 digests so differing lengths
 * never throw or leak token length.
 * @param {string} provided
 * @param {string} expected
 * @returns {boolean}
 */
function safeTokenEqual(provided, expected) {
  const providedHash = crypto.createHash('sha256').update(String(provided)).digest();
  const expectedHash = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

/**
 * Middleware enforcing authenticated admin or authorized analytics access.
 *
 * When SlotSync lacks upstream authentication infrastructure (no `req.user`
 * and no explicit `ANALYTICS_API_TOKEN` configured on the server), all analytics
 * endpoints fail closed with 401 Unauthorized so sensitive operational metrics
 * remain inaccessible until authorization is configured.
 */
function requireAnalyticsAccess(req, res, next) {
  if (req.user && typeof req.user === 'object') {
    const role = typeof req.user.role === 'string' ? req.user.role.trim().toLowerCase() : '';
    const permissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];

    if (ALLOWED_ROLES.has(role) || permissions.includes('analytics:read')) {
      return next();
    }

    return res.status(403).json({
      error: 'Forbidden: admin or authorized analytics role required.',
      code: 'FORBIDDEN',
    });
  }

  const configuredToken = typeof process.env.ANALYTICS_API_TOKEN === 'string'
    ? process.env.ANALYTICS_API_TOKEN.trim()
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
        error: 'Forbidden: invalid analytics authorization token.',
        code: 'FORBIDDEN',
      });
    }

    return next();
  }

  return res.status(401).json({
    error: 'Analytics API endpoints are inaccessible until admin authentication is configured.',
    code: 'UNAUTHORIZED',
  });
}

module.exports = {
  requireAnalyticsAccess,
};
