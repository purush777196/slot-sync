const { buildAppointmentWhere } = require('../../utils/analytics/dateRange');
const { buildCsv } = require('../../utils/analytics/csvExport');
const { getBusinessOverview } = require('./overview.service');
const { getProviderPerformance } = require('./provider.service');
const { getServicePerformance } = require('./service-performance.service');

const ALLOWED_REPORT_TYPES = new Set(['summary', 'appointments', 'providers', 'services']);

/**
 * Generates a formula-injection-safe CSV export and report metadata
 * for the requested reportType ('summary' | 'appointments' | 'providers' | 'services').
 *
 * @param {import('better-sqlite3').Database} db
 * @param {Object} filters
 * @param {string} [reportType='summary']
 * @returns {{ filename: string, csv: string, generatedAt: string, reportType: string }}
 */
function generateAnalyticsCsvReport(db, filters, reportType = 'summary') {
  const normalizedType = ALLOWED_REPORT_TYPES.has(reportType) ? reportType : 'summary';
  const generatedAt = new Date().toISOString();

  if (normalizedType === 'providers') {
    const data = getProviderPerformance(db, filters);
    const headers = [
      'Provider ID',
      'Provider Name',
      'Specialty',
      'Active',
      'Working Hours',
      'Total Appointments',
      'Confirmed',
      'Completed',
      'Cancelled',
      'No-Show',
      'Completion Rate (%)',
      'Cancellation Rate (%)',
      'Utilization (%)',
      'Booked Minutes',
      'Available Minutes',
      'Estimated Revenue ($)',
    ];
    const rows = data.providers.map(p => [
      p.providerId,
      p.name,
      p.specialty,
      p.active ? 'Yes' : 'No',
      p.workingHours,
      p.totalAppointments,
      p.confirmed,
      p.completed,
      p.cancelled,
      p.noShow,
      p.completionRatePct,
      p.cancellationRatePct,
      p.utilizationPct,
      p.bookedMinutes,
      p.availableWorkingMinutes,
      p.estimatedRevenue.toFixed(2),
    ]);
    return {
      reportType: normalizedType,
      generatedAt,
      filename: `slotsync-analytics-providers-${filters.startDate}-to-${filters.endDate}.csv`,
      csv: buildCsv(headers, rows),
    };
  }

  if (normalizedType === 'services') {
    const data = getServicePerformance(db, filters);
    const headers = [
      'Service ID',
      'Service Name',
      'Duration (min)',
      'Unit Price ($)',
      'Total Appointments',
      'Confirmed',
      'Completed',
      'Cancelled',
      'No-Show',
      'Booking Share (%)',
      'Completion Rate (%)',
      'Estimated Revenue ($)',
    ];
    const rows = data.services.map(s => [
      s.serviceId,
      s.name,
      s.durationMinutes,
      s.unitPrice.toFixed(2),
      s.totalAppointments,
      s.confirmed,
      s.completed,
      s.cancelled,
      s.noShow,
      s.sharePct,
      s.completionRatePct,
      s.estimatedRevenue.toFixed(2),
    ]);
    return {
      reportType: normalizedType,
      generatedAt,
      filename: `slotsync-analytics-services-${filters.startDate}-to-${filters.endDate}.csv`,
      csv: buildCsv(headers, rows),
    };
  }

  if (normalizedType === 'appointments') {
    const { whereSql, params } = buildAppointmentWhere(filters, 'a');
    const rows = db.prepare(`
      SELECT
        a.id,
        a.booking_code,
        a.date,
        a.time_slot,
        a.status,
        a.queue_status,
        p.name AS provider_name,
        p.specialty,
        s.name AS service_name,
        COALESCE(s.duration_minutes, p.slot_duration) AS duration_minutes,
        COALESCE(s.price, 0) AS estimated_price,
        a.notes
      FROM appointments a
      JOIN providers p ON a.provider_id = p.id
      LEFT JOIN services s ON a.service_id = s.id
      ${whereSql}
      ORDER BY a.date ASC, a.time_slot ASC, a.id ASC
    `).all(...params);

    const headers = [
      'Appointment ID',
      'Booking Code',
      'Date',
      'Time Slot',
      'Status',
      'Queue Status',
      'Provider',
      'Specialty',
      'Service',
      'Duration (min)',
      'Estimated Value ($)',
      'Notes',
    ];
    const csvRows = rows.map(r => [
      r.id,
      r.booking_code,
      r.date,
      r.time_slot,
      r.status,
      r.queue_status,
      r.provider_name,
      r.specialty,
      r.service_name || '',
      r.duration_minutes,
      Number(r.estimated_price).toFixed(2),
      r.notes || '',
    ]);
    return {
      reportType: normalizedType,
      generatedAt,
      filename: `slotsync-analytics-appointments-${filters.startDate}-to-${filters.endDate}.csv`,
      csv: buildCsv(headers, csvRows),
    };
  }

  // Default: executive summary KPI report
  const overview = getBusinessOverview(db, filters);
  const k = overview.kpis;
  const headers = ['Metric', 'Value', 'Notes'];
  const rows = [
    ['Report Generated At', generatedAt, 'UTC ISO-8601 timestamp'],
    ['Date Range', `${filters.startDate} to ${filters.endDate}`, `${filters.dayCount} day(s)`],
    ['Provider Filter', filters.providerId ?? 'All Providers', ''],
    ['Service Filter', filters.serviceId ?? 'All Services', ''],
    ['Total Appointments', k.totalAppointments, 'All statuses in range'],
    ['Today Appointments', k.todaysAppointments, 'Scheduled for today'],
    ['Confirmed Appointments', k.confirmedAppointments, ''],
    ['Completed Appointments', k.completedAppointments, ''],
    ['Cancelled Appointments', k.cancelledAppointments, ''],
    ['No-Show Appointments', k.noShowAppointments, ''],
    ['Unique Customers', k.uniqueCustomers, 'Normalized email identifiers'],
    ['Active Providers', k.activeProviders, ''],
    ['Average Appointment Duration (min)', k.averageAppointmentDurationMinutes, ''],
    ['Estimated Appointment Revenue ($)', k.estimatedAppointmentRevenue.toFixed(2), 'Confirmed + Completed service value (estimate)'],
    ['Completed Estimated Value ($)', k.completedEstimatedValue.toFixed(2), 'Completed appointments only'],
    ['Actual Collected Payments', 'Unavailable', k.actualCollectedPayments.note],
    ['Completion Rate (%)', k.completionRatePct, ''],
    ['Cancellation Rate (%)', k.cancellationRatePct, ''],
    ['Period Growth (%)', k.periodGrowthPct ?? 'N/A (0 in previous period)', `vs ${filters.prevStartDate} to ${filters.prevEndDate}`],
  ];

  return {
    reportType: 'summary',
    generatedAt,
    filename: `slotsync-analytics-summary-${filters.startDate}-to-${filters.endDate}.csv`,
    csv: buildCsv(headers, rows),
  };
}

module.exports = {
  ALLOWED_REPORT_TYPES,
  generateAnalyticsCsvReport,
};
