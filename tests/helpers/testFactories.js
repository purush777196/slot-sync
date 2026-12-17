let seq = 1;

function futureDate(offsetDays = 10) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function pastDate(offsetDays = 5) {
  return futureDate(-Math.abs(offsetDays));
}

function createProvider(db, overrides = {}) {
  const n = seq++;
  const info = db.prepare(`
    INSERT INTO providers (name, specialty, start_hour, end_hour, slot_duration, buffer_minutes, active)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    overrides.name || `Dr. Factory ${n}`,
    overrides.specialty || 'General Medicine',
    overrides.start_hour || '09:00',
    overrides.end_hour || '17:00',
    overrides.slot_duration ?? 30,
    overrides.buffer_minutes ?? 0,
    overrides.active ?? 1
  );
  return db.prepare('SELECT * FROM providers WHERE id = ?').get(info.lastInsertRowid);
}

function createService(db, overrides = {}) {
  const n = seq++;
  const info = db.prepare(`
    INSERT INTO services (name, duration_minutes, price)
    VALUES (?, ?, ?)
  `).run(
    overrides.name || `Service ${n}`,
    overrides.duration_minutes ?? 30,
    overrides.price ?? 150
  );
  return db.prepare('SELECT * FROM services WHERE id = ?').get(info.lastInsertRowid);
}

function createAppointment(db, overrides = {}) {
  const n = seq++;
  const providerId = overrides.provider_id ?? db.prepare('SELECT id FROM providers ORDER BY id ASC LIMIT 1').pluck().get();
  const serviceId = overrides.service_id ?? db.prepare('SELECT id FROM services ORDER BY id ASC LIMIT 1').pluck().get();
  const bookingCode = overrides.booking_code || `SS-T${String(n).padStart(4, '0')}`;
  const info = db.prepare(`
    INSERT INTO appointments (booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status, queue_status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    bookingCode,
    providerId,
    serviceId,
    overrides.client_name || `Client ${n}`,
    overrides.client_email || `client${n}@example.com`,
    overrides.date || futureDate(7),
    overrides.time_slot || '10:00',
    overrides.status || 'Confirmed',
    overrides.queue_status || 'Expected',
    overrides.notes || ''
  );
  return db.prepare('SELECT * FROM appointments WHERE id = ?').get(info.lastInsertRowid);
}

function createCustomer(db, overrides = {}) {
  const n = seq++;
  const code = overrides.customer_code || `CUST-T${String(n).padStart(4, '0')}`;
  const info = db.prepare(`
    INSERT INTO customers (customer_code, full_name, email, phone, status, registered_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    code,
    overrides.full_name || `Customer ${n}`,
    overrides.email || `crm.cust${n}@example.com`,
    overrides.phone || '+1 555-0199',
    overrides.status || 'active',
    overrides.registered_at || futureDate(0),
    overrides.created_by || 'TestFactory'
  );
  db.prepare(`
    INSERT OR IGNORE INTO customer_preferences (customer_id, email_opt_in, sms_opt_in, marketing_opt_in, preferred_channel)
    VALUES (?, 1, 0, 0, 'email')
  `).run(info.lastInsertRowid);
  return db.prepare('SELECT * FROM customers WHERE id = ?').get(info.lastInsertRowid);
}

module.exports = {
  futureDate,
  pastDate,
  createProvider,
  createService,
  createAppointment,
  createCustomer,
};
