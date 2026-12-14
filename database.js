const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.join(__dirname, 'slotsync.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function seedCoreData() {
  // Drop existing tables to ensure clean schema (development only)
  db.exec('DROP TABLE IF EXISTS providers');
  db.exec('DROP TABLE IF EXISTS services');

  // Create providers table with exact schema
  db.exec(`
    CREATE TABLE providers (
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
    CREATE TABLE services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      price REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Create appointments table
  db.exec(`
    CREATE TABLE appointments (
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
    CREATE TABLE blocked_slots (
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
    CREATE TABLE waitlist (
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
    CREATE TABLE notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
      recipient TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('Confirmation', 'Reminder', 'Cancellation', 'Waitlist')),
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Sent' CHECK(status IN ('Queued', 'Sent', 'Failed')),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Indexes for common queries
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_blocked_provider_date
    ON blocked_slots(provider_id, date)
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_waitlist_provider_date
    ON waitlist(provider_id, requested_date, status)
  `);

  // Seed 4 providers matching frontend mock data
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
  for (const p of providers) {
    insertProvider.run(...p);
  }
  console.log(`Seeded ${providers.length} providers`);

  // Seed 4 services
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
  for (const s of services) {
    insertService.run(...s);
  }
  console.log(`Seeded ${services.length} services`);
}

seedCoreData();

console.log(`SQLite connected: ${dbPath}`);

module.exports = db;