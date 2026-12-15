const express = require('express');
const router = express.Router();
const db = require('../database');
const { AppError } = require('../middleware/errorHandler');
const { isValidDate, parsePositiveInt } = require('../utils/validators');

// GET /api/provider/:id/schedule?date=YYYY-MM-DD
router.get('/:id/schedule', (req, res, next) => {
  try {
    const providerId = parsePositiveInt(req.params.id, 'provider ID');
    const { date } = req.query;

    if (!date || !isValidDate(date)) {
      throw new AppError('Valid date is required (YYYY-MM-DD)', 400);
    }

    const provider = db.prepare(
      `SELECT id, name, specialty, start_hour, end_hour, slot_duration, buffer_minutes
       FROM providers
       WHERE id = ? AND active = 1`
    ).get(providerId);

    if (!provider) {
      throw new AppError('Provider not found', 404);
    }

    const appointments = db.prepare(
      `SELECT a.id, a.booking_code, a.provider_id, a.service_id, a.client_name,
              a.client_email, a.date, a.time_slot, a.status, a.queue_status,
              a.notes, a.created_at, s.name AS service_name,
              s.duration_minutes AS service_duration
       FROM appointments a
       LEFT JOIN services s ON s.id = a.service_id
       WHERE a.provider_id = ? AND a.date = ?
       ORDER BY a.time_slot ASC, a.id ASC`
    ).all(providerId, date);

    res.json({ provider, date, appointments });
  } catch (err) {
    next(err);
  }
});

module.exports = router;