const express = require('express');
const path = require('path');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/**
 * Return today's local date as YYYY-MM-DD.
 */
function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Validate that a string is a real YYYY-MM-DD calendar date.
 */
function isValidDateString(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [year, month, day] = dateStr.split('-').map(Number);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

/**
 * Convert minutes since midnight into "HH:MM" (24h) and "h:MM AM/PM" label.
 */
function formatMinutes(totalMinutes) {
  const hours24 = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const time = `${String(hours24).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;

  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const label = `${hours12}:${String(mins).padStart(2, '0')} ${period}`;

  return { time, label };
}

/**
 * Generate all slot objects for a provider based on working hours and slot duration.
 */
function generateProviderSlots(provider) {
  const slots = [];
  const startMinutes = provider.start_hour * 60;
  const endMinutes = provider.end_hour * 60;

  for (let mins = startMinutes; mins + provider.slot_duration <= endMinutes; mins += provider.slot_duration) {
    slots.push(formatMinutes(mins));
  }
  return slots;
}

/**
 * GET /api/providers
 * List all providers and their schedule settings.
 */
app.get('/api/providers', (req, res) => {
  const providers = db.prepare('SELECT * FROM providers ORDER BY id ASC').all();
  res.json(providers);
});

/**
 * PUT /api/providers/:id
 * Update a provider's working hours and slot duration.
 */
app.put('/api/providers/:id', (req, res) => {
  const providerId = Number(req.params.id);
  const startHour = Number(req.body.start_hour);
  const endHour = Number(req.body.end_hour);
  const slotDuration = Number(req.body.slot_duration);

  if (!Number.isInteger(providerId) || providerId <= 0) {
    return res.status(400).json({ error: 'Invalid provider ID.' });
  }
  if (!Number.isInteger(startHour) || startHour < 0 || startHour > 23) {
    return res.status(400).json({ error: 'Start hour must be an integer between 0 and 23.' });
  }
  if (!Number.isInteger(endHour) || endHour < 1 || endHour > 24 || endHour <= startHour) {
    return res.status(400).json({ error: 'End hour must be greater than start hour (1–24).' });
  }
  if (!Number.isInteger(slotDuration) || slotDuration < 10 || slotDuration > 180) {
    return res.status(400).json({ error: 'Slot duration must be between 10 and 180 minutes.' });
  }

  const existing = db.prepare('SELECT * FROM providers WHERE id = ?').get(providerId);
  if (!existing) {
    return res.status(404).json({ error: 'Provider not found.' });
  }

  db.prepare(`
    UPDATE providers
    SET start_hour = ?, end_hour = ?, slot_duration = ?
    WHERE id = ?
  `).run(startHour, endHour, slotDuration, providerId);

  const updated = db.prepare('SELECT * FROM providers WHERE id = ?').get(providerId);
  res.json(updated);
});

/**
 * GET /api/slots?providerId=1&date=2026-12-07
 * Return all generated time slots for a provider and date, marking booked slots unavailable.
 */
app.get('/api/slots', (req, res) => {
  const providerId = Number(req.query.providerId);
  const date = req.query.date;

  if (!Number.isInteger(providerId) || providerId <= 0) {
    return res.status(400).json({ error: 'A valid providerId is required.' });
  }
  if (!isValidDateString(date)) {
    return res.status(400).json({ error: 'A valid date (YYYY-MM-DD) is required.' });
  }

  const provider = db.prepare('SELECT * FROM providers WHERE id = ?').get(providerId);
  if (!provider) {
    return res.status(404).json({ error: 'Provider not found.' });
  }

  const activeBookings = db.prepare(`
    SELECT time_slot
    FROM appointments
    WHERE provider_id = ? AND date = ? AND status != 'Cancelled'
  `).all(providerId, date);

  const bookedSet = new Set(activeBookings.map((row) => row.time_slot));
  const slots = generateProviderSlots(provider).map((slot) => ({
    time: slot.time,
    label: slot.label,
    available: !bookedSet.has(slot.time),
  }));

  res.json({ provider, date, slots });
});

/**
 * GET /api/appointments
 * Fetch appointments joined with provider details.
 * Supports optional ?upcoming=true and ?providerId=<id> query filters.
 */
app.get('/api/appointments', (req, res) => {
  const conditions = [];
  const params = [];

  if (req.query.upcoming === 'true') {
    conditions.push('a.date >= ?');
    params.push(getTodayDateString());
  }

  if (req.query.providerId) {
    const providerId = Number(req.query.providerId);
    if (!Number.isInteger(providerId) || providerId <= 0) {
      return res.status(400).json({ error: 'Invalid providerId filter.' });
    }
    conditions.push('a.provider_id = ?');
    params.push(providerId);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const appointments = db.prepare(`
    SELECT
      a.id,
      a.provider_id,
      a.client_name,
      a.client_email,
      a.date,
      a.time_slot,
      a.status,
      p.name AS provider_name,
      p.specialty AS provider_specialty
    FROM appointments a
    JOIN providers p ON a.provider_id = p.id
    ${whereClause}
    ORDER BY a.date ASC, a.time_slot ASC, a.id DESC
  `).all(...params);

  res.json(appointments);
});

/**
 * POST /api/appointments
 * Book a new appointment. Prevents double-booking via the database UNIQUE constraint.
 */
app.post('/api/appointments', (req, res) => {
  const providerId = Number(req.body.provider_id);
  const clientName = typeof req.body.client_name === 'string' ? req.body.client_name.trim() : '';
  const clientEmail = typeof req.body.client_email === 'string' ? req.body.client_email.trim() : '';
  const date = typeof req.body.date === 'string' ? req.body.date.trim() : '';
  const timeSlot = typeof req.body.time_slot === 'string' ? req.body.time_slot.trim() : '';

  if (!Number.isInteger(providerId) || providerId <= 0) {
    return res.status(400).json({ error: 'Please select a valid provider.' });
  }
  if (!clientName) {
    return res.status(400).json({ error: 'Please enter your name.' });
  }
  if (!clientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (!isValidDateString(date)) {
    return res.status(400).json({ error: 'Please select a valid date.' });
  }
  if (date < getTodayDateString()) {
    return res.status(400).json({ error: 'Cannot book appointments in the past.' });
  }

  const provider = db.prepare('SELECT * FROM providers WHERE id = ?').get(providerId);
  if (!provider) {
    return res.status(404).json({ error: 'Selected provider was not found.' });
  }

  const validSlots = new Set(generateProviderSlots(provider).map((s) => s.time));
  if (!validSlots.has(timeSlot)) {
    return res.status(400).json({ error: 'Selected time slot is not valid for this provider.' });
  }

  try {
    const result = db.prepare(`
      INSERT INTO appointments (provider_id, client_name, client_email, date, time_slot, status)
      VALUES (?, ?, ?, ?, ?, 'Confirmed')
    `).run(providerId, clientName, clientEmail, date, timeSlot);

    const created = db.prepare(`
      SELECT
        a.*,
        p.name AS provider_name,
        p.specialty AS provider_specialty
      FROM appointments a
      JOIN providers p ON a.provider_id = p.id
      WHERE a.id = ?
    `).get(result.lastInsertRowid);

    res.status(201).json(created);
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE' || err.message.includes('UNIQUE constraint failed')) {
      return res.status(409).json({
        error: 'This time slot is already booked. Please choose another available slot.',
      });
    }
    console.error('Error creating appointment:', err);
    res.status(500).json({ error: 'Failed to create appointment.' });
  }
});

/**
 * PATCH /api/appointments/:id/status
 * Update appointment status ('Confirmed', 'Completed', or 'Cancelled').
 */
app.patch('/api/appointments/:id/status', (req, res) => {
  const appointmentId = Number(req.params.id);
  const status = typeof req.body.status === 'string' ? req.body.status.trim() : '';
  const allowedStatuses = new Set(['Confirmed', 'Completed', 'Cancelled']);

  if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
    return res.status(400).json({ error: 'Invalid appointment ID.' });
  }
  if (!allowedStatuses.has(status)) {
    return res.status(400).json({ error: 'Status must be Confirmed, Completed, or Cancelled.' });
  }

  const existing = db.prepare('SELECT * FROM appointments WHERE id = ?').get(appointmentId);
  if (!existing) {
    return res.status(404).json({ error: 'Appointment not found.' });
  }

  try {
    db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run(status, appointmentId);

    const updated = db.prepare(`
      SELECT
        a.*,
        p.name AS provider_name,
        p.specialty AS provider_specialty
      FROM appointments a
      JOIN providers p ON a.provider_id = p.id
      WHERE a.id = ?
    `).get(appointmentId);

    res.json(updated);
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE' || err.message.includes('UNIQUE constraint failed')) {
      return res.status(409).json({
        error: 'Cannot reactivate appointment because that time slot has already been re-booked.',
      });
    }
    console.error('Error updating appointment status:', err);
    res.status(500).json({ error: 'Failed to update appointment status.' });
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`SlotSync server running at http://localhost:${PORT}`);
  });
}

module.exports = app;
