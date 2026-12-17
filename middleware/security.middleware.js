const crypto = require('crypto');

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Sanitizes redirect target to prevent open-redirect vulnerabilities.
 * Only permits same-origin relative paths starting with a single '/'.
 */
function sanitizeRedirectTarget(rawTarget, fallback = '/index.html') {
  if (typeof rawTarget !== 'string') return fallback;
  const trimmed = rawTarget.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  return trimmed;
}

/**
 * Helmet-compatible HTTP security headers and Content Security Policy
 * tuned for SlotSync dashboards and Chart.js CDN.
 */
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' https://cdn.jsdelivr.net 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  );

  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
}

/**
 * Restricted CORS middleware based on `CORS_ALLOWED_ORIGINS` env list.
 */
function restrictedCors(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) return next();

  const rawAllowed = typeof process.env.CORS_ALLOWED_ORIGINS === 'string'
    ? process.env.CORS_ALLOWED_ORIGINS
    : '';
  const allowedOrigins = new Set(
    rawAllowed.split(',').map(s => s.trim()).filter(Boolean)
  );

  const hostOrigin = req.headers.host ? `${req.protocol}://${req.headers.host}` : '';
  if (origin === hostOrigin || allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  }

  if (req.method === 'OPTIONS') {
    return res.status(403).json({ error: 'CORS origin not allowed', code: 'CORS_DENIED' });
  }
  return next();
}

/**
 * CSRF synchronizer token validation for cookie-authenticated state-changing requests.
 */
function csrfProtection(req, res, next) {
  if (SAFE_HTTP_METHODS.has(req.method)) return next();

  // Only enforce CSRF when request is authenticated via cookie session
  if (req.authType !== 'cookie' || !req.session) return next();

  const headerToken = typeof req.headers['x-csrf-token'] === 'string'
    ? req.headers['x-csrf-token'].trim()
    : '';
  const bodyToken = typeof req.body?._csrf === 'string' ? req.body._csrf.trim() : '';
  const provided = headerToken || bodyToken;

  if (!provided || !req.session.csrf_token) {
    return res.status(403).json({
      error: 'Forbidden: missing CSRF token.',
      code: 'CSRF_INVALID',
    });
  }

  try {
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(req.session.csrf_token, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({
        error: 'Forbidden: invalid CSRF token.',
        code: 'CSRF_INVALID',
      });
    }
  } catch {
    return res.status(403).json({ error: 'Forbidden: invalid CSRF token.', code: 'CSRF_INVALID' });
  }

  return next();
}

module.exports = {
  sanitizeRedirectTarget,
  securityHeaders,
  restrictedCors,
  csrfProtection,
};
