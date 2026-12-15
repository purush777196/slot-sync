const express = require('express');
const router = express.Router();
const db = require('../database');
const { AppError } = require('../middleware/errorHandler');
const { isValidDate, isValidEnumValue } = require('../utils/validators');

// Notifications & Reminders Routes - Member 4
// Mounted at: /api/notifications
// Dashboard: Waitlist & Alerts Hub (waitlist.html)

const ALLOWED_TYPES = ['Confirmation', 'Reminder', 'Cancellation', 'Waitlist'];
const ALLOWED_STATUSES = ['Queued', 'Sent', 'Failed'];

// GET /api/notifications - List notification logs with optional filters (type, status, date)
router.get('/', (req, res, next) => {
  try {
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

module.exports = router;
