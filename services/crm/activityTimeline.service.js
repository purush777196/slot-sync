const { parsePositiveInt, parsePaginationParams } = require('../../utils/crm/customerValidation');
const { AppError } = require('../../middleware/errorHandler');
const { toMajorUnits } = require('../../utils/finance/currency');

/**
 * Inserts a chronological CRM activity log entry for a customer.
 */
function logCustomerActivity(db, { customerId, actor = 'System', activityType, entityType, entityId = null, summary, metadata = {} }) {
  if (!customerId) return;
  db.prepare(`
    INSERT INTO customer_activity_logs (customer_id, actor, activity_type, entity_type, entity_id, summary, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(customerId, String(actor || 'System'), activityType, entityType, entityId ?? null, summary, JSON.stringify(metadata || {}));
}

/**
 * Builds a unified chronological timeline for a customer combining CRM activity logs,
 * appointments, feedback, support tickets, follow-ups, and (when authorized) financial summaries.
 */
function getCustomerTimeline(db, customerIdParam, query = {}, { includeFinancial = false } = {}) {
  const customerId = parsePositiveInt(customerIdParam, 'customer id');
  const customer = db.prepare('SELECT id, email, full_name FROM customers WHERE id = ?').get(customerId);
  if (!customer) throw new AppError('Customer not found', 404);

  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 25);
  const events = [];

  // 1. CRM activity logs
  const actRows = db.prepare(`
    SELECT id, actor, activity_type, entity_type, entity_id, summary, created_at
    FROM customer_activity_logs
    WHERE customer_id = ?
  `).all(customerId);
  for (const r of actRows) {
    events.push({
      id: `log-${r.id}`,
      timestamp: r.created_at,
      category: r.entity_type,
      type: r.activity_type,
      actor: r.actor,
      summary: r.summary,
    });
  }

  // 2. Existing appointments matched by normalized email
  if (customer.email && customer.email.trim()) {
    const appts = db.prepare(`
      SELECT a.id, a.booking_code, a.date, a.time_slot, a.status, a.created_at,
             p.name AS provider_name, s.name AS service_name
      FROM appointments a
      JOIN providers p ON a.provider_id = p.id
      LEFT JOIN services s ON a.service_id = s.id
      WHERE LOWER(TRIM(a.client_email)) = LOWER(TRIM(?))
    `).all(customer.email);
    for (const a of appts) {
      events.push({
        id: `appt-${a.id}`,
        timestamp: `${a.date} ${a.time_slot}:00`,
        category: 'appointment',
        type: `APPOINTMENT_${a.status.toUpperCase()}`,
        actor: a.provider_name,
        summary: `Appointment ${a.booking_code} (${a.service_name || 'Service'}) with ${a.provider_name}: ${a.status}`,
      });
    }
  }

  // 3. Feedback submissions
  const fbRows = db.prepare(`
    SELECT f.id, f.overall_rating, f.status, f.created_at, a.booking_code
    FROM customer_feedback f
    JOIN appointments a ON f.appointment_id = a.id
    WHERE f.customer_id = ?
  `).all(customerId);
  for (const f of fbRows) {
    events.push({
      id: `fb-${f.id}`,
      timestamp: f.created_at,
      category: 'feedback',
      type: 'FEEDBACK_SUBMITTED',
      actor: customer.full_name,
      summary: `Submitted ${f.overall_rating}/5 rating for ${f.booking_code} (${f.status})`,
    });
  }

  // 4. Support tickets
  const tktRows = db.prepare(`
    SELECT id, ticket_reference, subject, status, created_at, resolved_at
    FROM support_tickets
    WHERE customer_id = ?
  `).all(customerId);
  for (const t of tktRows) {
    events.push({
      id: `tkt-${t.id}`,
      timestamp: t.created_at,
      category: 'support',
      type: 'TICKET_CREATED',
      actor: customer.full_name,
      summary: `Support ticket ${t.ticket_reference}: ${t.subject} (${t.status})`,
    });
    if (t.resolved_at) {
      events.push({
        id: `tkt-res-${t.id}`,
        timestamp: t.resolved_at,
        category: 'support',
        type: 'TICKET_RESOLVED',
        actor: 'Support Staff',
        summary: `Resolved support ticket ${t.ticket_reference}`,
      });
    }
  }

  // 5. Follow-up tasks
  const fuRows = db.prepare(`
    SELECT id, assigned_to, reason, status, due_date, completed_at, created_at
    FROM customer_followups
    WHERE customer_id = ?
  `).all(customerId);
  for (const fu of fuRows) {
    events.push({
      id: `fu-${fu.id}`,
      timestamp: fu.completed_at || fu.created_at,
      category: 'followup',
      type: fu.status === 'completed' ? 'FOLLOWUP_COMPLETED' : 'FOLLOWUP_SCHEDULED',
      actor: fu.assigned_to,
      summary: `Follow-up (${fu.status}, due ${fu.due_date}): ${fu.reason}`,
    });
  }

  // 6. Authorized financial summary events (optional, only when invoices table exists & authorized)
  if (includeFinancial && customer.email && customer.email.trim()) {
    const hasInvoices = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='invoices'").get();
    if (hasInvoices) {
      const invRows = db.prepare(`
        SELECT id, invoice_number, total_cents, paid_cents, status, issue_date, created_at
        FROM invoices
        WHERE LOWER(TRIM(customer_email)) = LOWER(TRIM(?))
      `).all(customer.email);
      for (const inv of invRows) {
        events.push({
          id: `inv-${inv.id}`,
          timestamp: inv.created_at || `${inv.issue_date} 00:00:00`,
          category: 'finance',
          type: 'INVOICE_ACTIVITY',
          actor: 'Finance',
          summary: `Invoice ${inv.invoice_number} ($${toMajorUnits(inv.total_cents).toFixed(2)}, paid $${toMajorUnits(inv.paid_cents).toFixed(2)}, ${inv.status})`,
        });
      }
    }
  }

  events.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
  const total = events.length;
  const paged = events.slice(offset, offset + limit);

  return {
    customerId,
    events: paged,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

module.exports = {
  logCustomerActivity,
  getCustomerTimeline,
};
