const express = require('express');
const router = express.Router();
const db = require('../database');
const { isValidDate, requireFields, parsePositiveInt } = require('../utils/validators');
const { AppError } = require('../middleware/errorHandler');
const { generateSlots, slotsOverlap, timeToMinutes, minutesToTime } = require('../utils/slotEngine');

// Client Portal Routes - Team Member: Client Team
// Mounted at: /api
// Dashboard: Client Portal (index.html)

// GET /api/providers - List all active providers with optional filters
// Query params: specialty (string), search (string - searches name/specialty)
router.get('/providers', (req, res, next) => {
  try {
    const { specialty, search } = req.query;

    let query = 'SELECT id, name, specialty, start_hour, end_hour, slot_duration, buffer_minutes FROM providers WHERE active = 1';
    const params = [];

    if (specialty) {
      query += ' AND specialty = ?';
      params.push(specialty);
    }

    if (search) {
      query += ' AND (name LIKE ? OR specialty LIKE ?)';
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm);
    }

    query += ' ORDER BY name ASC';

    const providers = db.prepare(query).all(...params);

    res.json({ providers });
  } catch (err) {
    next(err);
  }
});

// GET /api/services - List all services
router.get('/services', (req, res, next) => {
  try {
    const services = db.prepare(
      'SELECT id, name, duration_minutes, price FROM services ORDER BY id ASC'
    ).all();

    res.json({ services });
  } catch (err) {
    next(err);
  }
});

// GET /api/providers/:id/slots - Get available slots for a provider on a date
// Query params: date (required, YYYY-MM-DD)
router.get('/providers/:id/slots', (req, res, next) => {
  try {
    const providerId = parseInt(req.params.id, 10);
    const { date } = req.query;

    if (!date || !isValidDate(date)) {
      throw new AppError('Valid date is required (YYYY-MM-DD)', 400);
    }

    const provider = db.prepare('SELECT id, name, specialty, start_hour, end_hour, slot_duration FROM providers WHERE id = ? AND active = 1').get(providerId);
    if (!provider) {
      throw new AppError('Provider not found', 404);
    }

    // Get booked slots for this provider on this date
    const bookedSlots = db.prepare(
      'SELECT time_slot FROM appointments WHERE provider_id = ? AND date = ? AND status != ?'
    ).all(providerId, date, 'Cancelled');

    const bookedTimes = new Set(bookedSlots.map(s => s.time_slot));

    // Generate all possible slots for the day based on provider hours and slot duration
    const slots = [];
    const [startHour, startMin] = provider.start_hour.split(':').map(Number);
    const [endHour, endMin] = provider.end_hour.split(':').map(Number);

    let currentMinutes = startHour * 60 + startMin;
    const endMinutes = endHour * 60 + endMin;
    const slotDuration = provider.slot_duration;

    while (currentMinutes + slotDuration <= endMinutes) {
      const hours = Math.floor(currentMinutes / 60).toString().padStart(2, '0');
      const minutes = (currentMinutes % 60).toString().padStart(2, '0');
      const timeSlot = `${hours}:${minutes}`;

      slots.push({
        time: timeSlot,
        label: `${hours}:${minutes}`,
        available: !bookedTimes.has(timeSlot)
      });

      currentMinutes += slotDuration;
    }

    res.json({ provider: { id: provider.id, name: provider.name, specialty: provider.specialty }, date, slots });
  } catch (err) {
    next(err);
  }
});

// GET /api/slots - Get available slots for a provider on a date with optional service duration
// Query params: providerId (required), date (required, YYYY-MM-DD), serviceId (optional)
router.get('/slots', (req, res, next) => {
  try {
    const { providerId, date, serviceId } = req.query;

    // Validate required parameters
    let providerIdInt;
    try {
      providerIdInt = parsePositiveInt(providerId, 'providerId');
    } catch {
      throw new AppError('Valid providerId is required', 400);
    }

    if (!date || !isValidDate(date)) {
      throw new AppError('Valid date is required (YYYY-MM-DD)', 400);
    }

    let serviceIdInt = null;
    if (serviceId) {
      try {
        serviceIdInt = parsePositiveInt(serviceId, 'serviceId');
      } catch {
        throw new AppError('Invalid serviceId', 400);
      }
    }

    // Fetch the active provider
    const provider = db.prepare(
      'SELECT id, name, specialty, start_hour, end_hour, slot_duration, buffer_minutes FROM providers WHERE id = ? AND active = 1'
    ).get(providerIdInt);

    if (!provider) {
      throw new AppError('Provider not found', 404);
    }

    // Check if provider is blocked on this date
    const blocked = db.prepare(
      'SELECT reason FROM blocked_slots WHERE provider_id = ? AND date = ?'
    ).get(providerIdInt, date);

    if (blocked) {
      return res.json({
        providerId: provider.id,
        date,
        isBlocked: true,
        blockReason: blocked.reason,
        availableCount: 0,
        totalCount: 0,
        slots: [],
      });
    }

    // Get service duration if serviceId provided
    let serviceDuration = null;
    if (serviceIdInt) {
      const service = db.prepare('SELECT duration_minutes FROM services WHERE id = ?').get(serviceIdInt);
      if (!service) {
        throw new AppError('Service not found', 404);
      }
      serviceDuration = service.duration_minutes;
    }

    // Generate candidate slots using slotEngine
    const candidateSlots = generateSlots({
      startHour: provider.start_hour,
      endHour: provider.end_hour,
      slotDuration: provider.slot_duration,
      bufferMinutes: provider.buffer_minutes,
      serviceDuration,
    });

    // Fetch active appointments for this provider on this date, joined with services to get duration
    const activeAppointments = db.prepare(
      `SELECT a.time_slot, COALESCE(s.duration_minutes, p.slot_duration) as duration
       FROM appointments a
       JOIN providers p ON a.provider_id = p.id
       LEFT JOIN services s ON a.service_id = s.id
       WHERE a.provider_id = ? AND a.date = ? AND a.status != ?`
    ).all(providerIdInt, date, 'Cancelled');

    // Convert appointments to intervals for overlap checking
    const bookedIntervals = activeAppointments.map(appt => {
      const start = appt.time_slot;
      const endMinutes = timeToMinutes(start) + appt.duration;
      const end = minutesToTime(endMinutes);
      return { start, end };
    });

    // Mark each candidate slot as available or booked
    const slots = candidateSlots.map(slot => {
      const isBooked = bookedIntervals.some(booked =>
        slotsOverlap(slot.start, slot.end, booked.start, booked.end)
      );
      return {
        start: slot.start,
        end: slot.end,
        duration: slot.duration,
        available: !isBooked,
      };
    });

    const availableCount = slots.filter(s => s.available).length;
    const totalCount = slots.length;

    res.json({
      providerId: provider.id,
      date,
      isBlocked: false,
      blockReason: null,
      availableCount,
      totalCount,
      slots,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/appointments - Book a new appointment
router.post('/appointments', (req, res, next) => {
  try {
    const { provider_id, service_id, date, time_slot, client_name, client_email, client_phone, notes } = req.body;

    requireFields(req.body, ['provider_id', 'service_id', 'date', 'time_slot', 'client_name', 'client_email']);

    if (!isValidDate(date)) {
      throw new AppError('Invalid date format (YYYY-MM-DD)', 400);
    }

    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time_slot)) {
      throw new AppError('Invalid time format (HH:MM)', 400);
    }

    if (!isValidEmail(client_email)) {
      throw new AppError('Invalid email format', 400);
    }

    // Check provider exists and is active
    const provider = db.prepare('SELECT id FROM providers WHERE id = ? AND active = 1').get(provider_id);
    if (!provider) {
      throw new AppError('Provider not found', 404);
    }

    // Check service exists
    const service = db.prepare('SELECT id FROM services WHERE id = ?').get(service_id);
    if (!service) {
      throw new AppError('Service not found', 404);
    }

    // Check for blocked slot
    const blocked = db.prepare('SELECT 1 FROM blocked_slots WHERE provider_id = ? AND date = ? AND time_slot = ?').get(provider_id, date, time_slot);
    if (blocked) {
      throw new AppError('This time slot is not available', 409);
    }

    // Insert appointment - will fail with UNIQUE constraint if double-booked
    const stmt = db.prepare(
      `INSERT INTO appointments (provider_id, service_id, date, time_slot, client_name, client_email, client_phone, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled')`
    );

    const result = stmt.run(provider_id, service_id, date, time_slot, client_name, client_email, client_phone || null, notes || null);

    // Fetch the created appointment with provider/service details
    const appointment = db.prepare(
      `SELECT a.*, p.name as provider_name, p.specialty, s.name as service_name
       FROM appointments a
       JOIN providers p ON a.provider_id = p.id
       JOIN services s ON a.service_id = s.id
       WHERE a.id = ?`
    ).get(result.lastInsertRowid);

    res.status(201).json({ appointment });
  } catch (err) {
    next(err);
  }
});

// GET /api/appointments/:id - Get appointment details
router.get('/appointments/:id', (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) throw new AppError('Invalid appointment ID', 400);

    const appointment = db.prepare(
      `SELECT a.*, p.name as provider_name, p.specialty, s.name as service_name, s.duration_minutes
       FROM appointments a
       JOIN providers p ON a.provider_id = p.id
       JOIN services s ON a.service_id = s.id
       WHERE a.id = ?`
    ).get(id);

    if (!appointment) {
      throw new AppError('Appointment not found', 404);
    }

    res.json({ appointment });
  } catch (err) {
    next(err);
  }
});

// PUT /api/appointments/:id/cancel - Cancel an appointment
router.put('/appointments/:id/cancel', (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) throw new AppError('Invalid appointment ID', 400);

    const appointment = db.prepare('SELECT id, status FROM appointments WHERE id = ?').get(id);
    if (!appointment) {
      throw new AppError('Appointment not found', 404);
    }

    if (appointment.status === 'Cancelled') {
      throw new AppError('Appointment already cancelled', 400);
    }

    db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run('Cancelled', id);

    const updated = db.prepare(
      `SELECT a.*, p.name as provider_name, s.name as service_name
       FROM appointments a
       JOIN providers p ON a.provider_id = p.id
       JOIN services s ON a.service_id = s.id
       WHERE a.id = ?`
    ).get(id);

    res.json({ appointment: updated });
  } catch (err) {
    next(err);
  }
});

module.exports = router;