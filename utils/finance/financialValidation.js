const { AppError } = require('../../middleware/errorHandler');
const { isNonEmptyString, isValidDate, isValidDateRange, parsePaginationParams, parsePositiveInt } = require('../validators');
const { getTodayIsoDate, addDays } = require('../analytics/dateRange');

const PAYMENT_METHODS = ['cash', 'card', 'upi', 'bank_transfer'];
const INVOICE_STATUSES = ['draft', 'issued', 'partially_paid', 'paid', 'overdue', 'void'];
const REFUND_STATUSES = ['pending', 'approved', 'rejected', 'processed'];
const EXPENSE_APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'void'];
const RECURRENCE_INTERVALS = ['none', 'weekly', 'monthly', 'quarterly', 'yearly'];

/**
 * Validates optional startDate/endDate query range (defaults to last 30 days, bounded <= 366 days).
 * @param {Object} query
 * @returns {{ startDate: string, endDate: string, today: string }}
 */
function parseFinanceDateRange(query = {}) {
  const today = getTodayIsoDate();
  const rawStart = typeof query.startDate === 'string' ? query.startDate.trim() : '';
  const rawEnd = typeof query.endDate === 'string' ? query.endDate.trim() : '';

  const endDate = rawEnd || today;
  const startDate = rawStart || addDays(endDate, -29);

  if (!isValidDate(startDate)) throw new AppError('Invalid startDate (expected YYYY-MM-DD)', 400);
  if (!isValidDate(endDate)) throw new AppError('Invalid endDate (expected YYYY-MM-DD)', 400);
  if (!isValidDateRange(startDate, endDate)) throw new AppError('endDate must not be before startDate', 400);

  const dayDiff = Math.floor((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1;
  if (dayDiff > 366) {
    throw new AppError('Date range cannot exceed 366 days', 400);
  }

  return { startDate, endDate, today };
}

/**
 * Extracts actor identity from authenticated request context.
 * @param {import('express').Request} req
 * @returns {string}
 */
function resolveActor(req) {
  if (req?.user?.email) return String(req.user.email);
  if (req?.user?.name) return String(req.user.name);
  if (req?.user?.id !== undefined) return `User:${req.user.id}`;
  return 'AuthorizedToken';
}

function assertNonEmptyText(value, fieldName) {
  if (!isNonEmptyString(value)) {
    throw new AppError(`${fieldName} must be a non-empty string`, 400);
  }
  return value.trim();
}

module.exports = {
  PAYMENT_METHODS,
  INVOICE_STATUSES,
  REFUND_STATUSES,
  EXPENSE_APPROVAL_STATUSES,
  RECURRENCE_INTERVALS,
  parseFinanceDateRange,
  parsePaginationParams,
  parsePositiveInt,
  resolveActor,
  assertNonEmptyText,
};
