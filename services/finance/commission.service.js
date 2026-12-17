const { AppError } = require('../../middleware/errorHandler');
const { isValidDate, isValidDateRange, parsePositiveInt } = require('../../utils/validators');
const { toMinorUnits, toMajorUnits } = require('../../utils/finance/currency');
const { generateUniqueReference } = require('../../utils/finance/invoiceNumber');
const { getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { logFinancialAudit } = require('./audit.service');

function serializeRule(row) {
  return {
    id: row.id,
    providerId: row.provider_id,
    providerName: row.provider_name || null,
    commissionType: row.commission_type,
    rateBps: row.rate_bps,
    ratePct: Number((row.rate_bps / 100).toFixed(2)),
    fixedAmountCents: row.fixed_amount_cents,
    fixedAmount: toMajorUnits(row.fixed_amount_cents),
    effectiveFrom: row.effective_from,
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeCommission(row) {
  return {
    id: row.id,
    providerId: row.provider_id,
    providerName: row.provider_name || null,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number || null,
    paymentId: row.payment_id,
    paymentReference: row.payment_reference || null,
    paymentDate: row.payment_date || null,
    commissionType: row.commission_type,
    rateBpsSnapshot: row.rate_bps_snapshot,
    ratePctSnapshot: Number((row.rate_bps_snapshot / 100).toFixed(2)),
    fixedAmountCentsSnapshot: row.fixed_amount_cents_snapshot,
    baseAmountCents: row.base_amount_cents,
    baseAmount: toMajorUnits(row.base_amount_cents),
    commissionCents: row.commission_cents,
    commission: toMajorUnits(row.commission_cents),
    adjustmentCents: row.adjustment_cents,
    adjustment: toMajorUnits(row.adjustment_cents),
    netCommissionCents: row.net_commission_cents,
    netCommission: toMajorUnits(row.net_commission_cents),
    status: row.status,
    settlementId: row.settlement_id,
    notes: row.notes || '',
    createdAt: row.created_at,
  };
}

function setProviderCommissionRule(db, body = {}, actor = 'System') {
  const providerId = parsePositiveInt(body.providerId, 'providerId');
  const provider = db.prepare('SELECT id, name FROM providers WHERE id = ?').get(providerId);
  if (!provider) throw new AppError('Provider not found', 404);

  const commissionType = body.commissionType;
  if (!['percentage', 'fixed'].includes(commissionType)) {
    throw new AppError("commissionType must be 'percentage' or 'fixed'", 400);
  }

  let rateBps = 0;
  let fixedAmountCents = 0;

  if (commissionType === 'percentage') {
    if (body.rateBps !== undefined && body.rateBps !== null && body.rateBps !== '') {
      rateBps = Number(body.rateBps);
    } else {
      const pct = Number(body.ratePct);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        throw new AppError('ratePct must be between 0 and 100', 400);
      }
      rateBps = Math.round((pct + Number.EPSILON) * 100);
    }
    if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10000) {
      throw new AppError('rateBps must be an integer between 0 and 10000', 400);
    }
  } else {
    fixedAmountCents = body.fixedAmountCents !== undefined
      ? Number(body.fixedAmountCents)
      : toMinorUnits(body.fixedAmount);
    if (!Number.isSafeInteger(fixedAmountCents) || fixedAmountCents < 0) {
      throw new AppError('fixedAmount must be non-negative', 400);
    }
  }

  const effectiveFrom = body.effectiveFrom || getTodayIsoDate();
  if (!isValidDate(effectiveFrom)) {
    throw new AppError('Invalid effectiveFrom date (expected YYYY-MM-DD)', 400);
  }

  const tx = db.transaction(() => {
    // Deactivate prior active rule while preserving historical snapshots on existing commission rows
    db.prepare(`
      UPDATE provider_commission_rules
      SET active = 0, updated_at = CURRENT_TIMESTAMP
      WHERE provider_id = ? AND active = 1
    `).run(providerId);

    const info = db.prepare(`
      INSERT INTO provider_commission_rules (
        provider_id, commission_type, rate_bps, fixed_amount_cents, effective_from, active
      ) VALUES (?, ?, ?, ?, ?, 1)
    `).run(providerId, commissionType, rateBps, fixedAmountCents, effectiveFrom);

    logFinancialAudit(db, {
      actor,
      action: 'COMMISSION_RULE_SET',
      entityType: 'commission_rule',
      entityId: info.lastInsertRowid,
      details: `Set ${commissionType} commission rule for ${provider.name} (${commissionType === 'percentage' ? `${(rateBps / 100).toFixed(2)}%` : `$${toMajorUnits(fixedAmountCents).toFixed(2)}`})`,
    });

    const row = db.prepare(`
      SELECT r.*, p.name AS provider_name
      FROM provider_commission_rules r JOIN providers p ON r.provider_id = p.id
      WHERE r.id = ?
    `).get(info.lastInsertRowid);
    return serializeRule(row);
  });

  return tx();
}

/**
 * Calculates and accrues a commission entry inside an active payment transaction.
 */
function accrueCommissionForPaymentTx(db, { providerId, invoiceId, paymentId, paymentAmountCents, paymentDate }) {
  if (!providerId || paymentAmountCents <= 0) return null;

  const rule = db.prepare(`
    SELECT * FROM provider_commission_rules
    WHERE provider_id = ? AND active = 1 AND effective_from <= ?
    ORDER BY id DESC LIMIT 1
  `).get(providerId, paymentDate);

  if (!rule) return null;

  const existing = db.prepare(`
    SELECT 1 FROM provider_commissions WHERE payment_id = ? AND status != 'void'
  `).get(paymentId);
  if (existing) return null;

  const commissionCents = rule.commission_type === 'percentage'
    ? Math.round((paymentAmountCents * rule.rate_bps) / 10000)
    : rule.fixed_amount_cents;

  const info = db.prepare(`
    INSERT INTO provider_commissions (
      provider_id, invoice_id, payment_id, rule_id,
      commission_type, rate_bps_snapshot, fixed_amount_cents_snapshot,
      base_amount_cents, commission_cents, adjustment_cents, net_commission_cents,
      status, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'pending', '')
  `).run(
    providerId,
    invoiceId,
    paymentId,
    rule.id,
    rule.commission_type,
    rule.rate_bps,
    rule.fixed_amount_cents,
    paymentAmountCents,
    commissionCents,
    commissionCents
  );

  return info.lastInsertRowid;
}

/**
 * Adjusts provider commission when a refund is processed against a payment.
 */
function applyRefundCommissionAdjustmentTx(db, { paymentId, paymentAmountCents, refundAmountCents, refundReference }) {
  const commission = db.prepare(`
    SELECT * FROM provider_commissions WHERE payment_id = ? AND status != 'void'
  `).get(paymentId);

  if (!commission || paymentAmountCents <= 0) return;

  const clawbackCents = Math.round((commission.commission_cents * refundAmountCents) / paymentAmountCents);
  if (clawbackCents <= 0) return;

  const newAdjustment = commission.adjustment_cents - clawbackCents;
  const newNet = Math.max(0, commission.commission_cents + newAdjustment);
  const noteSuffix = `Refund clawback (${refundReference}): -$${toMajorUnits(clawbackCents).toFixed(2)}`;
  const nextNotes = [commission.notes, noteSuffix].filter(Boolean).join(' | ');

  if (commission.status === 'pending') {
    db.prepare(`
      UPDATE provider_commissions
      SET adjustment_cents = ?, net_commission_cents = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newAdjustment, newNet, nextNotes, commission.id);
  } else {
    // Already settled: record an explicit negative adjustment note on the settled entry
    // and ensure future reporting reflects the clawback adjustment.
    db.prepare(`
      UPDATE provider_commissions
      SET adjustment_cents = ?, net_commission_cents = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newAdjustment, newNet, nextNotes, commission.id);
  }
}

function createCommissionSettlement(db, body = {}, actor = 'System') {
  const providerId = parsePositiveInt(body.providerId, 'providerId');
  const provider = db.prepare('SELECT id, name FROM providers WHERE id = ?').get(providerId);
  if (!provider) throw new AppError('Provider not found', 404);

  const periodStart = body.periodStart || '1970-01-01';
  const periodEnd = body.periodEnd || getTodayIsoDate();
  if (!isValidDate(periodStart) || !isValidDate(periodEnd) || !isValidDateRange(periodStart, periodEnd)) {
    throw new AppError('Valid periodStart and periodEnd (periodEnd >= periodStart) are required', 400);
  }

  let extraAdjustmentCents = 0;
  if (body.adjustmentCents !== undefined && body.adjustmentCents !== null && body.adjustmentCents !== '') {
    extraAdjustmentCents = Number(body.adjustmentCents);
    if (!Number.isSafeInteger(extraAdjustmentCents)) {
      throw new AppError('adjustmentCents must be an integer', 400);
    }
  } else if (body.adjustment !== undefined && body.adjustment !== null && body.adjustment !== '') {
    extraAdjustmentCents = toMinorUnits(body.adjustment);
  }

  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

  const tx = db.transaction(() => {
    const pendingRows = db.prepare(`
      SELECT pc.*, pay.payment_date
      FROM provider_commissions pc
      JOIN payments pay ON pc.payment_id = pay.id
      WHERE pc.provider_id = ?
        AND pc.status = 'pending'
        AND pc.settlement_id IS NULL
        AND pay.payment_date >= ?
        AND pay.payment_date <= ?
    `).all(providerId, periodStart, periodEnd);

    if (pendingRows.length === 0) {
      throw new AppError('No unsettled pending commissions found for this provider and period', 409);
    }

    const totalCommissionCents = pendingRows.reduce((sum, r) => sum + r.commission_cents, 0);
    const existingAdjustments = pendingRows.reduce((sum, r) => sum + r.adjustment_cents, 0);
    const totalAdjustments = existingAdjustments + extraAdjustmentCents;
    const netPayoutCents = Math.max(0, totalCommissionCents + totalAdjustments);

    const settlementReference = generateUniqueReference(db, 'commission_settlements', 'settlement_reference', 'SET');
    const info = db.prepare(`
      INSERT INTO commission_settlements (
        settlement_reference, provider_id, period_start, period_end,
        total_commission_cents, adjustment_cents, net_payout_cents,
        status, notes, settled_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'settled', ?, ?)
    `).run(
      settlementReference,
      providerId,
      periodStart,
      periodEnd,
      totalCommissionCents,
      totalAdjustments,
      netPayoutCents,
      notes,
      actor
    );

    const settlementId = info.lastInsertRowid;
    const markSettled = db.prepare(`
      UPDATE provider_commissions
      SET status = 'settled', settlement_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'pending' AND settlement_id IS NULL
    `);

    for (const row of pendingRows) {
      const res = markSettled.run(settlementId, row.id);
      if (res.changes === 0) {
        throw new AppError('Concurrent duplicate commission settlement prevented', 409);
      }
    }

    logFinancialAudit(db, {
      actor,
      action: 'COMMISSION_SETTLED',
      entityType: 'commission_settlement',
      entityId: settlementId,
      details: `Settled ${pendingRows.length} commission(s) for ${provider.name} (${settlementReference}): $${toMajorUnits(netPayoutCents).toFixed(2)}`,
      metadata: { settlementReference, providerId, count: pendingRows.length, netPayoutCents },
    });

    return db.prepare(`
      SELECT cs.*, p.name AS provider_name
      FROM commission_settlements cs JOIN providers p ON cs.provider_id = p.id
      WHERE cs.id = ?
    `).get(settlementId);
  });

  const settlement = tx();
  return {
    id: settlement.id,
    settlementReference: settlement.settlement_reference,
    providerId: settlement.provider_id,
    providerName: settlement.provider_name,
    periodStart: settlement.period_start,
    periodEnd: settlement.period_end,
    totalCommissionCents: settlement.total_commission_cents,
    totalCommission: toMajorUnits(settlement.total_commission_cents),
    adjustmentCents: settlement.adjustment_cents,
    adjustment: toMajorUnits(settlement.adjustment_cents),
    netPayoutCents: settlement.net_payout_cents,
    netPayout: toMajorUnits(settlement.net_payout_cents),
    status: settlement.status,
    notes: settlement.notes || '',
    settledBy: settlement.settled_by,
    settledAt: settlement.settled_at,
  };
}

function listCommissions(db, query = {}) {
  const conditions = [];
  const params = [];
  if (query.providerId && query.providerId !== 'all') {
    conditions.push('pc.provider_id = ?');
    params.push(parsePositiveInt(query.providerId, 'providerId'));
  }
  if (query.status && query.status !== 'all') {
    if (!['pending', 'settled', 'void'].includes(query.status)) {
      throw new AppError('Invalid commission status filter', 400);
    }
    conditions.push('pc.status = ?');
    params.push(query.status);
  }
  if (query.startDate) {
    if (!isValidDate(query.startDate)) throw new AppError('Invalid startDate', 400);
    conditions.push('pay.payment_date >= ?');
    params.push(query.startDate);
  }
  if (query.endDate) {
    if (!isValidDate(query.endDate)) throw new AppError('Invalid endDate', 400);
    conditions.push('pay.payment_date <= ?');
    params.push(query.endDate);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const entries = db.prepare(`
    SELECT pc.*, p.name AS provider_name, i.invoice_number, pay.payment_reference, pay.payment_date
    FROM provider_commissions pc
    JOIN providers p ON pc.provider_id = p.id
    JOIN invoices i ON pc.invoice_id = i.id
    JOIN payments pay ON pc.payment_id = pay.id
    ${whereSql}
    ORDER BY pay.payment_date DESC, pc.id DESC
  `).all(...params).map(serializeCommission);

  const rules = db.prepare(`
    SELECT r.*, p.name AS provider_name
    FROM provider_commission_rules r
    JOIN providers p ON r.provider_id = p.id
    WHERE r.active = 1
    ORDER BY p.name ASC
  `).all().map(serializeRule);

  const providerEarnings = db.prepare(`
    SELECT
      p.id AS provider_id,
      p.name AS provider_name,
      p.specialty,
      COALESCE(SUM(CASE WHEN pc.status = 'pending' THEN pc.net_commission_cents ELSE 0 END), 0) AS pending_cents,
      COALESCE(SUM(CASE WHEN pc.status = 'settled' THEN pc.net_commission_cents ELSE 0 END), 0) AS settled_cents,
      COALESCE(SUM(CASE WHEN pc.status != 'void' THEN pc.net_commission_cents ELSE 0 END), 0) AS total_cents
    FROM providers p
    LEFT JOIN provider_commissions pc ON pc.provider_id = p.id
    GROUP BY p.id, p.name, p.specialty
    ORDER BY total_cents DESC, p.name ASC
  `).all().map(r => ({
    providerId: r.provider_id,
    providerName: r.provider_name,
    specialty: r.specialty,
    pendingCents: r.pending_cents,
    pending: toMajorUnits(r.pending_cents),
    settledCents: r.settled_cents,
    settled: toMajorUnits(r.settled_cents),
    totalCents: r.total_cents,
    total: toMajorUnits(r.total_cents),
  }));

  const settlements = db.prepare(`
    SELECT cs.*, p.name AS provider_name
    FROM commission_settlements cs
    JOIN providers p ON cs.provider_id = p.id
    ORDER BY cs.id DESC
    LIMIT 50
  `).all().map(s => ({
    id: s.id,
    settlementReference: s.settlement_reference,
    providerId: s.provider_id,
    providerName: s.provider_name,
    periodStart: s.period_start,
    periodEnd: s.period_end,
    netPayoutCents: s.net_payout_cents,
    netPayout: toMajorUnits(s.net_payout_cents),
    status: s.status,
    settledBy: s.settled_by,
    settledAt: s.settled_at,
  }));

  return {
    entries,
    rules,
    providerEarnings,
    settlements,
  };
}

function getProviderCommissionStatement(db, id, query = {}) {
  const providerId = parsePositiveInt(id, 'provider id');
  const provider = db.prepare('SELECT id, name, specialty FROM providers WHERE id = ?').get(providerId);
  if (!provider) throw new AppError('Provider not found', 404);

  const data = listCommissions(db, { ...query, providerId });
  const monthlyStatements = db.prepare(`
    SELECT
      strftime('%Y-%m', pay.payment_date) AS month,
      COUNT(*) AS payment_count,
      COALESCE(SUM(pc.base_amount_cents), 0) AS base_cents,
      COALESCE(SUM(pc.commission_cents), 0) AS gross_commission_cents,
      COALESCE(SUM(pc.adjustment_cents), 0) AS adjustment_cents,
      COALESCE(SUM(pc.net_commission_cents), 0) AS net_commission_cents
    FROM provider_commissions pc
    JOIN payments pay ON pc.payment_id = pay.id
    WHERE pc.provider_id = ? AND pc.status != 'void'
    GROUP BY month
    ORDER BY month DESC
  `).all(providerId).map(m => ({
    month: m.month,
    paymentCount: m.payment_count,
    baseAmount: toMajorUnits(m.base_cents),
    grossCommission: toMajorUnits(m.gross_commission_cents),
    adjustments: toMajorUnits(m.adjustment_cents),
    netCommission: toMajorUnits(m.net_commission_cents),
  }));

  return {
    provider,
    activeRule: data.rules.find(r => r.providerId === providerId) || null,
    summary: data.providerEarnings.find(p => p.providerId === providerId) || null,
    monthlyStatements,
    entries: data.entries,
    settlements: data.settlements.filter(s => s.providerId === providerId),
  };
}

module.exports = {
  setProviderCommissionRule,
  accrueCommissionForPaymentTx,
  applyRefundCommissionAdjustmentTx,
  createCommissionSettlement,
  listCommissions,
  getProviderCommissionStatement,
};
