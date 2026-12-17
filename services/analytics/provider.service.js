const { timeToMinutes } = require('../../utils/slotEngine');
const { calculatePercentage, roundTo } = require('../../utils/analytics/percentage');

/**
 * Computes provider-level appointment counts, completion/cancellation rates,
 * estimated revenue, and actual capacity utilization (based on working hours
 * minus blocked days vs booked active appointment durations).
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @param {{ search?: string, sortBy?: string, sortOrder?: 'asc'|'desc' }} [options]
 * @returns {Object}
 */
function getProviderPerformance(db, filters, options = {}) {
  const providerWhere = filters.providerId !== null ? 'WHERE p.id = ?' : '';
  const providerParams = filters.providerId !== null ? [filters.providerId] : [];

  const providers = db.prepare(`
    SELECT id, name, specialty, start_hour, end_hour, slot_duration, buffer_minutes, active
    FROM providers p
    ${providerWhere}
    ORDER BY p.name ASC
  `).all(...providerParams);

  const apptConditions = ['a.date >= ?', 'a.date <= ?'];
  const apptParams = [filters.startDate, filters.endDate];
  if (filters.providerId !== null) {
    apptConditions.push('a.provider_id = ?');
    apptParams.push(filters.providerId);
  }
  if (filters.serviceId !== null) {
    apptConditions.push('a.service_id = ?');
    apptParams.push(filters.serviceId);
  }

  const apptStatsRows = db.prepare(`
    SELECT
      a.provider_id,
      COUNT(*) AS total_appointments,
      SUM(CASE WHEN a.status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed,
      SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.duration_minutes, p.slot_duration) ELSE 0 END), 0) AS booked_minutes,
      AVG(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.duration_minutes, p.slot_duration) END) AS avg_scheduled_minutes,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS estimated_revenue,
      COALESCE(SUM(CASE WHEN a.status = 'Completed' THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS completed_estimated_value
    FROM appointments a
    JOIN providers p ON a.provider_id = p.id
    LEFT JOIN services s ON a.service_id = s.id
    WHERE ${apptConditions.join(' AND ')}
    GROUP BY a.provider_id
  `).all(...apptParams);

  const blockedRows = db.prepare(`
    SELECT provider_id, COUNT(*) AS blocked_days
    FROM blocked_slots
    WHERE date >= ? AND date <= ?
    GROUP BY provider_id
  `).all(filters.startDate, filters.endDate);

  const statsMap = new Map(apptStatsRows.map(r => [r.provider_id, r]));
  const blockedMap = new Map(blockedRows.map(r => [r.provider_id, r.blocked_days]));

  let results = providers.map(p => {
    const stats = statsMap.get(p.id);
    const blockedDays = blockedMap.get(p.id) || 0;
    const workingDays = Math.max(0, filters.dayCount - blockedDays);
    const dailyWorkingMinutes = Math.max(0, timeToMinutes(p.end_hour) - timeToMinutes(p.start_hour));
    const availableWorkingMinutes = p.active ? workingDays * dailyWorkingMinutes : 0;

    const total = stats?.total_appointments || 0;
    const confirmed = stats?.confirmed || 0;
    const completed = stats?.completed || 0;
    const cancelled = stats?.cancelled || 0;
    const noShow = stats?.no_show || 0;
    const bookedMinutes = stats?.booked_minutes || 0;

    const utilizationPct = availableWorkingMinutes > 0
      ? calculatePercentage(bookedMinutes, availableWorkingMinutes, { decimals: 1, clampMax: 100 })
      : 0;

    return {
      providerId: p.id,
      name: p.name,
      specialty: p.specialty,
      active: Boolean(p.active),
      workingHours: `${p.start_hour} - ${p.end_hour}`,
      slotDurationMinutes: p.slot_duration,
      bufferMinutes: p.buffer_minutes,
      totalAppointments: total,
      confirmed,
      completed,
      cancelled,
      noShow,
      completionRatePct: calculatePercentage(completed, total, { decimals: 1 }),
      cancellationRatePct: calculatePercentage(cancelled, total, { decimals: 1 }),
      noShowRatePct: calculatePercentage(noShow, total, { decimals: 1 }),
      bookedMinutes,
      availableWorkingMinutes,
      blockedDays,
      utilizationPct,
      estimatedRevenue: roundTo(stats?.estimated_revenue || 0, 2),
      completedEstimatedValue: roundTo(stats?.completed_estimated_value || 0, 2),
      avgScheduledDurationMinutes: stats?.avg_scheduled_minutes !== null && stats?.avg_scheduled_minutes !== undefined
        ? roundTo(stats.avg_scheduled_minutes, 1)
        : 0,
      actualSessionDuration: {
        available: false,
        minutes: null,
        status: 'unavailable',
        note: 'Actual session start/end timestamps are not stored in the appointments schema.',
      },
    };
  });

  if (options.search && typeof options.search === 'string' && options.search.trim()) {
    const term = options.search.trim().toLowerCase();
    results = results.filter(
      p => p.name.toLowerCase().includes(term) || p.specialty.toLowerCase().includes(term)
    );
  }

  const sortFieldMap = {
    name: r => r.name.toLowerCase(),
    totalAppointments: r => r.totalAppointments,
    completionRatePct: r => r.completionRatePct,
    cancellationRatePct: r => r.cancellationRatePct,
    utilizationPct: r => r.utilizationPct,
    estimatedRevenue: r => r.estimatedRevenue,
  };
  const sortBy = sortFieldMap[options.sortBy] ? options.sortBy : 'totalAppointments';
  const sortOrder = options.sortOrder === 'asc' ? 'asc' : 'desc';
  const getter = sortFieldMap[sortBy];

  results.sort((a, b) => {
    const valA = getter(a);
    const valB = getter(b);
    if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
    if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
    return a.name.localeCompare(b.name);
  });

  const totalBookedMinutes = results.reduce((sum, r) => sum + r.bookedMinutes, 0);
  const totalAvailableMinutes = results.reduce((sum, r) => sum + r.availableWorkingMinutes, 0);

  return {
    providers: results,
    summary: {
      providerCount: results.length,
      totalBookedMinutes,
      totalAvailableMinutes,
      overallUtilizationPct: calculatePercentage(totalBookedMinutes, totalAvailableMinutes, {
        decimals: 1,
        clampMax: 100,
      }),
    },
  };
}

module.exports = {
  getProviderPerformance,
};
