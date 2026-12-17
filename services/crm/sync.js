/**
 * Cross-module synchronization helpers keeping CRM customer profiles,
 * preferences, communications, and activity logs aligned with operational
 * booking, queue, and status transitions without duplicating appointments.
 */

function tableExists(db, tableName) {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName)
  );
}

/**
 * Ensures a CRM customer record exists for an appointment email (when CRM tables exist)
 * and optionally logs an activity entry in `customer_activity_logs`.
 * Safe to invoke inside an active SQLite transaction.
 */
function syncCustomerFromAppointment(db, {
  clientName,
  clientEmail,
  clientPhone = '',
  activityType = null,
  appointmentId = null,
  summary = '',
  actor = 'System',
}) {
  if (!tableExists(db, 'customers')) return null;
  const email = typeof clientEmail === 'string' ? clientEmail.trim() : '';
  const name = typeof clientName === 'string' ? clientName.trim() : '';
  if (!email) return null;

  let customer = db.prepare('SELECT id, full_name, phone FROM customers WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))').get(email);
  if (!customer) {
    const seq = (db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM customers').get().m || 0) + 1;
    const code = `CUST-${String(seq).padStart(5, '0')}`;
    const today = new Date().toISOString().slice(0, 10);
    const info = db.prepare(`
      INSERT INTO customers (customer_code, full_name, email, phone, status, registered_at, created_by)
      VALUES (?, ?, ?, ?, 'active', ?, ?)
    `).run(code, name || email, email, String(clientPhone || '').trim(), today, actor);
    customer = { id: info.lastInsertRowid };
    if (tableExists(db, 'customer_preferences')) {
      db.prepare(`
        INSERT OR IGNORE INTO customer_preferences (customer_id, email_opt_in, sms_opt_in, marketing_opt_in, preferred_channel)
        VALUES (?, 1, 0, 0, 'email')
      `).run(customer.id);
    }
  } else if (clientPhone && !customer.phone) {
    db.prepare('UPDATE customers SET phone = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(String(clientPhone).trim(), customer.id);
  }

  if (activityType && summary && tableExists(db, 'customer_activity_logs')) {
    db.prepare(`
      INSERT INTO customer_activity_logs (customer_id, actor, activity_type, entity_type, entity_id, summary, metadata_json)
      VALUES (?, ?, ?, 'appointment', ?, ?, '{}')
    `).run(customer.id, String(actor || 'System'), activityType, appointmentId ?? null, summary);
  }

  return customer.id;
}

module.exports = {
  syncCustomerFromAppointment,
};
