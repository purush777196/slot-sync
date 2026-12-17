const path = require('path');
const express = require('express');

const { notFoundHandler, errorHandler } = require('../../middleware/errorHandler');
const { securityHeaders, restrictedCors, csrfProtection } = require('../../middleware/security.middleware');
const { createSessionAttacher, createRequireAuth, createDashboardGuard } = require('../../middleware/auth.middleware');
const { requireRole } = require('../../middleware/role.middleware');
const { resetRateLimiterStore } = require('../../middleware/rateLimit.middleware');

const { createAuthRouter } = require('../../routes/auth.routes');
const { createSecurityRouter } = require('../../routes/security.routes');
const { createClientRouter } = require('../../routes/client.routes');
const { createProviderRouter } = require('../../routes/provider.routes');
const { createReceptionRouter } = require('../../routes/reception.routes');
const { createAdminRouter } = require('../../routes/admin.routes');
const { createNotificationsRouter } = require('../../routes/notifications.routes');
const { createAnalyticsRouter } = require('../../routes/analytics.routes');
const { createFinanceRouter } = require('../../routes/finance.routes');
const { createCrmRouter } = require('../../routes/crm.routes');
const { createCustomerRouter } = require('../../routes/customer.routes');
const { createSupportRouter } = require('../../routes/support.routes');
const { createFeedbackRouter } = require('../../routes/feedback.routes');

/**
 * Builds a complete Express application wired with all SlotSync security middleware
 * and domain routers backed by an isolated test SQLite database instance.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} [options]
 * @returns {import('express').Express}
 */
function createTestApp(db, { jsonLimit = '1mb' } = {}) {
  resetRateLimiterStore();

  const app = express();
  const attachSessionUser = createSessionAttacher(db);
  const requireAuth = createRequireAuth(db);
  const requireDashboardAccess = createDashboardGuard(db);

  app.use(securityHeaders);
  app.use(restrictedCors);
  app.use(express.json({ limit: jsonLimit }));
  app.use(express.urlencoded({ extended: true, limit: jsonLimit }));
  app.use(attachSessionUser);
  app.use(csrfProtection);
  app.use(requireDashboardAccess);
  app.use(express.static(path.join(__dirname, '..', '..', 'public')));

  app.get('/api/health', (_req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok', database: 'connected' });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api', createClientRouter(db));
  app.use('/api/provider', requireAuth, requireRole(['PROVIDER', 'ADMIN'], db), createProviderRouter(db));
  app.use('/api/reception', requireAuth, requireRole(['RECEPTIONIST', 'ADMIN'], db), createReceptionRouter(db));
  app.use('/api/admin', requireAuth, requireRole(['ADMIN'], db), createSecurityRouter(db));
  app.use('/api/admin', requireAuth, requireRole(['ADMIN'], db), createAdminRouter(db));
  app.use('/api/notifications', requireAuth, requireRole(['RECEPTIONIST', 'CRM_MANAGER', 'ADMIN'], db), createNotificationsRouter(db));
  app.use('/api/analytics', createAnalyticsRouter(db));
  app.use('/api/finance', createFinanceRouter(db));
  app.use('/api/crm', createCrmRouter(db));
  app.use('/api/customers', createCustomerRouter(db));
  app.use('/api/support', createSupportRouter(db));
  app.use('/api/feedback', createFeedbackRouter(db));

  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}

async function startTestServer(db, opts = {}) {
  const app = createTestApp(db, opts);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    app,
    server,
    baseUrl,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

module.exports = {
  createTestApp,
  startTestServer,
};
