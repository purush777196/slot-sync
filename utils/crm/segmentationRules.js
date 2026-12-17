const { getTodayIsoDate } = require('../analytics/dateRange');

/**
 * Evaluates whether a customer metrics snapshot satisfies an automatic segment rule.
 * Supports configurable thresholds via `rules_json`.
 *
 * @param {Object} metrics
 * @param {Object} rules
 * @param {string} [today]
 * @returns {boolean}
 */
function evaluateSegmentRule(metrics, rules = {}, today = getTodayIsoDate()) {
  const type = rules.type || 'custom';

  if (type === 'new') {
    const maxDays = Number(rules.maxDaysSinceRegistration ?? 30);
    const maxBookings = Number(rules.maxBookings ?? 1);
    const regMs = Date.parse(`${metrics.registeredAt}T00:00:00Z`);
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    const ageDays = Number.isFinite(regMs) ? Math.floor((todayMs - regMs) / 86_400_000) : 9999;
    return ageDays <= maxDays && metrics.activeBookings <= maxBookings;
  }

  if (type === 'returning') {
    const minBookings = Number(rules.minBookings ?? 2);
    return metrics.activeBookings >= minBookings;
  }

  if (type === 'frequent') {
    const minBookings = Number(rules.minBookings ?? 4);
    return metrics.activeBookings >= minBookings;
  }

  if (type === 'high_value') {
    const minVal = Number(rules.minEstimatedValue ?? 500);
    return Math.max(metrics.estimatedBookingValue || 0, metrics.collectedRevenue || 0) >= minVal;
  }

  if (type === 'inactive') {
    const inactiveDays = Number(rules.inactiveDays ?? 60);
    if (metrics.status === 'archived') return false;
    if (!metrics.lastAppointmentDate) return true;
    const lastMs = Date.parse(`${metrics.lastAppointmentDate}T00:00:00Z`);
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    const daysSince = Math.floor((todayMs - lastMs) / 86_400_000);
    return daysSince >= inactiveDays;
  }

  if (type === 'requires_followup') {
    return (metrics.pendingFollowups || 0) > 0;
  }

  if (type === 'repeated_cancellations') {
    const minCancels = Number(rules.minCancellations ?? 2);
    return (metrics.cancelledBookings || 0) >= minCancels;
  }

  // Generic custom threshold rule evaluation
  if (rules.minBookings !== undefined && metrics.activeBookings < Number(rules.minBookings)) return false;
  if (rules.maxBookings !== undefined && metrics.activeBookings > Number(rules.maxBookings)) return false;
  if (rules.minEstimatedValue !== undefined && metrics.estimatedBookingValue < Number(rules.minEstimatedValue)) return false;
  if (rules.minCancellations !== undefined && metrics.cancelledBookings < Number(rules.minCancellations)) return false;
  if (rules.inactiveDays !== undefined) {
    if (!metrics.lastAppointmentDate) return true;
    const lastMs = Date.parse(`${metrics.lastAppointmentDate}T00:00:00Z`);
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    const daysSince = Math.floor((todayMs - lastMs) / 86_400_000);
    if (daysSince < Number(rules.inactiveDays)) return false;
  }

  return Object.keys(rules).length > 0;
}

module.exports = {
  evaluateSegmentRule,
};
