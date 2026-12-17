const { buildAppointmentWhere } = require('../../utils/analytics/dateRange');
const { calculatePercentage, roundTo, safeDivide } = require('../../utils/analytics/percentage');

/**
 * Computes privacy-safe aggregate customer intelligence metrics:
 * unique customer counts, new vs returning customers, repeat booking rates,
 * retention analysis, booking frequency, customer activity trends,
 * frequency segmentation, and aggregate estimated lifetime booking value.
 *
 * Raw customer emails and names are never returned in responses.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getCustomerIntelligence(db, filters) {
  const { whereSql, params } = buildAppointmentWhere(filters, 'a');

  // Aggregate per-customer activity within the selected range and lifetime history
  const customerRows = db.prepare(`
    WITH filtered_appts AS (
      SELECT
        LOWER(TRIM(a.client_email)) AS customer_key,
        a.date,
        a.status,
        COALESCE(s.price, 0) AS price
      FROM appointments a
      LEFT JOIN services s ON a.service_id = s.id
      ${whereSql}
        AND TRIM(COALESCE(a.client_email, '')) != ''
    ),
    first_seen AS (
      SELECT
        LOWER(TRIM(client_email)) AS customer_key,
        MIN(date) AS first_date,
        COUNT(*) AS lifetime_bookings,
        COALESCE(SUM(CASE WHEN status IN ('Confirmed', 'Completed') THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS lifetime_value
      FROM appointments a
      LEFT JOIN services s ON a.service_id = s.id
      WHERE TRIM(COALESCE(a.client_email, '')) != ''
      GROUP BY LOWER(TRIM(a.client_email))
    )
    SELECT
      f.customer_key,
      COUNT(*) AS period_bookings,
      SUM(CASE WHEN f.status IN ('Confirmed', 'Completed') THEN 1 ELSE 0 END) AS period_active_bookings,
      COALESCE(SUM(CASE WHEN f.status IN ('Confirmed', 'Completed') THEN f.price ELSE 0 END), 0) AS period_value,
      fs.first_date,
      fs.lifetime_bookings,
      fs.lifetime_value
    FROM filtered_appts f
    JOIN first_seen fs ON fs.customer_key = f.customer_key
    GROUP BY f.customer_key
  `).all(...params);

  const anonymousRow = db.prepare(`
    SELECT COUNT(*) AS count
    FROM appointments a
    ${whereSql}
      AND TRIM(COALESCE(a.client_email, '')) = ''
  `).get(...params);

  const uniqueCustomers = customerRows.length;
  let newCustomers = 0;
  let returningCustomers = 0;
  let repeatCustomersInPeriod = 0;
  let totalPeriodBookings = 0;
  let totalLifetimeBookings = 0;
  let totalEstimatedClv = 0;
  let oneTimeSegment = 0;
  let occasionalSegment = 0;
  let frequentSegment = 0;

  const clvValues = [];

  for (const row of customerRows) {
    if (row.first_date >= filters.startDate && row.first_date <= filters.endDate) {
      newCustomers += 1;
    } else {
      returningCustomers += 1;
    }

    if (row.period_bookings > 1) {
      repeatCustomersInPeriod += 1;
    }

    totalPeriodBookings += row.period_bookings || 0;
    totalLifetimeBookings += row.lifetime_bookings || 0;

    const ltv = row.lifetime_value || 0;
    totalEstimatedClv += ltv;
    clvValues.push(ltv);

    if (row.lifetime_bookings <= 1) {
      oneTimeSegment += 1;
    } else if (row.lifetime_bookings <= 3) {
      occasionalSegment += 1;
    } else {
      frequentSegment += 1;
    }
  }

  clvValues.sort((a, b) => a - b);
  let medianClv = 0;
  if (clvValues.length > 0) {
    const mid = Math.floor(clvValues.length / 2);
    medianClv = clvValues.length % 2 === 0
      ? (clvValues[mid - 1] + clvValues[mid]) / 2
      : clvValues[mid];
  }

  // Repeat booking rate: % of unique customers with > 1 lifetime booking
  const lifetimeRepeatCustomers = customerRows.filter(r => r.lifetime_bookings > 1).length;
  const repeatBookingRatePct = calculatePercentage(lifetimeRepeatCustomers, uniqueCustomers, { decimals: 1 });
  const retentionRatePct = calculatePercentage(returningCustomers, uniqueCustomers, { decimals: 1 });
  const avgBookingFrequency = roundTo(safeDivide(totalPeriodBookings, uniqueCustomers, 0), 2);
  const avgLifetimeFrequency = roundTo(safeDivide(totalLifetimeBookings, uniqueCustomers, 0), 2);

  // Customer activity trends (new vs returning appointments per period)
  const periodExpr = filters.groupBy === 'week'
    ? "date(a.date, '-' || ((CAST(strftime('%w', a.date) AS INTEGER) + 6) % 7) || ' days')"
    : (filters.groupBy === 'month' ? "strftime('%Y-%m', a.date)" : 'a.date');

  const activityTrendRows = db.prepare(`
    WITH first_seen AS (
      SELECT LOWER(TRIM(client_email)) AS customer_key, MIN(date) AS first_date
      FROM appointments
      WHERE TRIM(COALESCE(client_email, '')) != ''
      GROUP BY LOWER(TRIM(client_email))
    )
    SELECT
      ${periodExpr} AS period,
      COUNT(DISTINCT CASE WHEN fs.first_date >= ? AND fs.first_date <= ? AND a.date = fs.first_date THEN LOWER(TRIM(a.client_email)) END) AS new_customers,
      COUNT(DISTINCT CASE WHEN NOT (fs.first_date >= ? AND fs.first_date <= ? AND a.date = fs.first_date) THEN LOWER(TRIM(a.client_email)) END) AS returning_customers,
      COUNT(*) AS total_bookings
    FROM appointments a
    JOIN first_seen fs ON fs.customer_key = LOWER(TRIM(a.client_email))
    ${whereSql}
      AND TRIM(COALESCE(a.client_email, '')) != ''
    GROUP BY period
    ORDER BY period ASC
  `).all(
    filters.startDate,
    filters.endDate,
    filters.startDate,
    filters.endDate,
    ...params
  );

  return {
    uniqueCustomers,
    unidentifiedBookingsCount: anonymousRow.count || 0,
    newCustomers,
    returningCustomers,
    repeatCustomersInPeriod,
    lifetimeRepeatCustomers,
    repeatBookingRatePct,
    retentionRatePct,
    averageBookingFrequency: avgBookingFrequency,
    averageLifetimeFrequency: avgLifetimeFrequency,
    segmentation: [
      {
        segment: 'One-Time (1 booking)',
        count: oneTimeSegment,
        percentage: calculatePercentage(oneTimeSegment, uniqueCustomers, { decimals: 1 }),
      },
      {
        segment: 'Occasional (2-3 bookings)',
        count: occasionalSegment,
        percentage: calculatePercentage(occasionalSegment, uniqueCustomers, { decimals: 1 }),
      },
      {
        segment: 'Frequent (4+ bookings)',
        count: frequentSegment,
        percentage: calculatePercentage(frequentSegment, uniqueCustomers, { decimals: 1 }),
      },
    ],
    lifetimeValueEstimates: {
      isEstimate: true,
      totalEstimatedValue: roundTo(totalEstimatedClv, 2),
      averageEstimatedValue: roundTo(safeDivide(totalEstimatedClv, uniqueCustomers, 0), 2),
      medianEstimatedValue: roundTo(medianClv, 2),
      note: 'Estimated from non-cancelled service prices associated with normalized customer email identifiers.',
    },
    activityTrends: activityTrendRows.map(r => ({
      period: r.period,
      newCustomers: r.new_customers || 0,
      returningCustomers: r.returning_customers || 0,
      totalBookings: r.total_bookings || 0,
    })),
  };
}

module.exports = {
  getCustomerIntelligence,
};
