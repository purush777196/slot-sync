const { buildAppointmentWhere, getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { calculatePercentage, calculateGrowthRate, roundTo } = require('../../utils/analytics/percentage');

/**
 * Computes business overview KPIs for the filtered date range, provider, and service,
 * along with period-over-period growth comparison against the immediately preceding
 * window of equal length.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getBusinessOverview(db, filters) {
  const { whereSql, params } = buildAppointmentWhere(filters, 'a');
  const prev = buildAppointmentWhere(filters, 'a', { usePreviousPeriod: true });

  const currentRow = db.prepare(`
    SELECT
      COUNT(*) AS total_appointments,
      SUM(CASE WHEN a.status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed_appointments,
      SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed_appointments,
      SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled_appointments,
      SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show_appointments,
      COUNT(DISTINCT LOWER(TRIM(a.client_email))) FILTER (WHERE TRIM(COALESCE(a.client_email, '')) != '') AS unique_customers,
      AVG(COALESCE(s.duration_minutes, p.slot_duration)) AS avg_duration_minutes,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS estimated_revenue,
      COALESCE(SUM(CASE WHEN a.status = 'Completed' THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS completed_estimated_value,
      COALESCE(SUM(CASE WHEN a.status = 'Confirmed' THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS projected_confirmed_value
    FROM appointments a
    JOIN providers p ON a.provider_id = p.id
    LEFT JOIN services s ON a.service_id = s.id
    ${whereSql}
  `).get(...params);

  const prevRow = db.prepare(`
    SELECT
      COUNT(*) AS total_appointments,
      SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed_appointments,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS estimated_revenue
    FROM appointments a
    LEFT JOIN services s ON a.service_id = s.id
    ${prev.whereSql}
  `).get(...prev.params);

  const today = filters.today || getTodayIsoDate();
  const todayConditions = ['a.date = ?'];
  const todayParams = [today];
  if (filters.providerId !== null) {
    todayConditions.push('a.provider_id = ?');
    todayParams.push(filters.providerId);
  }
  if (filters.serviceId !== null) {
    todayConditions.push('a.service_id = ?');
    todayParams.push(filters.serviceId);
  }

  const todayRow = db.prepare(`
    SELECT COUNT(*) AS count
    FROM appointments a
    WHERE ${todayConditions.join(' AND ')}
  `).get(...todayParams);

  const providerConditions = ['active = 1'];
  const providerParams = [];
  if (filters.providerId !== null) {
    providerConditions.push('id = ?');
    providerParams.push(filters.providerId);
  }
  const activeProvidersRow = db.prepare(`
    SELECT COUNT(*) AS count FROM providers WHERE ${providerConditions.join(' AND ')}
  `).get(...providerParams);

  const totalAppointments = currentRow.total_appointments || 0;
  const confirmedAppointments = currentRow.confirmed_appointments || 0;
  const completedAppointments = currentRow.completed_appointments || 0;
  const cancelledAppointments = currentRow.cancelled_appointments || 0;
  const noShowAppointments = currentRow.no_show_appointments || 0;
  const uniqueCustomers = currentRow.unique_customers || 0;
  const estimatedAppointmentRevenue = roundTo(currentRow.estimated_revenue || 0, 2);
  const completedEstimatedValue = roundTo(currentRow.completed_estimated_value || 0, 2);
  const projectedConfirmedValue = roundTo(currentRow.projected_confirmed_value || 0, 2);

  const prevTotal = prevRow.total_appointments || 0;
  const prevRevenue = roundTo(prevRow.estimated_revenue || 0, 2);

  return {
    filters: {
      startDate: filters.startDate,
      endDate: filters.endDate,
      previousStartDate: filters.prevStartDate,
      previousEndDate: filters.prevEndDate,
      dayCount: filters.dayCount,
      providerId: filters.providerId,
      serviceId: filters.serviceId,
    },
    kpis: {
      totalAppointments,
      todaysAppointments: todayRow.count || 0,
      confirmedAppointments,
      completedAppointments,
      cancelledAppointments,
      noShowAppointments,
      noShowSupported: true,
      uniqueCustomers,
      activeProviders: activeProvidersRow.count || 0,
      averageAppointmentDurationMinutes: currentRow.avg_duration_minutes !== null
        ? roundTo(currentRow.avg_duration_minutes, 1)
        : 0,
      estimatedAppointmentRevenue,
      completedEstimatedValue,
      projectedConfirmedValue,
      actualCollectedPayments: {
        available: false,
        amount: null,
        status: 'unavailable',
        note: 'Actual collected payment transactions are not stored in the current database schema; revenue figures represent estimated service value.',
      },
      completionRatePct: calculatePercentage(completedAppointments, totalAppointments, { decimals: 1 }),
      cancellationRatePct: calculatePercentage(cancelledAppointments, totalAppointments, { decimals: 1 }),
      noShowRatePct: calculatePercentage(noShowAppointments, totalAppointments, { decimals: 1 }),
      periodGrowthPct: calculateGrowthRate(totalAppointments, prevTotal, 1),
      revenueGrowthPct: calculateGrowthRate(estimatedAppointmentRevenue, prevRevenue, 1),
      previousPeriod: {
        totalAppointments: prevTotal,
        completedAppointments: prevRow.completed_appointments || 0,
        estimatedAppointmentRevenue: prevRevenue,
      },
    },
  };
}

module.exports = {
  getBusinessOverview,
};
