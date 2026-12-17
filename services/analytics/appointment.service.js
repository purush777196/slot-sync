const {
  addDays,
  buildAppointmentWhere,
  enumerateDates,
} = require('../../utils/analytics/dateRange');
const { calculateGrowthRate, calculatePercentage, roundTo } = require('../../utils/analytics/percentage');
const { calculateMovingAverage } = require('../../utils/analytics/statistics');

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Returns SQLite grouping expression for day, week, or month trends.
 * @param {'day'|'week'|'month'} groupBy
 * @returns {string}
 */
function getPeriodSqlExpr(groupBy) {
  if (groupBy === 'week') {
    // ISO-like Monday-anchored week start date (YYYY-MM-DD)
    return "date(a.date, '-' || ((CAST(strftime('%w', a.date) AS INTEGER) + 6) % 7) || ' days')";
  }
  if (groupBy === 'month') {
    return "strftime('%Y-%m', a.date)";
  }
  return 'a.date';
}

/**
 * Computes daily, weekly, or monthly appointment trends, booking growth,
 * and upcoming appointment distribution.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getAppointmentTrends(db, filters) {
  const { whereSql, params } = buildAppointmentWhere(filters, 'a');
  const periodExpr = getPeriodSqlExpr(filters.groupBy);

  const groupedRows = db.prepare(`
    SELECT
      ${periodExpr} AS period,
      COUNT(*) AS total,
      SUM(CASE WHEN a.status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed,
      SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS estimated_revenue
    FROM appointments a
    LEFT JOIN services s ON a.service_id = s.id
    ${whereSql}
    GROUP BY period
    ORDER BY period ASC
  `).all(...params);

  let series;
  if (filters.groupBy === 'day') {
    const byDate = new Map(groupedRows.map(r => [r.period, r]));
    series = enumerateDates(filters.startDate, filters.endDate).map(date => {
      const row = byDate.get(date);
      return {
        period: date,
        total: row?.total || 0,
        confirmed: row?.confirmed || 0,
        completed: row?.completed || 0,
        cancelled: row?.cancelled || 0,
        noShow: row?.no_show || 0,
        estimatedRevenue: roundTo(row?.estimated_revenue || 0, 2),
      };
    });
  } else {
    series = groupedRows.map(row => ({
      period: row.period,
      total: row.total || 0,
      confirmed: row.confirmed || 0,
      completed: row.completed || 0,
      cancelled: row.cancelled || 0,
      noShow: row.no_show || 0,
      estimatedRevenue: roundTo(row.estimated_revenue || 0, 2),
    }));
  }

  const movingAvg = calculateMovingAverage(series.map(item => item.total), 7);
  const enrichedSeries = series.map((item, idx) => ({
    ...item,
    movingAverage7: movingAvg[idx] ?? item.total,
    growthFromPrevPct: idx > 0 ? calculateGrowthRate(item.total, series[idx - 1].total, 1) : null,
  }));

  // Also compute period comparison (current vs previous) and upcoming 14-day distribution
  const prev = buildAppointmentWhere(filters, 'a', { usePreviousPeriod: true });
  const prevTotal = db.prepare(`SELECT COUNT(*) AS count FROM appointments a ${prev.whereSql}`).get(...prev.params).count || 0;
  const currentTotal = series.reduce((sum, item) => sum + item.total, 0);

  const upcomingStart = filters.today;
  const upcomingEnd = addDays(upcomingStart, 13);
  const upcomingConditions = ['a.date >= ?', 'a.date <= ?', "a.status != 'Cancelled'"];
  const upcomingParams = [upcomingStart, upcomingEnd];
  if (filters.providerId !== null) {
    upcomingConditions.push('a.provider_id = ?');
    upcomingParams.push(filters.providerId);
  }
  if (filters.serviceId !== null) {
    upcomingConditions.push('a.service_id = ?');
    upcomingParams.push(filters.serviceId);
  }

  const upcomingRows = db.prepare(`
    SELECT a.date, COUNT(*) AS count
    FROM appointments a
    WHERE ${upcomingConditions.join(' AND ')}
    GROUP BY a.date
    ORDER BY a.date ASC
  `).all(...upcomingParams);
  const upcomingMap = new Map(upcomingRows.map(r => [r.date, r.count]));
  const upcomingDistribution = enumerateDates(upcomingStart, upcomingEnd).map(date => ({
    date,
    count: upcomingMap.get(date) || 0,
  }));

  return {
    groupBy: filters.groupBy,
    series: enrichedSeries,
    comparison: {
      currentPeriodTotal: currentTotal,
      previousPeriodTotal: prevTotal,
      growthPct: calculateGrowthRate(currentTotal, prevTotal, 1),
    },
    upcomingDistribution,
  };
}

/**
 * Computes appointment counts and shares across statuses.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getStatusDistribution(db, filters) {
  const { whereSql, params } = buildAppointmentWhere(filters, 'a');
  const rows = db.prepare(`
    SELECT a.status, COUNT(*) AS count
    FROM appointments a
    ${whereSql}
    GROUP BY a.status
  `).all(...params);

  const map = new Map(rows.map(r => [r.status, r.count]));
  const statuses = ['Confirmed', 'Completed', 'Cancelled', 'No-Show'];
  const total = statuses.reduce((sum, s) => sum + (map.get(s) || 0), 0);

  return {
    total,
    distribution: statuses.map(status => {
      const count = map.get(status) || 0;
      return {
        status,
        count,
        percentage: calculatePercentage(count, total, { decimals: 1 }),
      };
    }),
  };
}

/**
 * Computes peak booking hours, busiest weekdays, and a weekday-by-hour demand heatmap.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getPeakHoursAndWeekdays(db, filters) {
  const { whereSql, params } = buildAppointmentWhere(filters, 'a');

  const hourlyRows = db.prepare(`
    SELECT
      CAST(substr(a.time_slot, 1, 2) AS INTEGER) AS hour_num,
      substr(a.time_slot, 1, 2) || ':00' AS hour,
      COUNT(*) AS total_count,
      SUM(CASE WHEN a.status != 'Cancelled' THEN 1 ELSE 0 END) AS active_count
    FROM appointments a
    ${whereSql}
    GROUP BY hour_num, hour
    ORDER BY hour_num ASC
  `).all(...params);

  const weekdayRows = db.prepare(`
    SELECT
      CAST(strftime('%w', a.date) AS INTEGER) AS weekday_index,
      COUNT(*) AS total_count,
      SUM(CASE WHEN a.status != 'Cancelled' THEN 1 ELSE 0 END) AS active_count
    FROM appointments a
    ${whereSql}
    GROUP BY weekday_index
    ORDER BY weekday_index ASC
  `).all(...params);

  const heatmapRows = db.prepare(`
    SELECT
      CAST(strftime('%w', a.date) AS INTEGER) AS weekday_index,
      CAST(substr(a.time_slot, 1, 2) AS INTEGER) AS hour_num,
      COUNT(*) AS count
    FROM appointments a
    ${whereSql} AND a.status != 'Cancelled'
    GROUP BY weekday_index, hour_num
  `).all(...params);

  const totalActiveHourly = hourlyRows.reduce((s, r) => s + (r.active_count || 0), 0);
  const peakHours = hourlyRows.map(r => ({
    hourNum: r.hour_num,
    hour: r.hour,
    totalCount: r.total_count || 0,
    activeCount: r.active_count || 0,
    sharePct: calculatePercentage(r.active_count || 0, totalActiveHourly, { decimals: 1 }),
  }));

  const sortedHours = [...peakHours].sort((a, b) => b.activeCount - a.activeCount || a.hourNum - b.hourNum);
  const topPeakHour = sortedHours[0] && sortedHours[0].activeCount > 0 ? sortedHours[0] : null;

  const weekdayMap = new Map(weekdayRows.map(r => [r.weekday_index, r]));
  const weekdays = WEEKDAY_NAMES.map((name, idx) => {
    const row = weekdayMap.get(idx);
    return {
      weekdayIndex: idx,
      weekday: name,
      shortName: name.slice(0, 3),
      totalCount: row?.total_count || 0,
      activeCount: row?.active_count || 0,
    };
  });

  const sortedWeekdays = [...weekdays].sort((a, b) => b.activeCount - a.activeCount);
  const busiestWeekday = sortedWeekdays[0] && sortedWeekdays[0].activeCount > 0 ? sortedWeekdays[0] : null;

  // Build heatmap hours spanning min..max observed (defaulting to 07..19 if empty)
  const observedHours = heatmapRows.map(r => r.hour_num);
  const minHour = observedHours.length > 0 ? Math.min(7, ...observedHours) : 7;
  const maxHour = observedHours.length > 0 ? Math.max(18, ...observedHours) : 18;
  const heatLookup = new Map(heatmapRows.map(r => [`${r.weekday_index}:${r.hour_num}`, r.count]));
  const maxCellCount = heatmapRows.reduce((m, r) => Math.max(m, r.count), 0);

  const heatmapHours = [];
  for (let h = minHour; h <= maxHour; h += 1) {
    heatmapHours.push({
      hourNum: h,
      label: `${String(h).padStart(2, '0')}:00`,
    });
  }

  const heatmapMatrix = WEEKDAY_NAMES.map((name, weekdayIndex) => ({
    weekdayIndex,
    weekday: name,
    shortName: name.slice(0, 3),
    cells: heatmapHours.map(({ hourNum, label }) => ({
      hourNum,
      hour: label,
      count: heatLookup.get(`${weekdayIndex}:${hourNum}`) || 0,
    })),
  }));

  return {
    peakHours,
    topPeakHour,
    weekdays,
    busiestWeekday,
    heatmap: {
      hours: heatmapHours,
      maxCount: maxCellCount,
      matrix: heatmapMatrix,
    },
  };
}

module.exports = {
  getAppointmentTrends,
  getStatusDistribution,
  getPeakHoursAndWeekdays,
};
