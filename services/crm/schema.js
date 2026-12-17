const DEFAULT_SEGMENTS = [
  {
    name: 'New Customers',
    slug: 'new-customers',
    description: 'Customers registered or first seen within the last 30 days with 1 booking.',
    rules: { type: 'new', maxDaysSinceRegistration: 30, maxBookings: 1 },
  },
  {
    name: 'Returning Customers',
    slug: 'returning-customers',
    description: 'Customers with at least 2 non-cancelled appointments.',
    rules: { type: 'returning', minBookings: 2 },
  },
  {
    name: 'Frequent Customers',
    slug: 'frequent-customers',
    description: 'Customers with 4 or more non-cancelled appointments.',
    rules: { type: 'frequent', minBookings: 4 },
  },
  {
    name: 'High-Value Customers',
    slug: 'high-value-customers',
    description: 'Customers with $500+ in estimated booking value or collected payments.',
    rules: { type: 'high_value', minEstimatedValue: 500 },
  },
  {
    name: 'Inactive Customers',
    slug: 'inactive-customers',
    description: 'Active customers with no appointments in the last 60 days.',
    rules: { type: 'inactive', inactiveDays: 60 },
  },
  {
    name: 'Requires Follow-Up',
    slug: 'requires-follow-up',
    description: 'Customers with pending or overdue follow-up tasks.',
    rules: { type: 'requires_followup' },
  },
  {
    name: 'Repeated Cancellations',
    slug: 'repeated-cancellations',
    description: 'Customers with 2 or more cancelled appointments.',
    rules: { type: 'repeated_cancellations', minCancellations: 2 },
  },
];

/**
 * Applies idempotent CRM schema migrations and backfills customer profiles
 * from existing appointments without altering or duplicating appointments.
 *
 * @param {import('better-sqlite3').Database} targetDb
 */
function ensureCrmSchema(targetDb) {
  targetDb.pragma('foreign_keys = ON');

  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      preferred_provider_id INTEGER REFERENCES providers(id) ON DELETE SET NULL,
      preferred_service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'archived')),
      registered_at TEXT NOT NULL DEFAULT (date('now')),
      archived_at TEXT DEFAULT NULL,
      created_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_unique_email
      ON customers(LOWER(TRIM(email)))
      WHERE TRIM(COALESCE(email, '')) != '';

    CREATE INDEX IF NOT EXISTS idx_customers_status_name
      ON customers(status, full_name);

    CREATE INDEX IF NOT EXISTS idx_customers_phone
      ON customers(phone);

    CREATE TABLE IF NOT EXISTS customer_preferences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
      email_opt_in INTEGER NOT NULL DEFAULT 1 CHECK(email_opt_in IN (0, 1)),
      sms_opt_in INTEGER NOT NULL DEFAULT 0 CHECK(sms_opt_in IN (0, 1)),
      marketing_opt_in INTEGER NOT NULL DEFAULT 0 CHECK(marketing_opt_in IN (0, 1)),
      preferred_channel TEXT NOT NULL DEFAULT 'email' CHECK(preferred_channel IN ('email', 'sms', 'phone', 'none')),
      reminder_hours_before INTEGER NOT NULL DEFAULT 24 CHECK(reminder_hours_before >= 1 AND reminder_hours_before <= 168),
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS customer_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      color TEXT NOT NULL DEFAULT '#2563eb',
      description TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS customer_tag_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES customer_tags(id) ON DELETE CASCADE,
      assigned_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(customer_id, tag_id)
    );

    CREATE TABLE IF NOT EXISTS customer_segments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      segment_type TEXT NOT NULL DEFAULT 'automatic' CHECK(segment_type IN ('automatic', 'manual')),
      rules_json TEXT NOT NULL DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS customer_segment_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      segment_id INTEGER NOT NULL REFERENCES customer_segments(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      source TEXT NOT NULL DEFAULT 'automatic' CHECK(source IN ('automatic', 'manual')),
      added_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(segment_id, customer_id)
    );

    CREATE TABLE IF NOT EXISTS customer_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'general'
        CHECK(category IN ('general', 'clinical_admin', 'billing', 'preference', 'alert')),
      content TEXT NOT NULL,
      is_important INTEGER NOT NULL DEFAULT 0 CHECK(is_important IN (0, 1)),
      is_private INTEGER NOT NULL DEFAULT 1 CHECK(is_private IN (0, 1)),
      author TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_customer_notes_customer
      ON customer_notes(customer_id, is_important);

    CREATE TABLE IF NOT EXISTS customer_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
      provider_id INTEGER REFERENCES providers(id) ON DELETE SET NULL,
      service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
      provider_rating INTEGER NOT NULL CHECK(provider_rating BETWEEN 1 AND 5),
      service_rating INTEGER NOT NULL CHECK(service_rating BETWEEN 1 AND 5),
      overall_rating INTEGER NOT NULL CHECK(overall_rating BETWEEN 1 AND 5),
      comment TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('pending', 'published', 'flagged', 'hidden')),
      provider_response TEXT DEFAULT '',
      responded_by TEXT DEFAULT NULL,
      responded_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_feedback_customer_status
      ON customer_feedback(customer_id, status);

    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_reference TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'booking'
        CHECK(category IN ('booking', 'billing', 'service', 'technical', 'feedback', 'other')),
      priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low', 'medium', 'high', 'urgent')),
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'assigned', 'in_progress', 'resolved', 'closed')),
      assigned_to TEXT DEFAULT NULL,
      resolved_at TEXT DEFAULT NULL,
      closed_at TEXT DEFAULT NULL,
      reopened_count INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_status_priority
      ON support_tickets(status, priority, customer_id);

    CREATE TABLE IF NOT EXISTS support_ticket_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      sender_type TEXT NOT NULL CHECK(sender_type IN ('customer', 'staff')),
      sender_name TEXT NOT NULL,
      message TEXT NOT NULL,
      is_internal INTEGER NOT NULL DEFAULT 0 CHECK(is_internal IN (0, 1)),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS support_ticket_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      changed_by TEXT NOT NULL,
      from_status TEXT DEFAULT NULL,
      to_status TEXT NOT NULL,
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS customer_followups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
      assigned_to TEXT NOT NULL,
      due_date TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low', 'medium', 'high', 'urgent')),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'completed', 'cancelled')),
      outcome TEXT DEFAULT '',
      reminder_sent INTEGER NOT NULL DEFAULT 0 CHECK(reminder_sent IN (0, 1)),
      completed_at TEXT DEFAULT NULL,
      created_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_followups_status_due
      ON customer_followups(status, due_date, customer_id);

    CREATE TABLE IF NOT EXISTS customer_communications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      notification_id INTEGER REFERENCES notifications(id) ON DELETE SET NULL,
      appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
      ticket_id INTEGER REFERENCES support_tickets(id) ON DELETE SET NULL,
      followup_id INTEGER REFERENCES customer_followups(id) ON DELETE SET NULL,
      type TEXT NOT NULL CHECK(type IN ('confirmation', 'cancellation', 'reschedule', 'reminder', 'support', 'followup', 'general')),
      channel TEXT NOT NULL DEFAULT 'email' CHECK(channel IN ('email', 'sms', 'phone', 'in_app')),
      subject TEXT DEFAULT '',
      message TEXT NOT NULL,
      delivery_status TEXT NOT NULL DEFAULT 'logged'
        CHECK(delivery_status IN ('queued', 'logged', 'delivered_confirmed', 'failed')),
      delivery_confirmed INTEGER NOT NULL DEFAULT 0 CHECK(delivery_confirmed IN (0, 1)),
      created_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_customer_comms_customer_created
      ON customer_communications(customer_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS customer_activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      actor TEXT NOT NULL DEFAULT 'System',
      activity_type TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      summary TEXT NOT NULL,
      metadata_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_customer_activity_customer
      ON customer_activity_logs(customer_id, id DESC);

    CREATE TABLE IF NOT EXISTS customer_import_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_reference TEXT NOT NULL UNIQUE,
      filename TEXT NOT NULL,
      total_rows INTEGER NOT NULL DEFAULT 0,
      imported_count INTEGER NOT NULL DEFAULT 0,
      skipped_duplicate_count INTEGER NOT NULL DEFAULT 0,
      invalid_count INTEGER NOT NULL DEFAULT 0,
      errors_json TEXT DEFAULT '[]',
      imported_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Seed default configurable automatic segments if empty
  const segCount = targetDb.prepare('SELECT COUNT(*) AS count FROM customer_segments').get().count;
  if (segCount === 0) {
    const insertSeg = targetDb.prepare(`
      INSERT INTO customer_segments (name, slug, description, segment_type, rules_json, active)
      VALUES (?, ?, ?, 'automatic', ?, 1)
    `);
    const seedSegments = targetDb.transaction(() => {
      for (const seg of DEFAULT_SEGMENTS) {
        insertSeg.run(seg.name, seg.slug, seg.description, JSON.stringify(seg.rules));
      }
    });
    seedSegments();
  }

  // Idempotent backfill of existing appointment customers (matched strictly by email, never by name alone)
  syncCustomersFromAppointments(targetDb);
}

function syncCustomersFromAppointments(targetDb) {
  const missingEmailCustomers = targetDb.prepare(`
    SELECT
      LOWER(TRIM(a.client_email)) AS norm_email,
      MIN(TRIM(a.client_email)) AS raw_email,
      MIN(TRIM(a.client_name)) AS client_name,
      MIN(a.date) AS first_date
    FROM appointments a
    WHERE TRIM(COALESCE(a.client_email, '')) != ''
      AND NOT EXISTS (
        SELECT 1 FROM customers c WHERE LOWER(TRIM(c.email)) = LOWER(TRIM(a.client_email))
      )
    GROUP BY LOWER(TRIM(a.client_email))
  `).all();

  if (missingEmailCustomers.length === 0) return;

  const insertCustomer = targetDb.prepare(`
    INSERT INTO customers (customer_code, full_name, email, phone, status, registered_at, created_by)
    VALUES (?, ?, ?, '', 'active', ?, 'Backfill')
  `);
  const insertPrefs = targetDb.prepare(`
    INSERT OR IGNORE INTO customer_preferences (customer_id, email_opt_in, sms_opt_in, marketing_opt_in, preferred_channel)
    VALUES (?, 1, 0, 0, 'email')
  `);

  let seq = targetDb.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM customers').get().max_id;
  const backfillTx = targetDb.transaction(() => {
    for (const row of missingEmailCustomers) {
      seq += 1;
      const code = `CUST-${String(seq).padStart(5, '0')}`;
      const info = insertCustomer.run(code, row.client_name || 'Customer', row.raw_email, row.first_date);
      insertPrefs.run(info.lastInsertRowid);
    }
  });
  backfillTx();
}

module.exports = {
  ensureCrmSchema,
  syncCustomersFromAppointments,
  DEFAULT_SEGMENTS,
};
