const express = require('express');
const router = express.Router();
const db = require('../database');
const { AppError } = require('../middleware/errorHandler');
const {
  isNonEmptyString,
  isValidDate,
  isValidEnumValue,
  parsePositiveInt,
  requireFields,
} = require('../utils/validators');

// Notifications & Reminders Routes - Member 4
// Mounted at: /api/notifications
// Dashboard: Waitlist & Alerts Hub (waitlist.html)

const ALLOWED_TYPES = ['Confirmation', 'Reminder', 'Cancellation', 'Waitlist'];
const ALLOWED_STATUSES = ['Queued', 'Sent', 'Failed'];

/**
 * Inserts a notification record into the notifications outbox table.
 */
function logNotification({ appointmentId = null, recipient, type, message, status = 'Sent' }) {
  const result = db.prepare(`
    INSERT INTO notifications (appointment_id, recipient, type, message, status)
    VALUES (?, ?, ?, ?, ?)
  `).run(appointmentId, recipient, type, message, status);

  return db.prepare('SELECT * FROM notifications WHERE id = ?').get(result.lastInsertRowid);
}

/**
 * Idempotently ensures every Confirmed/Cancelled appointment has a corresponding
 * Confirmation/Cancellation notification logged (e.g., walk-ins or status changes).
 */
function syncLifecycleNotifications() {
  const syncTx = db.transaction(() => {
    const missingConfirmations = db.prepare(`
      SELECT a.id, a.booking_code, a.client_email, a.date, a.time_slot, p.name AS provider_name
      FROM appointments a
      JOIN providers p ON a.provider_id = p.id
      WHERE a.status = 'Confirmed'
        AND NOT EXISTS (
          SELECT 1 FROM notifications n
          WHERE n.appointment_id = a.id AND n.type = 'Confirmation'
        )
    `).all();

    for (const appt of missingConfirmations) {
      logNotification({
        appointmentId: appt.id,
        recipient: appt.client_email,
        type: 'Confirmation',
        message: `Appointment ${appt.booking_code} with ${appt.provider_name} on ${appt.date} at ${appt.time_slot} is confirmed.`,
        status: 'Sent',
      });
    }

    const missingCancellations = db.prepare(`
      SELECT a.id, a.booking_code, a.client_email, a.date, a.time_slot, p.name AS provider_name
      FROM appointments a
      JOIN providers p ON a.provider_id = p.id
      WHERE a.status = 'Cancelled'
        AND NOT EXISTS (
          SELECT 1 FROM notifications n
          WHERE n.appointment_id = a.id AND n.type = 'Cancellation'
        )
    `).all();

    for (const appt of missingCancellations) {
      logNotification({
        appointmentId: appt.id,
        recipient: appt.client_email,
        type: 'Cancellation',
        message: `Appointment ${appt.booking_code} with ${appt.provider_name} on ${appt.date} at ${appt.time_slot} was cancelled.`,
        status: 'Sent',
      });
    }

    return {
      confirmationsLogged: missingConfirmations.length,
      cancellationsLogged: missingCancellations.length,
    };
  });

  return syncTx();
}

// GET /api/notifications - List notification logs with optional filters (type, status, date)
router.get('/', (req, res, next) => {
  try {
    syncLifecycleNotifications();

    const { type, status, date } = req.query;
    const conditions = [];
    const params = [];

    if (type && type !== 'all') {
      if (!isValidEnumValue(type, ALLOWED_TYPES)) {
        throw new AppError(`Invalid type filter. Allowed: ${ALLOWED_TYPES.join(', ')}`, 400);
      }
      conditions.push('n.type = ?');
      params.push(type);
    }

    if (status && status !== 'all') {
      if (!isValidEnumValue(status, ALLOWED_STATUSES)) {
        throw new AppError(`Invalid status filter. Allowed: ${ALLOWED_STATUSES.join(', ')}`, 400);
      }
      conditions.push('n.status = ?');
      params.push(status);
    }

    if (date) {
      if (!isValidDate(date)) {
        throw new AppError('Invalid date filter (expected YYYY-MM-DD)', 400);
      }
      conditions.push('date(n.created_at) = ?');
      params.push(date);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const notifications = db.prepare(`
      SELECT
        n.id,
        n.appointment_id,
        n.recipient,
        n.type,
        n.message,
        n.status,
        n.created_at,
        a.booking_code,
        a.date AS appointment_date,
        a.time_slot AS appointment_time,
        p.name AS provider_name
      FROM notifications n
      LEFT JOIN appointments a ON n.appointment_id = a.id
      LEFT JOIN providers p ON a.provider_id = p.id
      ${whereSql}
      ORDER BY n.id DESC
    `).all(...params);

    res.json({ notifications });
  } catch (err) {
    next(err);
  }
});

// POST /api/notifications - Log/send a notification entry
router.post('/', (req, res, next) => {
  try {
    const body = req.body || {};
    requireFields(body, ['recipient', 'type', 'message']);

    if (!isNonEmptyString(body.recipient) || !isNonEmptyString(body.message)) {
      throw new AppError('recipient and message must be non-empty strings', 400);
    }

    if (!isValidEnumValue(body.type, ALLOWED_TYPES)) {
      throw new AppError(`Invalid type. Allowed: ${ALLOWED_TYPES.join(', ')}`, 400);
    }

    const status = body.status || 'Sent';
    if (!isValidEnumValue(status, ALLOWED_STATUSES)) {
      throw new AppError(`Invalid status. Allowed: ${ALLOWED_STATUSES.join(', ')}`, 400);
    }

    let appointmentId = null;
    if (body.appointment_id !== undefined && body.appointment_id !== null && body.appointment_id !== '') {
      appointmentId = parsePositiveInt(body.appointment_id, 'appointment_id');
      const appt = db.prepare('SELECT id FROM appointments WHERE id = ?').get(appointmentId);
      if (!appt) {
        throw new AppError('Referenced appointment not found', 404);
      }
    }

    const notification = logNotification({
      appointmentId,
      recipient: body.recipient.trim(),
      type: body.type,
      message: body.message.trim(),
      status,
    });

    res.status(201).json({ notification });
  } catch (err) {
    next(err);
  }
});

// POST /api/notifications/sync - Auto-log missing confirmation/cancellation events
router.post('/sync', (req, res, next) => {
  try {
    const synced = syncLifecycleNotifications();
    res.json({ synced });
  } catch (err) {
    next(err);
  }
});

router.logNotification = logNotification;
router.syncLifecycleNotifications = syncLifecycleNotifications;

module.exports = router;
