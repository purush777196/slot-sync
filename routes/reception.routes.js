const express = require('express');
const router = express.Router();
const db = require('../database');
const { isValidDate, parsePositiveInt } = require('../utils/validators');
const { AppError } = require('../middleware/errorHandler');

// Reception & Queue Desk Routes - Team Member: Reception Team
// Mounted at: /api/reception
// Dashboard: Reception & Queue Desk (reception.html)

// GET /api/reception/schedule?date=YYYY-MM-DD - Get multi-provider schedule for a date
router.get('/schedule', (req, res, next) => {
  try {
    const { date } = req.query;

    if (!isValidDate(date)) {
      throw new AppError('Valid date query parameter (YYYY-MM-DD) is required.', 400);
    }

    const appointments = db.prepare(`
      SELECT
        a.id,
        a.booking_code,
        a.provider_id,
        p.name AS provider_name,
        p.specialty AS provider_specialty,
        a.service_id,
        s.name AS service_name,
        s.duration_minutes AS service_duration,
        s.price AS service_price,
        a.client_name,
        a.client_email,
        a.date,
        a.time_slot,
        a.status,
        a.queue_status,
        a.notes,
        a.created_at
      FROM appointments a
      JOIN providers p ON a.provider_id = p.id
      LEFT JOIN services s ON a.service_id = s.id
      WHERE a.date = ?
      ORDER BY a.time_slot ASC, p.name ASC, a.id ASC
    `).all(date);

    res.json({
      date,
      appointments,
      total: appointments.length,
    });
  } catch (err) {
    next(err);
  }
});

const VALID_QUEUE_STATUSES = ['Expected', 'Waiting', 'In-Session', 'Completed'];
const QUEUE_TRANSITIONS = {
  Expected: ['Waiting'],
  Waiting: ['In-Session'],
  'In-Session': ['Completed'],
  Completed: [],
};

// PATCH /api/appointments/:id/queue - Transition appointment queue status
router.patch('/appointments/:id/queue', (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      throw new AppError('Valid appointment ID is required.', 400);
    }

    const { queueStatus } = req.body || {};
    if (!queueStatus || !VALID_QUEUE_STATUSES.includes(queueStatus)) {
      throw new AppError(
        `Invalid queueStatus. Must be one of: ${VALID_QUEUE_STATUSES.join(', ')}.`,
        400
      );
    }

    const existing = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
    if (!existing) {
      throw new AppError('Appointment not found.', 404);
    }

    if (existing.queue_status === queueStatus) {
      throw new AppError(`Appointment is already in '${queueStatus}' status.`, 409);
    }

    const allowedNext = QUEUE_TRANSITIONS[existing.queue_status] || [];
    if (!allowedNext.includes(queueStatus)) {
      throw new AppError(
        `Invalid queue transition from '${existing.queue_status}' to '${queueStatus}'.`,
        400
      );
    }

    const result = db.prepare(
      'UPDATE appointments SET queue_status = ? WHERE id = ? AND queue_status = ?'
    ).run(queueStatus, id, existing.queue_status);

    if (result.changes === 0) {
      throw new AppError('Concurrent update conflict. Please retry.', 409);
    }

    const updated = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
    res.json({ appointment: updated });
  } catch (err) {
    next(err);
  }
});

// GET /api/reception/queue/:date - Get live check-in queue for a date
// PUT /api/reception/appointments/:id/status - Update appointment status (check-in flow)
// POST /api/reception/walkin - Quick book a walk-in appointment
// GET /api/reception/providers - List providers with today's availability

module.exports = router;