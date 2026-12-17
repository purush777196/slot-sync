const express = require('express');
const defaultDb = require('../database');
const { AppError } = require('../middleware/errorHandler');
const { requireAnalyticsAccess } = require('../middleware/analyticsAuth');
const { parseAnalyticsFilters } = require('../utils/analytics/dateRange');
const { getBusinessOverview } = require('../services/analytics/overview.service');
const {
  getAppointmentTrends,
  getStatusDistribution,
  getPeakHoursAndWeekdays,
} = require('../services/analytics/appointment.service');
const { getProviderPerformance } = require('../services/analytics/provider.service');
const { getServicePerformance } = require('../services/analytics/service-performance.service');
const { getCustomerIntelligence } = require('../services/analytics/customer.service');
const {
  getCancellationAnalytics,
  getWaitlistAnalytics,
  getUtilizationAndOperations,
} = require('../services/analytics/operational.service');
const {
  getDemandForecast,
  getBusinessInsights,
} = require('../services/analytics/forecasting.service');
const {
  ALLOWED_REPORT_TYPES,
  generateAnalyticsCsvReport,
} = require('../services/analytics/reporting.service');

/**
 * Creates the Business Analytics & Intelligence Express router bound to a SQLite database.
 * @param {import('better-sqlite3').Database} [db]
 * @returns {import('express').Router}
 */
function createAnalyticsRouter(db = defaultDb) {
  const router = express.Router();

  // Enforce authenticated admin / authorized analytics access on all endpoints.
  router.use(requireAnalyticsAccess);

  function buildMeta(filters) {
    return {
      generatedAt: new Date().toISOString(),
      filters: {
        startDate: filters.startDate,
        endDate: filters.endDate,
        providerId: filters.providerId,
        serviceId: filters.serviceId,
        groupBy: filters.groupBy,
      },
    };
  }

  router.get('/overview', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getBusinessOverview(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/appointment-trends', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getAppointmentTrends(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/status-distribution', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getStatusDistribution(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/providers', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'totalAppointments';
      const sortOrder = req.query.sortOrder === 'asc' ? 'asc' : 'desc';
      const data = getProviderPerformance(db, filters, { search, sortBy, sortOrder });
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/services', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getServicePerformance(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/customers', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getCustomerIntelligence(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/peak-hours', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getPeakHoursAndWeekdays(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/utilization', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getUtilizationAndOperations(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/cancellations', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getCancellationAnalytics(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/waitlist', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getWaitlistAnalytics(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/forecast', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getDemandForecast(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/insights', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const data = getBusinessInsights(db, filters);
      res.json({ ...data, meta: buildMeta(filters) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/export', (req, res, next) => {
    try {
      const filters = parseAnalyticsFilters(req.query);
      const rawType = typeof req.query.reportType === 'string'
        ? req.query.reportType.trim().toLowerCase()
        : 'summary';
      if (rawType && !ALLOWED_REPORT_TYPES.has(rawType)) {
        throw new AppError('Invalid reportType. Allowed: summary, appointments, providers, services', 400);
      }

      const report = generateAnalyticsCsvReport(db, filters, rawType || 'summary');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(report.csv);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

const defaultRouter = createAnalyticsRouter(defaultDb);
defaultRouter.createAnalyticsRouter = createAnalyticsRouter;

module.exports = defaultRouter;
