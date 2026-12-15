const express = require('express');
const router = express.Router();
const db = require('../database');
const { isValidDate } = require('../utils/validators');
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

// GET /api/reception/queue/:date - Get live check-in queue for a date
// PUT /api/reception/appointments/:id/status - Update appointment status (check-in flow)
// POST /api/reception/walkin - Quick book a walk-in appointment
// GET /api/reception/providers - List providers with today's availability

module.exports = router;