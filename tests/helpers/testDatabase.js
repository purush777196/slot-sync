const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const { ensureCoreSchema } = require('../../database');
const { ensureFinanceSchema } = require('../../services/finance/schema');
const { ensureCrmSchema } = require('../../services/crm/schema');
const { ensureAuthSchema } = require('../../services/auth/schema');

/**
 * Creates a completely isolated SQLite database (in-memory by default, or temp file
 * when testing persistence across reloads) initialized with all production schemas.
 * Never opens or modifies the application's production `slotsync.db`.
 *
 * @param {Object} [options]
 * @param {boolean} [options.inMemory=true]
 * @param {boolean} [options.seedCatalog=true]
 * @returns {{ db: import('better-sqlite3').Database, dbPath: string, cleanup: () => void }}
 */
function createIsolatedTestDb({ inMemory = true, seedCatalog = true } = {}) {
  const dbPath = inMemory
    ? ':memory:'
    : path.join(os.tmpdir(), `slotsync-test-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);

  const db = new Database(dbPath);
  ensureCoreSchema(db);
  ensureFinanceSchema(db);
  ensureCrmSchema(db);
  ensureAuthSchema(db);

  if (seedCatalog) {
    db.prepare(`
      INSERT INTO providers (name, specialty, start_hour, end_hour, slot_duration, buffer_minutes, active)
      VALUES ('Dr. Test Alpha', 'Cardiology', '09:00', '17:00', 30, 0, 1),
             ('Dr. Test Beta', 'Dermatology', '10:00', '16:00', 30, 10, 1)
    `).run();

    db.prepare(`
      INSERT INTO services (name, duration_minutes, price)
      VALUES ('Standard Consult', 30, 120.00),
             ('Extended Consult', 60, 220.00)
    `).run();
  }

  function cleanup() {
    try {
      if (db.open) db.close();
    } catch {
      // ignore close errors during teardown
    }
    if (!inMemory) {
      for (const suffix of ['', '-wal', '-shm']) {
        const target = `${dbPath}${suffix}`;
        if (fs.existsSync(target)) {
          try { fs.unlinkSync(target); } catch { /* ignore */ }
        }
      }
    }
  }

  return { db, dbPath, cleanup };
}

module.exports = {
  createIsolatedTestDb,
};
