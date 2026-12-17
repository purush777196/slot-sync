const { timeToMinutes, generateSlots } = require('../../utils/slotEngine');
const { buildAppointmentWhere, enumerateDates } = require('../../utils/analytics/dateRange');
const { calculatePercentage, roundTo, safeDivide } = require('../../utils/analytics/percentage');
const { getProviderPerformance } = require('./provider.service');

/**
 * Computes cancellation and no-show operational analytics.
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getCancellationAnalytics(db, filters) {
  const { whereSql, params } = buildAppointmentWhere(filters, 'a');

  const summary = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show,
      COALESCE(SUM(CASE WHEN a.status = 'Cancelled' THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS cancelled_estimated_value,
      COALESCE(SUM(CASE WHEN a.status = 'No-Show' THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS no_show_estimated_value
    FROM appointments a
    LEFT JOIN services s ON a.service_id = s.id
    ${whereSql}
  `).get(...params);

  const periodExpr = filters.groupBy === 'week'
    ? "date(a.date, '-' || ((CAST(strftime('%w', a.date) AS INTEGER) + 6) % 7) || ' days')"
    : (filters.groupBy === 'month' ? "strftime('%Y-%m', a.date)" : 'a.date');

  const trendRows = db.prepare(`
    SELECT
      ${periodExpr} AS period,
      COUNT(*) AS total,
      SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show
    FROM appointments a
    ${whereSql}
    GROUP BY period
    ORDER BY period ASC
  `).all(...params);

  const byProviderRows = db.prepare(`
    SELECT
      p.id AS provider_id,
      p.name AS provider_name,
      COUNT(*) AS total,
      SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show
    FROM appointments a
    JOIN providers p ON a.provider_id = p.id
    ${whereSql}
    GROUP BY p.id, p.name
    ORDER BY cancelled DESC, p.name ASC
  `).all(...params);

  const reasonRows = db.prepare(`
    SELECT a.notes
    FROM appointments a
    ${whereSql} AND a.status = 'Cancelled'
  `).all(...params);

  const reasonCounts = new Map();
  for (const row of reasonRows) {
    const raw = (row.notes || '').trim();
    let label = 'Unspecified';
    if (raw) {
      const match = raw.match(/Cancellation reason:\s*(.+)/i);
      label = (match ? match[1] : raw).split('\n')[0].trim().slice(0, 80) || 'Unspecified';
    }
    reasonCounts.set(label, (reasonCounts.get(label) || 0) + 1);
  }

  const reasons = [...reasonCounts.entries()]
    .map(([reason, count]) => ({
      reason,
      count,
      percentage: calculatePercentage(count, summary.cancelled || 0, { decimals: 1 }),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const total = summary.total || 0;
  const cancelled = summary.cancelled || 0;
  const noShow = summary.no_show || 0;

  return {
    totalAppointments: total,
    cancelledCount: cancelled,
    cancellationRatePct: calculatePercentage(cancelled, total, { decimals: 1 }),
    cancelledEstimatedValue: roundTo(summary.cancelled_estimated_value || 0, 2),
    noShowSupported: true,
    noShowCount: noShow,
    noShowRatePct: calculatePercentage(noShow, total, { decimals: 1 }),
    noShowEstimatedValue: roundTo(summary.no_show_estimated_value || 0, 2),
    trends: trendRows.map(r => ({
      period: r.period,
      total: r.total || 0,
      cancelled: r.cancelled || 0,
      noShow: r.no_show || 0,
      cancellationRatePct: calculatePercentage(r.cancelled || 0, r.total || 0, { decimals: 1 }),
    })),
    byProvider: byProviderRows.map(r => ({
      providerId: r.provider_id,
      providerName: r.provider_name,
      total: r.total || 0,
      cancelled: r.cancelled || 0,
      noShow: r.no_show || 0,
      cancellationRatePct: calculatePercentage(r.cancelled || 0, r.total || 0, { decimals: 1 }),
    })),
    reasons,
  };
}

/**
 * Computes waitlist demand metrics across statuses, priorities, and providers.
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getWaitlistAnalytics(db, filters) {
  const conditions = ['w.requested_date >= ?', 'w.requested_date <= ?'];
  const params = [filters.startDate, filters.endDate];
  if (filters.providerId !== null) {
    conditions.push('w.provider_id = ?');
    params.push(filters.providerId);
  }
  const whereSql = `WHERE ${conditions.join(' AND ')}`;

  const summary = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN w.status = 'Waiting' THEN 1 ELSE 0 END) AS waiting,
      SUM(CASE WHEN w.status = 'Promoted' THEN 1 ELSE 0 END) AS promoted,
      SUM(CASE WHEN w.status = 'Removed' THEN 1 ELSE 0 END) AS removed,
      SUM(CASE WHEN w.priority = 'High' THEN 1 ELSE 0 END) AS high_priority,
      SUM(CASE WHEN w.priority = 'Normal' THEN 1 ELSE 0 END) AS normal_priority
    FROM waitlist w
    ${whereSql}
  `).get(...params);

  const byProvider = db.prepare(`
    SELECT
      p.id AS provider_id,
      p.name AS provider_name,
      COUNT(*) AS total,
      SUM(CASE WHEN w.status = 'Waiting' THEN 1 ELSE 0 END) AS waiting,
      SUM(CASE WHEN w.status = 'Promoted' THEN 1 ELSE 0 END) AS promoted,
      SUM(CASE WHEN w.priority = 'High' THEN 1 ELSE 0 END) AS high_priority
    FROM waitlist w
    JOIN providers p ON w.provider_id = p.id
    ${whereSql}
    GROUP BY p.id, p.name
    ORDER BY total DESC, p.name ASC
  `).all(...params);

  const byDate = db.prepare(`
    SELECT
      w.requested_date AS date,
      COUNT(*) AS total,
      SUM(CASE WHEN w.status = 'Waiting' THEN 1 ELSE 0 END) AS waiting,
      SUM(CASE WHEN w.status = 'Promoted' THEN 1 ELSE 0 END) AS promoted
    FROM waitlist w
    ${whereSql}
    GROUP BY w.requested_date
    ORDER BY w.requested_date ASC
  `).all(...params);

  const total = summary.total || 0;
  const promoted = summary.promoted || 0;

  return {
    totalRequests: total,
    waitingCount: summary.waiting || 0,
    promotedCount: promoted,
    removedCount: summary.removed || 0,
    highPriorityCount: summary.high_priority || 0,
    normalPriorityCount: summary.normal_priority || 0,
    promotionRatePct: calculatePercentage(promoted, total, { decimals: 1 }),
    byProvider: byProvider.map(r => ({
      providerId: r.provider_id,
      providerName: r.provider_name,
      total: r.total || 0,
      waiting: r.waiting || 0,
      promoted: r.promoted || 0,
      highPriority: r.high_priority || 0,
    })),
    byDate: byDate.map(r => ({
      date: r.date,
      total: r.total || 0,
      waiting: r.waiting || 0,
      promoted: r.promoted || 0,
    })),
  };
}

/**
 * Computes slot availability utilization, queue status distribution,
 * blocked-slot impact analysis, daily workload comparison, and operational
 * efficiency indicators.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getUtilizationAndOperations(db, filters) {
  const { whereSql, params } = buildAppointmentWhere(filters, 'a');
  const providerPerf = getProviderPerformance(db, filters);

  // Queue status distribution
  const queueRows = db.prepare(`
    SELECT a.queue_status, COUNT(*) AS count
    FROM appointments a
    ${whereSql}
    GROUP BY a.queue_status
  `).all(...params);
  const queueMap = new Map(queueRows.map(r => [r.queue_status, r.count]));
  const queueStates = ['Expected', 'Waiting', 'In-Session', 'Completed'];
  const queueTotal = queueStates.reduce((sum, s) => sum + (queueMap.get(s) || 0), 0);

  const queueDistribution = queueStates.map(state => {
    const count = queueMap.get(state) || 0;
    return {
      queueStatus: state,
      count,
      percentage: calculatePercentage(count, queueTotal, { decimals: 1 }),
    };
  });

  // Blocked-slot impact analysis
  const blockConditions = ['b.date >= ?', 'b.date <= ?'];
  const blockParams = [filters.startDate, filters.endDate];
  if (filters.providerId !== null) {
    blockConditions.push('b.provider_id = ?');
    blockParams.push(filters.providerId);
  }

  const blockedRows = db.prepare(`
    SELECT
      b.id,
      b.provider_id,
      p.name AS provider_name,
      p.start_hour,
      p.end_hour,
      p.slot_duration,
      p.buffer_minutes,
      b.date,
      b.reason
    FROM blocked_slots b
    JOIN providers p ON b.provider_id = p.id
    WHERE ${blockConditions.join(' AND ')}
    ORDER BY b.date DESC, p.name ASC
  `).all(...blockParams);

  let estimatedBlockedHours = 0;
  let estimatedBlockedSlots = 0;
  for (const row of blockedRows) {
    const dayMinutes = Math.max(0, timeToMinutes(row.end_hour) - timeToMinutes(row.start_hour));
    estimatedBlockedHours += dayMinutes / 60;
    estimatedBlockedSlots += generateSlots({
      startHour: row.start_hour,
      endHour: row.end_hour,
      slotDuration: row.slot_duration,
      bufferMinutes: row.buffer_minutes,
    }).length;
  }

  // Daily workload comparison across the selected window
  const dailyRows = db.prepare(`
    SELECT
      a.date,
      COUNT(*) AS total,
      SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN 1 ELSE 0 END) AS active_count,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.duration_minutes, p.slot_duration) ELSE 0 END), 0) AS booked_minutes
    FROM appointments a
    JOIN providers p ON a.provider_id = p.id
    LEFT JOIN services s ON a.service_id = s.id
    ${whereSql}
    GROUP BY a.date
    ORDER BY a.date ASC
  `).all(...params);
  const dailyMap = new Map(dailyRows.map(r => [r.date, r]));
  const allDates = enumerateDates(filters.startDate, filters.endDate);
  const dailyWorkload = allDates.map(date => {
    const row = dailyMap.get(date);
    return {
      date,
      totalAppointments: row?.total || 0,
      activeAppointments: row?.active_count || 0,
      bookedMinutes: row?.booked_minutes || 0,
    };
  });

  const activeDailyTotal = dailyWorkload.reduce((sum, d) => sum + d.activeAppointments, 0);
  const avgDailyAppointments = roundTo(safeDivide(activeDailyTotal, allDates.length, 0), 2);
  const busiestDay = dailyWorkload.length > 0
    ? [...dailyWorkload].sort((a, b) => b.activeAppointments - a.activeAppointments)[0]
    : null;

  // Completion efficiency among non-cancelled appointments
  const statusTotals = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN 1 ELSE 0 END) AS active_or_completed
    FROM appointments a
    ${whereSql}
  `).get(...params);

  return {
    overallUtilizationPct: providerPerf.summary.overallUtilizationPct,
    totalBookedMinutes: providerPerf.summary.totalBookedMinutes,
    totalAvailableMinutes: providerPerf.summary.totalAvailableMinutes,
    providers: providerPerf.providers.map(p => ({
      providerId: p.providerId,
      name: p.name,
      utilizationPct: p.utilizationPct,
      bookedMinutes: p.bookedMinutes,
      availableWorkingMinutes: p.availableWorkingMinutes,
      blockedDays: p.blockedDays,
    })),
    queueDistribution,
    averageWaitingTime: {
      available: false,
      minutes: null,
      status: 'unavailable',
      reason: 'Check-in and session-start timestamps are not recorded in the appointments table.',
    },
    blockedSlotImpact: {
      blockedProviderDays: blockedRows.length,
      estimatedLostHours: roundTo(estimatedBlockedHours, 1),
      estimatedLostSlots: estimatedBlockedSlots,
      entries: blockedRows.map(b => ({
        providerId: b.provider_id,
        providerName: b.provider_name,
        date: b.date,
        reason: b.reason,
      })),
    },
    operationalEfficiency: {
      slotUtilizationPct: providerPerf.summary.overallUtilizationPct,
      completedVsScheduledPct: calculatePercentage(
        statusTotals.completed || 0,
        statusTotals.active_or_completed || 0,
        { decimals: 1 }
      ),
      averageDailyActiveAppointments: avgDailyAppointments,
      busiestDay: busiestDay && busiestDay.activeAppointments > 0 ? busiestDay : null,
    },
    dailyWorkload,
  };
}

module.exports = {
  getCancellationAnalytics,
  getWaitlistAnalytics,
  getUtilizationAndOperations,
};
