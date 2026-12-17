const express = require('express');
const defaultDb = require('../database');
const { AppError } = require('../middleware/errorHandler');
const { createRequireAuth } = require('../middleware/auth.middleware');
const { createRateLimiter } = require('../middleware/rateLimit.middleware');
const { parsePositiveInt } = require('../utils/validators');
const {
  SESSION_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  getCookieOptions,
  listUserSessions,
  revokeSessionById,
} = require('../services/auth/session.service');
const {
  registerUser,
  loginUser,
  logoutUser,
  changeUserPassword,
  requestPasswordReset,
  completePasswordReset,
} = require('../services/auth/auth.service');
const { logSecurityAudit } = require('../services/auth/audit.service');

function createAuthRouter(db = defaultDb) {
  const router = express.Router();
  const requireAuth = createRequireAuth(db);

  const authRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: Number(process.env.AUTH_RATE_LIMIT_MAX || 30),
    keyPrefix: 'auth',
    message: 'Too many authentication attempts. Please wait and try again.',
  });

  function setSessionCookies(res, session) {
    res.cookie(SESSION_COOKIE_NAME, session.signedCookie, getCookieOptions({ httpOnly: true }));
    res.cookie(CSRF_COOKIE_NAME, session.csrfToken, getCookieOptions({ httpOnly: false }));
  }

  function clearSessionCookies(res) {
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
  }

  router.post('/register', authRateLimit, (req, res, next) => {
    try {
      const { user, session } = registerUser(db, req.body || {}, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] || '',
      });
      setSessionCookies(res, session);
      res.status(201).json({
        user,
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', authRateLimit, (req, res, next) => {
    try {
      const existingCookie = req.cookies?.[SESSION_COOKIE_NAME] || null;
      const { user, session } = loginUser(db, req.body || {}, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] || '',
        existingCookie,
      });
      setSessionCookies(res, session);
      res.json({
        user,
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', requireAuth, (req, res, next) => {
    try {
      const cookieVal = req.cookies?.[SESSION_COOKIE_NAME] || null;
      const result = logoutUser(db, {
        cookieValue: cookieVal,
        actorUser: req.user,
        ipAddress: req.ip,
      });
      clearSessionCookies(res);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({
      user: {
        id: req.user.id,
        email: req.user.email,
        fullName: req.user.fullName,
        status: req.user.status,
        role: req.user.role,
        roles: req.user.roles,
        permissions: req.user.permissions,
        providerId: req.user.providerId ?? null,
        customerId: req.user.customerId ?? null,
        defaultDashboard: req.user.defaultDashboard,
        lastLoginAt: req.user.lastLoginAt ?? null,
      },
      csrfToken: req.user.csrfToken || null,
    });
  });

  router.post('/change-password', requireAuth, (req, res, next) => {
    try {
      const result = changeUserPassword(db, {
        userId: req.user.id,
        currentPassword: req.body?.currentPassword,
        newPassword: req.body?.newPassword,
        ipAddress: req.ip,
      });
      clearSessionCookies(res);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/forgot-password', authRateLimit, (req, res, next) => {
    try {
      const result = requestPasswordReset(db, req.body?.email, { ipAddress: req.ip });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/reset-password', authRateLimit, (req, res, next) => {
    try {
      const result = completePasswordReset(db, {
        token: req.body?.token,
        newPassword: req.body?.newPassword,
        ipAddress: req.ip,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/sessions', requireAuth, (req, res, next) => {
    try {
      const sessions = listUserSessions(db, req.user.id, req.user.sessionId ?? null);
      res.json({ sessions });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/sessions/:id', requireAuth, (req, res, next) => {
    try {
      const sid = parsePositiveInt(req.params.id, 'session id');
      const revoked = revokeSessionById(db, sid, req.user.id);
      if (!revoked) throw new AppError('Active session not found', 404);
      logSecurityAudit(db, {
        actorUserId: req.user.id,
        actorEmail: req.user.email,
        action: 'SESSION_REVOKED_SELF',
        resourceType: 'session',
        resourceId: sid,
        outcome: 'success',
        ipAddress: req.ip,
        details: `User revoked session #${sid}`,
      });
      if (req.user.sessionId === sid) {
        clearSessionCookies(res);
      }
      res.json({ revoked: true, id: sid });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

const defaultRouter = createAuthRouter(defaultDb);
defaultRouter.createAuthRouter = createAuthRouter;

module.exports = defaultRouter;
