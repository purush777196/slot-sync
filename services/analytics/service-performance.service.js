const { calculatePercentage, roundTo } = require('../../utils/analytics/percentage');

/**
 * Computes service popularity, distribution, estimated revenue, average duration,
 * and demand trends over time.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getServicePerformance(db, filters) {
  const serviceFilter = filters.serviceId !== null ? 'WHERE s.id = ?' : '';
  const serviceParams = filters.serviceId !== null ? [filters.serviceId] : [];

  const joinConditions = ['a.service_id = s.id', 'a.date >= ?', 'a.date <= ?'];
  const joinParams = [filters.startDate, filters.endDate];
  if (filters.providerId !== null) {
    joinConditions.push('a.provider_id = ?');
    joinParams.push(filters.providerId);
  }

  const rows = db.prepare(`
    SELECT
      s.id AS service_id,
      s.name,
      s.duration_minutes,
      s.price,
      COUNT(a.id) AS total_appointments,
      SUM(CASE WHEN a.status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed,
      SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN s.price ELSE 0 END), 0) AS estimated_revenue,
      COALESCE(SUM(CASE WHEN a.status = 'Completed' THEN s.price ELSE 0 END), 0) AS completed_estimated_value
    FROM services s
    LEFT JOIN appointments a ON ${joinConditions.join(' AND ')}
    ${serviceFilter}
    GROUP BY s.id
    ORDER BY total_appointments DESC, s.name ASC
  `).all(...joinParams, ...serviceParams);

  const totalAppointmentsAll = rows.reduce((sum, r) => sum + (r.total_appointments || 0), 0);
  const totalEstimatedRevenueAll = rows.reduce((sum, r) => sum + (r.estimated_revenue || 0), 0);

  const services = rows.map(r => {
    const total = r.total_appointments || 0;
    const completed = r.completed || 0;
    const cancelled = r.cancelled || 0;
    const estRevenue = roundTo(r.estimated_revenue || 0, 2);

    return {
      serviceId: r.service_id,
      name: r.name,
      durationMinutes: r.duration_minutes,
      unitPrice: roundTo(r.price, 2),
      totalAppointments: total,
      confirmed: r.confirmed || 0,
      completed,
      cancelled,
      noShow: r.no_show || 0,
      sharePct: calculatePercentage(total, totalAppointmentsAll, { decimals: 1 }),
      completionRatePct: calculatePercentage(completed, total, { decimals: 1 }),
      cancellationRatePct: calculatePercentage(cancelled, total, { decimals: 1 }),
      estimatedRevenue: estRevenue,
      completedEstimatedValue: roundTo(r.completed_estimated_value || 0, 2),
      revenueSharePct: calculatePercentage(estRevenue, totalEstimatedRevenueAll, { decimals: 1 }),
    };
  });

  const bookedServices = services.filter(s => s.totalAppointments > 0);
  const mostPopularService = bookedServices[0] || null;
  const leastBookedService = services.length > 0
    ? [...services].sort((a, b) => a.totalAppointments - b.totalAppointments || a.name.localeCompare(b.name))[0]
    : null;

  const avgServiceDurationMinutes = totalAppointmentsAll > 0
    ? roundTo(
        services.reduce((sum, s) => sum + s.durationMinutes * s.totalAppointments, 0) / totalAppointmentsAll,
        1
      )
    : (services.length > 0
      ? roundTo(services.reduce((sum, s) => sum + s.durationMinutes, 0) / services.length, 1)
      : 0);

  // Service demand trends grouped by period (day/week/month)
  const periodExpr = filters.groupBy === 'week'
    ? "date(a.date, '-' || ((CAST(strftime('%w', a.date) AS INTEGER) + 6) % 7) || ' days')"
    : (filters.groupBy === 'month' ? "strftime('%Y-%m', a.date)" : 'a.date');

  const trendConditions = ['a.date >= ?', 'a.date <= ?', 'a.service_id IS NOT NULL'];
  const trendParams = [filters.startDate, filters.endDate];
  if (filters.providerId !== null) {
    trendConditions.push('a.provider_id = ?');
    trendParams.push(filters.providerId);
  }
  if (filters.serviceId !== null) {
    trendConditions.push('a.service_id = ?');
    trendParams.push(filters.serviceId);
  }

  const trendRows = db.prepare(`
    SELECT
      ${periodExpr} AS period,
      s.id AS service_id,
      s.name AS service_name,
      COUNT(*) AS count
    FROM appointments a
    JOIN services s ON a.service_id = s.id
    WHERE ${trendConditions.join(' AND ')}
    GROUP BY period, s.id, s.name
    ORDER BY period ASC, count DESC
  `).all(...trendParams);

  return {
    services,
    summary: {
      totalServices: services.length,
      totalAppointments: totalAppointmentsAll,
      totalEstimatedRevenue: roundTo(totalEstimatedRevenueAll, 2),
      averageServiceDurationMinutes: avgServiceDurationMinutes,
      mostPopularService,
      leastBookedService,
    },
    trends: trendRows,
  };
}

module.exports = {
  getServicePerformance,
};
