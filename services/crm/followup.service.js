const { AppError } = require('../../middleware/errorHandler');
const { isNonEmptyString, isValidDate } = require('../../utils/validators');
const { getTodayIsoDate } = require('../../utils/analytics/dateRange');
const {
  TICKET_PRIORITIES,
  FOLLOWUP_STATUSES,
  parsePositiveInt,
  parsePaginationParams,
} = require('../../utils/crm/customerValidation');
const { calculatePercentage } = require('../../utils/crm/customerStatistics');
const { logCustomerActivity } = require('./activityTimeline.service');
const { logCommunication } = require('./communication.service');

function serializeFollowup(row, today = getTodayIsoDate()) {
  const isOverdue = row.status === 'pending' && row.due_date < today;
  return {
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name || null,
    appointmentId: row.appointment_id,
    assignedTo: row.assigned_to,
    dueDate: row.due_date,
    priority: row.priority,
    reason: row.reason,
    status: row.status,
    isOverdue,
    outcome: row.outcome || '',
    reminderSent: Boolean(row.reminder_sent),
    completedAt: row.completed_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createFollowup(db, body = {}, actor = 'Staff') {
  const customerId = parsePositiveInt(body.customerId, 'customerId');
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(customerId)) {
    throw new AppError('Customer not found', 404);
  }
  if (!isNonEmptyString(body.assignedTo)) throw new AppError('assignedTo is required', 400);
  if (!isNonEmptyString(body.reason)) throw new AppError('reason is required', 400);
  const dueDate = body.dueDate;
  if (!isValidDate(dueDate)) throw new AppError('Valid dueDate (YYYY-MM-DD) is required', 400);

  const priority = body.priority || 'medium';
  if (!TICKET_PRIORITIES.includes(priority)) {
    throw new AppError(`Invalid priority. Allowed: ${TICKET_PRIORITIES.join(', ')}`, 400);
  }

  let appointmentId = null;
  if (body.appointmentId !== undefined && body.appointmentId !== null && body.appointmentId !== '') {
    appointmentId = parsePositiveInt(body.appointmentId, 'appointmentId');
    if (!db.prepare('SELECT 1 FROM appointments WHERE id = ?').get(appointmentId)) {
      throw new AppError('Appointment not found', 404);
    }
  }

  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO customer_followups (customer_id, appointment_id, assigned_to, due_date, priority, reason, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(customerId, appointmentId, body.assignedTo.trim(), dueDate, priority, body.reason.trim(), actor);

    logCustomerActivity(db, {
      customerId,
      actor,
      activityType: 'FOLLOWUP_CREATED',
      entityType: 'followup',
      entityId: info.lastInsertRowid,
      summary: `Scheduled follow-up for ${dueDate} (${body.assignedTo.trim()}): ${body.reason.trim()}`,
    });

    const row = db.prepare(`
      SELECT f.*, c.full_name AS customer_name
      FROM customer_followups f JOIN customers c ON f.customer_id = c.id WHERE f.id = ?
    `).get(info.lastInsertRowid);
    return serializeFollowup(row);
  });

  return tx();
}

function listFollowups(db, query = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 20);
  const today = getTodayIsoDate();
  const conditions = [];
  const params = [];

  if (query.customerId) {
    conditions.push('f.customer_id = ?');
    params.push(parsePositiveInt(query.customerId, 'customerId'));
  }
  if (query.status && query.status !== 'all') {
    if (query.status === 'overdue') {
      conditions.push("f.status = 'pending' AND f.due_date < ?");
      params.push(today);
    } else if (FOLLOWUP_STATUSES.includes(query.status)) {
      conditions.push('f.status = ?');
      params.push(query.status);
    } else {
      throw new AppError('Invalid follow-up status filter', 400);
    }
  }
  if (query.assignedTo && query.assignedTo !== 'all') {
    conditions.push('LOWER(f.assigned_to) = LOWER(?)');
    params.push(String(query.assignedTo).trim());
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS count FROM customer_followups f ${whereSql}`).get(...params).count;

  const rows = db.prepare(`
    SELECT f.*, c.full_name AS customer_name
    FROM customer_followups f
    JOIN customers c ON f.customer_id = c.id
    ${whereSql}
    ORDER BY CASE WHEN f.status = 'pending' THEN 0 ELSE 1 END ASC, f.due_date ASC, f.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const stats = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
      SUM(CASE WHEN status = 'pending' AND due_date < ? THEN 1 ELSE 0 END) AS overdue_count
    FROM customer_followups
  `).get(today);

  return {
    followups: rows.map(r => serializeFollowup(r, today)),
    analytics: {
      total: stats.total || 0,
      pendingCount: stats.pending_count || 0,
      completedCount: stats.completed_count || 0,
      overdueCount: stats.overdue_count || 0,
      completionRatePct: calculatePercentage(stats.completed_count || 0, stats.total || 0, { decimals: 1 }),
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

function updateFollowup(db, idParam, body = {}, actor = 'Staff') {
  const id = parsePositiveInt(idParam, 'followup id');
  const existing = db.prepare('SELECT * FROM customer_followups WHERE id = ?').get(id);
  if (!existing) throw new AppError('Follow-up not found', 404);

  const assignedTo = body.assignedTo !== undefined ? (isNonEmptyString(body.assignedTo) ? body.assignedTo.trim() : null) : existing.assigned_to;
  if (!assignedTo) throw new AppError('assignedTo cannot be empty', 400);

  const dueDate = body.dueDate !== undefined ? body.dueDate : existing.due_date;
  if (!isValidDate(dueDate)) throw new AppError('Invalid dueDate', 400);

  const priority = body.priority !== undefined ? body.priority : existing.priority;
  if (!TICKET_PRIORITIES.includes(priority)) throw new AppError('Invalid priority', 400);

  const reason = body.reason !== undefined ? (isNonEmptyString(body.reason) ? body.reason.trim() : null) : existing.reason;
  if (!reason) throw new AppError('reason cannot be empty', 400);

  let status = existing.status;
  if (body.status !== undefined) {
    if (!FOLLOWUP_STATUSES.includes(body.status)) throw new AppError('Invalid status', 400);
    status = body.status;
  }

  let reminderSent = existing.reminder_sent;
  if (body.sendReminder === true && !existing.reminder_sent) {
    reminderSent = 1;
    logCommunication(db, {
      customerId: existing.customer_id,
      followupId: id,
      type: 'followup',
      channel: 'email',
      subject: 'Follow-Up Reminder',
      message: `Follow-up reminder: ${reason} (Due ${dueDate})`,
      deliveryConfirmed: false,
      actor,
    });
  }

  db.prepare(`
    UPDATE customer_followups
    SET assigned_to = ?, due_date = ?, priority = ?, reason = ?, status = ?, reminder_sent = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(assignedTo, dueDate, priority, reason, status, reminderSent, id);

  const row = db.prepare(`
    SELECT f.*, c.full_name AS customer_name
    FROM customer_followups f JOIN customers c ON f.customer_id = c.id WHERE f.id = ?
  `).get(id);
  return serializeFollowup(row);
}

function completeFollowup(db, idParam, body = {}, actor = 'Staff') {
  const id = parsePositiveInt(idParam, 'followup id');
  const existing = db.prepare('SELECT * FROM customer_followups WHERE id = ?').get(id);
  if (!existing) throw new AppError('Follow-up not found', 404);
  if (existing.status === 'completed') throw new AppError('Follow-up is already completed', 400);

  const outcome = isNonEmptyString(body.outcome) ? body.outcome.trim() : 'Completed';
  const nowIso = new Date().toISOString();

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE customer_followups
      SET status = 'completed', outcome = ?, completed_at = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(outcome, nowIso, id);

    logCustomerActivity(db, {
      customerId: existing.customer_id,
      actor,
      activityType: 'FOLLOWUP_COMPLETED',
      entityType: 'followup',
      entityId: id,
      summary: `Completed follow-up: ${outcome}`,
    });

    const row = db.prepare(`
      SELECT f.*, c.full_name AS customer_name
      FROM customer_followups f JOIN customers c ON f.customer_id = c.id WHERE f.id = ?
    `).get(id);
    return serializeFollowup(row);
  });

  return tx();
}

module.exports = {
  createFollowup,
  listFollowups,
  updateFollowup,
  completeFollowup,
};
