const express = require('express');
const defaultDb = require('../database');
const { createRequireAuth } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/role.middleware');
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const {
  listUsers,
  getUserDetail,
  updateUserRole,
  updateUserStatus,
  adminRevokeUserSessions,
} = require('../services/auth/account.service');
const {
  listSecurityAuditLogs,
  getSecurityOverview,
} = require('../services/auth/audit.service');

/**
 * Admin Security & User Management router (mounted at /api/admin).
 */
function createSecurityRouter(db = defaultDb) {
  const router = express.Router();
  const requireAuth = createRequireAuth(db);
  const requireAdmin = requireRole(['ADMIN'], db);

  const adminSecurityRateLimit = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: Number(process.env.ADMIN_RATE_LIMIT_MAX || 120),
    keyPrefix: 'admin-sec',
    message: 'Too many administrative security requests.',
  });

  router.use(requireAuth, requireAdmin, adminSecurityRateLimit);

  router.get('/users', (req, res, next) => {
    try {
      res.json(listUsers(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.get('/users/:id', (req, res, next) => {
    try {
      res.json(getUserDetail(db, req.params.id));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/users/:id/role', (req, res, next) => {
    try {
      res.json(updateUserRole(db, req.params.id, req.body || {}, req.user, req.ip));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/users/:id/status', (req, res, next) => {
    try {
      res.json(updateUserStatus(db, req.params.id, req.body || {}, req.user, req.ip));
    } catch (err) {
      next(err);
    }
  });

  router.post('/users/:id/revoke-sessions', (req, res, next) => {
    try {
      res.json(adminRevokeUserSessions(db, req.params.id, req.user, req.ip));
    } catch (err) {
      next(err);
    }
  });

  router.get('/security/audit-logs', (req, res, next) => {
    try {
      res.json(listSecurityAuditLogs(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.get('/security/overview', (req, res, next) => {
    try {
      res.json({ overview: getSecurityOverview(db) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

const defaultRouter = createSecurityRouter(defaultDb);
defaultRouter.createSecurityRouter = createSecurityRouter;

module.exports = defaultRouter;
