const Database = require('better-sqlite3');
const path = require('path');
const { ensureFinanceSchema } = require('./services/finance/schema');
const { ensureCrmSchema } = require('./services/crm/schema');
const { ensureAuthSchema } = require('./services/auth/schema');

const dbPath = path.join(__dirname, 'slotsync.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/**
 * Creates idempotent analytics indexes on existing operational tables.
 * Safe to invoke on startup or against isolated test SQLite databases.
 * @param {import('better-sqlite3').Database} targetDb
 */
function ensureAnalyticsIndexes(targetDb = db) {
  targetDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_appointments_status_date
    ON appointments(status, date)
  `);
  targetDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_appointments_client_email_date
    ON appointments(LOWER(client_email), date)
  `);
  targetDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_appointments_service_date
    ON appointments(service_id, date)
  `);
  targetDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_appointments_queue_date
    ON appointments(queue_status, date)
  `);
  targetDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_waitlist_requested_date_status
    ON waitlist(requested_date, status, priority)
  `);
}

function seedCoreData() {
  // Create providers table with exact schema
  db.exec(`
    CREATE TABLE IF NOT EXISTS providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      specialty TEXT NOT NULL,
      start_hour TEXT NOT NULL DEFAULT '09:00',
      end_hour TEXT NOT NULL DEFAULT '17:00',
      slot_duration INTEGER NOT NULL DEFAULT 30,
      buffer_minutes INTEGER NOT NULL DEFAULT 10,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Create services table with exact schema
  db.exec(`
    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      price REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Create appointments table
  db.exec(`
    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT NOT NULL UNIQUE,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Confirmed' CHECK(status IN ('Confirmed', 'Completed', 'Cancelled', 'No-Show')),
      queue_status TEXT NOT NULL DEFAULT 'Expected' CHECK(queue_status IN ('Expected', 'Waiting', 'In-Session', 'Completed')),
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Partial unique index to prevent double-booking (active appointments only)
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_slot
    ON appointments(provider_id, date, time_slot)
    WHERE status != 'Cancelled'
  `);

  // Standard index for fast schedule lookups
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_appointments_date_provider
    ON appointments(date, provider_id)
  `);

  // Create blocked_slots table
  db.exec(`
    CREATE TABLE IF NOT EXISTS blocked_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      reason TEXT DEFAULT 'Time Off',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(provider_id, date)
    )
  `);

  // Create waitlist table
  db.exec(`
    CREATE TABLE IF NOT EXISTS waitlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      requested_date TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Normal', 'High')),
      status TEXT NOT NULL DEFAULT 'Waiting' CHECK(status IN ('Waiting', 'Promoted', 'Removed')),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Create notifications table
  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
      recipient TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('Confirmation', 'Reminder', 'Cancellation', 'Waitlist')),
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Sent' CHECK(status IN ('Queued', 'Sent', 'Failed')),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Create audit_logs table for admin & status change history
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT NOT NULL DEFAULT 'Admin',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
    ON audit_logs(created_at DESC)
  `);

  // Create clinic_settings singleton table
  db.exec(`
    CREATE TABLE IF NOT EXISTS clinic_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      business_name TEXT NOT NULL DEFAULT 'SlotSync Clinic',
      timezone TEXT NOT NULL DEFAULT 'America/New_York',
      max_advance_days INTEGER NOT NULL DEFAULT 30,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const settingsCount = db.prepare('SELECT COUNT(*) as count FROM clinic_settings').get().count;
  if (settingsCount === 0) {
    db.prepare(`
      INSERT INTO clinic_settings (id, business_name, timezone, max_advance_days)
      VALUES (1, 'SlotSync Clinic', 'America/New_York', 30)
    `).run();
  }

  // Indexes for common queries
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_blocked_provider_date
    ON blocked_slots(provider_id, date)
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_waitlist_provider_date
    ON waitlist(provider_id, requested_date, status)
  `);

  ensureAnalyticsIndexes(db);

  // Seed 4 providers matching frontend mock data (idempotent)
  const providerCount = db.prepare('SELECT COUNT(*) as count FROM providers').get().count;
  if (providerCount === 0) {
    const insertProvider = db.prepare(`
      INSERT INTO providers (name, specialty, start_hour, end_hour, slot_duration, buffer_minutes, active)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const providers = [
      ['Dr. Sarah Chen', 'Dermatology', '09:00', '17:00', 30, 10, 1],
      ['Dr. Marcus Johnson', 'Cardiology', '08:00', '16:00', 30, 10, 1],
      ['Dr. Emily Rodriguez', 'Pediatrics', '10:00', '18:00', 20, 10, 1],
      ['Dr. James Park', 'Orthopedics', '07:00', '15:00', 45, 10, 1],
    ];
    const seedProviders = db.transaction((providers) => {
      for (const p of providers) {
        insertProvider.run(...p);
      }
    });
    seedProviders(providers);
    console.log(`Seeded ${providers.length} providers`);
  } else {
    console.log(`Providers table: ${providerCount} records`);
  }

  // Seed 4 services (idempotent)
  const serviceCount = db.prepare('SELECT COUNT(*) as count FROM services').get().count;
  if (serviceCount === 0) {
    const insertService = db.prepare(`
      INSERT INTO services (name, duration_minutes, price)
      VALUES (?, ?, ?)
    `);
    const services = [
      ['Initial Consultation', 30, 150.00],
      ['Follow-Up Visit', 20, 100.00],
      ['Detailed Review', 60, 300.00],
      ['Express Checkup', 15, 80.00],
    ];
    const seedServices = db.transaction((services) => {
      for (const s of services) {
        insertService.run(...s);
      }
    });
    seedServices(services);
    console.log(`Seeded ${services.length} services`);
  } else {
    console.log(`Services table: ${serviceCount} records`);
  }
}

function getTodayDate() {
  const now = new Date();
  return now.toISOString().split('T')[0];
}

function getTomorrowDate() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return tomorrow.toISOString().split('T')[0];
}

function seedOperationalData() {
  const today = getTodayDate();
  const tomorrow = getTomorrowDate();

  // Seed appointments if empty
  const apptCount = db.prepare('SELECT COUNT(*) as count FROM appointments').get().count;
  if (apptCount === 0) {
    const insertAppointment = db.prepare(`
      INSERT INTO appointments (booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status, queue_status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedAppointments = db.transaction((appointments) => {
      for (const a of appointments) {
        insertAppointment.run(...a);
      }
    });

    const appointments = [
      // Today appointments
      ['SS-1001', 1, 1, 'Alice Thompson', 'alice.thompson@email.com', today, '09:00', 'Confirmed', 'Expected', ''],
      ['SS-1002', 1, 2, 'Bob Williams', 'bob.williams@email.com', today, '09:30', 'Confirmed', 'Expected', ''],
      ['SS-1003', 1, 3, 'Carol Davis', 'carol.davis@email.com', today, '10:00', 'Completed', 'Completed', 'Follow-up in 2 weeks'],
      ['SS-1004', 2, 1, 'David Miller', 'david.miller@email.com', today, '08:00', 'Confirmed', 'In-Session', ''],
      ['SS-1005', 2, 2, 'Eva Martinez', 'eva.martinez@email.com', today, '08:30', 'Confirmed', 'Waiting', ''],
      ['SS-1006', 3, 1, 'Frank Anderson', 'frank.anderson@email.com', today, '10:00', 'Confirmed', 'Expected', ''],
      // Tomorrow appointments
      ['SS-1007', 3, 2, 'Grace Taylor', 'grace.taylor@email.com', tomorrow, '10:30', 'Confirmed', 'Expected', ''],
      ['SS-1008', 4, 1, 'Henry Thomas', 'henry.thomas@email.com', tomorrow, '07:00', 'Cancelled', 'Expected', 'Patient cancelled'],
    ];

    seedAppointments(appointments);
    console.log(`Seeded ${appointments.length} appointments`);
  } else {
    console.log(`Appointments table: ${apptCount} records`);
  }

  // Seed waitlist if empty
  const waitlistCount = db.prepare('SELECT COUNT(*) as count FROM waitlist').get().count;
  if (waitlistCount === 0) {
    const insertWaitlist = db.prepare(`
      INSERT INTO waitlist (provider_id, client_name, client_email, requested_date, priority, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const seedWaitlist = db.transaction((entries) => {
      for (const e of entries) {
        insertWaitlist.run(...e);
      }
    });

    const waitlistEntries = [
      [1, 'Iris Johnson', 'iris.johnson@email.com', today, 'High', 'Waiting'],
      [2, 'Kevin White', 'kevin.white@email.com', today, 'Normal', 'Waiting'],
      [3, 'Laura Harris', 'laura.harris@email.com', tomorrow, 'Normal', 'Waiting'],
    ];

    seedWaitlist(waitlistEntries);
    console.log(`Seeded ${waitlistEntries.length} waitlist entries`);
  } else {
    console.log(`Waitlist table: ${waitlistCount} records`);
  }

  // Seed notifications if empty
  const notifCount = db.prepare('SELECT COUNT(*) as count FROM notifications').get().count;
  if (notifCount === 0) {
    const insertNotification = db.prepare(`
      INSERT INTO notifications (appointment_id, recipient, type, message, status)
      VALUES (?, ?, ?, ?, ?)
    `);

    const seedNotifications = db.transaction((notifications) => {
      for (const n of notifications) {
        insertNotification.run(...n);
      }
    });

    // Get appointment IDs for linking
    const appt1 = db.prepare('SELECT id FROM appointments WHERE booking_code = ?').get('SS-1001');
    const appt3 = db.prepare('SELECT id FROM appointments WHERE booking_code = ?').get('SS-1003');
    const appt8 = db.prepare('SELECT id FROM appointments WHERE booking_code = ?').get('SS-1008');

    const notifications = [
      [appt1?.id || null, 'alice.thompson@email.com', 'Confirmation', 'Your appointment with Dr. Sarah Chen on ' + today + ' at 09:00 has been confirmed.', 'Sent'],
      [appt3?.id || null, 'carol.davis@email.com', 'Reminder', 'Reminder: Your appointment with Dr. Sarah Chen is tomorrow at 10:00.', 'Sent'],
      [appt8?.id || null, 'henry.thomas@email.com', 'Cancellation', 'Your appointment with Dr. James Park on ' + tomorrow + ' at 07:00 has been cancelled.', 'Sent'],
      [null, 'iris.johnson@email.com', 'Waitlist', 'You have been added to the waitlist for Dr. Sarah Chen on ' + today + '. We will notify you if a slot opens.', 'Queued'],
    ];

    seedNotifications(notifications);
    console.log(`Seeded ${notifications.length} notifications`);
  } else {
    console.log(`Notifications table: ${notifCount} records`);
  }
}

seedCoreData();
seedOperationalData();
ensureFinanceSchema(db);
ensureCrmSchema(db);
ensureAuthSchema(db);

console.log(`SQLite connected: ${dbPath}`);

db.ensureAnalyticsIndexes = ensureAnalyticsIndexes;
db.ensureFinanceSchema = ensureFinanceSchema;
db.ensureCrmSchema = ensureCrmSchema;
db.ensureAuthSchema = ensureAuthSchema;

module.exports = db;