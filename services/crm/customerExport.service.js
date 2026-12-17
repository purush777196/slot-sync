const { AppError } = require('../../middleware/errorHandler');
const { buildCsv } = require('../../utils/analytics/csvExport');
const { listCustomers } = require('./customer.service');
const { getSegmentCustomers } = require('./segmentation.service');
const { getCustomerAppointments } = require('./customerHistory.service');

const ALLOWED_EXPORT_TYPES = new Set(['directory', 'segment', 'activity', 'appointments']);

/**
 * Exports CRM data as formula-injection-safe CSV.
 * Restricted to authorized staff with export permission.
 */
function exportCrmCsv(db, query = {}) {
  const exportType = typeof query.exportType === 'string' ? query.exportType.trim().toLowerCase() : 'directory';
  if (!ALLOWED_EXPORT_TYPES.has(exportType)) {
    throw new AppError(`Invalid exportType. Allowed: ${[...ALLOWED_EXPORT_TYPES].join(', ')}`, 400);
  }

  if (exportType === 'segment') {
    const data = getSegmentCustomers(db, query.segmentId, { limit: 100 }, { includeContactInfo: true });
    const headers = ['Customer Code', 'Full Name', 'Email', 'Phone', 'Status', 'Registered At', 'Membership Source'];
    const rows = data.customers.map(c => [
      c.customerCode, c.fullName, c.email || '', c.phone || '', c.status, c.registeredAt, c.membershipSource,
    ]);
    return {
      filename: `slotsync-crm-segment-${data.segment.slug}.csv`,
      csv: buildCsv(headers, rows),
    };
  }

  if (exportType === 'appointments') {
    const data = getCustomerAppointments(db, query.customerId, { limit: 100 });
    const headers = ['Booking Code', 'Date', 'Time Slot', 'Provider', 'Service', 'Status', 'Queue Status', 'Notes'];
    const rows = data.appointments.map(a => [
      a.bookingCode, a.date, a.timeSlot, a.providerName, a.serviceName || '', a.status, a.queueStatus, a.notes || '',
    ]);
    return {
      filename: `slotsync-crm-customer-${query.customerId}-appointments.csv`,
      csv: buildCsv(headers, rows),
    };
  }

  if (exportType === 'activity') {
    const data = listCustomers(db, { ...query, limit: 100 }, { includeContactInfo: true });
    const headers = ['Customer Code', 'Full Name', 'Status', 'Total Bookings', 'Last Appointment', 'Estimated Value ($)'];
    const rows = data.customers.map(c => [
      c.customerCode, c.fullName, c.status, c.totalBookings, c.lastAppointmentDate || '', Number(c.estimatedValue || 0).toFixed(2),
    ]);
    return {
      filename: 'slotsync-crm-activity-report.csv',
      csv: buildCsv(headers, rows),
    };
  }

  // directory
  const data = listCustomers(db, { ...query, limit: 100 }, { includeContactInfo: true });
  const headers = ['Customer Code', 'Full Name', 'Email', 'Phone', 'Preferred Provider', 'Status', 'Registered At', 'Total Bookings'];
  const rows = data.customers.map(c => [
    c.customerCode, c.fullName, c.email || '', c.phone || '', c.preferredProviderName || '', c.status, c.registeredAt, c.totalBookings,
  ]);
  return {
    filename: 'slotsync-crm-directory.csv',
    csv: buildCsv(headers, rows),
  };
}

module.exports = {
  ALLOWED_EXPORT_TYPES,
  exportCrmCsv,
};
