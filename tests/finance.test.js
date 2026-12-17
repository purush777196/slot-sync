const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const express = require('express');

const { notFoundHandler, errorHandler } = require('../middleware/errorHandler');
const { ensureFinanceSchema } = require('../services/finance/schema');
const { createFinanceRouter } = require('../routes/finance.routes');
const { toMinorUnits, toMajorUnits } = require('../utils/finance/currency');
const { calculateTaxCents, resolveTaxRateBps } = require('../utils/finance/taxCalculator');
const { calculateDiscountCents } = require('../utils/finance/discountCalculator');
const { createInvoice, getInvoiceById, voidInvoice } = require('../services/finance/invoice.service');
const { recordPayment } = require('../services/finance/payment.service');
const { createRefundRequest, updateRefundStatus } = require('../services/finance/refund.service');
const { createExpense, updateExpense, voidExpense, exportExpensesCsv } = require('../services/finance/expense.service');
const { setProviderCommissionRule, createCommissionSettlement, listCommissions } = require('../services/finance/commission.service');
const { createCoupon, validateCouponForInvoice } = require('../services/finance/coupon.service');
const { computeDailyReconciliation, saveDailyReconciliation } = require('../services/finance/reconciliation.service');
const { getFinancialOverview: getFinanceOverview } = require('../services/finance/finance.service');
const { getProfitAndLossReport, exportFinancialReportCsv } = require('../services/finance/reporting.service');
const { parseFinanceDateRange } = require('../utils/finance/financialValidation');

function createFinanceTestDb() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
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
    );
    CREATE TABLE services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      price REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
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
    );
  `);

  ensureFinanceSchema(db);

  db.prepare(`INSERT INTO providers (id, name, specialty) VALUES (1, 'Dr. Sarah Chen', 'Dermatology')`).run();
  db.prepare(`INSERT INTO services (id, name, duration_minutes, price) VALUES (1, 'Consultation', 30, 150.00), (2, 'Review', 60, 300.00)`).run();
  db.prepare(`
    INSERT INTO appointments (id, booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status)
    VALUES (1, 'SS-1001', 1, 1, 'Alice Smith', 'alice@example.com', '2026-12-10', '09:00', 'Completed')
  `).run();

  return db;
}

function startFinanceServer(db, injectUser = null) {
  const app = express();
  app.use(express.json());
  if (injectUser) {
    app.use((req, _res, next) => {
      req.user = injectUser;
      next();
    });
  }
  app.use('/api/finance', createFinanceRouter(db));
  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('Tax, discount, and minor-unit currency calculations avoid floating-point drift', () => {
  assert.equal(toMinorUnits(19.99), 1999);
  assert.equal(toMajorUnits(1999), 19.99);
  assert.equal(resolveTaxRateBps(8.25), 825);
  assert.equal(calculateTaxCents(10000, 825), 825);
  assert.equal(calculateDiscountCents({ subtotalCents: 20000, discountType: 'percentage', discountValue: 1500, maxDiscountCents: 2500 }), 2500);
  assert.equal(calculateDiscountCents({ subtotalCents: 1000, discountType: 'fixed', discountValue: 5000 }), 1000);
});

test('Invoice creation snapshots historical service price, applies tax/coupon, and prevents duplicates', () => {
  const db = createFinanceTestDb();

  createCoupon(db, {
    code: 'SAVE20',
    discountType: 'percentage',
    discountValue: 20,
    maxDiscount: 50,
    usageLimit: 1,
    startDate: '2026-12-01',
    expiryDate: '2026-12-31',
  }, 'admin@test');

  const created = createInvoice(db, {
    appointmentId: 1,
    issueDate: '2026-12-10',
    dueDate: '2026-12-24',
    taxRatePct: 10,
    couponCode: 'SAVE20',
  }, 'admin@test');

  // Subtotal 150.00 -> 20% discount = 30.00 -> taxable 120.00 -> 10% tax = 12.00 -> total 132.00
  assert.equal(created.invoice.subtotalCents, 15000);
  assert.equal(created.invoice.discountCents, 3000);
  assert.equal(created.invoice.taxCents, 1200);
  assert.equal(created.invoice.totalCents, 13200);
  assert.equal(created.invoice.balanceDueCents, 13200);

  // Changing catalog service price later must not mutate historical invoice item price
  db.prepare('UPDATE services SET price = 999.00 WHERE id = 1').run();
  const refetched = getInvoiceById(db, created.invoice.id);
  assert.equal(refetched.items[0].unitPriceCents, 15000);

  // Duplicate active invoice for same appointment must fail
  assert.throws(() => createInvoice(db, { appointmentId: 1 }, 'admin@test'), /already exists/);

  // Coupon usage limit (1) reached
  assert.throws(() => validateCouponForInvoice(db, { code: 'SAVE20', subtotalCents: 10000, date: '2026-12-10' }), /usage limit/);

  // Voiding releases coupon redemption
  voidInvoice(db, created.invoice.id, 'Created in error', 'admin@test');
  const revalidated = validateCouponForInvoice(db, { code: 'SAVE20', subtotalCents: 10000, date: '2026-12-10' });
  assert.equal(revalidated.valid, true);
});

test('Partial payments, duplicate prevention, overpayment rejection, and sensitive field blocking', () => {
  const db = createFinanceTestDb();
  const { invoice } = createInvoice(db, {
    customerName: 'Bob',
    issueDate: '2026-12-10',
    dueDate: '2026-12-20',
    items: [{ description: 'Care Package', unitPrice: 100, quantity: 1 }],
  }, 'finance@test');

  // Sensitive card fields must be rejected
  assert.throws(() => recordPayment(db, {
    invoiceId: invoice.id,
    amount: 50,
    method: 'card',
    cardNumber: '4111111111111111',
  }), /prohibited/);

  // Partial payment 1
  const p1 = recordPayment(db, {
    invoiceId: invoice.id,
    amount: 40,
    method: 'cash',
    paymentDate: '2026-12-10',
    idempotencyKey: 'idem-1',
  }, 'finance@test');
  assert.equal(p1.payment.recordSource, 'manual');
  assert.equal(p1.payment.gatewayVerified, false);

  let inv = getInvoiceById(db, invoice.id).invoice;
  assert.equal(inv.status, 'partially_paid');
  assert.equal(inv.balanceDueCents, 6000);

  // Duplicate idempotencyKey rejected
  assert.throws(() => recordPayment(db, {
    invoiceId: invoice.id,
    amount: 10,
    method: 'cash',
    idempotencyKey: 'idem-1',
  }), /Duplicate payment/);

  // Overpayment rejected & rolled back cleanly
  assert.throws(() => recordPayment(db, {
    invoiceId: invoice.id,
    amount: 70,
    method: 'upi',
  }), /Overpayment prevented/);
  inv = getInvoiceById(db, invoice.id).invoice;
  assert.equal(inv.paidCents, 4000);

  // Complete remaining balance
  recordPayment(db, {
    invoiceId: invoice.id,
    amount: 60,
    method: 'bank_transfer',
    paymentDate: '2026-12-11',
  }, 'finance@test');
  inv = getInvoiceById(db, invoice.id).invoice;
  assert.equal(inv.status, 'paid');
  assert.equal(inv.balanceDueCents, 0);
});

test('Refund validation prevents over-refunds, updates balances, and adjusts commissions', () => {
  const db = createFinanceTestDb();
  setProviderCommissionRule(db, {
    providerId: 1,
    commissionType: 'percentage',
    ratePct: 20,
    effectiveFrom: '2026-12-01',
  }, 'admin@test');

  const { invoice } = createInvoice(db, {
    appointmentId: 1,
    issueDate: '2026-12-10',
    dueDate: '2026-12-20',
  }, 'admin@test');

  const { payment } = recordPayment(db, {
    invoiceId: invoice.id,
    amount: 150,
    method: 'card',
    paymentDate: '2026-12-10',
  }, 'admin@test');

  // Change rule to 50% after payment; existing commission must keep historical 20% snapshot ($30)
  setProviderCommissionRule(db, {
    providerId: 1,
    commissionType: 'percentage',
    ratePct: 50,
    effectiveFrom: '2026-12-11',
  }, 'admin@test');

  let comm = listCommissions(db, { providerId: 1 });
  assert.equal(comm.entries[0].ratePctSnapshot, 20);
  assert.equal(comm.entries[0].netCommissionCents, 3000);

  // Cannot request refund exceeding payment
  assert.throws(() => createRefundRequest(db, {
    paymentId: payment.id,
    amount: 200,
    reason: 'Too high',
  }), /exceeds available collected payment/);

  // Request $50 partial refund
  const ref = createRefundRequest(db, {
    paymentId: payment.id,
    amount: 50,
    reason: 'Partial adjustment',
  }, 'admin@test');
  assert.equal(ref.isGatewayConfirmed, false);

  updateRefundStatus(db, ref.id, { status: 'approved' }, 'admin@test');
  const processed = updateRefundStatus(db, ref.id, { status: 'processed' }, 'admin@test');
  assert.equal(processed.status, 'processed');
  assert.equal(processed.isGatewayConfirmed, false);

  // Invoice balance reflects $50 refund -> $100 net paid, $50 balance due
  const updatedInv = getInvoiceById(db, invoice.id).invoice;
  assert.equal(updatedInv.refundedCents, 5000);
  assert.equal(updatedInv.balanceDueCents, 5000);
  assert.equal(updatedInv.status, 'partially_paid');

  // Commission adjusted proportionally (-1/3 of $30 = -$10 => $20 net)
  comm = listCommissions(db, { providerId: 1 });
  assert.equal(comm.entries[0].adjustmentCents, -1000);
  assert.equal(comm.entries[0].netCommissionCents, 2000);

  // Settle commission once, prevent duplicate settlement
  const settlement = createCommissionSettlement(db, {
    providerId: 1,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
  }, 'admin@test');
  assert.equal(settlement.netPayoutCents, 2000);
  assert.throws(() => createCommissionSettlement(db, {
    providerId: 1,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
  }, 'admin@test'), /No unsettled pending commissions/);
});

test('Expenses, financial reconciliation, reporting, and CSV injection safety', () => {
  const db = createFinanceTestDb();

  const exp = createExpense(db, {
    categoryId: 1,
    vendorName: '=HYPERLINK("http://evil")',
    description: 'Clinic rent',
    amount: 500,
    expenseDate: '2026-12-10',
    approvalStatus: 'approved',
  }, 'finance@test');

  const updatedExp = updateExpense(db, exp.id, { amount: 550 }, 'finance@test');
  assert.equal(updatedExp.amountCents, 55000);

  const expCsv = exportExpensesCsv(db, {});
  assert.ok(expCsv.includes(`"'=HYPERLINK(""http://evil"")"`));

  const voided = voidExpense(db, exp.id, 'Duplicate entry', 'finance@test');
  assert.equal(voided.approvalStatus, 'void');

  // Create approved expense + invoice + payment for P&L and reconciliation
  createExpense(db, {
    categoryId: 1,
    vendorName: 'Landlord LLC',
    description: 'Dec Rent',
    amount: 100,
    expenseDate: '2026-12-10',
    approvalStatus: 'approved',
  }, 'finance@test');

  const { invoice } = createInvoice(db, {
    appointmentId: 1,
    issueDate: '2026-12-10',
    dueDate: '2026-12-20',
  }, 'finance@test');

  const { payment } = recordPayment(db, {
    invoiceId: invoice.id,
    amount: 150,
    method: 'cash',
    paymentDate: '2026-12-10',
  }, 'finance@test');

  const rec = saveDailyReconciliation(db, { date: '2026-12-10', notes: 'Cash drawer counted' }, 'finance@test');
  assert.equal(rec.expectedTotalCents, 15000);
  assert.equal(rec.recordedTotalCents, 15000);
  assert.equal(rec.discrepancyCents, 0);
  assert.equal(rec.savedRecord.status, 'matched');

  // Verify reconciliation did NOT modify historical payment record
  const payAfter = db.prepare('SELECT amount_cents, method FROM payments WHERE id = ?').get(payment.id);
  assert.equal(payAfter.amount_cents, 15000);
  assert.equal(payAfter.method, 'cash');

  const filters = parseFinanceDateRange({ startDate: '2026-12-01', endDate: '2026-12-15' });
  filters.today = '2026-12-10';
  const overview = getFinanceOverview(db, filters);
  assert.equal(overview.kpis.totalCollectedRevenue, 150);
  assert.equal(overview.kpis.totalExpenses, 100);
  assert.equal(overview.kpis.netIncome, 50);

  const pnl = getProfitAndLossReport(db, filters);
  assert.equal(pnl.profitAndLoss.netOperatingIncome, 50);

  const pnlCsv = exportFinancialReportCsv(db, filters, 'profit-loss');
  assert.ok(pnlCsv.csv.includes('Net Operating Income,50.00'));
});

test('Finance API endpoints enforce authentication and role-based permissions', async () => {
  const db = createFinanceTestDb();
  const prevToken = process.env.FINANCE_API_TOKEN;
  delete process.env.FINANCE_API_TOKEN;

  // 1. Default without auth infrastructure -> 401 on sensitive finance endpoints
  const unauthSrv = await startFinanceServer(db, null);
  try {
    const endpoints = [
      '/api/finance/overview',
      '/api/finance/invoices',
      '/api/finance/payments',
      '/api/finance/refunds',
      '/api/finance/expenses',
      '/api/finance/commissions',
      '/api/finance/coupons',
      '/api/finance/reports/profit-loss',
      '/api/finance/reconciliation',
      '/api/finance/audit-logs',
    ];
    for (const ep of endpoints) {
      const r = await fetch(`${unauthSrv.baseUrl}${ep}`);
      assert.equal(r.status, 401, `Expected 401 for unauthenticated ${ep}`);
    }
  } finally {
    await new Promise(r => unauthSrv.server.close(r));
    if (prevToken !== undefined) process.env.FINANCE_API_TOKEN = prevToken;
  }

  // 2. Read-only role can GET but cannot POST
  const viewerSrv = await startFinanceServer(db, { id: 2, role: 'finance_viewer' });
  try {
    const getRes = await fetch(`${viewerSrv.baseUrl}/api/finance/overview`);
    assert.equal(getRes.status, 200);
    const postRes = await fetch(`${viewerSrv.baseUrl}/api/finance/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ categoryId: 1, vendorName: 'X', description: 'Y', amount: 10 }),
    });
    assert.equal(postRes.status, 403);
  } finally {
    await new Promise(r => viewerSrv.server.close(r));
  }

  // 3. Finance/Admin role succeeds end-to-end
  const adminSrv = await startFinanceServer(db, { id: 1, role: 'finance' });
  try {
    const invRes = await fetch(`${adminSrv.baseUrl}/api/finance/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appointmentId: 1, issueDate: '2026-12-10', dueDate: '2026-12-20' }),
    });
    assert.equal(invRes.status, 201);
    const invJson = await invRes.json();
    assert.equal(invJson.invoice.totalCents, 15000);
  } finally {
    await new Promise(r => adminSrv.server.close(r));
  }
});
