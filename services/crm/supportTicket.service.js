const { AppError } = require('../../middleware/errorHandler');
const { isNonEmptyString } = require('../../utils/validators');
const {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  parsePositiveInt,
  parsePaginationParams,
} = require('../../utils/crm/customerValidation');
const { generateCrmReference } = require('../../utils/crm/ticketReference');
const { logCustomerActivity } = require('./activityTimeline.service');
const { logCommunication } = require('./communication.service');

function serializeTicket(row) {
  return {
    id: row.id,
    ticketReference: row.ticket_reference,
    customerId: row.customer_id,
    customerName: row.customer_name || null,
    appointmentId: row.appointment_id,
    subject: row.subject,
    description: row.description,
    category: row.category,
    priority: row.priority,
    status: row.status,
    assignedTo: row.assigned_to || null,
    resolvedAt: row.resolved_at,
    closedAt: row.closed_at,
    reopenedCount: row.reopened_count || 0,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createTicket(db, body = {}, actor = 'System') {
  const customerId = parsePositiveInt(body.customerId, 'customerId');
  const customer = db.prepare('SELECT id, full_name FROM customers WHERE id = ?').get(customerId);
  if (!customer) throw new AppError('Customer not found', 404);

  if (!isNonEmptyString(body.subject) || !isNonEmptyString(body.description)) {
    throw new AppError('subject and description are required', 400);
  }
  const category = body.category || 'booking';
  if (!TICKET_CATEGORIES.includes(category)) {
    throw new AppError(`Invalid category. Allowed: ${TICKET_CATEGORIES.join(', ')}`, 400);
  }
  const priority = body.priority || 'medium';
  if (!TICKET_PRIORITIES.includes(priority)) {
    throw new AppError(`Invalid priority. Allowed: ${TICKET_PRIORITIES.join(', ')}`, 400);
  }

  let appointmentId = null;
  if (body.appointmentId !== undefined && body.appointmentId !== null && body.appointmentId !== '') {
    appointmentId = parsePositiveInt(body.appointmentId, 'appointmentId');
    if (!db.prepare('SELECT 1 FROM appointments WHERE id = ?').get(appointmentId)) {
      throw new AppError('Referenced appointment not found', 404);
    }
  }

  const assignedTo = typeof body.assignedTo === 'string' && body.assignedTo.trim() ? body.assignedTo.trim() : null;
  const initialStatus = assignedTo ? 'assigned' : 'open';

  const tx = db.transaction(() => {
    const ref = generateCrmReference(db, 'support_tickets', 'ticket_reference', 'TKT');
    const info = db.prepare(`
      INSERT INTO support_tickets (
        ticket_reference, customer_id, appointment_id, subject, description,
        category, priority, status, assigned_to, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(ref, customerId, appointmentId, body.subject.trim(), body.description.trim(), category, priority, initialStatus, assignedTo, actor);

    const ticketId = info.lastInsertRowid;
    db.prepare(`
      INSERT INTO support_ticket_messages (ticket_id, sender_type, sender_name, message, is_internal)
      VALUES (?, ?, ?, ?, 0)
    `).run(ticketId, body.senderType === 'staff' ? 'staff' : 'customer', customer.full_name, body.description.trim());

    db.prepare(`
      INSERT INTO support_ticket_history (ticket_id, changed_by, from_status, to_status, note)
      VALUES (?, ?, NULL, ?, 'Ticket created')
    `).run(ticketId, actor, initialStatus);

    logCustomerActivity(db, {
      customerId,
      actor,
      activityType: 'TICKET_CREATED',
      entityType: 'support',
      entityId: ticketId,
      summary: `Created support ticket ${ref}: ${body.subject.trim()}`,
    });

    return getTicketById(db, ticketId, { includeInternal: true });
  });

  return tx();
}

function listTickets(db, query = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 20);
  const conditions = [];
  const params = [];

  if (query.customerId) {
    conditions.push('t.customer_id = ?');
    params.push(parsePositiveInt(query.customerId, 'customerId'));
  }
  if (query.status && query.status !== 'all') {
    if (!TICKET_STATUSES.includes(query.status)) {
      throw new AppError(`Invalid status filter. Allowed: ${TICKET_STATUSES.join(', ')}`, 400);
    }
    conditions.push('t.status = ?');
    params.push(query.status);
  }
  if (query.priority && query.priority !== 'all') {
    if (!TICKET_PRIORITIES.includes(query.priority)) {
      throw new AppError('Invalid priority filter', 400);
    }
    conditions.push('t.priority = ?');
    params.push(query.priority);
  }
  if (query.category && query.category !== 'all') {
    if (!TICKET_CATEGORIES.includes(query.category)) {
      throw new AppError('Invalid category filter', 400);
    }
    conditions.push('t.category = ?');
    params.push(query.category);
  }
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const term = query.search.trim().replace(/[!%_]/g, '!$&');
    conditions.push(`(t.ticket_reference LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
      OR t.subject LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
      OR c.full_name LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE)`);
    params.push(term, term, term);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`
    SELECT COUNT(*) AS count FROM support_tickets t JOIN customers c ON t.customer_id = c.id ${whereSql}
  `).get(...params).count;

  const rows = db.prepare(`
    SELECT t.*, c.full_name AS customer_name
    FROM support_tickets t
    JOIN customers c ON t.customer_id = c.id
    ${whereSql}
    ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ASC, t.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const statsRow = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status IN ('open', 'assigned', 'in_progress') THEN 1 ELSE 0 END) AS active_count,
      SUM(CASE WHEN status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_count,
      SUM(CASE WHEN priority = 'urgent' AND status NOT IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS urgent_open
    FROM support_tickets
  `).get();

  return {
    tickets: rows.map(serializeTicket),
    analytics: {
      total: statsRow.total || 0,
      activeCount: statsRow.active_count || 0,
      resolvedCount: statsRow.resolved_count || 0,
      urgentOpen: statsRow.urgent_open || 0,
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

/**
 * Retrieves ticket detail. When `includeInternal === false` (customer view),
 * internal staff notes (`is_internal = 1`) are strictly excluded.
 */
function getTicketById(db, idParam, { includeInternal = false } = {}) {
  const ticketId = parsePositiveInt(idParam, 'ticket id');
  const row = db.prepare(`
    SELECT t.*, c.full_name AS customer_name
    FROM support_tickets t JOIN customers c ON t.customer_id = c.id
    WHERE t.id = ?
  `).get(ticketId);
  if (!row) throw new AppError('Support ticket not found', 404);

  const internalFilter = includeInternal ? '' : 'AND is_internal = 0';
  const messages = db.prepare(`
    SELECT id, ticket_id, sender_type, sender_name, message, is_internal, created_at
    FROM support_ticket_messages
    WHERE ticket_id = ? ${internalFilter}
    ORDER BY id ASC
  `).all(ticketId).map(m => ({
    id: m.id,
    senderType: m.sender_type,
    senderName: m.sender_name,
    message: m.message,
    isInternal: Boolean(m.is_internal),
    createdAt: m.created_at,
  }));

  const history = includeInternal
    ? db.prepare('SELECT * FROM support_ticket_history WHERE ticket_id = ? ORDER BY id ASC').all(ticketId).map(h => ({
        id: h.id,
        changedBy: h.changed_by,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        note: h.note,
        createdAt: h.created_at,
      }))
    : [];

  return {
    ticket: serializeTicket(row),
    messages,
    history,
  };
}

function updateTicketStatus(db, idParam, { status, note = '' }, actor = 'Staff') {
  const ticketId = parsePositiveInt(idParam, 'ticket id');
  if (!TICKET_STATUSES.includes(status)) {
    throw new AppError(`Invalid ticket status. Allowed: ${TICKET_STATUSES.join(', ')}`, 400);
  }
  const existing = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId);
  if (!existing) throw new AppError('Support ticket not found', 404);

  const nowIso = new Date().toISOString();
  const isReopening = ['resolved', 'closed'].includes(existing.status) && ['open', 'assigned', 'in_progress'].includes(status);

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE support_tickets
      SET status = ?,
          resolved_at = CASE WHEN ? = 'resolved' THEN COALESCE(resolved_at, ?) ELSE resolved_at END,
          closed_at = CASE WHEN ? = 'closed' THEN COALESCE(closed_at, ?) ELSE closed_at END,
          reopened_count = reopened_count + ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(status, status, nowIso, status, nowIso, isReopening ? 1 : 0, ticketId);

    db.prepare(`
      INSERT INTO support_ticket_history (ticket_id, changed_by, from_status, to_status, note)
      VALUES (?, ?, ?, ?, ?)
    `).run(ticketId, actor, existing.status, status, note || (isReopening ? 'Ticket reopened' : 'Status updated'));

    logCustomerActivity(db, {
      customerId: existing.customer_id,
      actor,
      activityType: isReopening ? 'TICKET_REOPENED' : `TICKET_${status.toUpperCase()}`,
      entityType: 'support',
      entityId: ticketId,
      summary: `Ticket ${existing.ticket_reference} changed from ${existing.status} to ${status}`,
    });

    return getTicketById(db, ticketId, { includeInternal: true });
  });

  return tx();
}

function assignTicket(db, idParam, assignedTo, actor = 'Staff') {
  const ticketId = parsePositiveInt(idParam, 'ticket id');
  if (!isNonEmptyString(assignedTo)) throw new AppError('assignedTo is required', 400);
  const existing = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId);
  if (!existing) throw new AppError('Support ticket not found', 404);

  const nextStatus = existing.status === 'open' ? 'assigned' : existing.status;

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE support_tickets SET assigned_to = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(assignedTo.trim(), nextStatus, ticketId);

    db.prepare(`
      INSERT INTO support_ticket_history (ticket_id, changed_by, from_status, to_status, note)
      VALUES (?, ?, ?, ?, ?)
    `).run(ticketId, actor, existing.status, nextStatus, `Assigned to ${assignedTo.trim()}`);

    return getTicketById(db, ticketId, { includeInternal: true });
  });

  return tx();
}

function addTicketMessage(db, idParam, body = {}, { actor = 'System', isStaff = true } = {}) {
  const ticketId = parsePositiveInt(idParam, 'ticket id');
  if (!isNonEmptyString(body.message)) throw new AppError('message is required', 400);

  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId);
  if (!ticket) throw new AppError('Support ticket not found', 404);

  const isInternal = Boolean(body.isInternal);
  if (isInternal && !isStaff) {
    throw new AppError('Customers cannot create internal staff notes', 403);
  }

  const senderType = isStaff ? 'staff' : 'customer';

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO support_ticket_messages (ticket_id, sender_type, sender_name, message, is_internal)
      VALUES (?, ?, ?, ?, ?)
    `).run(ticketId, senderType, actor, body.message.trim(), isInternal ? 1 : 0);

    if (!isInternal && isStaff) {
      logCommunication(db, {
        customerId: ticket.customer_id,
        ticketId,
        type: 'support',
        channel: 'email',
        subject: `Re: ${ticket.ticket_reference} ${ticket.subject}`,
        message: body.message.trim(),
        deliveryConfirmed: false,
        actor,
      });
    }

    return getTicketById(db, ticketId, { includeInternal: isStaff });
  });

  return tx();
}

module.exports = {
  createTicket,
  listTickets,
  getTicketById,
  updateTicketStatus,
  assignTicket,
  addTicketMessage,
};
