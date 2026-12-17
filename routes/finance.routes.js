const express = require('express');
const defaultDb = require('../database');
const { AppError } = require('../middleware/errorHandler');
const { requireFinanceAccess } = require('../middleware/financeAuth');
const { parseFinanceDateRange, resolveActor } = require('../utils/finance/financialValidation');
const { toMinorUnits } = require('../utils/finance/currency');

const {
  getFinancialOverview,
  getFinancialTrends,
  getFinancialAnalytics,
} = require('../services/finance/finance.service');
const {
  createInvoice,
  listInvoices,
  getInvoiceById,
  updateInvoice,
  voidInvoice,
} = require('../services/finance/invoice.service');
const {
  recordPayment,
  listPayments,
  getPaymentById,
} = require('../services/finance/payment.service');
const {
  createRefundRequest,
  updateRefundStatus,
  listRefunds,
} = require('../services/finance/refund.service');
const {
  listExpenseCategories,
  createExpenseCategory,
  createExpense,
  updateExpense,
  voidExpense,
  listExpenses,
  exportExpensesCsv,
} = require('../services/finance/expense.service');
const {
  setProviderCommissionRule,
  createCommissionSettlement,
  listCommissions,
  getProviderCommissionStatement,
} = require('../services/finance/commission.service');
const {
  listCoupons,
  createCoupon,
  updateCoupon,
  validateCouponForInvoice,
} = require('../services/finance/coupon.service');
const {
  getReconciliationOverview,
  saveDailyReconciliation,
} = require('../services/finance/reconciliation.service');
const {
  ALLOWED_REPORT_TYPES,
  getProfitAndLossReport,
  getFinancialReport,
  exportFinancialReportCsv,
} = require('../services/finance/reporting.service');
const { getFinancialAuditLogs } = require('../services/finance/audit.service');

/**
 * Creates the Finance, Billing & Payments Express router bound to a SQLite instance.
 * @param {import('better-sqlite3').Database} [db]
 * @returns {import('express').Router}
 */
function createFinanceRouter(db = defaultDb) {
  const router = express.Router();

  // Enforce authenticated admin/finance access on every endpoint
  router.use(requireFinanceAccess);

  // Overview, Trends & Analytics
  router.get('/overview', (req, res, next) => {
    try {
      const filters = parseFinanceDateRange(req.query);
      const data = getFinancialOverview(db, filters);
      res.json({ ...data, generatedAt: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.get('/trends', (req, res, next) => {
    try {
      const filters = parseFinanceDateRange(req.query);
      const groupBy = typeof req.query.groupBy === 'string' ? req.query.groupBy.trim().toLowerCase() : 'day';
      if (!['day', 'week', 'month'].includes(groupBy)) {
        throw new AppError('Invalid groupBy. Allowed: day, week, month', 400);
      }
      res.json(getFinancialTrends(db, filters, groupBy));
    } catch (err) {
      next(err);
    }
  });

  router.get('/analytics', (req, res, next) => {
    try {
      const filters = parseFinanceDateRange(req.query);
      res.json(getFinancialAnalytics(db, filters));
    } catch (err) {
      next(err);
    }
  });

  // Helper endpoint: appointments eligible for invoice generation
  router.get('/billable-appointments', (req, res, next) => {
    try {
      const rows = db.prepare(`
        SELECT
          a.id, a.booking_code, a.provider_id, p.name AS provider_name,
          a.service_id, s.name AS service_name, s.price AS service_price,
          a.client_name, a.client_email, a.date, a.time_slot, a.status
        FROM appointments a
        JOIN providers p ON a.provider_id = p.id
        LEFT JOIN services s ON a.service_id = s.id
        WHERE a.status != 'Cancelled'
          AND NOT EXISTS (
            SELECT 1 FROM invoices i WHERE i.appointment_id = a.id AND i.status != 'void'
          )
        ORDER BY a.date DESC, a.id DESC
        LIMIT 100
      `).all();
      res.json({ appointments: rows });
    } catch (err) {
      next(err);
    }
  });

  // Invoices
  router.get('/invoices', (req, res, next) => {
    try {
      res.json(listInvoices(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/invoices', (req, res, next) => {
    try {
      const data = createInvoice(db, req.body || {}, resolveActor(req));
      res.status(201).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/invoices/:id', (req, res, next) => {
    try {
      res.json(getInvoiceById(db, req.params.id));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/invoices/:id', (req, res, next) => {
    try {
      res.json(updateInvoice(db, req.params.id, req.body || {}, resolveActor(req)));
    } catch (err) {
      next(err);
    }
  });

  router.post('/invoices/:id/void', (req, res, next) => {
    try {
      res.json(voidInvoice(db, req.params.id, req.body?.reason, resolveActor(req)));
    } catch (err) {
      next(err);
    }
  });

  // Payments
  router.get('/payments', (req, res, next) => {
    try {
      res.json(listPayments(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/payments', (req, res, next) => {
    try {
      const data = recordPayment(db, req.body || {}, resolveActor(req));
      res.status(201).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/payments/:id', (req, res, next) => {
    try {
      res.json(getPaymentById(db, req.params.id));
    } catch (err) {
      next(err);
    }
  });

  // Refunds
  router.get('/refunds', (req, res, next) => {
    try {
      res.json(listRefunds(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/refunds', (req, res, next) => {
    try {
      const refund = createRefundRequest(db, req.body || {}, resolveActor(req));
      res.status(201).json({ refund });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/refunds/:id/status', (req, res, next) => {
    try {
      const refund = updateRefundStatus(db, req.params.id, req.body || {}, resolveActor(req));
      res.json({ refund });
    } catch (err) {
      next(err);
    }
  });

  // Expenses & Categories
  router.get('/expenses/export', (req, res, next) => {
    try {
      const csv = exportExpensesCsv(db, req.query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="slotsync-expenses.csv"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  router.get('/expenses', (req, res, next) => {
    try {
      res.json(listExpenses(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/expenses', (req, res, next) => {
    try {
      const expense = createExpense(db, req.body || {}, resolveActor(req));
      res.status(201).json({ expense });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/expenses/:id', (req, res, next) => {
    try {
      const expense = updateExpense(db, req.params.id, req.body || {}, resolveActor(req));
      res.json({ expense });
    } catch (err) {
      next(err);
    }
  });

  router.post('/expenses/:id/void', (req, res, next) => {
    try {
      const expense = voidExpense(db, req.params.id, req.body?.reason, resolveActor(req));
      res.json({ expense });
    } catch (err) {
      next(err);
    }
  });

  router.get('/expense-categories', (req, res, next) => {
    try {
      res.json(listExpenseCategories(db));
    } catch (err) {
      next(err);
    }
  });

  router.post('/expense-categories', (req, res, next) => {
    try {
      const category = createExpenseCategory(db, req.body || {}, resolveActor(req));
      res.status(201).json({ category });
    } catch (err) {
      next(err);
    }
  });

  // Commissions
  router.get('/commissions', (req, res, next) => {
    try {
      res.json(listCommissions(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.get('/commissions/providers/:id', (req, res, next) => {
    try {
      res.json(getProviderCommissionStatement(db, req.params.id, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/commissions/rules', (req, res, next) => {
    try {
      const rule = setProviderCommissionRule(db, req.body || {}, resolveActor(req));
      res.status(201).json({ rule });
    } catch (err) {
      next(err);
    }
  });

  router.post('/commissions/settlements', (req, res, next) => {
    try {
      const settlement = createCommissionSettlement(db, req.body || {}, resolveActor(req));
      res.status(201).json({ settlement });
    } catch (err) {
      next(err);
    }
  });

  // Coupons
  router.get('/coupons', (req, res, next) => {
    try {
      res.json(listCoupons(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/coupons', (req, res, next) => {
    try {
      const coupon = createCoupon(db, req.body || {}, resolveActor(req));
      res.status(201).json({ coupon });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/coupons/:id', (req, res, next) => {
    try {
      const coupon = updateCoupon(db, req.params.id, req.body || {}, resolveActor(req));
      res.json({ coupon });
    } catch (err) {
      next(err);
    }
  });

  router.post('/coupons/validate', (req, res, next) => {
    try {
      const body = req.body || {};
      const subtotalCents = body.subtotalCents !== undefined
        ? Number(body.subtotalCents)
        : toMinorUnits(body.subtotal ?? 0);
      if (!Number.isSafeInteger(subtotalCents) || subtotalCents < 0) {
        throw new AppError('subtotal must be a valid non-negative amount', 400);
      }
      const serviceIds = Array.isArray(body.serviceIds)
        ? body.serviceIds.map(Number).filter(n => Number.isInteger(n) && n > 0)
        : [];
      const result = validateCouponForInvoice(db, {
        code: body.code,
        subtotalCents,
        serviceIds,
        date: body.date,
      });
      res.json({
        valid: result.valid,
        coupon: result.coupon,
        discountCents: result.discountCents,
        discountAmount: result.discountAmount,
      });
    } catch (err) {
      next(err);
    }
  });

  // Reports
  router.get('/reports/profit-loss', (req, res, next) => {
    try {
      const filters = parseFinanceDateRange(req.query);
      res.json(getProfitAndLossReport(db, filters));
    } catch (err) {
      next(err);
    }
  });

  router.get('/reports/export', (req, res, next) => {
    try {
      const filters = parseFinanceDateRange(req.query);
      const reportType = typeof req.query.reportType === 'string'
        ? req.query.reportType.trim().toLowerCase()
        : 'profit-loss';
      if (!ALLOWED_REPORT_TYPES.has(reportType)) {
        throw new AppError('Invalid reportType', 400);
      }
      const exported = exportFinancialReportCsv(db, filters, reportType);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(exported.csv);
    } catch (err) {
      next(err);
    }
  });

  router.get('/reports', (req, res, next) => {
    try {
      const filters = parseFinanceDateRange(req.query);
      const reportType = typeof req.query.reportType === 'string'
        ? req.query.reportType.trim().toLowerCase()
        : 'custom';
      if (!ALLOWED_REPORT_TYPES.has(reportType)) {
        throw new AppError('Invalid reportType', 400);
      }
      res.json(getFinancialReport(db, filters, reportType));
    } catch (err) {
      next(err);
    }
  });

  // Reconciliation
  router.get('/reconciliation', (req, res, next) => {
    try {
      res.json(getReconciliationOverview(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/reconciliation', (req, res, next) => {
    try {
      const reconciliation = saveDailyReconciliation(db, req.body || {}, resolveActor(req));
      res.status(201).json({ reconciliation });
    } catch (err) {
      next(err);
    }
  });

  // Audit Logs
  router.get('/audit-logs', (req, res, next) => {
    try {
      res.json(getFinancialAuditLogs(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

const defaultRouter = createFinanceRouter(defaultDb);
defaultRouter.createFinanceRouter = createFinanceRouter;

module.exports = defaultRouter;
