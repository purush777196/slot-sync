const { addDays, getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { calculatePercentage, roundTo, safeDivide } = require('../../utils/crm/customerStatistics');
const { toMajorUnits } = require('../../utils/finance/currency');
const { recalculateAutomaticSegments } = require('./segmentation.service');

/**
 * Computes CRM intelligence & analytics across acquisition, retention,
 * booking frequency, estimated booking value vs actual collected revenue,
 * inactivity, satisfaction, cancellations, preferences, segments, support, and follow-ups.
 */
function getCustomerAnalytics(db, query = {}) {
  const today = getTodayIsoDate();
  const startDate = query.startDate || addDays(today, -89);
  const endDate = query.endDate || today;

  recalculateAutomaticSegments(db, today);

  // Acquisition trends by month
  const acquisitionTrends = db.prepare(`
    SELECT strftime('%Y-%m', registered_at) AS month, COUNT(*) AS count
    FROM customers
    WHERE status != 'archived' AND registered_at >= ? AND registered_at <= ?
    GROUP BY month
    ORDER BY month ASC
  `).all(startDate, endDate);

  // Per-customer metrics
  const custMetrics = db.prepare(`
    SELECT
      c.id,
      c.status,
      c.registered_at,
      COUNT(CASE WHEN a.status != 'Cancelled' THEN 1 END) AS active_bookings,
      COUNT(CASE WHEN a.status = 'Cancelled' THEN 1 END) AS cancelled_bookings,
      MAX(CASE WHEN a.status != 'Cancelled' THEN a.date END) AS last_appt_date,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS est_value
    FROM customers c
    LEFT JOIN appointments a ON TRIM(COALESCE(c.email, '')) != '' AND LOWER(TRIM(a.client_email)) = LOWER(TRIM(c.email))
    LEFT JOIN services s ON a.service_id = s.id
    WHERE c.status != 'archived'
    GROUP BY c.id
  `).all();

  const totalActiveCustomers = custMetrics.length;
  const newCustomersCount = custMetrics.filter(c => c.active_bookings <= 1).length;
  const returningCustomersCount = custMetrics.filter(c => c.active_bookings >= 2).length;
  const totalBookings = custMetrics.reduce((s, c) => s + (c.active_bookings || 0), 0);
  const totalEstimatedValue = roundTo(custMetrics.reduce((s, c) => s + (c.est_value || 0), 0), 2);

  // Actual collected revenue (if finance tables exist)
  let actualCollectedRevenue = null;
  const hasPayments = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='payments'").get();
  if (hasPayments) {
    const payRow = db.prepare(`
      SELECT COALESCE(SUM(amount_cents), 0) AS gross_cents FROM payments WHERE status = 'completed'
    `).get();
    const refRow = db.prepare(`
      SELECT COALESCE(SUM(amount_cents), 0) AS ref_cents FROM refunds WHERE status = 'processed'
    `).get();
    actualCollectedRevenue = toMajorUnits((payRow.gross_cents || 0) - (refRow.ref_cents || 0));
  }

  // Inactivity distribution
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const inactivityBuckets = { active30: 0, idle31to60: 0, inactive61Plus: 0, neverBooked: 0 };
  for (const c of custMetrics) {
    if (!c.last_appt_date) {
      inactivityBuckets.neverBooked += 1;
      continue;
    }
    const days = Math.floor((todayMs - Date.parse(`${c.last_appt_date}T00:00:00Z`)) / 86_400_000);
    if (days <= 30) inactivityBuckets.active30 += 1;
    else if (days <= 60) inactivityBuckets.idle31to60 += 1;
    else inactivityBuckets.inactive61Plus += 1;
  }

  // Preferred service & provider popularity
  const preferredServices = db.prepare(`
    SELECT s.name, COUNT(a.id) AS bookings
    FROM appointments a
    JOIN services s ON a.service_id = s.id
    WHERE a.status != 'Cancelled'
    GROUP BY s.id, s.name
    ORDER BY bookings DESC
    LIMIT 6
  `).all();

  const preferredProviders = db.prepare(`
    SELECT p.name, COUNT(a.id) AS bookings
    FROM appointments a
    JOIN providers p ON a.provider_id = p.id
    WHERE a.status != 'Cancelled'
    GROUP BY p.id, p.name
    ORDER BY bookings DESC
    LIMIT 6
  `).all();

  // Segment performance
  const segmentPerformance = db.prepare(`
    SELECT s.id, s.name, s.segment_type, COUNT(m.id) AS member_count
    FROM customer_segments s
    LEFT JOIN customer_segment_members m ON m.segment_id = s.id
    GROUP BY s.id
    ORDER BY member_count DESC
  `).all();

  // Satisfaction trends by month
  const satisfactionTrends = db.prepare(`
    SELECT strftime('%Y-%m', created_at) AS month, COUNT(*) AS count, ROUND(AVG(overall_rating), 2) AS avg_rating
    FROM customer_feedback
    GROUP BY month
    ORDER BY month ASC
  `).all();

  // Support & follow-up metrics
  const ticketTrends = db.prepare(`
    SELECT status, COUNT(*) AS count FROM support_tickets GROUP BY status
  `).all();

  const fuRow = db.prepare(`
    SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
    FROM customer_followups
  `).get();

  return {
    range: { startDate, endDate },
    summary: {
      totalCustomers: totalActiveCustomers,
      newCustomers: newCustomersCount,
      returningCustomers: returningCustomersCount,
      retentionRatePct: calculatePercentage(returningCustomersCount, totalActiveCustomers, { decimals: 1 }),
      averageBookingFrequency: roundTo(safeDivide(totalBookings, totalActiveCustomers, 0), 2),
      estimatedBookingValueTotal: totalEstimatedValue,
      averageEstimatedClv: roundTo(safeDivide(totalEstimatedValue, totalActiveCustomers, 0), 2),
      actualCollectedRevenue: actualCollectedRevenue !== null
        ? { available: true, amount: actualCollectedRevenue, note: 'Completed payments minus processed refunds across finance ledger.' }
        : { available: false, amount: null, note: 'Payment ledger not available.' },
      followupCompletionRatePct: calculatePercentage(fuRow.completed || 0, fuRow.total || 0, { decimals: 1 }),
      customersWithRepeatedCancellations: custMetrics.filter(c => c.cancelled_bookings >= 2).length,
    },
    acquisitionTrends,
    inactivityDistribution: [
      { bucket: 'Active (<=30d)', count: inactivityBuckets.active30 },
      { bucket: 'Cooling (31-60d)', count: inactivityBuckets.idle31to60 },
      { bucket: 'Inactive (61d+)', count: inactivityBuckets.inactive61Plus },
      { bucket: 'Never Booked', count: inactivityBuckets.neverBooked },
    ],
    preferredServices,
    preferredProviders,
    segmentPerformance,
    satisfactionTrends,
    supportBreakdown: ticketTrends,
  };
}

module.exports = {
  getCustomerAnalytics,
};
