const express = require('express');
const defaultDb = require('../database');
const { isValidDate, isPastDate, requireFields, parsePositiveInt, isValidTime, isValidEmail } = require('../utils/validators');
const { AppError } = require('../middleware/errorHandler');
const { generateSlots, slotsOverlap, timeToMinutes, minutesToTime } = require('../utils/slotEngine');
const { syncCustomerFromAppointment } = require('../services/crm/sync');
const { createRequireAuth } = require('../middleware/auth.middleware');

function createClientRouter(db = defaultDb) {
  const router = express.Router();
  const requireClientAuth = createRequireAuth(db);

function isPrivilegedBookingStaff(user) {
  const roles = Array.isArray(user?.roles) ? user.roles : [String(user?.role || '').toUpperCase()];
  return roles.some(r => ['ADMIN', 'RECEPTIONIST', 'PROVIDER'].includes(r));
}

function assertAppointmentOwnership(user, appointmentEmail) {
  if (isPrivilegedBookingStaff(user)) return;
  const userEmail = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
  const apptEmail = typeof appointmentEmail === 'string' ? appointmentEmail.trim().toLowerCase() : '';
  if (!userEmail || !apptEmail || userEmail !== apptEmail) {
    throw new AppError('Forbidden: you may only access or modify your own appointments', 403);
  }
}

/**
 * Generates a unique booking code in format SS-XXXX (4 uppercase alphanumeric chars).
 * Loops until a non-colliding code is found.
 * @param {Database} db - SQLite database instance
 * @returns {string} Unique booking code (e.g., "SS-4829")
 */
function generateBookingCode(db) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excludes confusing chars: I, O, 0, 1
  const checkStmt = db.prepare('SELECT 1 FROM appointments WHERE booking_code = ?');
  const insertStmt = db.prepare('SELECT 1 FROM appointments WHERE booking_code = ?');

  while (true) {
    let code = 'SS-';
    for (let i = 0; i < 4; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const exists = checkStmt.get(code);
    if (!exists) {
      return code;
    }
  }
}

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

const joinWaitlist = db.transaction((providerId, name, email, date, priority) => {
  const provider = db.prepare('SELECT name FROM providers WHERE id = ? AND active = 1').get(providerId);
  if (!provider) throw new AppError('Provider not found', 404);

  const existing = db.prepare(
    `SELECT 1 FROM waitlist WHERE provider_id = ? AND LOWER(client_email) = LOWER(?)
     AND requested_date = ? AND status = 'Waiting'`
  ).get(providerId, email, date);
  if (existing) {
    throw new AppError('You are already on the waitlist for this provider and date', 409);
  }

  const entry = db.prepare(
    `INSERT INTO waitlist (provider_id, client_name, client_email, requested_date, priority, status)
     VALUES (?, ?, ?, ?, ?, 'Waiting') RETURNING *`
  ).get(providerId, name, email, date, priority);
  db.prepare(
    `INSERT INTO notifications (recipient, type, message, status) VALUES (?, 'Waitlist', ?, 'Sent')`
  ).run(email, `You have been added to the waitlist for ${provider.name} on ${date}.`);
  return entry;
});

router.post('/client/waitlist', requireClientAuth, (req, res, next) => {
  try {
    const body = req.body ?? {};
    requireFields(body, ['provider_id', 'client_name', 'client_email', 'requested_date']);
    const providerId = parsePositiveInt(body.provider_id, 'provider_id');
    const { requested_date: date, priority = 'Normal' } = body;
    const name = typeof body.client_name === 'string' ? body.client_name.trim() : '';
    const email = typeof body.client_email === 'string' ? body.client_email.trim() : '';
    if (!name) throw new AppError('Client name is required', 400);
    if (!isValidEmail(email)) throw new AppError('Invalid email address', 400);
    if (!isValidDate(date) || isPastDate(date)) throw new AppError('Choose today or a future date', 400);
    if (!['Normal', 'High'].includes(priority)) throw new AppError('Priority must be Normal or High', 400);

    const entry = joinWaitlist.immediate(providerId, name, email, date, priority);
    res.status(201).json({ message: 'Added to waitlist', entry });
  } catch (err) {
    next(err);
  }
});

// POST /api/appointments - Book a new appointment
router.post('/appointments', requireClientAuth, (req, res, next) => {
  try {
    const { provider_id, service_id, date, time_slot, client_name, client_email, client_phone, notes } = req.body;

    requireFields(req.body, ['provider_id', 'service_id', 'date', 'time_slot', 'client_name', 'client_email']);

    // Validate provider_id and service_id as positive integers
    let providerIdInt, serviceIdInt;
    try {
      providerIdInt = parsePositiveInt(provider_id, 'provider_id');
      serviceIdInt = parsePositiveInt(service_id, 'service_id');
    } catch {
      throw new AppError('Invalid provider_id or service_id', 400);
    }

    // Validate date format and reject past dates
    if (!isValidDate(date)) {
      throw new AppError('Invalid date format (YYYY-MM-DD)', 400);
    }
    if (isPastDate(date)) {
      throw new AppError('Cannot book appointments for past dates', 400);
    }

    // Validate time_slot format
    if (!isValidTime(time_slot)) {
      throw new AppError('Invalid time format (HH:MM)', 400);
    }

    // Validate email format
    if (!isValidEmail(client_email)) {
      throw new AppError('Invalid email format', 400);
    }

    // Verify provider exists and is active
    const provider = db.prepare('SELECT id, start_hour, end_hour, slot_duration, buffer_minutes FROM providers WHERE id = ? AND active = 1').get(providerIdInt);
    if (!provider) {
      throw new AppError('Provider not found', 404);
    }

    // Verify service exists
    const service = db.prepare('SELECT id, duration_minutes FROM services WHERE id = ?').get(serviceIdInt);
    if (!service) {
      throw new AppError('Service not found', 404);
    }

    // Check if provider is blocked on this date
    const blocked = db.prepare('SELECT reason FROM blocked_slots WHERE provider_id = ? AND date = ?').get(providerIdInt, date);
    if (blocked) {
      throw new AppError('Provider is unavailable on this date', 409);
    }

    // Get service duration for overlap checking
    const serviceDuration = service.duration_minutes;

    // Generate unique booking code
    const bookingCode = generateBookingCode(db);

    // Use a transaction for atomicity: check overlap + insert appointment + insert notification
    const createAppointment = db.transaction(() => {
      // Fetch active appointments for this provider on this date with their durations
      const activeAppointments = db.prepare(
        `SELECT a.time_slot, COALESCE(s.duration_minutes, p.slot_duration) as duration
         FROM appointments a
         JOIN providers p ON a.provider_id = p.id
         LEFT JOIN services s ON a.service_id = s.id
         WHERE a.provider_id = ? AND a.date = ? AND a.status != ?`
      ).all(providerIdInt, date, 'Cancelled');

      // Convert appointments to intervals for overlap checking
      const newStart = time_slot;
      const newEnd = minutesToTime(timeToMinutes(newStart) + serviceDuration);

      const bookedIntervals = activeAppointments.map(appt => {
        const start = appt.time_slot;
        const end = minutesToTime(timeToMinutes(start) + appt.duration);
        return { start, end };
      });

      // Check for overlap with existing appointments
      const hasOverlap = bookedIntervals.some(booked =>
        slotsOverlap(newStart, newEnd, booked.start, booked.end)
      );
      if (hasOverlap) {
        throw new AppError('This time slot is already booked', 409);
      }

      // Insert appointment with generated booking_code
      const stmt = db.prepare(
        `INSERT INTO appointments (booking_code, provider_id, service_id, date, time_slot, client_name, client_email, notes, status, queue_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Confirmed', 'Expected')`
      );

      const result = stmt.run(bookingCode, providerIdInt, serviceIdInt, date, time_slot, client_name, client_email, notes || null);

      syncCustomerFromAppointment(db, {
        clientName: client_name,
        clientEmail: client_email,
        clientPhone: client_phone || '',
        activityType: 'APPOINTMENT_BOOKED',
        appointmentId: result.lastInsertRowid,
        summary: `Booked appointment ${bookingCode} on ${date} at ${time_slot}`,
        actor: req.user?.email || 'ClientPortal',
      });

      // Insert confirmation notification
      const notifStmt = db.prepare(
        `INSERT INTO notifications (appointment_id, recipient, type, message, status)
         VALUES (?, ?, 'Confirmation', ?, 'Sent')`
      );
      const message = `Your appointment with Dr. ${db.prepare('SELECT name FROM providers WHERE id = ?').get(providerIdInt).name} on ${date} at ${time_slot} has been confirmed. Booking code: ${bookingCode}`;
      notifStmt.run(result.lastInsertRowid, client_email, message);

      return result.lastInsertRowid;
    });

    const appointmentId = createAppointment();

    // Fetch the created appointment with provider/service details
    const appointment = db.prepare(
      `SELECT a.*, p.name as provider_name, p.specialty, s.name as service_name, s.duration_minutes
       FROM appointments a
       JOIN providers p ON a.provider_id = p.id
       JOIN services s ON a.service_id = s.id
       WHERE a.id = ?`
    ).get(appointmentId);

    // Add client_phone as null since column doesn't exist in DB yet
    appointment.client_phone = null;

    res.status(201).json({ appointment });
  } catch (err) {
    next(err);
  }
});

// Register lookup before /appointments/:id so Express treats it as a literal path.
router.get('/appointments/lookup', requireClientAuth, (req, res, next) => {
  try {
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const email = typeof req.query.email === 'string' ? req.query.email.trim() : '';

    if (!code && !email) {
      throw new AppError('Provide a booking code or email to look up appointments', 400);
    }
    if (!code && !isValidEmail(email)) {
      throw new AppError('Invalid email address', 400);
    }

    const condition = code
      ? 'UPPER(a.booking_code) = UPPER(?)'
      : 'LOWER(a.client_email) = LOWER(?)';
    const rows = db.prepare(
      `SELECT a.*, p.name AS provider_name, p.specialty,
              s.name AS service_name, s.duration_minutes, s.price
       FROM appointments a
       JOIN providers p ON p.id = a.provider_id
       JOIN services s ON s.id = a.service_id
       WHERE ${condition}
       ORDER BY a.date DESC, a.time_slot DESC`
    ).all(code || email);

    const visibleRows = isPrivilegedBookingStaff(req.user)
      ? rows
      : rows.filter(r => String(r.client_email || '').trim().toLowerCase() === String(req.user.email || '').trim().toLowerCase());

    if (!isPrivilegedBookingStaff(req.user) && email && email.toLowerCase() !== String(req.user.email || '').trim().toLowerCase()) {
      throw new AppError('Forbidden: customers can only look up their own email bookings', 403);
    }

    res.json({ count: visibleRows.length, appointments: visibleRows });
  } catch (err) {
    next(err);
  }
});

// GET /api/appointments/:id - Get appointment details
router.get('/appointments/:id', requireClientAuth, (req, res, next) => {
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
    assertAppointmentOwnership(req.user, appointment.client_email);

    res.json({ appointment });
  } catch (err) {
    next(err);
  }
});

const rescheduleAppointment = db.transaction((id, date, timeSlot) => {
  const appointment = db.prepare(
    `SELECT a.*, p.name AS provider_name, s.name AS service_name,
            COALESCE(s.duration_minutes, p.slot_duration) AS duration
     FROM appointments a
     JOIN providers p ON p.id = a.provider_id
     LEFT JOIN services s ON s.id = a.service_id
     WHERE a.id = ?`
  ).get(id);

  if (!appointment) throw new AppError('Appointment not found', 404);
  if (appointment.status !== 'Confirmed') {
    throw new AppError('Only confirmed appointments can be rescheduled', 400);
  }
  if (appointment.date === date && appointment.time_slot === timeSlot) {
    throw new AppError('Appointment is already scheduled for that date and time', 400);
  }

  const blocked = db.prepare('SELECT 1 FROM blocked_slots WHERE provider_id = ? AND date = ?')
    .get(appointment.provider_id, date);
  if (blocked) throw new AppError('Provider is unavailable on the selected date', 409);

  const bookings = db.prepare(
    `SELECT a.time_slot, COALESCE(s.duration_minutes, p.slot_duration) AS duration
     FROM appointments a
     JOIN providers p ON p.id = a.provider_id
     LEFT JOIN services s ON s.id = a.service_id
     WHERE a.provider_id = ? AND a.date = ? AND a.status != 'Cancelled' AND a.id != ?`
  ).all(appointment.provider_id, date, id);

  const start = timeToMinutes(timeSlot);
  const end = start + appointment.duration;
  const conflict = bookings.some(booking => {
    const bookedStart = timeToMinutes(booking.time_slot);
    return slotsOverlap(start, end, bookedStart, bookedStart + booking.duration);
  });
  if (conflict) throw new AppError('The selected time slot is already booked', 409);

  const updated = db.prepare(
    `UPDATE appointments SET date = ?, time_slot = ?, queue_status = 'Expected'
     WHERE id = ? RETURNING *`
  ).get(date, timeSlot, id);

  const message = `Appointment ${appointment.booking_code} was rescheduled to ${date} at ${timeSlot}.`;
  db.prepare(
    `INSERT INTO notifications (appointment_id, recipient, type, message, status)
     VALUES (?, ?, 'Confirmation', ?, 'Sent')`
  ).run(id, appointment.client_email, message);

  syncCustomerFromAppointment(db, {
    clientName: appointment.client_name,
    clientEmail: appointment.client_email,
    activityType: 'APPOINTMENT_RESCHEDULED',
    appointmentId: id,
    summary: message,
    actor: 'ClientPortal',
  });

  return { ...updated, provider_name: appointment.provider_name, service_name: appointment.service_name };
});

router.patch('/appointments/:id/reschedule', requireClientAuth, (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id, 'appointment id');
    const existing = db.prepare('SELECT client_email FROM appointments WHERE id = ?').get(id);
    if (existing) assertAppointmentOwnership(req.user, existing.client_email);
    const body = req.body ?? {};
    requireFields(body, ['date', 'time_slot']);
    const { date, time_slot } = body;
    if (!isValidDate(date)) throw new AppError('Invalid date format', 400);
    if (isPastDate(date)) throw new AppError('Cannot reschedule to a past date', 400);
    if (!isValidTime(time_slot)) throw new AppError('Invalid time format', 400);

    const appointment = rescheduleAppointment.immediate(id, date, time_slot);
    res.json({ message: 'Appointment rescheduled', appointment });
  } catch (err) {
    next(err);
  }
});

const cancelAppointment = db.transaction((id, reason) => {
  const appointment = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!appointment) throw new AppError('Appointment not found', 404);
  if (appointment.status === 'Cancelled') {
    throw new AppError('Appointment is already cancelled', 400);
  }
  if (appointment.status === 'Completed') {
    throw new AppError('Completed appointments cannot be cancelled', 400);
  }
  if (appointment.status !== 'Confirmed') {
    throw new AppError('Only confirmed appointments can be cancelled', 400);
  }

  // The queue_status constraint has no Cancelled value. Preserve the last queue state.
  const notes = [appointment.notes, `Cancellation reason: ${reason}`].filter(Boolean).join('\n');
  db.prepare("UPDATE appointments SET status = 'Cancelled', notes = ? WHERE id = ?").run(notes, id);

  const message = `Appointment ${appointment.booking_code} on ${appointment.date} at ${appointment.time_slot} was cancelled. Reason: ${reason}`;
  db.prepare(
    `INSERT INTO notifications (appointment_id, recipient, type, message, status)
     VALUES (?, ?, 'Cancellation', ?, 'Sent')`
  ).run(id, appointment.client_email, message);

  syncCustomerFromAppointment(db, {
    clientName: appointment.client_name,
    clientEmail: appointment.client_email,
    activityType: 'APPOINTMENT_CANCELLED',
    appointmentId: id,
    summary: message,
    actor: 'ClientPortal',
  });

  return db.prepare(
    `SELECT a.*, p.name AS provider_name, s.name AS service_name
     FROM appointments a
     JOIN providers p ON a.provider_id = p.id
     LEFT JOIN services s ON a.service_id = s.id
     WHERE a.id = ?`
  ).get(id);
});

function handleCancellation(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id, 'appointment id');
    const existing = db.prepare('SELECT client_email FROM appointments WHERE id = ?').get(id);
    if (existing) assertAppointmentOwnership(req.user, existing.client_email);
    const reason = req.body?.reason;
    if (reason != null && typeof reason !== 'string') {
      throw new AppError('Cancellation reason must be a string', 400);
    }
    const appointment = cancelAppointment.immediate(id, reason?.trim() || 'Cancelled by client');
    res.json({ message: 'Appointment cancelled', appointment });
  } catch (err) {
    next(err);
  }
}

router.patch('/appointments/:id/cancel', requireClientAuth, handleCancellation);
router.put('/appointments/:id/cancel', requireClientAuth, handleCancellation);

  return router;
}

const defaultRouter = createClientRouter(defaultDb);
defaultRouter.createClientRouter = createClientRouter;
module.exports = defaultRouter;
