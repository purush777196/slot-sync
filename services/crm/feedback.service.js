const { AppError } = require('../../middleware/errorHandler');
const { isNonEmptyString } = require('../../utils/validators');
const { FEEDBACK_STATUSES, parsePositiveInt, parsePaginationParams } = require('../../utils/crm/customerValidation');
const { roundTo } = require('../../utils/crm/customerStatistics');
const { logCustomerActivity } = require('./activityTimeline.service');

function serializeFeedback(row) {
  return {
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name || null,
    appointmentId: row.appointment_id,
    bookingCode: row.booking_code || null,
    appointmentDate: row.appointment_date || null,
    providerId: row.provider_id,
    providerName: row.provider_name || null,
    serviceId: row.service_id,
    serviceName: row.service_name || null,
    providerRating: row.provider_rating,
    serviceRating: row.service_rating,
    overallRating: row.overall_rating,
    comment: row.comment || '',
    status: row.status,
    isNegativeAlert: row.overall_rating <= 2,
    providerResponse: row.provider_response || '',
    respondedBy: row.responded_by,
    respondedAt: row.responded_at,
    createdAt: row.created_at,
  };
}

function assertRating(val, label) {
  const num = Number(val);
  if (!Number.isInteger(num) || num < 1 || num > 5) {
    throw new AppError(`${label} must be an integer between 1 and 5`, 400);
  }
  return num;
}

function submitFeedback(db, body = {}, actor = 'Customer') {
  const appointmentId = parsePositiveInt(body.appointmentId, 'appointmentId');
  const providerRating = assertRating(body.providerRating, 'providerRating');
  const serviceRating = assertRating(body.serviceRating, 'serviceRating');
  const overallRating = assertRating(body.overallRating, 'overallRating');
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';

  const appt = db.prepare(`
    SELECT a.*, p.id AS prov_id, s.id AS svc_id
    FROM appointments a
    JOIN providers p ON a.provider_id = p.id
    LEFT JOIN services s ON a.service_id = s.id
    WHERE a.id = ?
  `).get(appointmentId);

  if (!appt) throw new AppError('Appointment not found', 404);
  if (appt.status !== 'Completed') {
    throw new AppError('Feedback can only be submitted for Completed appointments', 400);
  }

  let customerId = body.customerId ? parsePositiveInt(body.customerId, 'customerId') : null;
  if (customerId) {
    const cust = db.prepare('SELECT id, email FROM customers WHERE id = ?').get(customerId);
    if (!cust) throw new AppError('Customer not found', 404);
    if (cust.email && appt.client_email && cust.email.trim().toLowerCase() !== appt.client_email.trim().toLowerCase()) {
      throw new AppError('Appointment does not belong to the specified customer', 403);
    }
  } else if (appt.client_email && appt.client_email.trim()) {
    const cust = db.prepare('SELECT id FROM customers WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))').get(appt.client_email);
    if (cust) customerId = cust.id;
  }

  if (!customerId) {
    throw new AppError('Customer profile required to submit feedback', 400);
  }

  const dup = db.prepare('SELECT id FROM customer_feedback WHERE appointment_id = ?').get(appointmentId);
  if (dup) {
    throw new AppError('Feedback has already been submitted for this appointment', 409);
  }

  const tx = db.transaction(() => {
    const initialStatus = overallRating <= 2 ? 'flagged' : 'published';
    const info = db.prepare(`
      INSERT INTO customer_feedback (
        customer_id, appointment_id, provider_id, service_id,
        provider_rating, service_rating, overall_rating, comment, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(customerId, appointmentId, appt.provider_id, appt.service_id, providerRating, serviceRating, overallRating, comment, initialStatus);

    logCustomerActivity(db, {
      customerId,
      actor,
      activityType: 'FEEDBACK_SUBMITTED',
      entityType: 'feedback',
      entityId: info.lastInsertRowid,
      summary: `Submitted ${overallRating}/5 feedback for appointment ${appt.booking_code}`,
    });

    const row = db.prepare(`
      SELECT f.*, c.full_name AS customer_name, a.booking_code, a.date AS appointment_date,
             p.name AS provider_name, s.name AS service_name
      FROM customer_feedback f
      JOIN customers c ON f.customer_id = c.id
      JOIN appointments a ON f.appointment_id = a.id
      LEFT JOIN providers p ON f.provider_id = p.id
      LEFT JOIN services s ON f.service_id = s.id
      WHERE f.id = ?
    `).get(info.lastInsertRowid);

    return serializeFeedback(row);
  });

  return tx();
}

function listFeedback(db, query = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 20);
  const conditions = [];
  const params = [];

  if (query.status && query.status !== 'all') {
    if (!FEEDBACK_STATUSES.includes(query.status)) {
      throw new AppError(`Invalid feedback status. Allowed: ${FEEDBACK_STATUSES.join(', ')}`, 400);
    }
    conditions.push('f.status = ?');
    params.push(query.status);
  }
  if (query.customerId) {
    conditions.push('f.customer_id = ?');
    params.push(parsePositiveInt(query.customerId, 'customerId'));
  }
  if (query.providerId && query.providerId !== 'all') {
    conditions.push('f.provider_id = ?');
    params.push(parsePositiveInt(query.providerId, 'providerId'));
  }
  if (query.negativeOnly === 'true') {
    conditions.push('f.overall_rating <= 2');
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS count FROM customer_feedback f ${whereSql}`).get(...params).count;

  const rows = db.prepare(`
    SELECT f.*, c.full_name AS customer_name, a.booking_code, a.date AS appointment_date,
           p.name AS provider_name, s.name AS service_name
    FROM customer_feedback f
    JOIN customers c ON f.customer_id = c.id
    JOIN appointments a ON f.appointment_id = a.id
    LEFT JOIN providers p ON f.provider_id = p.id
    LEFT JOIN services s ON f.service_id = s.id
    ${whereSql}
    ORDER BY f.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const summaryRow = db.prepare(`
    SELECT
      COUNT(*) AS total,
      AVG(overall_rating) AS avg_overall,
      AVG(provider_rating) AS avg_provider,
      AVG(service_rating) AS avg_service,
      SUM(CASE WHEN overall_rating <= 2 THEN 1 ELSE 0 END) AS negative_alerts
    FROM customer_feedback f
    ${whereSql}
  `).get(...params);

  const distRows = db.prepare(`
    SELECT overall_rating AS rating, COUNT(*) AS count
    FROM customer_feedback f
    ${whereSql}
    GROUP BY overall_rating
    ORDER BY overall_rating DESC
  `).all(...params);
  const distMap = new Map(distRows.map(r => [r.rating, r.count]));

  return {
    feedback: rows.map(serializeFeedback),
    summary: {
      total: summaryRow.total || 0,
      avgOverallRating: summaryRow.avg_overall !== null ? roundTo(summaryRow.avg_overall, 2) : null,
      avgProviderRating: summaryRow.avg_provider !== null ? roundTo(summaryRow.avg_provider, 2) : null,
      avgServiceRating: summaryRow.avg_service !== null ? roundTo(summaryRow.avg_service, 2) : null,
      negativeAlerts: summaryRow.negative_alerts || 0,
      ratingDistribution: [5, 4, 3, 2, 1].map(r => ({ rating: r, count: distMap.get(r) || 0 })),
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

function updateFeedbackStatus(db, idParam, status, actor = 'Staff') {
  const feedbackId = parsePositiveInt(idParam, 'feedback id');
  if (!FEEDBACK_STATUSES.includes(status)) {
    throw new AppError(`Invalid feedback status. Allowed: ${FEEDBACK_STATUSES.join(', ')}`, 400);
  }
  const existing = db.prepare('SELECT * FROM customer_feedback WHERE id = ?').get(feedbackId);
  if (!existing) throw new AppError('Feedback not found', 404);

  db.prepare(`
    UPDATE customer_feedback SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(status, feedbackId);

  logCustomerActivity(db, {
    customerId: existing.customer_id,
    actor,
    activityType: 'FEEDBACK_MODERATED',
    entityType: 'feedback',
    entityId: feedbackId,
    summary: `Feedback #${feedbackId} status set to ${status}`,
  });

  return listFeedback(db, { customerId: existing.customer_id }).feedback.find(f => f.id === feedbackId);
}

function respondToFeedback(db, idParam, responseText, actor = 'Provider') {
  const feedbackId = parsePositiveInt(idParam, 'feedback id');
  if (!isNonEmptyString(responseText)) {
    throw new AppError('Response text is required', 400);
  }
  const existing = db.prepare('SELECT * FROM customer_feedback WHERE id = ?').get(feedbackId);
  if (!existing) throw new AppError('Feedback not found', 404);

  const nowIso = new Date().toISOString();
  db.prepare(`
    UPDATE customer_feedback
    SET provider_response = ?, responded_by = ?, responded_at = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(responseText.trim(), actor, nowIso, feedbackId);

  logCustomerActivity(db, {
    customerId: existing.customer_id,
    actor,
    activityType: 'FEEDBACK_RESPONDED',
    entityType: 'feedback',
    entityId: feedbackId,
    summary: `Provider/staff responded to feedback #${feedbackId}`,
  });

  return listFeedback(db, { customerId: existing.customer_id }).feedback.find(f => f.id === feedbackId);
}

module.exports = {
  submitFeedback,
  listFeedback,
  updateFeedbackStatus,
  respondToFeedback,
};
