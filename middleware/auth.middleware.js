const defaultDb = require('../database');
const { SESSION_COOKIE_NAME, getValidSessionByCookie } = require('../services/auth/session.service');
const { buildAuthUserPayload } = require('../services/auth/auth.service');
const { canRolesAccessDashboard } = require('../services/auth/permission.service');
const { logSecurityAudit } = require('../services/auth/audit.service');
const { sanitizeRedirectTarget } = require('./security.middleware');

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  cookieHeader.split(';').forEach(part => {
    const idx = part.indexOf('=');
    if (idx <= 0) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  });
  return cookies;
}

/**
 * Attaches `req.user` and `req.session` if a valid signed session cookie is present.
 * Does not reject unauthenticated requests; use `requireAuth` for protected endpoints.
 */
function createSessionAttacher(db = defaultDb) {
  return function attachSessionUser(req, _res, next) {
    req.cookies = parseCookies(req.headers.cookie);
    if (req.user) return next();

    const cookieVal = req.cookies[SESSION_COOKIE_NAME];
    if (!cookieVal) return next();

    const session = getValidSessionByCookie(db, cookieVal);
    if (!session) return next();

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id);
    if (!userRow || userRow.status !== 'active') return next();

    const nowIso = new Date().toISOString();
    if (userRow.locked_until && userRow.locked_until > nowIso) return next();

    req.session = session;
    req.authType = 'cookie';
    req.user = {
      ...buildAuthUserPayload(db, userRow),
      sessionId: session.id,
      csrfToken: session.csrf_token,
    };
    return next();
  };
}

/**
 * Requires an authenticated user on API routes.
 */
function createRequireAuth(db = defaultDb) {
  return function requireAuth(req, res, next) {
    if (req.user) return next();

    logSecurityAudit(db, {
      action: 'UNAUTHORIZED_API_ACCESS',
      resourceType: 'api',
      resourceId: req.originalUrl,
      outcome: 'denied',
      ipAddress: req.ip,
      details: `Unauthenticated request blocked for ${req.method} ${req.originalUrl}`,
    });

    return res.status(401).json({
      error: 'Authentication required. Please log in.',
      code: 'UNAUTHORIZED',
    });
  };
}

/**
 * Protects dashboard HTML routes BEFORE static middleware.
 * Redirects unauthenticated users to /login.html and unauthorized roles to /access-denied.html.
 */
function createDashboardGuard(db = defaultDb) {
  const protectedPages = new Set([
    'index.html',
    'provider.html',
    'reception.html',
    'admin.html',
    'analytics.html',
    'finance.html',
    'customers.html',
    'waitlist.html',
  ]);

  return function requireDashboardAccess(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const cleanPath = req.path === '/' ? '/index.html' : req.path;
    const pageName = cleanPath.replace(/^\/+/, '');
    if (!protectedPages.has(pageName)) return next();

    if (!req.user) {
      const safeNext = sanitizeRedirectTarget(`/${pageName}`);
      return res.redirect(302, `/login.html?next=${encodeURIComponent(safeNext)}`);
    }

    const userRoles = Array.isArray(req.user.roles) && req.user.roles.length > 0
      ? req.user.roles
      : [String(req.user.role || '').toUpperCase()];

    if (!canRolesAccessDashboard(userRoles, pageName)) {
      logSecurityAudit(db, {
        actorUserId: req.user.id,
        actorEmail: req.user.email,
        action: 'DASHBOARD_ACCESS_DENIED',
        resourceType: 'dashboard',
        resourceId: pageName,
        outcome: 'denied',
        ipAddress: req.ip,
        details: `Role(s) [${userRoles.join(',')}] denied access to ${pageName}`,
      });
      return res.redirect(302, `/access-denied.html?page=${encodeURIComponent(pageName)}`);
    }

    return next();
  };
}

module.exports = {
  parseCookies,
  createSessionAttacher,
  createRequireAuth,
  createDashboardGuard,
};
