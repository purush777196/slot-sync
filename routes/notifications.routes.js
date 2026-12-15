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

// POST /api/notifications/send-reminders - Batch 24-hour reminder generator
// Optional body/query: targetDate (YYYY-MM-DD) to target a specific date; defaults to today..tomorrow (next 24h window)
router.post('/send-reminders', (req, res, next) => {
  try {
    const targetDate = req.body?.targetDate || req.query.targetDate;
    if (targetDate && !isValidDate(targetDate)) {
      throw new AppError('Invalid targetDate (expected YYYY-MM-DD)', 400);
    }

    const now = new Date();
    const today = now.toISOString().split('T')[0];
    const tomorrowDate = new Date(now);
    tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
    const tomorrow = tomorrowDate.toISOString().split('T')[0];

    const fromDate = targetDate || today;
    const toDate = targetDate || tomorrow;

    const sendBatch = db.transaction(() => {
      const candidates = db.prepare(`
        SELECT
          a.id,
          a.booking_code,
          a.client_name,
          a.client_email,
          a.date,
          a.time_slot,
          p.name AS provider_name,
          s.name AS service_name
        FROM appointments a
        JOIN providers p ON a.provider_id = p.id
        LEFT JOIN services s ON a.service_id = s.id
        WHERE a.status = 'Confirmed'
          AND a.date >= ?
          AND a.date <= ?
        ORDER BY a.date ASC, a.time_slot ASC
      `).all(fromDate, toDate);

      const checkExisting = db.prepare(`
        SELECT 1 FROM notifications
        WHERE appointment_id = ? AND type = 'Reminder'
        LIMIT 1
      `);

      const created = [];
      let skippedExisting = 0;

      for (const appt of candidates) {
        if (checkExisting.get(appt.id)) {
          skippedExisting += 1;
          continue;
        }

        const serviceNote = appt.service_name ? ` (${appt.service_name})` : '';
        const message = `Reminder: ${appt.client_name}, your appointment ${appt.booking_code}${serviceNote} with ${appt.provider_name} is scheduled on ${appt.date} at ${appt.time_slot}.`;
        const notif = logNotification({
          appointmentId: appt.id,
          recipient: appt.client_email,
          type: 'Reminder',
          message,
          status: 'Sent',
        });
        created.push(notif);
      }

      return {
        sentCount: created.length,
        skippedExisting,
        totalCandidates: candidates.length,
        window: { from: fromDate, to: toDate },
        reminders: created,
      };
    });

    res.json(sendBatch());
  } catch (err) {
    next(err);
  }
});

// GET /api/notifications/waitlist-priority - List waitlist entries with priority sorting & filter
// Query params: sort=priority|date|newest (default: priority), priority=all|High|Normal
router.get('/waitlist-priority', (req, res, next) => {
  try {
    const sort = (req.query.sort || 'priority').toLowerCase();
    const priorityFilter = req.query.priority || 'all';

    if (!['priority', 'date', 'newest'].includes(sort)) {
      throw new AppError('Invalid sort option. Use priority, date, or newest.', 400);
    }
    if (priorityFilter !== 'all' && !['Normal', 'High'].includes(priorityFilter)) {
      throw new AppError('Invalid priority filter. Use all, Normal, or High.', 400);
    }

    const whereSql = priorityFilter !== 'all' ? 'WHERE w.priority = ?' : '';
    const params = priorityFilter !== 'all' ? [priorityFilter] : [];

    let orderSql = "ORDER BY CASE w.priority WHEN 'High' THEN 0 ELSE 1 END ASC, w.requested_date ASC, w.id ASC";
    if (sort === 'date') {
      orderSql = "ORDER BY w.requested_date ASC, CASE w.priority WHEN 'High' THEN 0 ELSE 1 END ASC, w.id ASC";
    } else if (sort === 'newest') {
      orderSql = 'ORDER BY w.id DESC';
    }

    const entries = db.prepare(`
      SELECT
        w.id,
        w.provider_id,
        p.name AS provider_name,
        p.specialty AS provider_specialty,
        w.client_name,
        w.client_email,
        w.requested_date,
        w.priority,
        w.status,
        w.created_at
      FROM waitlist w
      JOIN providers p ON w.provider_id = p.id
      ${whereSql}
      ${orderSql}
    `).all(...params);

    res.json({ sort, priority: priorityFilter, entries });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/waitlist-priority/:id - Set or toggle waitlist priority (Normal / High)
router.patch('/waitlist-priority/:id', (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id, 'waitlist id');
    const existing = db.prepare('SELECT * FROM waitlist WHERE id = ?').get(id);
    if (!existing) {
      throw new AppError('Waitlist entry not found', 404);
    }

    let nextPriority = req.body?.priority;
    if (nextPriority !== undefined) {
      if (!['Normal', 'High'].includes(nextPriority)) {
        throw new AppError("priority must be 'Normal' or 'High'", 400);
      }
    } else {
      nextPriority = existing.priority === 'High' ? 'Normal' : 'High';
    }

    db.prepare('UPDATE waitlist SET priority = ? WHERE id = ?').run(nextPriority, id);
    const entry = db.prepare(`
      SELECT
        w.id,
        w.provider_id,
        p.name AS provider_name,
        w.client_name,
        w.client_email,
        w.requested_date,
        w.priority,
        w.status,
        w.created_at
      FROM waitlist w
      JOIN providers p ON w.provider_id = p.id
      WHERE w.id = ?
    `).get(id);

    res.json({ entry });
  } catch (err) {
    next(err);
  }
});

router.logNotification = logNotification;
router.syncLifecycleNotifications = syncLifecycleNotifications;

module.exports = router;
