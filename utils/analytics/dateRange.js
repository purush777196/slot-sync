const { AppError } = require('../../middleware/errorHandler');
const { isValidDate, isValidDateRange, parsePositiveInt } = require('../validators');

const MAX_RANGE_DAYS = 366;
const DEFAULT_RANGE_DAYS = 30;
const ALLOWED_GROUP_BY = new Set(['day', 'week', 'month']);

/**
 * Formats a UTC Date object as YYYY-MM-DD.
 * @param {Date} dateObj
 * @returns {string}
 */
function formatUtcDate(dateObj) {
  return dateObj.toISOString().slice(0, 10);
}

/**
 * Returns today's date in YYYY-MM-DD (UTC).
 * @returns {string}
 */
function getTodayIsoDate() {
  return formatUtcDate(new Date());
}

/**
 * Adds a number of days to a YYYY-MM-DD string using UTC calendar arithmetic.
 * @param {string} dateStr
 * @param {number} days
 * @returns {string}
 */
function addDays(dateStr, days) {
  const cursor = new Date(`${dateStr}T00:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() + days);
  return formatUtcDate(cursor);
}

/**
 * Calculates inclusive calendar days between two YYYY-MM-DD dates.
 * @param {string} startDate
 * @param {string} endDate
 * @returns {number}
 */
function diffDaysInclusive(startDate, endDate) {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  return Math.floor((endMs - startMs) / 86_400_000) + 1;
}

/**
 * Enumerates every YYYY-MM-DD date from startDate to endDate inclusive.
 * @param {string} startDate
 * @param {string} endDate
 * @returns {string[]}
 */
function enumerateDates(startDate, endDate) {
  const totalDays = diffDaysInclusive(startDate, endDate);
  const dates = [];
  for (let i = 0; i < totalDays; i += 1) {
    dates.push(addDays(startDate, i));
  }
  return dates;
}

/**
 * Parses and validates common analytics query parameters.
 * Enforces valid YYYY-MM-DD dates, bounded ranges (<= 366 days),
 * optional positive integer providerId/serviceId, and groupBy.
 *
 * @param {Object} query
 * @returns {{
 *   startDate: string,
 *   endDate: string,
 *   prevStartDate: string,
 *   prevEndDate: string,
 *   dayCount: number,
 *   providerId: number|null,
 *   serviceId: number|null,
 *   groupBy: 'day'|'week'|'month',
 *   today: string
 * }}
 */
function parseAnalyticsFilters(query = {}) {
  const today = getTodayIsoDate();
  const rawStart = typeof query.startDate === 'string' ? query.startDate.trim() : '';
  const rawEnd = typeof query.endDate === 'string' ? query.endDate.trim() : '';

  let endDate = rawEnd || today;
  let startDate = rawStart || addDays(endDate, -(DEFAULT_RANGE_DAYS - 1));

  if (!isValidDate(startDate)) {
    throw new AppError('Invalid startDate (expected YYYY-MM-DD)', 400);
  }
  if (!isValidDate(endDate)) {
    throw new AppError('Invalid endDate (expected YYYY-MM-DD)', 400);
  }
  if (!isValidDateRange(startDate, endDate)) {
    throw new AppError('endDate must not be before startDate', 400);
  }

  const dayCount = diffDaysInclusive(startDate, endDate);
  if (dayCount > MAX_RANGE_DAYS) {
    throw new AppError(`Date range cannot exceed ${MAX_RANGE_DAYS} days`, 400);
  }

  let providerId = null;
  if (query.providerId !== undefined && query.providerId !== '' && query.providerId !== 'all') {
    providerId = parsePositiveInt(query.providerId, 'providerId');
  }

  let serviceId = null;
  if (query.serviceId !== undefined && query.serviceId !== '' && query.serviceId !== 'all') {
    serviceId = parsePositiveInt(query.serviceId, 'serviceId');
  }

  const rawGroupBy = typeof query.groupBy === 'string' ? query.groupBy.trim().toLowerCase() : 'day';
  const groupBy = rawGroupBy || 'day';
  if (!ALLOWED_GROUP_BY.has(groupBy)) {
    throw new AppError('Invalid groupBy parameter. Allowed: day, week, month', 400);
  }

  const prevEndDate = addDays(startDate, -1);
  const prevStartDate = addDays(prevEndDate, -(dayCount - 1));

  return {
    startDate,
    endDate,
    prevStartDate,
    prevEndDate,
    dayCount,
    providerId,
    serviceId,
    groupBy,
    today,
  };
}

/**
 * Builds parameterized SQL WHERE clauses and bindings for appointment queries.
 * @param {Object} filters
 * @param {string} [alias='a']
 * @param {{ usePreviousPeriod?: boolean, includeServiceFilter?: boolean, includeProviderFilter?: boolean }} [options]
 * @returns {{ whereSql: string, params: Array<string|number> }}
 */
function buildAppointmentWhere(filters, alias = 'a', options = {}) {
  const {
    usePreviousPeriod = false,
    includeServiceFilter = true,
    includeProviderFilter = true,
  } = options;

  const prefix = alias ? `${alias}.` : '';
  const start = usePreviousPeriod ? filters.prevStartDate : filters.startDate;
  const end = usePreviousPeriod ? filters.prevEndDate : filters.endDate;

  const conditions = [`${prefix}date >= ?`, `${prefix}date <= ?`];
  const params = [start, end];

  if (includeProviderFilter && filters.providerId !== null) {
    conditions.push(`${prefix}provider_id = ?`);
    params.push(filters.providerId);
  }

  if (includeServiceFilter && filters.serviceId !== null) {
    conditions.push(`${prefix}service_id = ?`);
    params.push(filters.serviceId);
  }

  return {
    whereSql: `WHERE ${conditions.join(' AND ')}`,
    params,
  };
}

module.exports = {
  MAX_RANGE_DAYS,
  DEFAULT_RANGE_DAYS,
  formatUtcDate,
  getTodayIsoDate,
  addDays,
  diffDaysInclusive,
  enumerateDates,
  parseAnalyticsFilters,
  buildAppointmentWhere,
};
