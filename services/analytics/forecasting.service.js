const { addDays, enumerateDates, getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { calculatePercentage, roundTo, safeDivide } = require('../../utils/analytics/percentage');
const { calculateLinearTrend, calculateMean, calculateMovingAverage } = require('../../utils/analytics/statistics');
const { getProviderPerformance } = require('./provider.service');
const { getServicePerformance } = require('./service-performance.service');
const { getPeakHoursAndWeekdays } = require('./appointment.service');

const MIN_DAYS_FOR_CONFIDENT_FORECAST = 7;

/**
 * Generates lightweight statistical 7-day and 30-day appointment demand forecasts
 * using historical moving averages, linear trend slope, and weekday seasonality weights.
 * Clearly marks all projections as estimates and handles insufficient historical data.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getDemandForecast(db, filters) {
  const anchorDate = filters.endDate || getTodayIsoDate();
  const historyStart = addDays(anchorDate, -59); // Up to 60 days of history

  const conditions = ['a.date >= ?', 'a.date <= ?', "a.status != 'Cancelled'"];
  const params = [historyStart, anchorDate];
  if (filters.providerId !== null) {
    conditions.push('a.provider_id = ?');
    params.push(filters.providerId);
  }
  if (filters.serviceId !== null) {
    conditions.push('a.service_id = ?');
    params.push(filters.serviceId);
  }

  const dailyRows = db.prepare(`
    SELECT a.date, COUNT(*) AS count
    FROM appointments a
    WHERE ${conditions.join(' AND ')}
    GROUP BY a.date
    ORDER BY a.date ASC
  `).all(...params);

  const activeHistoryDays = dailyRows.length;
  const totalHistoricalBookings = dailyRows.reduce((sum, r) => sum + r.count, 0);
  const dailyMap = new Map(dailyRows.map(r => [r.date, r.count]));
  const historyDates = enumerateDates(historyStart, anchorDate);
  const historyCounts = historyDates.map(d => dailyMap.get(d) || 0);

  const ma7Series = calculateMovingAverage(historyCounts, 7);
  const ma14Series = calculateMovingAverage(historyCounts, 14);
  const latestMa7 = ma7Series[ma7Series.length - 1] ?? 0;
  const latestMa14 = ma14Series[ma14Series.length - 1] ?? 0;

  // Compute trend only over observed active window if sparse, otherwise full 60d window
  const firstActiveIdx = historyCounts.findIndex(v => v > 0);
  const activeSlice = firstActiveIdx >= 0 ? historyCounts.slice(firstActiveIdx) : [];
  const { slope } = calculateLinearTrend(activeSlice);
  const clampedSlope = Math.max(-0.5, Math.min(0.5, slope));

  // Weekday seasonality multipliers from observed data
  const weekdayTotals = Array(7).fill(0);
  const weekdayDays = Array(7).fill(0);
  for (let i = 0; i < historyDates.length; i += 1) {
    if (firstActiveIdx >= 0 && i < firstActiveIdx) continue;
    const dow = new Date(`${historyDates[i]}T00:00:00Z`).getUTCDay();
    weekdayTotals[dow] += historyCounts[i];
    weekdayDays[dow] += 1;
  }

  const observedAvg = activeSlice.length > 0 ? calculateMean(activeSlice) : 0;
  const weekdayFactors = weekdayTotals.map((total, dow) => {
    if (observedAvg <= 0 || weekdayDays[dow] === 0) return 1;
    const dowAvg = total / weekdayDays[dow];
    return Math.max(0.5, Math.min(1.6, dowAvg / observedAvg));
  });

  const insufficientHistory = activeHistoryDays < MIN_DAYS_FOR_CONFIDENT_FORECAST;
  const baselineDaily = activeHistoryDays > 0
    ? (latestMa7 > 0 ? (0.6 * latestMa7 + 0.4 * Math.max(latestMa14, observedAvg)) : observedAvg)
    : 0;

  const confidence = activeHistoryDays >= 21
    ? 'Moderate'
    : (activeHistoryDays >= MIN_DAYS_FOR_CONFIDENT_FORECAST ? 'Low' : 'Insufficient');

  function buildHorizon(daysAhead) {
    const startForecast = addDays(anchorDate, 1);
    const series = [];
    for (let step = 1; step <= daysAhead; step += 1) {
      const date = addDays(anchorDate, step);
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      const rawEstimate = Math.max(0, (baselineDaily + clampedSlope * step * 0.25) * weekdayFactors[dow]);
      const predictedCount = roundTo(rawEstimate, 1);
      series.push({ date, predictedAppointments: predictedCount });
    }
    const totalPredicted = Math.round(series.reduce((sum, d) => sum + d.predictedAppointments, 0));
    return {
      horizonDays: daysAhead,
      startDate: startForecast,
      endDate: addDays(anchorDate, daysAhead),
      isEstimate: true,
      estimatedTotalAppointments: totalPredicted,
      estimatedDailyAverage: roundTo(safeDivide(totalPredicted, daysAhead, 0), 1),
      dailySeries: series,
    };
  }

  // Provider workload forecast (pro-rated by recent share of bookings)
  const providerPerf = getProviderPerformance(db, filters);
  const totalProviderBookings = providerPerf.providers.reduce((sum, p) => sum + p.totalAppointments, 0);
  const activeProviders = providerPerf.providers.filter(p => p.active);

  const sevenDayForecast = buildHorizon(7);
  const thirtyDayForecast = buildHorizon(30);

  const providerWorkloadForecast = activeProviders.map(p => {
    const share = totalProviderBookings > 0
      ? p.totalAppointments / totalProviderBookings
      : safeDivide(1, activeProviders.length, 0);
    return {
      providerId: p.providerId,
      name: p.name,
      specialty: p.specialty,
      isEstimate: true,
      historicalSharePct: roundTo(share * 100, 1),
      projectedNext7Days: Math.round(sevenDayForecast.estimatedTotalAppointments * share),
      projectedNext30Days: Math.round(thirtyDayForecast.estimatedTotalAppointments * share),
    };
  });

  const peakData = getPeakHoursAndWeekdays(db, filters);

  return {
    isEstimate: true,
    methodology: 'Trailing 7-day & 14-day moving average combined with damped linear trend and weekday seasonality weighting.',
    confidence,
    insufficientHistoricalData: insufficientHistory,
    minimumRecommendedActiveDays: MIN_DAYS_FOR_CONFIDENT_FORECAST,
    historicalSummary: {
      windowStart: historyStart,
      windowEnd: anchorDate,
      activeDaysWithBookings: activeHistoryDays,
      totalHistoricalBookings,
      movingAverage7Day: roundTo(latestMa7, 2),
      movingAverage14Day: roundTo(latestMa14, 2),
      dailyTrendSlope: roundTo(clampedSlope, 3),
    },
    forecast7Day: sevenDayForecast,
    forecast30Day: thirtyDayForecast,
    peakHourDemand: peakData.topPeakHour,
    busiestWeekday: peakData.busiestWeekday,
    providerWorkloadForecast,
  };
}

/**
 * Generates actionable business insight cards from real clinic metrics:
 * high-demand services, cancellation trend warnings, low-utilization provider alerts,
 * peak-hour demand, and waitlist pressure.
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @returns {Object}
 */
function getBusinessInsights(db, filters) {
  const insights = [];
  const providerPerf = getProviderPerformance(db, filters);
  const servicePerf = getServicePerformance(db, filters);
  const peakData = getPeakHoursAndWeekdays(db, filters);

  // Overall cancellation stats
  const cancelConditions = ['a.date >= ?', 'a.date <= ?'];
  const cancelParams = [filters.startDate, filters.endDate];
  if (filters.providerId !== null) {
    cancelConditions.push('a.provider_id = ?');
    cancelParams.push(filters.providerId);
  }
  if (filters.serviceId !== null) {
    cancelConditions.push('a.service_id = ?');
    cancelParams.push(filters.serviceId);
  }

  const apptTotals = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show
    FROM appointments a
    WHERE ${cancelConditions.join(' AND ')}
  `).get(...cancelParams);

  const totalAppts = apptTotals.total || 0;
  const cancelledAppts = apptTotals.cancelled || 0;
  const cancellationRate = calculatePercentage(cancelledAppts, totalAppts, { decimals: 1 });

  if (totalAppts === 0) {
    insights.push({
      id: 'no-data',
      severity: 'info',
      category: 'Data Coverage',
      title: 'No Appointments in Selected Period',
      description: 'Expand the date range or clear provider/service filters to generate operational and demand insights.',
      metric: '0 bookings',
    });
    return { insights, generatedAt: new Date().toISOString() };
  }

  // 1. High-demand service identification
  const topService = servicePerf.summary.mostPopularService;
  if (topService && topService.totalAppointments > 0) {
    insights.push({
      id: 'high-demand-service',
      severity: 'positive',
      category: 'Service Demand',
      title: `High-Demand Service: ${topService.name}`,
      description: `${topService.name} accounts for ${topService.sharePct}% of bookings (${topService.totalAppointments} appointments) and $${topService.estimatedRevenue.toFixed(2)} in estimated revenue.`,
      metric: `${topService.sharePct}% share`,
    });
  }

  // 2. Cancellation trend warning
  if (cancellationRate >= 15) {
    insights.push({
      id: 'cancellation-warning',
      severity: 'warning',
      category: 'Retention & Cancellations',
      title: 'Elevated Cancellation Rate Detected',
      description: `${cancelledAppts} of ${totalAppts} appointments (${cancellationRate}%) were cancelled in this period. Consider enabling 24-hour automated reminders or deposit confirmations.`,
      metric: `${cancellationRate}% cancelled`,
    });
  } else {
    insights.push({
      id: 'cancellation-healthy',
      severity: 'positive',
      category: 'Retention & Cancellations',
      title: 'Healthy Cancellation Rate',
      description: `Cancellation rate is ${cancellationRate}% (${cancelledAppts} of ${totalAppts} appointments), remaining within healthy clinic thresholds.`,
      metric: `${cancellationRate}% cancelled`,
    });
  }

  // 3. Low-utilization provider alerts (active providers under 35% utilization)
  const lowUtilProviders = providerPerf.providers.filter(
    p => p.active && p.availableWorkingMinutes > 0 && p.utilizationPct < 35
  );
  if (lowUtilProviders.length > 0) {
    const names = lowUtilProviders.map(p => `${p.name} (${p.utilizationPct}%)`).join(', ');
    insights.push({
      id: 'low-utilization-providers',
      severity: 'warning',
      category: 'Provider Capacity',
      title: `Low-Utilization Provider Alert (${lowUtilProviders.length})`,
      description: `The following active providers are below 35% slot capacity utilization: ${names}. Review schedule hours or direct walk-in traffic.`,
      metric: `${lowUtilProviders.length} provider(s)`,
    });
  }

  // 4. Peak-hour demand insight
  if (peakData.topPeakHour) {
    insights.push({
      id: 'peak-hour-demand',
      severity: 'info',
      category: 'Demand Timing',
      title: `Peak Booking Hour: ${peakData.topPeakHour.hour}`,
      description: `${peakData.topPeakHour.hour} is the busiest hour with ${peakData.topPeakHour.activeCount} active appointments (${peakData.topPeakHour.sharePct}% of hourly demand).`,
      metric: `${peakData.topPeakHour.hour}`,
    });
  }

  // 5. Waitlist demand pressure
  const wlConditions = ["status = 'Waiting'", 'requested_date >= ?', 'requested_date <= ?'];
  const wlParams = [filters.startDate, filters.endDate];
  if (filters.providerId !== null) {
    wlConditions.push('provider_id = ?');
    wlParams.push(filters.providerId);
  }
  const waitingCount = db.prepare(
    `SELECT COUNT(*) AS count FROM waitlist WHERE ${wlConditions.join(' AND ')}`
  ).get(...wlParams).count || 0;

  if (waitingCount > 0) {
    insights.push({
      id: 'waitlist-demand',
      severity: 'info',
      category: 'Waitlist Demand',
      title: `${waitingCount} Patient(s) Actively Waiting`,
      description: `There are ${waitingCount} unpromoted waitlist requests in the selected window. Review low-utilization slots or cancellations for promotion opportunities.`,
      metric: `${waitingCount} waiting`,
    });
  }

  return {
    insights,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = {
  getDemandForecast,
  getBusinessInsights,
};
