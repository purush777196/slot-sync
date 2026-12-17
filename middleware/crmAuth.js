const crypto = require('crypto');
const { AppError } = require('./errorHandler');

const FULL_STAFF_ROLES = new Set(['admin', 'crm', 'crm_manager', 'staff', 'reception', 'receptionist']);
const READ_STAFF_ROLES = new Set(['provider', 'crm_viewer']);

function safeTokenEqual(provided, expected) {
  const providedHash = crypto.createHash('sha256').update(String(provided)).digest();
  const expectedHash = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

function checkBearerToken(req) {
  const configuredToken = typeof process.env.CRM_API_TOKEN === 'string'
    ? process.env.CRM_API_TOKEN.trim()
    : '';
  if (!configuredToken) return { configured: false };

  const authHeader = typeof req.headers.authorization === 'string'
    ? req.headers.authorization.trim()
    : '';
  if (!authHeader.startsWith('Bearer ')) {
    return { configured: true, status: 401, error: 'Authentication required: provide a valid Bearer token.' };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || !safeTokenEqual(token, configuredToken)) {
    return { configured: true, status: 403, error: 'Forbidden: invalid CRM authorization token.' };
  }
  return { configured: true, authorized: true };
}

/**
 * Staff CRM authorization guard (used for /api/crm/*).
 * Fails closed with 401 Unauthorized when authentication infrastructure is missing.
 */
function requireCrmStaff(req, res, next) {
  const isRead = req.method === 'GET' || req.method === 'HEAD';

  if (req.user && typeof req.user === 'object') {
    const role = typeof req.user.role === 'string' ? req.user.role.trim().toLowerCase() : '';
    const permissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];

    if (FULL_STAFF_ROLES.has(role) || permissions.includes('crm:write')) {
      req.crmPermissions = {
        isStaff: true,
        canWrite: true,
        canExport: role === 'admin' || role === 'crm' || role === 'staff' || permissions.includes('crm:export'),
        includeContactInfo: true,
        includePrivateNotes: true,
      };
      return next();
    }

    if (READ_STAFF_ROLES.has(role) || permissions.includes('crm:read')) {
      if (!isRead) {
        return res.status(403).json({
          error: 'Forbidden: CRM write permission required.',
          code: 'FORBIDDEN',
        });
      }
      req.crmPermissions = {
        isStaff: true,
        canWrite: false,
        canExport: permissions.includes('crm:export'),
        includeContactInfo: role === 'provider' || permissions.includes('crm:pii'),
        includePrivateNotes: role === 'provider',
      };
      return next();
    }

    return res.status(403).json({
      error: 'Forbidden: authorized staff CRM role required.',
      code: 'FORBIDDEN',
    });
  }

  const bearer = checkBearerToken(req);
  if (bearer.configured) {
    if (!bearer.authorized) {
      return res.status(bearer.status).json({
        error: bearer.error,
        code: bearer.status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN',
      });
    }
    req.crmPermissions = {
      isStaff: true,
      canWrite: true,
      canExport: true,
      includeContactInfo: true,
      includePrivateNotes: true,
    };
    return next();
  }

  return res.status(401).json({
    error: 'CRM API endpoints are inaccessible until staff authentication is configured.',
    code: 'UNAUTHORIZED',
  });
}

function requireCrmExportPermission(req, res, next) {
  if (!req.crmPermissions || !req.crmPermissions.canExport) {
    return res.status(403).json({
      error: 'Forbidden: customer export permission is restricted to authorized administrators/CRM staff.',
      code: 'FORBIDDEN',
    });
  }
  return next();
}

/**
 * Shared guard for customer self-service or staff endpoints (/api/customers, /api/support, /api/feedback).
 * Sets `req.crmPermissions` with `isStaff` so handlers enforce record ownership & internal note filtering.
 */
function requireCustomerOrStaff(req, res, next) {
  if (req.user && typeof req.user === 'object') {
    const role = typeof req.user.role === 'string' ? req.user.role.trim().toLowerCase() : '';
    const permissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];

    if (FULL_STAFF_ROLES.has(role) || READ_STAFF_ROLES.has(role) || permissions.includes('crm:read')) {
      req.crmPermissions = {
        isStaff: true,
        canWrite: FULL_STAFF_ROLES.has(role) || permissions.includes('crm:write'),
        includePrivateNotes: true,
      };
      return next();
    }

    if (role === 'customer') {
      req.crmPermissions = {
        isStaff: false,
        isCustomer: true,
        customerId: req.user.customerId ?? null,
        email: typeof req.user.email === 'string' ? req.user.email.trim().toLowerCase() : '',
        includePrivateNotes: false,
      };
      return next();
    }

    return res.status(403).json({
      error: 'Forbidden: valid customer or staff role required.',
      code: 'FORBIDDEN',
    });
  }

  const bearer = checkBearerToken(req);
  if (bearer.configured) {
    if (!bearer.authorized) {
      return res.status(bearer.status).json({
        error: bearer.error,
        code: bearer.status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN',
      });
    }
    req.crmPermissions = { isStaff: true, canWrite: true, includePrivateNotes: true };
    return next();
  }

  return res.status(401).json({
    error: 'Authentication required to access customer records.',
    code: 'UNAUTHORIZED',
  });
}

/**
 * Enforces record ownership when the caller is a customer (`role: 'customer'`).
 */
function assertCustomerOwnership(req, db, targetCustomerId) {
  if (req.crmPermissions?.isStaff) return;
  const cust = db.prepare('SELECT id, email FROM customers WHERE id = ?').get(Number(targetCustomerId));
  if (!cust) throw new AppError('Customer not found', 404);

  const matchesId = req.crmPermissions?.customerId !== null &&
    req.crmPermissions?.customerId !== undefined &&
    Number(req.crmPermissions.customerId) === cust.id;
  const matchesEmail = Boolean(
    req.crmPermissions?.email &&
    cust.email &&
    req.crmPermissions.email === cust.email.trim().toLowerCase()
  );

  if (!matchesId && !matchesEmail) {
    throw new AppError('Forbidden: you may only access your own customer records.', 403);
  }
}

module.exports = {
  requireCrmStaff,
  requireCrmExportPermission,
  requireCustomerOrStaff,
  assertCustomerOwnership,
};
