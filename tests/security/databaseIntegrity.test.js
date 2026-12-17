const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { createIsolatedTestDb } = require('../helpers/testDatabase');
const { ensureCoreSchema } = require('../../database');
const { ensureFinanceSchema } = require('../../services/finance/schema');
const { ensureCrmSchema } = require('../../services/crm/schema');
const { ensureAuthSchema } = require('../../services/auth/schema');
const { futureDate } = require('../helpers/testFactories');

test('Database schema migrations are idempotent and preserve existing records', () => {
  const { db, dbPath, cleanup } = createIsolatedTestDb({ inMemory: false, seedCatalog: true });
  try {
    const beforeProviders = db.prepare('SELECT COUNT(*) FROM providers').pluck().get();
    assert.equal(beforeProviders, 2);

    // Re-running every schema initializer must keep existing records intact
    ensureCoreSchema(db);
    ensureFinanceSchema(db);
    ensureCrmSchema(db);
    ensureAuthSchema(db);
    assert.equal(db.prepare('SELECT COUNT(*) FROM providers').pluck().get(), 2);

    // Verify persistence across connection close & reopen
    const d = futureDate(20);
    db.prepare(`
      INSERT INTO appointments (booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status, queue_status)
      VALUES ('SS-PERS1', 1, 1, 'Persist Client', 'persist@example.com', ?, '10:00', 'Confirmed', 'Expected')
    `).run(d);
    db.close();

    const reopened = new Database(dbPath);
    reopened.pragma('foreign_keys = ON');
    const row = reopened.prepare("SELECT * FROM appointments WHERE booking_code = 'SS-PERS1'").get();
    assert.equal(row.client_email, 'persist@example.com');
    reopened.close();
  } finally {
    cleanup();
  }
});

test('Foreign key, unique index, CHECK constraint, and transaction rollback enforcement', () => {
  const { db, cleanup } = createIsolatedTestDb();
  try {
    const d = futureDate(12);

    // Foreign key constraint: non-existent provider fails
    assert.throws(() => {
      db.prepare(`
        INSERT INTO appointments (booking_code, provider_id, service_id, client_name, client_email, date, time_slot)
        VALUES ('SS-FK01', 9999, 1, 'FK', 'fk@example.com', ?, '09:00')
      `).run(d);
    }, /FOREIGN KEY constraint failed/);

    // CHECK constraint: invalid appointment status fails
    assert.throws(() => {
      db.prepare(`
        INSERT INTO appointments (booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status)
        VALUES ('SS-CHK1', 1, 1, 'Chk', 'chk@example.com', ?, '09:00', 'BogusStatus')
      `).run(d);
    }, /CHECK constraint failed/);

    // Partial unique index prevents two non-cancelled appointments on same provider/date/time, allows after Cancelled
    db.prepare(`
      INSERT INTO appointments (booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status)
      VALUES ('SS-UNQ1', 1, 1, 'First', 'first@example.com', ?, '09:00', 'Confirmed')
    `).run(d);
    assert.throws(() => {
      db.prepare(`
        INSERT INTO appointments (booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status)
        VALUES ('SS-UNQ2', 1, 1, 'Second', 'second@example.com', ?, '09:00', 'Confirmed')
      `).run(d);
    }, /UNIQUE constraint failed/);

    db.prepare("UPDATE appointments SET status = 'Cancelled' WHERE booking_code = 'SS-UNQ1'").run();
    assert.doesNotThrow(() => {
      db.prepare(`
        INSERT INTO appointments (booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status)
        VALUES ('SS-UNQ3', 1, 1, 'Rebooked', 'rebooked@example.com', ?, '09:00', 'Confirmed')
      `).run(d);
    });

    // Multi-table transaction rollback leaves zero partial inserts
    const countBefore = db.prepare('SELECT COUNT(*) FROM appointments').pluck().get();
    assert.throws(() => {
      db.transaction(() => {
        db.prepare(`
          INSERT INTO appointments (booking_code, provider_id, service_id, client_name, client_email, date, time_slot)
          VALUES ('SS-ROLL', 1, 1, 'Rollback', 'roll@example.com', ?, '15:00')
        `).run(d);
        throw new Error('Simulated mid-transaction failure');
      })();
    }, /Simulated mid-transaction failure/);
    assert.equal(db.prepare('SELECT COUNT(*) FROM appointments').pluck().get(), countBefore);
  } finally {
    cleanup();
  }
});
