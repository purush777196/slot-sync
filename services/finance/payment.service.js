const { AppError } = require('../../middleware/errorHandler');
const { isValidDate, parsePositiveInt } = require('../../utils/validators');
const { parseMonetaryInput, toMajorUnits } = require('../../utils/finance/currency');
const { generateUniqueReference } = require('../../utils/finance/invoiceNumber');
const { getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { PAYMENT_METHODS, parsePaginationParams } = require('../../utils/finance/financialValidation');
const { accrueCommissionForPaymentTx } = require('./commission.service');
const { logFinancialAudit } = require('./audit.service');

const FORBIDDEN_PAYMENT_FIELDS = [
  'cardNumber', 'card_number', 'pan', 'cvv', 'cvc', 'pin',
  'bankAccount', 'accountNumber', 'account_number', 'routingNumber', 'routing_number',
  'iban', 'secret', 'password',
];

function serializePayment(row) {
  return {
    id: row.id,
    paymentReference: row.payment_reference,
    idempotencyKey: row.idempotency_key || null,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number || null,
    customerName: row.customer_name || null,
    appointmentId: row.appointment_id,
    providerId: row.provider_id || null,
    providerName: row.provider_name || null,
    amountCents: row.amount_cents,
    amount: toMajorUnits(row.amount_cents),
    method: row.method,
    recordSource: row.record_source,
    gatewayVerified: Boolean(row.gateway_verified),
    sourceNotice: row.gateway_verified
      ? 'Gateway-verified transaction'
      : 'Manual payment entry (not gateway-verified)',
    status: row.status,
    paymentDate: row.payment_date,
    notes: row.notes || '',
    recordedBy: row.recorded_by,
    createdAt: row.created_at,
  };
}

function rejectSensitivePaymentFields(body) {
  for (const key of FORBIDDEN_PAYMENT_FIELDS) {
    if (body[key] !== undefined && body[key] !== null && body[key] !== '') {
      throw new AppError(`Sensitive field '${key}' is prohibited and must never be submitted or stored`, 400);
    }
  }
}

function recordPayment(db, body = {}, actor = 'System') {
  rejectSensitivePaymentFields(body);

  const invoiceId = parsePositiveInt(body.invoiceId, 'invoiceId');
  const amountCents = parseMonetaryInput(body, { fieldLabel: 'payment amount' });
  const method = typeof body.method === 'string' ? body.method.trim().toLowerCase() : '';
  if (!PAYMENT_METHODS.includes(method)) {
    throw new AppError(`Invalid payment method. Allowed: ${PAYMENT_METHODS.join(', ')}`, 400);
  }

  const paymentDate = body.paymentDate || getTodayIsoDate();
  if (!isValidDate(paymentDate)) {
    throw new AppError('Invalid paymentDate (expected YYYY-MM-DD)', 400);
  }

  const idempotencyKey = typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
    ? body.idempotencyKey.trim()
    : null;
  const requestedRef = typeof body.paymentReference === 'string' && body.paymentReference.trim()
    ? body.paymentReference.trim()
    : null;

  // Manual entries are default; gateway_verified requires explicit server-verified flag
  const isGatewayVerified = body.recordSource === 'gateway_verified' && body.gatewayVerified === true;
  const recordSource = isGatewayVerified ? 'gateway_verified' : 'manual';

  const tx = db.transaction(() => {
    if (idempotencyKey) {
      const dupKey = db.prepare('SELECT id, payment_reference FROM payments WHERE idempotency_key = ?').get(idempotencyKey);
      if (dupKey) {
        throw new AppError(`Duplicate payment prevented (idempotencyKey already recorded as ${dupKey.payment_reference})`, 409);
      }
    }
    if (requestedRef) {
      const dupRef = db.prepare('SELECT id FROM payments WHERE payment_reference = ?').get(requestedRef);
      if (dupRef) {
        throw new AppError(`Duplicate payment reference '${requestedRef}' already exists`, 409);
      }
    }

    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
    if (!invoice) throw new AppError('Invoice not found', 404);
    if (invoice.status === 'void') throw new AppError('Cannot record payment for a void invoice', 400);
    if (invoice.status === 'draft') throw new AppError('Issue the draft invoice before recording payments', 400);
    if (invoice.balance_due_cents <= 0 || invoice.status === 'paid') {
      throw new AppError('Invoice is already paid in full', 409);
    }
    if (amountCents > invoice.balance_due_cents) {
      throw new AppError(
        `Overpayment prevented: payment ($${toMajorUnits(amountCents).toFixed(2)}) exceeds balance due ($${toMajorUnits(invoice.balance_due_cents).toFixed(2)})`,
        400
      );
    }

    const paymentReference = requestedRef || generateUniqueReference(db, 'payments', 'payment_reference', 'PAY');
    const payInfo = db.prepare(`
      INSERT INTO payments (
        payment_reference, idempotency_key, invoice_id, appointment_id,
        amount_cents, method, record_source, gateway_verified, status,
        payment_date, notes, recorded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)
    `).run(
      paymentReference,
      idempotencyKey,
      invoiceId,
      invoice.appointment_id,
      amountCents,
      method,
      recordSource,
      isGatewayVerified ? 1 : 0,
      paymentDate,
      typeof body.notes === 'string' ? body.notes.trim() : '',
      actor
    );

    const paymentId = payInfo.lastInsertRowid;
    const newPaidCents = invoice.paid_cents + amountCents;
    const newBalanceDueCents = Math.max(0, invoice.balance_due_cents - amountCents);
    const nextInvoiceStatus = newBalanceDueCents === 0 ? 'paid' : 'partially_paid';

    db.prepare(`
      UPDATE invoices
      SET paid_cents = ?, balance_due_cents = ?, status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newPaidCents, newBalanceDueCents, nextInvoiceStatus, invoiceId);

    // Accrue provider commission if invoice has a provider
    if (invoice.provider_id) {
      accrueCommissionForPaymentTx(db, {
        providerId: invoice.provider_id,
        invoiceId,
        paymentId,
        paymentAmountCents: amountCents,
        paymentDate,
        actor,
      });
    }

    logFinancialAudit(db, {
      actor,
      action: 'PAYMENT_RECORDED',
      entityType: 'payment',
      entityId: paymentId,
      details: `Recorded ${recordSource} ${method} payment ${paymentReference} of $${toMajorUnits(amountCents).toFixed(2)} for ${invoice.invoice_number}`,
      metadata: { paymentReference, invoiceId, amountCents, method, recordSource },
    });

    return getPaymentById(db, paymentId);
  });

  return tx();
}

function listPayments(db, query = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 20);
  const conditions = [];
  const params = [];

  if (query.method && query.method !== 'all') {
    if (!PAYMENT_METHODS.includes(query.method)) {
      throw new AppError(`Invalid method filter. Allowed: ${PAYMENT_METHODS.join(', ')}`, 400);
    }
    conditions.push('pay.method = ?');
    params.push(query.method);
  }
  if (query.recordSource && query.recordSource !== 'all') {
    if (!['manual', 'gateway_verified'].includes(query.recordSource)) {
      throw new AppError('Invalid recordSource filter', 400);
    }
    conditions.push('pay.record_source = ?');
    params.push(query.recordSource);
  }
  if (query.invoiceId) {
    conditions.push('pay.invoice_id = ?');
    params.push(parsePositiveInt(query.invoiceId, 'invoiceId'));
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
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const term = query.search.trim().replace(/[!%_]/g, '!$&');
    conditions.push(`(pay.payment_reference LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
      OR i.invoice_number LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
      OR i.customer_name LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE)`);
    params.push(term, term, term);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`
    SELECT COUNT(*) AS count
    FROM payments pay
    JOIN invoices i ON pay.invoice_id = i.id
    ${whereSql}
  `).get(...params).count;

  const rows = db.prepare(`
    SELECT pay.*, i.invoice_number, i.customer_name, i.provider_id, p.name AS provider_name
    FROM payments pay
    JOIN invoices i ON pay.invoice_id = i.id
    LEFT JOIN providers p ON i.provider_id = p.id
    ${whereSql}
    ORDER BY pay.payment_date DESC, pay.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const methodRows = db.prepare(`
    SELECT pay.method, COUNT(*) AS count, COALESCE(SUM(pay.amount_cents), 0) AS total_cents
    FROM payments pay
    JOIN invoices i ON pay.invoice_id = i.id
    ${whereSql}
    GROUP BY pay.method
  `).all(...params);

  return {
    payments: rows.map(serializePayment),
    methodDistribution: methodRows.map(m => ({
      method: m.method,
      count: m.count,
      totalCents: m.total_cents,
      total: toMajorUnits(m.total_cents),
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

function getPaymentById(db, id) {
  const paymentId = parsePositiveInt(id, 'payment id');
  const row = db.prepare(`
    SELECT pay.*, i.invoice_number, i.customer_name, i.customer_email,
           i.total_cents AS invoice_total_cents, i.balance_due_cents AS invoice_balance_due_cents,
           i.provider_id, p.name AS provider_name
    FROM payments pay
    JOIN invoices i ON pay.invoice_id = i.id
    LEFT JOIN providers p ON i.provider_id = p.id
    WHERE pay.id = ?
  `).get(paymentId);

  if (!row) throw new AppError('Payment not found', 404);

  const refundedRow = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS refunded_cents
    FROM refunds
    WHERE payment_id = ? AND status = 'processed'
  `).get(paymentId);

  const items = db.prepare(`
    SELECT description, unit_price_cents, quantity, line_total_cents
    FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC
  `).all(row.invoice_id).map(it => ({
    description: it.description,
    unitPriceCents: it.unit_price_cents,
    unitPrice: toMajorUnits(it.unit_price_cents),
    quantity: it.quantity,
    lineTotalCents: it.line_total_cents,
    lineTotal: toMajorUnits(it.line_total_cents),
  }));

  const payment = serializePayment(row);
  return {
    payment,
    receipt: {
      receiptNumber: `RCPT-${payment.paymentReference}`,
      issuedAt: payment.createdAt,
      customerName: row.customer_name,
      customerEmail: row.customer_email,
      invoiceNumber: row.invoice_number,
      invoiceTotal: toMajorUnits(row.invoice_total_cents),
      remainingBalance: toMajorUnits(row.invoice_balance_due_cents),
      refundedFromPayment: toMajorUnits(refundedRow.refunded_cents || 0),
      sourceNotice: payment.sourceNotice,
      items,
    },
  };
}

module.exports = {
  serializePayment,
  recordPayment,
  listPayments,
  getPaymentById,
};
