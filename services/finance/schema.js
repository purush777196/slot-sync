const DEFAULT_EXPENSE_CATEGORIES = [
  ['Rent', 'Clinic and facility lease or rent expenses'],
  ['Salaries', 'Staff payroll, wages, and benefits'],
  ['Utilities', 'Electricity, water, internet, and telecom bills'],
  ['Equipment', 'Medical, clinical, and office equipment purchases'],
  ['Maintenance', 'Facility repairs, cleaning, and software upkeep'],
  ['Marketing', 'Advertising, outreach, and promotional campaigns'],
  ['Miscellaneous', 'Other general operating expenses'],
];

/**
 * Applies idempotent schema migrations and indexes for Finance, Billing & Payments.
 * Preserves all existing records in slotsync.db.
 *
 * @param {import('better-sqlite3').Database} targetDb
 */
function ensureFinanceSchema(targetDb) {
  targetDb.pragma('foreign_keys = ON');

  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
      provider_id INTEGER REFERENCES providers(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL,
      customer_email TEXT DEFAULT '',
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'issued'
        CHECK(status IN ('draft', 'issued', 'partially_paid', 'paid', 'overdue', 'void')),
      subtotal_cents INTEGER NOT NULL DEFAULT 0 CHECK(subtotal_cents >= 0),
      discount_cents INTEGER NOT NULL DEFAULT 0 CHECK(discount_cents >= 0),
      tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK(tax_rate_bps >= 0 AND tax_rate_bps <= 10000),
      tax_cents INTEGER NOT NULL DEFAULT 0 CHECK(tax_cents >= 0),
      total_cents INTEGER NOT NULL DEFAULT 0 CHECK(total_cents >= 0),
      paid_cents INTEGER NOT NULL DEFAULT 0 CHECK(paid_cents >= 0),
      refunded_cents INTEGER NOT NULL DEFAULT 0 CHECK(refunded_cents >= 0),
      balance_due_cents INTEGER NOT NULL DEFAULT 0 CHECK(balance_due_cents >= 0),
      coupon_code TEXT DEFAULT NULL,
      notes TEXT DEFAULT '',
      void_reason TEXT DEFAULT '',
      created_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_invoice_appt
      ON invoices(appointment_id)
      WHERE appointment_id IS NOT NULL AND status != 'void';

    CREATE INDEX IF NOT EXISTS idx_invoices_status_due
      ON invoices(status, due_date);

    CREATE INDEX IF NOT EXISTS idx_invoices_issue_date
      ON invoices(issue_date, provider_id);

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
      description TEXT NOT NULL,
      unit_price_cents INTEGER NOT NULL CHECK(unit_price_cents >= 0),
      quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity > 0),
      line_total_cents INTEGER NOT NULL CHECK(line_total_cents >= 0),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice
      ON invoice_items(invoice_id);

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT UNIQUE,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
      appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
      method TEXT NOT NULL CHECK(method IN ('cash', 'card', 'upi', 'bank_transfer')),
      record_source TEXT NOT NULL DEFAULT 'manual' CHECK(record_source IN ('manual', 'gateway_verified')),
      gateway_verified INTEGER NOT NULL DEFAULT 0 CHECK(gateway_verified IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'failed')),
      payment_date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      recorded_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_payments_invoice
      ON payments(invoice_id, status);

    CREATE INDEX IF NOT EXISTS idx_payments_date_method
      ON payments(payment_date, method, status);

    CREATE TABLE IF NOT EXISTS refunds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      refund_reference TEXT NOT NULL UNIQUE,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'processed')),
      is_gateway_confirmed INTEGER NOT NULL DEFAULT 0 CHECK(is_gateway_confirmed IN (0, 1)),
      gateway_note TEXT DEFAULT 'Manual refund ledger record; no external payment gateway confirmation.',
      requested_by TEXT NOT NULL DEFAULT 'System',
      reviewed_by TEXT DEFAULT NULL,
      reviewed_at TEXT DEFAULT NULL,
      processed_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_refunds_payment_status
      ON refunds(payment_id, status);

    CREATE INDEX IF NOT EXISTS idx_refunds_invoice_status
      ON refunds(invoice_id, status);

    CREATE TABLE IF NOT EXISTS expense_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      description TEXT DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0, 1)),
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_reference TEXT NOT NULL UNIQUE,
      category_id INTEGER NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
      vendor_name TEXT NOT NULL,
      description TEXT NOT NULL,
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
      expense_date TEXT NOT NULL,
      is_recurring INTEGER NOT NULL DEFAULT 0 CHECK(is_recurring IN (0, 1)),
      recurrence_interval TEXT NOT NULL DEFAULT 'none'
        CHECK(recurrence_interval IN ('none', 'weekly', 'monthly', 'quarterly', 'yearly')),
      approval_status TEXT NOT NULL DEFAULT 'approved'
        CHECK(approval_status IN ('pending', 'approved', 'rejected', 'void')),
      notes TEXT DEFAULT '',
      void_reason TEXT DEFAULT '',
      created_by TEXT NOT NULL DEFAULT 'System',
      approved_by TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_expenses_date_status
      ON expenses(expense_date, approval_status, category_id);

    CREATE TABLE IF NOT EXISTS provider_commission_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      commission_type TEXT NOT NULL CHECK(commission_type IN ('percentage', 'fixed')),
      rate_bps INTEGER NOT NULL DEFAULT 0 CHECK(rate_bps >= 0 AND rate_bps <= 10000),
      fixed_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK(fixed_amount_cents >= 0),
      effective_from TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_commission_rule
      ON provider_commission_rules(provider_id)
      WHERE active = 1;

    CREATE TABLE IF NOT EXISTS commission_settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      settlement_reference TEXT NOT NULL UNIQUE,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      total_commission_cents INTEGER NOT NULL CHECK(total_commission_cents >= 0),
      adjustment_cents INTEGER NOT NULL DEFAULT 0,
      net_payout_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'settled' CHECK(status IN ('settled', 'cancelled')),
      notes TEXT DEFAULT '',
      settled_by TEXT NOT NULL DEFAULT 'System',
      settled_at TEXT DEFAULT CURRENT_TIMESTAMP,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS provider_commissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
      payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
      rule_id INTEGER REFERENCES provider_commission_rules(id) ON DELETE SET NULL,
      commission_type TEXT NOT NULL CHECK(commission_type IN ('percentage', 'fixed')),
      rate_bps_snapshot INTEGER NOT NULL DEFAULT 0,
      fixed_amount_cents_snapshot INTEGER NOT NULL DEFAULT 0,
      base_amount_cents INTEGER NOT NULL CHECK(base_amount_cents >= 0),
      commission_cents INTEGER NOT NULL CHECK(commission_cents >= 0),
      adjustment_cents INTEGER NOT NULL DEFAULT 0,
      net_commission_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'settled', 'void')),
      settlement_id INTEGER REFERENCES commission_settlements(id) ON DELETE SET NULL,
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_commission_per_payment
      ON provider_commissions(payment_id)
      WHERE status != 'void';

    CREATE INDEX IF NOT EXISTS idx_commissions_provider_status
      ON provider_commissions(provider_id, status);

    CREATE TABLE IF NOT EXISTS discount_coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      discount_type TEXT NOT NULL CHECK(discount_type IN ('fixed', 'percentage')),
      discount_value INTEGER NOT NULL CHECK(discount_value > 0),
      max_discount_cents INTEGER CHECK(max_discount_cents IS NULL OR max_discount_cents >= 0),
      min_invoice_cents INTEGER NOT NULL DEFAULT 0 CHECK(min_invoice_cents >= 0),
      usage_limit INTEGER CHECK(usage_limit IS NULL OR usage_limit > 0),
      used_count INTEGER NOT NULL DEFAULT 0 CHECK(used_count >= 0),
      service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
      start_date TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS coupon_redemptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      coupon_id INTEGER NOT NULL REFERENCES discount_coupons(id) ON DELETE RESTRICT,
      invoice_id INTEGER NOT NULL UNIQUE REFERENCES invoices(id) ON DELETE CASCADE,
      discount_applied_cents INTEGER NOT NULL CHECK(discount_applied_cents >= 0),
      redeemed_by TEXT NOT NULL DEFAULT 'System',
      redeemed_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS financial_reconciliations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reconciliation_date TEXT NOT NULL UNIQUE,
      expected_total_cents INTEGER NOT NULL DEFAULT 0,
      recorded_total_cents INTEGER NOT NULL DEFAULT 0,
      cash_total_cents INTEGER NOT NULL DEFAULT 0,
      card_total_cents INTEGER NOT NULL DEFAULT 0,
      upi_total_cents INTEGER NOT NULL DEFAULT 0,
      bank_transfer_total_cents INTEGER NOT NULL DEFAULT 0,
      outstanding_balance_cents INTEGER NOT NULL DEFAULT 0,
      refund_total_cents INTEGER NOT NULL DEFAULT 0,
      commission_liability_cents INTEGER NOT NULL DEFAULT 0,
      discrepancy_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'matched' CHECK(status IN ('matched', 'discrepancy', 'resolved')),
      notes TEXT DEFAULT '',
      reconciled_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS financial_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT NOT NULL DEFAULT 'System',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT NOT NULL,
      metadata_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_financial_audit_created
      ON financial_audit_logs(created_at DESC, entity_type);
  `);

  const catCount = targetDb.prepare('SELECT COUNT(*) AS count FROM expense_categories').get().count;
  if (catCount === 0) {
    const insertCat = targetDb.prepare(`
      INSERT INTO expense_categories (name, description, is_default, active)
      VALUES (?, ?, 1, 1)
    `);
    const seedCats = targetDb.transaction(() => {
      for (const [name, desc] of DEFAULT_EXPENSE_CATEGORIES) {
        insertCat.run(name, desc);
      }
    });
    seedCats();
  }
}

module.exports = {
  ensureFinanceSchema,
  DEFAULT_EXPENSE_CATEGORIES,
};
