const { AppError } = require('../../middleware/errorHandler');
const { isValidDate } = require('../../utils/validators');
const { getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { parsePositiveInt, parsePaginationParams } = require('../../utils/crm/customerValidation');

/**
 * Retrieves appointment history for a customer directly from the existing
 * `appointments` table (never duplicating appointment records).
 */
function getCustomerAppointments(db, customerIdParam, query = {}) {
  const customerId = parsePositiveInt(customerIdParam, 'customer id');
  const customer = db.prepare('SELECT id, full_name, email FROM customers WHERE id = ?').get(customerId);
  if (!customer) throw new AppError('Customer not found', 404);

  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 20);
  const today = getTodayIsoDate();

  if (!customer.email || !customer.email.trim()) {
    return {
      customerId,
      summary: { total: 0, upcoming: 0, completed: 0, cancelled: 0, missed: 0, rescheduled: 0, lastAppointment: null },
      appointments: [],
      pagination: { page, limit, total: 0, totalPages: 1 },
    };
  }

  const conditions = ['LOWER(TRIM(a.client_email)) = LOWER(TRIM(?))'];
  const params = [customer.email];

  if (query.status && query.status !== 'all') {
    if (query.status === 'upcoming') {
      conditions.push("a.status = 'Confirmed' AND a.date >= ?");
      params.push(today);
    } else if (query.status === 'rescheduled') {
      conditions.push(`EXISTS (SELECT 1 FROM notifications n WHERE n.appointment_id = a.id AND n.message LIKE '%rescheduled%')`);
    } else {
      conditions.push('a.status = ?');
      params.push(query.status);
    }
  }
  if (query.providerId && query.providerId !== 'all') {
    conditions.push('a.provider_id = ?');
    params.push(parsePositiveInt(query.providerId, 'providerId'));
  }
  if (query.startDate) {
    if (!isValidDate(query.startDate)) throw new AppError('Invalid startDate', 400);
    conditions.push('a.date >= ?');
    params.push(query.startDate);
  }
  if (query.endDate) {
    if (!isValidDate(query.endDate)) throw new AppError('Invalid endDate', 400);
    conditions.push('a.date <= ?');
    params.push(query.endDate);
  }

  const whereSql = `WHERE ${conditions.join(' AND ')}`;
  const total = db.prepare(`SELECT COUNT(*) AS count FROM appointments a ${whereSql}`).get(...params).count;

  const rows = db.prepare(`
    SELECT
      a.id, a.booking_code, a.provider_id, p.name AS provider_name, p.specialty,
      a.service_id, s.name AS service_name, s.duration_minutes, s.price,
      a.date, a.time_slot, a.status, a.queue_status, a.notes, a.created_at,
      EXISTS (SELECT 1 FROM notifications n WHERE n.appointment_id = a.id AND n.message LIKE '%rescheduled%') AS was_rescheduled
    FROM appointments a
    JOIN providers p ON a.provider_id = p.id
    LEFT JOIN services s ON a.service_id = s.id
    ${whereSql}
    ORDER BY a.date DESC, a.time_slot DESC, a.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const summaryRow = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN a.status = 'Confirmed' AND a.date >= ? THEN 1 ELSE 0 END) AS upcoming,
      SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS missed,
      SUM(CASE WHEN EXISTS (SELECT 1 FROM notifications n WHERE n.appointment_id = a.id AND n.message LIKE '%rescheduled%') THEN 1 ELSE 0 END) AS rescheduled
    FROM appointments a
    WHERE LOWER(TRIM(a.client_email)) = LOWER(TRIM(?))
  `).get(today, customer.email);

  const lastAppointment = db.prepare(`
    SELECT a.id, a.booking_code, a.date, a.time_slot, a.status, p.name AS provider_name, s.name AS service_name
    FROM appointments a
    JOIN providers p ON a.provider_id = p.id
    LEFT JOIN services s ON a.service_id = s.id
    WHERE LOWER(TRIM(a.client_email)) = LOWER(TRIM(?))
    ORDER BY a.date DESC, a.time_slot DESC LIMIT 1
  `).get(customer.email);

  return {
    customerId,
    summary: {
      total: summaryRow.total || 0,
      upcoming: summaryRow.upcoming || 0,
      completed: summaryRow.completed || 0,
      cancelled: summaryRow.cancelled || 0,
      missed: summaryRow.missed || 0,
      rescheduled: summaryRow.rescheduled || 0,
      lastAppointment: lastAppointment || null,
    },
    appointments: rows.map(r => ({
      id: r.id,
      bookingCode: r.booking_code,
      providerId: r.provider_id,
      providerName: r.provider_name,
      specialty: r.specialty,
      serviceId: r.service_id,
      serviceName: r.service_name,
      durationMinutes: r.duration_minutes,
      estimatedPrice: r.price,
      date: r.date,
      timeSlot: r.time_slot,
      status: r.status,
      queueStatus: r.queue_status,
      wasRescheduled: Boolean(r.was_rescheduled),
      notes: r.notes || '',
      createdAt: r.created_at,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

module.exports = {
  getCustomerAppointments,
};
