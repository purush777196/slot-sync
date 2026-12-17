const express = require('express');
const defaultDb = require('../database');
const { AppError } = require('../middleware/errorHandler');
const { isValidDate, isPastDate, isValidTime, parsePositiveInt, requireFields } = require('../utils/validators');
const { timeToMinutes, generateSlots, slotsOverlap } = require('../utils/slotEngine');
const { syncCustomerFromAppointment } = require('../services/crm/sync');

function createProviderRouter(db = defaultDb) {
  const router = express.Router();

// Enforce provider-specific resource restriction when caller is a PROVIDER with a linked providerId
router.use((req, res, next) => {
  if (!req.user) return next();
  const roles = Array.isArray(req.user.roles) ? req.user.roles : [String(req.user.role || '').toUpperCase()];
  if (roles.includes('ADMIN') || !roles.includes('PROVIDER') || !req.user.providerId) {
    return next();
  }

  const assignedId = Number(req.user.providerId);
  const pathMatch = req.path.match(/^\/(\d+)(\/|$)/);
  if (pathMatch && Number(pathMatch[1]) !== assignedId) {
    return res.status(403).json({
      error: 'Forbidden: providers can only access their own schedule and stats.',
      code: 'FORBIDDEN',
    });
  }
  if (req.query.providerId !== undefined && Number(req.query.providerId) !== assignedId) {
    return res.status(403).json({
      error: 'Forbidden: providers can only query their own appointments.',
      code: 'FORBIDDEN',
    });
  }
  const apptMatch = req.path.match(/^\/appointments\/(\d+)\//);
  if (apptMatch) {
    const appt = db.prepare('SELECT provider_id FROM appointments WHERE id = ?').get(Number(apptMatch[1]));
    if (appt && Number(appt.provider_id) !== assignedId) {
      return res.status(403).json({
        error: 'Forbidden: providers can only modify their own appointments.',
        code: 'FORBIDDEN',
      });
    }
  }
  return next();
});

router.get('/:id/waitlist', (req, res, next) => {
  try {
    const providerId = parsePositiveInt(req.params.id, 'provider id');
    const { date = '', status = 'Waiting' } = req.query;
    if (date !== '' && !isValidDate(date)) throw new AppError('Invalid date (YYYY-MM-DD)', 400);
    if (!['Waiting', 'Promoted', 'Removed', 'all'].includes(status)) {
      throw new AppError('Invalid waitlist status', 400);
    }
    if (!db.prepare('SELECT 1 FROM providers WHERE id = ?').get(providerId)) {
      throw new AppError('Provider not found', 404);
    }

    const filters = ['provider_id = ?'];
    const params = [providerId];
    if (date) {
      filters.push('requested_date = ?');
      params.push(date);
    }
    if (status !== 'all') {
      filters.push('status = ?');
      params.push(status);
    }
    const waitlist = db.prepare(
      `SELECT * FROM waitlist WHERE ${filters.join(' AND ')}
       ORDER BY requested_date ASC, CASE WHEN priority = 'High' THEN 0 ELSE 1 END ASC, id ASC`
    ).all(...params);
    res.json({ providerId, count: waitlist.length, waitlist });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/slot-preview', (req, res, next) => {
  try {
    const providerId = parsePositiveInt(req.params.id, 'provider id');
    const { date = db.prepare("SELECT date('now', 'localtime')").pluck().get(), serviceId = '' } = req.query;
    if (!isValidDate(date)) throw new AppError('Invalid date (YYYY-MM-DD)', 400);
    const serviceKey = serviceId === '' ? null : parsePositiveInt(serviceId, 'serviceId');
    const provider = db.prepare(
      'SELECT start_hour, end_hour, slot_duration, buffer_minutes FROM providers WHERE id = ?'
    ).get(providerId);
    if (!provider) throw new AppError('Provider not found', 404);

    let serviceDuration = null;
    if (serviceKey) {
      const service = db.prepare('SELECT duration_minutes FROM services WHERE id = ?').get(serviceKey);
      if (!service) throw new AppError('Service not found', 404);
      serviceDuration = service.duration_minutes;
    }

    const block = db.prepare('SELECT reason FROM blocked_slots WHERE provider_id = ? AND date = ?')
      .get(providerId, date);
    if (block) {
      return res.json({
        providerId, date, isBlocked: true, blockReason: block.reason,
        openCount: 0, bookedCount: 0, totalCount: 0, slots: []
      });
    }

    const candidates = generateSlots({
      startHour: provider.start_hour,
      endHour: provider.end_hour,
      slotDuration: provider.slot_duration,
      bufferMinutes: provider.buffer_minutes,
      serviceDuration
    });
    const bookings = db.prepare(
      `SELECT a.time_slot, a.booking_code, a.client_name, a.status, s.name AS service_name, s.duration_minutes
       FROM appointments a LEFT JOIN services s ON s.id = a.service_id
       WHERE a.provider_id = ? AND a.date = ? AND a.status != 'Cancelled'
       ORDER BY a.time_slot`
    ).all(providerId, date).map(({ time_slot, duration_minutes, ...summary }) => {
      const start = timeToMinutes(time_slot);
      return { start, end: start + (duration_minutes ?? provider.slot_duration), summary };
    });

    const slots = candidates.map(({ start, end, duration }) => {
      const booking = bookings.find(b => slotsOverlap(start, end, b.start, b.end));
      return { start, end, duration, available: !booking, bookingSummary: booking?.summary };
    });
    const openCount = slots.filter(slot => slot.available).length;
    res.json({
      providerId, date, isBlocked: false, blockReason: null,
      openCount, bookedCount: slots.length - openCount, totalCount: slots.length, slots
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/week-summary', (req, res, next) => {
  try {
    const providerId = parsePositiveInt(req.params.id, 'provider id');
    const { startDate = db.prepare("SELECT date('now', 'localtime')").pluck().get() } = req.query;
    if (!isValidDate(startDate) || startDate > '9999-12-25') {
      throw new AppError('Invalid start date for a seven-day period', 400);
    }
    if (!db.prepare('SELECT 1 FROM providers WHERE id = ?').get(providerId)) {
      throw new AppError('Provider not found', 404);
    }

    // Advance calendar dates in UTC so daylight-saving changes cannot skip a day.
    const cursor = new Date(startDate + 'T00:00:00Z');
    const dates = Array.from({ length: 7 }, () => {
      const date = cursor.toISOString().slice(0, 10);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      return date;
    });
    const endDate = dates[6];
    const bookings = db.prepare(
      `SELECT date, COUNT(*) AS booking_count FROM appointments
       WHERE provider_id = ? AND date BETWEEN ? AND ? AND status != 'Cancelled'
       GROUP BY date`
    ).all(providerId, startDate, endDate);
    const blocks = db.prepare(
      'SELECT date, reason FROM blocked_slots WHERE provider_id = ? AND date BETWEEN ? AND ?'
    ).all(providerId, startDate, endDate);

    const counts = new Map(bookings.map(row => [row.date, row.booking_count]));
    const reasons = new Map(blocks.map(row => [row.date, row.reason]));
    const days = dates.map(date => ({
      date,
      bookingCount: counts.get(date) ?? 0,
      isBlocked: reasons.has(date),
      blockReason: reasons.get(date) ?? null
    }));
    res.json({ providerId, startDate, days });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/stats', (req, res, next) => {
  try {
    const providerId = parsePositiveInt(req.params.id, 'provider id');
    const { date = db.prepare("SELECT date('now', 'localtime')").pluck().get() } = req.query;
    if (!isValidDate(date)) throw new AppError('Invalid date (YYYY-MM-DD)', 400);

    const provider = db.prepare(
      'SELECT start_hour, end_hour, slot_duration, buffer_minutes FROM providers WHERE id = ?'
    ).get(providerId);
    if (!provider) throw new AppError('Provider not found', 404);

    const isBlocked = Boolean(db.prepare(
      'SELECT 1 FROM blocked_slots WHERE provider_id = ? AND date = ?'
    ).get(providerId, date));
    const totalCapacitySlots = isBlocked ? 0 : generateSlots({
      startHour: provider.start_hour,
      endHour: provider.end_hour,
      slotDuration: provider.slot_duration,
      bufferMinutes: provider.buffer_minutes
    }).length;

    const daily = db.prepare(
      `SELECT COUNT(*) FILTER (WHERE a.status = 'Confirmed') AS confirmedCount,
              COUNT(*) FILTER (WHERE a.status = 'Completed') AS completedCount,
              COUNT(*) FILTER (WHERE a.status = 'Cancelled') AS cancelledCount,
              COALESCE(SUM(s.price) FILTER (WHERE a.status IN ('Confirmed', 'Completed')), 0) AS estimatedRevenue
       FROM appointments a LEFT JOIN services s ON s.id = a.service_id
       WHERE a.provider_id = ? AND a.date = ?`
    ).get(providerId, date);
    const totalActive = daily.confirmedCount + daily.completedCount;
    const utilizationPercent = totalCapacitySlots > 0
      ? Math.min(100, Math.round((totalActive / totalCapacitySlots) * 100)) : 0;
    const upcomingWeekCount = db.prepare(
      `SELECT COUNT(*) FROM appointments WHERE provider_id = ? AND status = 'Confirmed'
       AND date >= ? AND date <= date(?, '+7 days')`
    ).pluck().get(providerId, date, date);

    res.json({
      providerId, date, isBlocked,
      stats: { ...daily, totalActive, totalCapacitySlots, utilizationPercent, upcomingWeekCount }
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/schedule', (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id, 'provider id');
    const body = req.body ?? {};
    requireFields(body, ['start_hour', 'end_hour', 'slot_duration', 'buffer_minutes']);
    const { start_hour, end_hour, slot_duration, buffer_minutes } = body;
    if (!isValidTime(start_hour) || !isValidTime(end_hour) ||
        timeToMinutes(start_hour) >= timeToMinutes(end_hour)) {
      throw new AppError('Start hour must be earlier than end hour', 400);
    }
    if (!Number.isInteger(slot_duration) || slot_duration < 10 || slot_duration > 240) {
      throw new AppError('Slot duration must be an integer between 10 and 240 minutes', 400);
    }
    if (!Number.isInteger(buffer_minutes) || buffer_minutes < 0 || buffer_minutes > 120) {
      throw new AppError('Buffer must be an integer between 0 and 120 minutes', 400);
    }

    const provider = db.prepare(
      `UPDATE providers SET start_hour = ?, end_hour = ?, slot_duration = ?, buffer_minutes = ?
       WHERE id = ? RETURNING *`
    ).get(start_hour, end_hour, slot_duration, buffer_minutes, id);
    if (!provider) throw new AppError('Provider not found', 404);
    res.json({ message: 'Schedule settings updated', provider });
  } catch (err) {
    next(err);
  }
});

// Accept dashboard labels and the stored queue values used by reception.
const queueStates = new Map([
  ['Expected', 'Expected'],
  ['Checked In', 'Waiting'],
  ['In Session', 'In-Session'],
  ['Done', 'Completed']
]);
const storedQueueStates = new Set(queueStates.values());

function getRoster(providerId, { date = '', status = '', queueStatus = 'all', search = '' }) {
  if (date !== '' && !isValidDate(date)) {
    throw new AppError('Invalid date (YYYY-MM-DD)', 400);
  }
  if (!['', 'all', 'Confirmed', 'Completed', 'Cancelled'].includes(status)) {
    throw new AppError('Invalid appointment status', 400);
  }
  if (queueStatus !== 'all' && !storedQueueStates.has(queueStatus)) {
    throw new AppError('Invalid queue status', 400);
  }
  if (typeof search !== 'string') throw new AppError('Search must be a string', 400);

  const provider = db.prepare(
    `SELECT id, name, specialty, start_hour, end_hour, slot_duration, buffer_minutes
     FROM providers WHERE id = ?`
  ).get(providerId);
  if (!provider) throw new AppError('Provider not found', 404);

  const filters = ['a.provider_id = ?'];
  const params = [providerId];
  if (date) {
    filters.push('a.date = ?');
    params.push(date);
  }
  if (status && status !== 'all') {
    filters.push('a.status = ?');
    params.push(status);
  }
  if (queueStatus !== 'all') {
    filters.push('a.queue_status = ?');
    params.push(queueStatus);
  }
  if (search.trim()) {
    // Treat LIKE wildcards as literal characters in names and email addresses.
    const term = search.trim().replace(/[!%_]/g, '!$&');
    filters.push(`(a.client_name LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
                OR a.client_email LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
                OR a.booking_code LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE)`);
    params.push(term, term, term);
  }

  const appointments = db.prepare(
    `SELECT a.*, s.name AS service_name, s.duration_minutes, s.price
     FROM appointments a
     LEFT JOIN services s ON s.id = a.service_id
     WHERE ${filters.join(' AND ')}
     ORDER BY a.date ASC, a.time_slot ASC, a.id ASC`
  ).all(...params);
  return { provider, appointments };
}

function csvField(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

router.get('/:id/export', (req, res, next) => {
  try {
    const providerId = parsePositiveInt(req.params.id, 'provider id');
    const { date, status } = req.query;
    const { provider, appointments } = getRoster(providerId, { date, status });
    const header = 'Booking Code,Date,Time Slot,Client Name,Client Email,Service,Duration (mins),Price,Status,Queue Status,Notes';
    const rows = appointments.map(a => [
      a.booking_code, a.date, a.time_slot, a.client_name, a.client_email, a.service_name,
      a.duration_minutes, a.price, a.status, a.queue_status, a.notes
    ].map(csvField).join(','));

    res.attachment(`slotsync-provider-${provider.id}-${date || 'all'}.csv`);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Cache-Control', 'no-store');
    res.send([header, ...rows].join('\r\n') + '\r\n');
  } catch (err) {
    next(err);
  }
});

router.get('/appointments', (req, res, next) => {
  try {
    const providerId = parsePositiveInt(req.query.providerId, 'providerId');
    const { provider, appointments } = getRoster(providerId, req.query);
    res.json({ provider, count: appointments.length, appointments });
  } catch (err) {
    next(err);
  }
});

const updateQueueStatus = db.transaction((id, state) => {
  const appointment = db.prepare('SELECT status FROM appointments WHERE id = ?').get(id);
  if (!appointment) throw new AppError('Appointment not found', 404);
  if (appointment.status === 'Cancelled') {
    throw new AppError('Cannot update queue status of a cancelled appointment', 400);
  }

  const status = state === 'Completed' && appointment.status === 'Confirmed'
    ? 'Completed' : appointment.status;
  db.prepare('UPDATE appointments SET queue_status = ?, status = ? WHERE id = ?')
    .run(state, status, id);
  const full = db.prepare(
    `SELECT a.*, s.name AS service_name, s.duration_minutes, s.price
     FROM appointments a LEFT JOIN services s ON s.id = a.service_id
     WHERE a.id = ?`
  ).get(id);
  if (full?.client_email && status !== appointment.status) {
    syncCustomerFromAppointment(db, {
      clientName: full.client_name,
      clientEmail: full.client_email,
      activityType: `APPOINTMENT_${status.toUpperCase()}`,
      appointmentId: id,
      summary: `Appointment ${full.booking_code} marked ${status} by provider`,
      actor: 'Provider',
    });
  }
  return full;
});

router.patch('/appointments/:id/queue-status', (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id, 'appointment id');
    const requested = req.body?.queue_status;
    const state = queueStates.get(requested) ?? requested;
    if (!storedQueueStates.has(state)) throw new AppError('Invalid queue_status value', 400);
    const appointment = updateQueueStatus.immediate(id, state);
    res.json({ message: `Queue status updated to ${requested}`, appointment });
  } catch (err) {
    next(err);
  }
});

const updateStatus = db.transaction((id, status, notes, reason) => {
  const appointment = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!appointment) throw new AppError('Appointment not found', 404);
  if (appointment.status !== 'Confirmed') {
    throw new AppError(`Cannot update an appointment that is already ${appointment.status}`, 400);
  }

  // Cancellation has no matching queue state, so retain the last valid one.
  const queueStatus = status === 'Completed' ? 'Completed' : appointment.queue_status;
  const updatedNotes = [appointment.notes, notes, reason].filter(Boolean).join('\n');
  db.prepare('UPDATE appointments SET status = ?, queue_status = ?, notes = ? WHERE id = ?')
    .run(status, queueStatus, updatedNotes, id);

  if (status === 'Cancelled') {
    const message = `Appointment ${appointment.booking_code} on ${appointment.date} at ${appointment.time_slot} was cancelled by the provider.`;
    db.prepare(
      `INSERT INTO notifications (appointment_id, recipient, type, message, status)
       VALUES (?, ?, 'Cancellation', ?, 'Sent')`
    ).run(id, appointment.client_email, message);
  }

  if (appointment.client_email) {
    syncCustomerFromAppointment(db, {
      clientName: appointment.client_name,
      clientEmail: appointment.client_email,
      activityType: `APPOINTMENT_${status.toUpperCase()}`,
      appointmentId: id,
      summary: `Appointment ${appointment.booking_code} marked ${status} by provider`,
      actor: 'Provider',
    });
  }

  return db.prepare(
    `SELECT a.*, s.name AS service_name FROM appointments a
     LEFT JOIN services s ON s.id = a.service_id WHERE a.id = ?`
  ).get(id);
});

const saveSessionNotes = db.transaction((id, notes) => {
  const result = db.prepare('UPDATE appointments SET notes = ? WHERE id = ?').run(notes, id);
  if (!result.changes) throw new AppError('Appointment not found', 404);
  return db.prepare(
    `SELECT a.*, s.name AS service_name, s.duration_minutes, s.price
     FROM appointments a LEFT JOIN services s ON s.id = a.service_id
     WHERE a.id = ?`
  ).get(id);
});

router.patch('/appointments/:id/notes', (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id, 'appointment id');
    if (typeof req.body?.notes !== 'string') throw new AppError('Notes must be a string', 400);
    const notes = req.body.notes.trim();
    if (notes.length > 1000) throw new AppError('Notes cannot exceed 1000 characters', 400);
    const appointment = saveSessionNotes.immediate(id, notes);
    res.json({ message: 'Session notes saved', appointment });
  } catch (err) {
    next(err);
  }
});

router.patch('/appointments/:id/status', (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id, 'appointment id');
    const { status, notes = '', reason = '' } = req.body ?? {};
    if (status !== 'Completed' && status !== 'Cancelled') {
      throw new AppError("Status must be 'Completed' or 'Cancelled'", 400);
    }
    if (typeof notes !== 'string' || typeof reason !== 'string') {
      throw new AppError('Notes and reason must be text', 400);
    }
    const appointment = updateStatus.immediate(id, status, notes.trim(), reason.trim());
    res.json({ message: `Appointment marked as ${status}`, appointment });
  } catch (err) {
    next(err);
  }
});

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

// GET /api/provider/:id/blocked-slots - List blocked time-off dates for a provider
router.get('/:id/blocked-slots', (req, res, next) => {
  try {
    const providerId = parsePositiveInt(req.params.id, 'provider id');
    if (!db.prepare('SELECT 1 FROM providers WHERE id = ?').get(providerId)) {
      throw new AppError('Provider not found', 404);
    }
    const blockedSlots = db.prepare(`
      SELECT id, provider_id, date, reason, created_at
      FROM blocked_slots
      WHERE provider_id = ?
      ORDER BY date ASC, id ASC
    `).all(providerId);
    res.json({ providerId, blockedSlots });
  } catch (err) {
    next(err);
  }
});

// POST /api/provider/:id/blocked-slots - Block a date in SQLite blocked_slots
router.post('/:id/blocked-slots', (req, res, next) => {
  try {
    const providerId = parsePositiveInt(req.params.id, 'provider id');
    if (!db.prepare('SELECT 1 FROM providers WHERE id = ?').get(providerId)) {
      throw new AppError('Provider not found', 404);
    }
    const body = req.body || {};
    requireFields(body, ['date']);
    const date = String(body.date).trim();
    if (!isValidDate(date)) throw new AppError('Invalid date format (YYYY-MM-DD)', 400);
    if (isPastDate(date)) throw new AppError('Cannot block past dates', 400);

    const existing = db.prepare('SELECT id FROM blocked_slots WHERE provider_id = ? AND date = ?').get(providerId, date);
    if (existing) {
      throw new AppError('This date is already blocked for the selected provider', 409);
    }

    const typeLabel = typeof body.type === 'string' && body.type.trim() ? `[${body.type.trim()}] ` : '';
    const reason = typeof body.reason === 'string' && body.reason.trim()
      ? `${typeLabel}${body.reason.trim()}`.slice(0, 200)
      : `${typeLabel}Time Off`;

    const info = db.prepare(`
      INSERT INTO blocked_slots (provider_id, date, reason)
      VALUES (?, ?, ?)
    `).run(providerId, date, reason);

    const blockedSlot = db.prepare('SELECT * FROM blocked_slots WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ blockedSlot });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/provider/:id/blocked-slots/:blockId - Remove a blocked date
router.delete('/:id/blocked-slots/:blockId', (req, res, next) => {
  try {
    const providerId = parsePositiveInt(req.params.id, 'provider id');
    const blockId = parsePositiveInt(req.params.blockId, 'block id');
    const result = db.prepare('DELETE FROM blocked_slots WHERE id = ? AND provider_id = ?').run(blockId, providerId);
    if (!result.changes) throw new AppError('Blocked date not found', 404);
    res.json({ deleted: true, id: blockId });
  } catch (err) {
    next(err);
  }
});

  return router;
}

const defaultRouter = createProviderRouter(defaultDb);
defaultRouter.createProviderRouter = createProviderRouter;
module.exports = defaultRouter;
