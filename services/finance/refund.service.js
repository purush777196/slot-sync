const { AppError } = require('../../middleware/errorHandler');
const { isValidDate, parsePositiveInt } = require('../../utils/validators');
const { parseMonetaryInput, toMajorUnits } = require('../../utils/finance/currency');
const { generateUniqueReference } = require('../../utils/finance/invoiceNumber');
const { REFUND_STATUSES, parsePaginationParams, assertNonEmptyText } = require('../../utils/finance/financialValidation');
const { applyRefundCommissionAdjustmentTx } = require('./commission.service');
const { logFinancialAudit } = require('./audit.service');

function serializeRefund(row) {
  return {
    id: row.id,
    refundReference: row.refund_reference,
    paymentId: row.payment_id,
    paymentReference: row.payment_reference || null,
    paymentMethod: row.payment_method || null,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number || null,
    customerName: row.customer_name || null,
    amountCents: row.amount_cents,
    amount: toMajorUnits(row.amount_cents),
    reason: row.reason,
    status: row.status,
    isGatewayConfirmed: Boolean(row.is_gateway_confirmed),
    gatewayNote: row.gateway_note,
    requestedBy: row.requested_by,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    processedAt: row.processed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createRefundRequest(db, body = {}, actor = 'System') {
  const paymentId = parsePositiveInt(body.paymentId, 'paymentId');
  const reason = assertNonEmptyText(body.reason, 'reason');

  const tx = db.transaction(() => {
    const payment = db.prepare(`
      SELECT pay.*, i.paid_cents AS invoice_paid_cents, i.refunded_cents AS invoice_refunded_cents
      FROM payments pay
      JOIN invoices i ON pay.invoice_id = i.id
      WHERE pay.id = ?
    `).get(paymentId);

    if (!payment) throw new AppError('Payment not found', 404);
    if (payment.status !== 'completed') {
      throw new AppError('Refunds can only be requested for completed payments', 400);
    }

    const committedRow = db.prepare(`
      SELECT COALESCE(SUM(amount_cents), 0) AS committed_cents
      FROM refunds
      WHERE payment_id = ? AND status IN ('pending', 'approved', 'processed')
    `).get(paymentId);

    const remainingRefundable = payment.amount_cents - (committedRow.committed_cents || 0);
    if (remainingRefundable <= 0) {
      throw new AppError('This payment has already been fully refunded or has pending refunds covering the full amount', 409);
    }

    const isFullRefund = body.refundType === 'full';
    const amountCents = isFullRefund
      ? remainingRefundable
      : parseMonetaryInput(body, { fieldLabel: 'refund amount' });

    if (amountCents > remainingRefundable) {
      throw new AppError(
        `Refund exceeds available collected payment balance ($${toMajorUnits(remainingRefundable).toFixed(2)} remaining)`,
        400
      );
    }

    const netInvoiceCollected = payment.invoice_paid_cents - payment.invoice_refunded_cents;
    if (amountCents > netInvoiceCollected) {
      throw new AppError('Refund amount exceeds net collected invoice payments', 400);
    }

    const refundReference = generateUniqueReference(db, 'refunds', 'refund_reference', 'REF');
    const isGatewayConfirmed = body.isGatewayConfirmed === true ? 1 : 0;
    const gatewayNote = isGatewayConfirmed
      ? 'External gateway refund confirmed.'
      : 'Manual refund ledger record; no external payment gateway confirmation.';

    const info = db.prepare(`
      INSERT INTO refunds (
        refund_reference, payment_id, invoice_id, amount_cents, reason,
        status, is_gateway_confirmed, gateway_note, requested_by
      ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)
    `).run(
      refundReference,
      paymentId,
      payment.invoice_id,
      amountCents,
      reason,
      isGatewayConfirmed,
      gatewayNote,
      actor
    );

    logFinancialAudit(db, {
      actor,
      action: 'REFUND_REQUESTED',
      entityType: 'refund',
      entityId: info.lastInsertRowid,
      details: `Requested refund ${refundReference} of $${toMajorUnits(amountCents).toFixed(2)} for payment ${payment.payment_reference}: ${reason}`,
      metadata: { refundReference, paymentId, invoiceId: payment.invoice_id, amountCents, isGatewayConfirmed: Boolean(isGatewayConfirmed) },
    });

    const created = db.prepare(`
      SELECT r.*, pay.payment_reference, pay.method AS payment_method, i.invoice_number, i.customer_name
      FROM refunds r
      JOIN payments pay ON r.payment_id = pay.id
      JOIN invoices i ON r.invoice_id = i.id
      WHERE r.id = ?
    `).get(info.lastInsertRowid);

    return serializeRefund(created);
  });

  return tx();
}

const VALID_REFUND_TRANSITIONS = {
  pending: new Set(['approved', 'rejected', 'processed']),
  approved: new Set(['processed', 'rejected']),
  rejected: new Set([]),
  processed: new Set([]),
};

function updateRefundStatus(db, id, body = {}, actor = 'System') {
  const refundId = parsePositiveInt(id, 'refund id');
  const nextStatus = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';
  if (!REFUND_STATUSES.includes(nextStatus)) {
    throw new AppError(`Invalid refund status. Allowed: ${REFUND_STATUSES.join(', ')}`, 400);
  }

  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
    if (!existing) throw new AppError('Refund not found', 404);

    const allowed = VALID_REFUND_TRANSITIONS[existing.status] || new Set();
    if (!allowed.has(nextStatus)) {
      throw new AppError(`Invalid refund transition from '${existing.status}' to '${nextStatus}'`, 400);
    }

    const nowIso = new Date().toISOString();
    let isGatewayConfirmed = existing.is_gateway_confirmed;
    let gatewayNote = existing.gateway_note;

    if (nextStatus === 'processed') {
      if (body.isGatewayConfirmed === true) {
        isGatewayConfirmed = 1;
        gatewayNote = 'External gateway refund confirmed.';
      } else {
        isGatewayConfirmed = 0;
        gatewayNote = 'Manual refund processed in ledger; no external gateway refund confirmation.';
      }

      const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(existing.invoice_id);
      const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(existing.payment_id);

      const alreadyProcessedForPayment = db.prepare(`
        SELECT COALESCE(SUM(amount_cents), 0) AS total_cents
        FROM refunds WHERE payment_id = ? AND status = 'processed'
      `).get(existing.payment_id).total_cents;

      if (alreadyProcessedForPayment + existing.amount_cents > payment.amount_cents) {
        throw new AppError('Refund exceeds collected payment amount', 409);
      }

      const newRefundedCents = invoice.refunded_cents + existing.amount_cents;
      const netCollected = Math.max(0, invoice.paid_cents - newRefundedCents);
      const newBalanceDue = Math.max(0, invoice.total_cents - netCollected);

      let nextInvoiceStatus = invoice.status;
      if (invoice.status !== 'void') {
        if (newBalanceDue === 0) {
          nextInvoiceStatus = 'paid';
        } else if (netCollected > 0) {
          nextInvoiceStatus = 'partially_paid';
        } else {
          nextInvoiceStatus = 'issued';
        }
      }

      db.prepare(`
        UPDATE invoices
        SET refunded_cents = ?, balance_due_cents = ?, status = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(newRefundedCents, newBalanceDue, nextInvoiceStatus, invoice.id);

      // Adjust provider commission proportionally to refund
      applyRefundCommissionAdjustmentTx(db, {
        paymentId: payment.id,
        paymentAmountCents: payment.amount_cents,
        refundAmountCents: existing.amount_cents,
        refundReference: existing.refund_reference,
        actor,
      });
    }

    db.prepare(`
      UPDATE refunds
      SET status = ?,
          is_gateway_confirmed = ?,
          gateway_note = ?,
          reviewed_by = ?,
          reviewed_at = COALESCE(reviewed_at, ?),
          processed_at = CASE WHEN ? = 'processed' THEN ? ELSE processed_at END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextStatus, isGatewayConfirmed, gatewayNote, actor, nowIso, nextStatus, nowIso, refundId);

    logFinancialAudit(db, {
      actor,
      action: `REFUND_${nextStatus.toUpperCase()}`,
      entityType: 'refund',
      entityId: refundId,
      details: `Refund ${existing.refund_reference} transitioned from ${existing.status} to ${nextStatus}`,
      metadata: { refundReference: existing.refund_reference, previousStatus: existing.status, nextStatus, isGatewayConfirmed: Boolean(isGatewayConfirmed) },
    });

    const updated = db.prepare(`
      SELECT r.*, pay.payment_reference, pay.method AS payment_method, i.invoice_number, i.customer_name
      FROM refunds r
      JOIN payments pay ON r.payment_id = pay.id
      JOIN invoices i ON r.invoice_id = i.id
      WHERE r.id = ?
    `).get(refundId);

    return serializeRefund(updated);
  });

  return tx();
}

function listRefunds(db, query = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 20);
  const conditions = [];
  const params = [];

  if (query.status && query.status !== 'all') {
    if (!REFUND_STATUSES.includes(query.status)) {
      throw new AppError(`Invalid status filter. Allowed: ${REFUND_STATUSES.join(', ')}`, 400);
    }
    conditions.push('r.status = ?');
    params.push(query.status);
  }
  if (query.startDate) {
    if (!isValidDate(query.startDate)) throw new AppError('Invalid startDate', 400);
    conditions.push('date(r.created_at) >= ?');
    params.push(query.startDate);
  }
  if (query.endDate) {
    if (!isValidDate(query.endDate)) throw new AppError('Invalid endDate', 400);
    conditions.push('date(r.created_at) <= ?');
    params.push(query.endDate);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS count FROM refunds r ${whereSql}`).get(...params).count;

  const rows = db.prepare(`
    SELECT r.*, pay.payment_reference, pay.method AS payment_method, i.invoice_number, i.customer_name
    FROM refunds r
    JOIN payments pay ON r.payment_id = pay.id
    JOIN invoices i ON r.invoice_id = i.id
    ${whereSql}
    ORDER BY r.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  return {
    refunds: rows.map(serializeRefund),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

module.exports = {
  serializeRefund,
  createRefundRequest,
  updateRefundStatus,
  listRefunds,
};
