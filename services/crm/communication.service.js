const { AppError } = require('../../middleware/errorHandler');
const { parsePositiveInt, parsePaginationParams } = require('../../utils/crm/customerValidation');

/**
 * Logs a customer communication record while respecting consent preferences
 * and never claiming external delivery confirmation unless explicitly confirmed.
 */
function logCommunication(db, {
  customerId,
  notificationId = null,
  appointmentId = null,
  ticketId = null,
  followupId = null,
  type = 'general',
  channel = 'email',
  subject = '',
  message,
  deliveryConfirmed = false,
  actor = 'System',
}) {
  const prefs = db.prepare('SELECT * FROM customer_preferences WHERE customer_id = ?').get(customerId);
  if (prefs) {
    if (channel === 'email' && !prefs.email_opt_in && type === 'general') {
      throw new AppError('Customer has opted out of general email communications', 400);
    }
    if (channel === 'sms' && !prefs.sms_opt_in) {
      throw new AppError('Customer has not opted in to SMS communications', 400);
    }
  }

  const confirmedFlag = deliveryConfirmed === true ? 1 : 0;
  const deliveryStatus = confirmedFlag ? 'delivered_confirmed' : 'logged';

  const info = db.prepare(`
    INSERT INTO customer_communications (
      customer_id, notification_id, appointment_id, ticket_id, followup_id,
      type, channel, subject, message, delivery_status, delivery_confirmed, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    customerId,
    notificationId,
    appointmentId,
    ticketId,
    followupId,
    type,
    channel,
    subject,
    message,
    deliveryStatus,
    confirmedFlag,
    actor
  );

  return info.lastInsertRowid;
}

/**
 * Retrieves unified communication timeline combining `customer_communications`
 * and existing `notifications` records for the customer.
 */
function listCustomerCommunications(db, query = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 25);
  const customerId = query.customerId ? parsePositiveInt(query.customerId, 'customerId') : null;
  const typeFilter = typeof query.type === 'string' && query.type !== 'all' ? query.type.trim().toLowerCase() : '';
  const channelFilter = typeof query.channel === 'string' && query.channel !== 'all' ? query.channel.trim().toLowerCase() : '';
  const search = typeof query.search === 'string' ? query.search.trim().toLowerCase() : '';

  let customer = null;
  if (customerId) {
    customer = db.prepare('SELECT id, full_name, email FROM customers WHERE id = ?').get(customerId);
    if (!customer) throw new AppError('Customer not found', 404);
  }

  const entries = [];

  // 1. CRM communication records
  const commRows = customerId
    ? db.prepare(`
        SELECT cc.*, c.full_name AS customer_name
        FROM customer_communications cc
        JOIN customers c ON cc.customer_id = c.id
        WHERE cc.customer_id = ?
      `).all(customerId)
    : db.prepare(`
        SELECT cc.*, c.full_name AS customer_name
        FROM customer_communications cc
        JOIN customers c ON cc.customer_id = c.id
      `).all();

  for (const r of commRows) {
    entries.push({
      id: `comm-${r.id}`,
      source: 'crm',
      customerId: r.customer_id,
      customerName: r.customer_name,
      type: r.type,
      channel: r.channel,
      subject: r.subject || '',
      message: r.message,
      deliveryStatus: r.delivery_status,
      deliveryConfirmed: Boolean(r.delivery_confirmed),
      createdBy: r.created_by,
      createdAt: r.created_at,
    });
  }

  // 2. Existing SlotSync notifications table records (matched by normalized email)
  const notifRows = customer
    ? (customer.email && customer.email.trim()
      ? db.prepare(`
          SELECT n.*, ? AS customer_id, ? AS customer_name
          FROM notifications n
          WHERE LOWER(TRIM(n.recipient)) = LOWER(TRIM(?))
        `).all(customer.id, customer.full_name, customer.email)
      : [])
    : db.prepare(`
        SELECT n.*, c.id AS customer_id, c.full_name AS customer_name
        FROM notifications n
        LEFT JOIN customers c ON LOWER(TRIM(c.email)) = LOWER(TRIM(n.recipient))
      `).all();

  for (const n of notifRows) {
    const mappedType = n.type === 'Confirmation' ? 'confirmation'
      : (n.type === 'Cancellation' ? 'cancellation'
        : (n.type === 'Reminder' ? 'reminder' : 'general'));
    entries.push({
      id: `notif-${n.id}`,
      source: 'notifications',
      customerId: n.customer_id || null,
      customerName: n.customer_name || n.recipient,
      type: mappedType,
      channel: 'email',
      subject: `${n.type} Notification`,
      message: n.message,
      // Existing notifications table marks 'Sent' locally without external SMTP delivery confirmation
      deliveryStatus: n.status === 'Failed' ? 'failed' : (n.status === 'Queued' ? 'queued' : 'logged'),
      deliveryConfirmed: false,
      createdBy: 'NotificationHub',
      createdAt: n.created_at,
    });
  }

  let filtered = entries;
  if (typeFilter) filtered = filtered.filter(e => e.type === typeFilter);
  if (channelFilter) filtered = filtered.filter(e => e.channel === channelFilter);
  if (search) {
    filtered = filtered.filter(e =>
      e.message.toLowerCase().includes(search) ||
      e.subject.toLowerCase().includes(search) ||
      (e.customerName || '').toLowerCase().includes(search)
    );
  }

  filtered.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const total = filtered.length;

  return {
    communications: filtered.slice(offset, offset + limit),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

module.exports = {
  logCommunication,
  listCustomerCommunications,
};
