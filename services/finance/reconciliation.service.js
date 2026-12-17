const { AppError } = require('../../middleware/errorHandler');
const { isValidDate } = require('../../utils/validators');
const { toMajorUnits } = require('../../utils/finance/currency');
const { getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { logFinancialAudit } = require('./audit.service');

/**
 * Computes daily reconciliation totals directly from existing ledger records
 * without mutating historical payment rows.
 */
function computeDailyReconciliation(db, targetDate) {
  const date = targetDate || getTodayIsoDate();
  if (!isValidDate(date)) {
    throw new AppError('Invalid date (expected YYYY-MM-DD)', 400);
  }

  // Expected total: invoices issued on this date (non-void)
  const expectedRow = db.prepare(`
    SELECT COALESCE(SUM(total_cents), 0) AS expected_total_cents
    FROM invoices
    WHERE issue_date = ? AND status != 'void'
  `).get(date);

  const paymentRow = db.prepare(`
    SELECT
      COALESCE(SUM(amount_cents), 0) AS recorded_total_cents,
      COALESCE(SUM(CASE WHEN method = 'cash' THEN amount_cents ELSE 0 END), 0) AS cash_total_cents,
      COALESCE(SUM(CASE WHEN method = 'card' THEN amount_cents ELSE 0 END), 0) AS card_total_cents,
      COALESCE(SUM(CASE WHEN method = 'upi' THEN amount_cents ELSE 0 END), 0) AS upi_total_cents,
      COALESCE(SUM(CASE WHEN method = 'bank_transfer' THEN amount_cents ELSE 0 END), 0) AS bank_transfer_total_cents,
      COALESCE(SUM(CASE WHEN record_source = 'manual' THEN amount_cents ELSE 0 END), 0) AS manual_total_cents,
      COALESCE(SUM(CASE WHEN record_source = 'gateway_verified' THEN amount_cents ELSE 0 END), 0) AS gateway_total_cents,
      COUNT(*) AS payment_count
    FROM payments
    WHERE payment_date = ? AND status = 'completed'
  `).get(date);

  const outstandingRow = db.prepare(`
    SELECT COALESCE(SUM(balance_due_cents), 0) AS outstanding_balance_cents
    FROM invoices
    WHERE status IN ('issued', 'partially_paid', 'overdue')
  `).get();

  const refundRow = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS refund_total_cents
    FROM refunds
    WHERE status = 'processed' AND date(COALESCE(processed_at, updated_at)) = ?
  `).get(date);

  const commissionRow = db.prepare(`
    SELECT COALESCE(SUM(net_commission_cents), 0) AS commission_liability_cents
    FROM provider_commissions
    WHERE status = 'pending'
  `).get();

  const expectedTotalCents = expectedRow.expected_total_cents || 0;
  const recordedTotalCents = paymentRow.recorded_total_cents || 0;
  const discrepancyCents = recordedTotalCents - expectedTotalCents;

  const saved = db.prepare(`
    SELECT * FROM financial_reconciliations WHERE reconciliation_date = ?
  `).get(date);

  return {
    date,
    expectedTotalCents,
    expectedTotal: toMajorUnits(expectedTotalCents),
    recordedTotalCents,
    recordedTotal: toMajorUnits(recordedTotalCents),
    paymentCount: paymentRow.payment_count || 0,
    byMethod: {
      cashCents: paymentRow.cash_total_cents || 0,
      cash: toMajorUnits(paymentRow.cash_total_cents || 0),
      cardCents: paymentRow.card_total_cents || 0,
      card: toMajorUnits(paymentRow.card_total_cents || 0),
      upiCents: paymentRow.upi_total_cents || 0,
      upi: toMajorUnits(paymentRow.upi_total_cents || 0),
      bankTransferCents: paymentRow.bank_transfer_total_cents || 0,
      bankTransfer: toMajorUnits(paymentRow.bank_transfer_total_cents || 0),
    },
    bySource: {
      manualCents: paymentRow.manual_total_cents || 0,
      manual: toMajorUnits(paymentRow.manual_total_cents || 0),
      gatewayVerifiedCents: paymentRow.gateway_total_cents || 0,
      gatewayVerified: toMajorUnits(paymentRow.gateway_total_cents || 0),
    },
    outstandingBalanceCents: outstandingRow.outstanding_balance_cents || 0,
    outstandingBalance: toMajorUnits(outstandingRow.outstanding_balance_cents || 0),
    refundTotalCents: refundRow.refund_total_cents || 0,
    refundTotal: toMajorUnits(refundRow.refund_total_cents || 0),
    commissionLiabilityCents: commissionRow.commission_liability_cents || 0,
    commissionLiability: toMajorUnits(commissionRow.commission_liability_cents || 0),
    discrepancyCents,
    discrepancy: toMajorUnits(discrepancyCents),
    suggestedStatus: discrepancyCents === 0 ? 'matched' : 'discrepancy',
    savedRecord: saved ? {
      id: saved.id,
      status: saved.status,
      notes: saved.notes || '',
      reconciledBy: saved.reconciled_by,
      updatedAt: saved.updated_at,
    } : null,
  };
}

function getReconciliationOverview(db, query = {}) {
  const current = computeDailyReconciliation(db, query.date);
  const history = db.prepare(`
    SELECT * FROM financial_reconciliations
    ORDER BY reconciliation_date DESC
    LIMIT 30
  `).all().map(r => ({
    id: r.id,
    reconciliationDate: r.reconciliation_date,
    expectedTotal: toMajorUnits(r.expected_total_cents),
    recordedTotal: toMajorUnits(r.recorded_total_cents),
    cashTotal: toMajorUnits(r.cash_total_cents),
    outstandingBalance: toMajorUnits(r.outstanding_balance_cents),
    refundTotal: toMajorUnits(r.refund_total_cents),
    commissionLiability: toMajorUnits(r.commission_liability_cents),
    discrepancy: toMajorUnits(r.discrepancy_cents),
    status: r.status,
    notes: r.notes || '',
    reconciledBy: r.reconciled_by,
    updatedAt: r.updated_at,
  }));

  return { current, history };
}

/**
 * Records or updates a daily closing reconciliation snapshot without touching
 * historical payment records.
 */
function saveDailyReconciliation(db, body = {}, actor = 'System') {
  const snapshot = computeDailyReconciliation(db, body.date);
  const requestedStatus = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';
  const status = ['matched', 'discrepancy', 'resolved'].includes(requestedStatus)
    ? requestedStatus
    : snapshot.suggestedStatus;
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT id FROM financial_reconciliations WHERE reconciliation_date = ?').get(snapshot.date);
    let recordId;

    if (existing) {
      db.prepare(`
        UPDATE financial_reconciliations
        SET expected_total_cents = ?, recorded_total_cents = ?,
            cash_total_cents = ?, card_total_cents = ?, upi_total_cents = ?, bank_transfer_total_cents = ?,
            outstanding_balance_cents = ?, refund_total_cents = ?, commission_liability_cents = ?,
            discrepancy_cents = ?, status = ?, notes = ?, reconciled_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        snapshot.expectedTotalCents,
        snapshot.recordedTotalCents,
        snapshot.byMethod.cashCents,
        snapshot.byMethod.cardCents,
        snapshot.byMethod.upiCents,
        snapshot.byMethod.bankTransferCents,
        snapshot.outstandingBalanceCents,
        snapshot.refundTotalCents,
        snapshot.commissionLiabilityCents,
        snapshot.discrepancyCents,
        status,
        notes,
        actor,
        existing.id
      );
      recordId = existing.id;
    } else {
      const info = db.prepare(`
        INSERT INTO financial_reconciliations (
          reconciliation_date, expected_total_cents, recorded_total_cents,
          cash_total_cents, card_total_cents, upi_total_cents, bank_transfer_total_cents,
          outstanding_balance_cents, refund_total_cents, commission_liability_cents,
          discrepancy_cents, status, notes, reconciled_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        snapshot.date,
        snapshot.expectedTotalCents,
        snapshot.recordedTotalCents,
        snapshot.byMethod.cashCents,
        snapshot.byMethod.cardCents,
        snapshot.byMethod.upiCents,
        snapshot.byMethod.bankTransferCents,
        snapshot.outstandingBalanceCents,
        snapshot.refundTotalCents,
        snapshot.commissionLiabilityCents,
        snapshot.discrepancyCents,
        status,
        notes,
        actor
      );
      recordId = info.lastInsertRowid;
    }

    logFinancialAudit(db, {
      actor,
      action: 'RECONCILIATION_RECORDED',
      entityType: 'reconciliation',
      entityId: recordId,
      details: `Saved daily closing reconciliation for ${snapshot.date} (${status}, discrepancy $${snapshot.discrepancy.toFixed(2)})`,
      metadata: { date: snapshot.date, status, discrepancyCents: snapshot.discrepancyCents },
    });

    return computeDailyReconciliation(db, snapshot.date);
  });

  return tx();
}

module.exports = {
  computeDailyReconciliation,
  getReconciliationOverview,
  saveDailyReconciliation,
};
