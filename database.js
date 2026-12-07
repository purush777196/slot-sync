const path = require('path');
const Database = require('better-sqlite3');

// Store the SQLite database file locally in the project root
const dbPath = path.join(__dirname, 'slotsync.db');
const db = new Database(dbPath);

// Enable foreign keys and WAL mode for reliable concurrent reads/writes
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

/**
 * Initialize database tables, indexes, and seed data on first run.
 */
function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      specialty TEXT NOT NULL,
      start_hour INTEGER NOT NULL CHECK (start_hour >= 0 AND start_hour <= 23),
      end_hour INTEGER NOT NULL CHECK (end_hour >= 1 AND end_hour <= 24 AND end_hour > start_hour),
      slot_duration INTEGER NOT NULL CHECK (slot_duration >= 10 AND slot_duration <= 180)
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id INTEGER NOT NULL,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Confirmed' CHECK (status IN ('Confirmed', 'Completed', 'Cancelled')),
      FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE CASCADE
    );

    -- Enforce unique active bookings (Confirmed or Completed) per provider, date, and slot.
    -- Cancelled bookings are excluded so cancelling frees the slot for re-booking.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_booking
    ON appointments (provider_id, date, time_slot)
    WHERE status != 'Cancelled';
  `);

  seedProviders();
}

/**
 * Pre-populate 2 sample providers automatically when the providers table is empty.
 */
function seedProviders() {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM providers').get();
  if (count > 0) {
    return;
  }

  const insertProvider = db.prepare(`
    INSERT INTO providers (name, specialty, start_hour, end_hour, slot_duration)
    VALUES (@name, @specialty, @start_hour, @end_hour, @slot_duration)
  `);

  const sampleProviders = [
    {
      name: 'Dr. Maya Lin',
      specialty: 'General Dentistry',
      start_hour: 9,
      end_hour: 17,
      slot_duration: 30,
    },
    {
      name: 'Alex Rivera',
      specialty: 'Career & Tech Coaching',
      start_hour: 10,
      end_hour: 18,
      slot_duration: 45,
    },
  ];

  const insertMany = db.transaction((providers) => {
    for (const provider of providers) {
      insertProvider.run(provider);
    }
  });

  insertMany(sampleProviders);
}

initializeDatabase();

module.exports = db;
