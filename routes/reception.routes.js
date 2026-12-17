const express = require('express');
const defaultDb = require('../database');
const { isValidDate, isPastDate, isValidTime, isValidEmail, parsePositiveInt } = require('../utils/validators');
const { generateSlots, slotsOverlap, timeToMinutes, minutesToTime } = require('../utils/slotEngine');
const { AppError } = require('../middleware/errorHandler');
const { syncCustomerFromAppointment } = require('../services/crm/sync');

function createReceptionRouter(db = defaultDb) {
  const router = express.Router();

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
    if (existing.status === 'Cancelled') {
      throw new AppError('Cannot transition queue status of a cancelled appointment.', 400);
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

    const nextApptStatus = queueStatus === 'Completed' && existing.status === 'Confirmed'
      ? 'Completed'
      : existing.status;

    const result = db.prepare(
      'UPDATE appointments SET queue_status = ?, status = ? WHERE id = ? AND queue_status = ?'
    ).run(queueStatus, nextApptStatus, id, existing.queue_status);

    if (result.changes === 0) {
      throw new AppError('Concurrent update conflict. Please retry.', 409);
    }

    if (existing.client_email) {
      syncCustomerFromAppointment(db, {
        clientName: existing.client_name,
        clientEmail: existing.client_email,
        activityType: nextApptStatus === 'Completed' ? 'APPOINTMENT_COMPLETED' : 'QUEUE_UPDATED',
        appointmentId: id,
        summary: `Appointment ${existing.booking_code} queue moved to ${queueStatus}${nextApptStatus !== existing.status ? ` (status: ${nextApptStatus})` : ''}`,
        actor: req.user?.email || 'Reception',
      });
    }

    const updated = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
    res.json({ appointment: updated });
  } catch (err) {
    next(err);
  }
});

function generateBookingCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const checkStmt = db.prepare('SELECT 1 FROM appointments WHERE booking_code = ?');
  for (let attempt = 0; attempt < 10; attempt++) {
    let code = 'SS-';
    for (let i = 0; i < 5; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    if (!checkStmt.get(code)) return code;
  }
  return `SS-${Date.now().toString(36).toUpperCase().slice(-5)}`;
}

// POST /api/reception/walk-in - Quick book a walk-in appointment with auto provider assignment
router.post('/walk-in', (req, res, next) => {
  try {
    const {
      client_name,
      client_phone,
      client_email,
      service_id,
      date,
      time_slot,
      provider_id,
      notes,
    } = req.body || {};

    if (!client_name || typeof client_name !== 'string' || !client_name.trim()) {
      throw new AppError('client_name is required.', 400);
    }

    const serviceIdInt = parsePositiveInt(service_id);
    if (!serviceIdInt) {
      throw new AppError('Valid service_id is required.', 400);
    }

    if (!isValidDate(date)) {
      throw new AppError('Valid date (YYYY-MM-DD) is required.', 400);
    }
    if (isPastDate(date)) {
      throw new AppError('Cannot book walk-in appointments for past dates.', 400);
    }

    if (client_email && !isValidEmail(client_email)) {
      throw new AppError('Invalid client_email format.', 400);
    }

    if (client_phone && !/^\+?[0-9\s\-()]{7,20}$/.test(String(client_phone).trim())) {
      throw new AppError('Invalid client_phone format.', 400);
    }

    if (time_slot && !isValidTime(time_slot)) {
      throw new AppError('Invalid time_slot format (HH:MM).', 400);
    }

    let preferredProviderId = null;
    if (provider_id !== undefined && provider_id !== null && provider_id !== '') {
      preferredProviderId = parsePositiveInt(provider_id);
      if (!preferredProviderId) {
        throw new AppError('Invalid provider_id.', 400);
      }
    }

    const service = db
      .prepare('SELECT id, name, duration_minutes, price FROM services WHERE id = ?')
      .get(serviceIdInt);
    if (!service) {
      throw new AppError('Service not found.', 404);
    }

    let candidateProviders = [];
    if (preferredProviderId) {
      const preferred = db
        .prepare('SELECT id, name, specialty, start_hour, end_hour, slot_duration, buffer_minutes FROM providers WHERE id = ? AND active = 1')
        .get(preferredProviderId);
      if (!preferred) {
        throw new AppError('Preferred provider not found or inactive.', 404);
      }
      candidateProviders = [preferred];
    } else {
      candidateProviders = db
        .prepare('SELECT id, name, specialty, start_hour, end_hour, slot_duration, buffer_minutes FROM providers WHERE active = 1 ORDER BY id ASC')
        .all();
    }

    if (candidateProviders.length === 0) {
      throw new AppError('No active providers available.', 409);
    }

    let assignedProvider = null;
    let assignedSlot = null;

    for (const provider of candidateProviders) {
      const blocked = db
        .prepare('SELECT 1 FROM blocked_slots WHERE provider_id = ? AND date = ?')
        .get(provider.id, date);
      if (blocked) continue;

      const slots = generateSlots({
        startHour: provider.start_hour,
        endHour: provider.end_hour,
        slotDuration: service.duration_minutes,
        bufferMinutes: provider.buffer_minutes,
      });

      const existingAppts = db
        .prepare(
          `SELECT a.time_slot, COALESCE(s.duration_minutes, ?) AS duration_minutes
           FROM appointments a
           LEFT JOIN services s ON a.service_id = s.id
           WHERE a.provider_id = ? AND a.date = ? AND a.status != 'Cancelled'`
        )
        .all(provider.slot_duration, provider.id, date);

      const availableSlots = slots.filter((slot) => {
        const slotStartMin = timeToMinutes(slot.start);
        const slotEndMin = slotStartMin + service.duration_minutes;
        return !existingAppts.some((appt) => {
          const apptStartMin = timeToMinutes(appt.time_slot);
          const apptEndMin = apptStartMin + appt.duration_minutes + (provider.buffer_minutes || 0);
          return slotsOverlap(slotStartMin, slotEndMin, apptStartMin, apptEndMin);
        });
      });

      if (time_slot) {
        const match = availableSlots.find((s) => s.start === time_slot);
        if (match) {
          assignedProvider = provider;
          assignedSlot = match.start;
          break;
        }
      } else if (availableSlots.length > 0) {
        assignedProvider = provider;
        assignedSlot = availableSlots[0].start;
        break;
      }
    }

    if (!assignedProvider || !assignedSlot) {
      throw new AppError('No available provider or time slot for the requested date.', 409);
    }

    const createWalkIn = db.transaction(() => {
      const bookingCode = generateBookingCode();
      const noteParts = [];
      if (client_phone) noteParts.push(`Phone: ${String(client_phone).trim()}`);
      if (notes) noteParts.push(String(notes).trim());
      const requestedQueue = ['Expected', 'Waiting', 'In-Session'].includes(req.body?.queue_status)
        ? req.body.queue_status
        : 'Waiting';

      const info = db
        .prepare(
          `INSERT INTO appointments
            (booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status, queue_status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Confirmed', ?, ?)`
        )
        .run(
          bookingCode,
          assignedProvider.id,
          service.id,
          client_name.trim(),
          client_email ? client_email.trim() : '',
          date,
          assignedSlot,
          requestedQueue,
          noteParts.join(' | ')
        );

      if (client_email) {
        syncCustomerFromAppointment(db, {
          clientName: client_name.trim(),
          clientEmail: client_email.trim(),
          clientPhone: client_phone || '',
          activityType: 'WALK_IN_BOOKED',
          appointmentId: info.lastInsertRowid,
          summary: `Walk-in booking ${bookingCode} with ${assignedProvider.name} on ${date} at ${assignedSlot}`,
          actor: req.user?.email || 'Reception',
        });
      }

      return db.prepare('SELECT * FROM appointments WHERE id = ?').get(info.lastInsertRowid);
    });

    const appointment = createWalkIn();

    res.status(201).json({
      appointment,
      provider: {
        id: assignedProvider.id,
        name: assignedProvider.name,
        specialty: assignedProvider.specialty,
      },
      service,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/reception/queue/:date - Get live check-in queue for a date
// PUT /api/reception/appointments/:id/status - Update appointment status (check-in flow)
// POST /api/reception/walkin - Quick book a walk-in appointment
// GET /api/reception/providers - List providers with today's availability

  return router;
}

const defaultRouter = createReceptionRouter(defaultDb);
defaultRouter.createReceptionRouter = createReceptionRouter;
module.exports = defaultRouter;