const { AppError } = require('../../middleware/errorHandler');
const { isValidDate, isValidDateRange, isValidEmail, parsePositiveInt } = require('../../utils/validators');
const { toMinorUnits, toMajorUnits } = require('../../utils/finance/currency');
const { generateUniqueInvoiceNumber } = require('../../utils/finance/invoiceNumber');
const { resolveTaxRateBps, calculateTaxCents } = require('../../utils/finance/taxCalculator');
const { getTodayIsoDate, addDays } = require('../../utils/analytics/dateRange');
const {
  INVOICE_STATUSES,
  parsePaginationParams,
  assertNonEmptyText,
} = require('../../utils/finance/financialValidation');
const { validateCouponForInvoice, redeemCouponTx, releaseCouponOnVoidTx } = require('./coupon.service');
const { logFinancialAudit } = require('./audit.service');

function serializeInvoice(row) {
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    appointmentId: row.appointment_id,
    bookingCode: row.booking_code || null,
    providerId: row.provider_id,
    providerName: row.provider_name || null,
    customerName: row.customer_name,
    customerEmail: row.customer_email || '',
    issueDate: row.issue_date,
    dueDate: row.due_date,
    status: row.status,
    subtotalCents: row.subtotal_cents,
    subtotal: toMajorUnits(row.subtotal_cents),
    discountCents: row.discount_cents,
    discount: toMajorUnits(row.discount_cents),
    taxRateBps: row.tax_rate_bps,
    taxRatePct: Number((row.tax_rate_bps / 100).toFixed(2)),
    taxCents: row.tax_cents,
    tax: toMajorUnits(row.tax_cents),
    totalCents: row.total_cents,
    total: toMajorUnits(row.total_cents),
    paidCents: row.paid_cents,
    paid: toMajorUnits(row.paid_cents),
    refundedCents: row.refunded_cents,
    refunded: toMajorUnits(row.refunded_cents),
    balanceDueCents: row.balance_due_cents,
    balanceDue: toMajorUnits(row.balance_due_cents),
    couponCode: row.coupon_code || null,
    notes: row.notes || '',
    voidReason: row.void_reason || '',
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Transitions issued/partially_paid invoices past due_date to 'overdue'.
 */
function syncOverdueInvoices(db, today = getTodayIsoDate()) {
  db.prepare(`
    UPDATE invoices
    SET status = 'overdue', updated_at = CURRENT_TIMESTAMP
    WHERE status IN ('issued', 'partially_paid')
      AND due_date < ?
      AND balance_due_cents > 0
  `).run(today);
}

function normalizeInvoiceItems(db, rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new AppError('At least one invoice line item is required', 400);
  }

  return rawItems.map((item, idx) => {
    let serviceId = null;
    let serviceRow = null;
    if (item.serviceId !== undefined && item.serviceId !== null && item.serviceId !== '') {
      serviceId = parsePositiveInt(item.serviceId, `items[${idx}].serviceId`);
      serviceRow = db.prepare('SELECT id, name, price FROM services WHERE id = ?').get(serviceId);
      if (!serviceRow) throw new AppError(`Service not found for line item ${idx + 1}`, 404);
    }

    const description = typeof item.description === 'string' && item.description.trim()
      ? item.description.trim()
      : (serviceRow ? serviceRow.name : '');
    if (!description) {
      throw new AppError(`Description is required for line item ${idx + 1}`, 400);
    }

    const quantity = item.quantity !== undefined ? parsePositiveInt(item.quantity, `items[${idx}].quantity`) : 1;

    let unitPriceCents;
    if (item.unitPriceCents !== undefined && item.unitPriceCents !== null && item.unitPriceCents !== '') {
      unitPriceCents = Number(item.unitPriceCents);
      if (!Number.isSafeInteger(unitPriceCents) || unitPriceCents < 0) {
        throw new AppError(`Invalid unitPriceCents for line item ${idx + 1}`, 400);
      }
    } else if (item.unitPrice !== undefined && item.unitPrice !== null && item.unitPrice !== '') {
      unitPriceCents = toMinorUnits(item.unitPrice);
      if (unitPriceCents < 0) throw new AppError(`unitPrice cannot be negative for line item ${idx + 1}`, 400);
    } else if (serviceRow) {
      // Snapshot current service price into independent historical invoice item price
      unitPriceCents = toMinorUnits(serviceRow.price);
    } else {
      throw new AppError(`unitPrice is required for line item ${idx + 1}`, 400);
    }

    return {
      serviceId,
      description,
      unitPriceCents,
      quantity,
      lineTotalCents: unitPriceCents * quantity,
    };
  });
}

function createInvoice(db, body = {}, actor = 'System') {
  const issueDate = body.issueDate || getTodayIsoDate();
  const dueDate = body.dueDate || addDays(issueDate, 14);
  if (!isValidDate(issueDate) || !isValidDate(dueDate) || !isValidDateRange(issueDate, dueDate)) {
    throw new AppError('Valid issueDate and dueDate (dueDate >= issueDate) are required', 400);
  }

  const initialStatus = body.status === 'draft' ? 'draft' : 'issued';
  const taxRateBps = resolveTaxRateBps(body.taxRatePct, body.taxRateBps);

  let appointmentId = null;
  let apptRow = null;
  if (body.appointmentId !== undefined && body.appointmentId !== null && body.appointmentId !== '') {
    appointmentId = parsePositiveInt(body.appointmentId, 'appointmentId');
    apptRow = db.prepare(`
      SELECT a.*, p.name AS provider_name, s.id AS svc_id, s.name AS service_name, s.price AS service_price
      FROM appointments a
      JOIN providers p ON a.provider_id = p.id
      LEFT JOIN services s ON a.service_id = s.id
      WHERE a.id = ?
    `).get(appointmentId);
    if (!apptRow) throw new AppError('Appointment not found', 404);
    if (apptRow.status === 'Cancelled') {
      throw new AppError('Cannot create an invoice for a cancelled appointment', 400);
    }

    const existingActive = db.prepare(`
      SELECT id, invoice_number FROM invoices WHERE appointment_id = ? AND status != 'void'
    `).get(appointmentId);
    if (existingActive) {
      throw new AppError(`An active invoice (${existingActive.invoice_number}) already exists for this appointment`, 409);
    }
  }

  let providerId = null;
  if (body.providerId !== undefined && body.providerId !== null && body.providerId !== '') {
    providerId = parsePositiveInt(body.providerId, 'providerId');
    if (!db.prepare('SELECT 1 FROM providers WHERE id = ?').get(providerId)) {
      throw new AppError('Provider not found', 404);
    }
  } else if (apptRow) {
    providerId = apptRow.provider_id;
  }

  const customerName = typeof body.customerName === 'string' && body.customerName.trim()
    ? body.customerName.trim()
    : (apptRow ? apptRow.client_name : '');
  if (!customerName) throw new AppError('customerName is required', 400);

  const customerEmail = typeof body.customerEmail === 'string' && body.customerEmail.trim()
    ? body.customerEmail.trim()
    : (apptRow ? apptRow.client_email : '');
  if (customerEmail && !isValidEmail(customerEmail)) {
    throw new AppError('Invalid customerEmail format', 400);
  }

  let itemsInput = body.items;
  if ((!Array.isArray(itemsInput) || itemsInput.length === 0) && apptRow) {
    itemsInput = [{
      serviceId: apptRow.svc_id || null,
      description: apptRow.service_name || `Appointment ${apptRow.booking_code}`,
      unitPriceCents: apptRow.service_price !== null && apptRow.service_price !== undefined
        ? toMinorUnits(apptRow.service_price)
        : 0,
      quantity: 1,
    }];
  }

  const items = normalizeInvoiceItems(db, itemsInput);
  const subtotalCents = items.reduce((sum, item) => sum + item.lineTotalCents, 0);

  let manualDiscountCents = 0;
  if (body.discountCents !== undefined && body.discountCents !== null && body.discountCents !== '') {
    manualDiscountCents = Number(body.discountCents);
  } else if (body.discount !== undefined && body.discount !== null && body.discount !== '') {
    manualDiscountCents = toMinorUnits(body.discount);
  }
  if (!Number.isSafeInteger(manualDiscountCents) || manualDiscountCents < 0) {
    throw new AppError('discount must be non-negative', 400);
  }

  const tx = db.transaction(() => {
    let couponValidation = null;
    let couponDiscountCents = 0;
    const rawCoupon = typeof body.couponCode === 'string' ? body.couponCode.trim() : '';
    if (rawCoupon) {
      const serviceIds = items.map(i => i.serviceId).filter(Boolean);
      couponValidation = validateCouponForInvoice(db, {
        code: rawCoupon,
        subtotalCents,
        serviceIds,
        date: issueDate,
      });
      couponDiscountCents = couponValidation.discountCents;
    }

    const totalDiscountCents = Math.min(subtotalCents, manualDiscountCents + couponDiscountCents);
    const taxableCents = Math.max(0, subtotalCents - totalDiscountCents);
    const taxCents = calculateTaxCents(taxableCents, taxRateBps);
    const totalCents = taxableCents + taxCents;
    const invoiceNumber = generateUniqueInvoiceNumber(db);

    const invInfo = db.prepare(`
      INSERT INTO invoices (
        invoice_number, appointment_id, provider_id, customer_name, customer_email,
        issue_date, due_date, status, subtotal_cents, discount_cents, tax_rate_bps,
        tax_cents, total_cents, paid_cents, refunded_cents, balance_due_cents,
        coupon_code, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)
    `).run(
      invoiceNumber,
      appointmentId,
      providerId,
      customerName,
      customerEmail,
      issueDate,
      dueDate,
      initialStatus,
      subtotalCents,
      totalDiscountCents,
      taxRateBps,
      taxCents,
      totalCents,
      totalCents,
      couponValidation ? couponValidation.coupon.code : null,
      typeof body.notes === 'string' ? body.notes.trim() : '',
      actor
    );

    const invoiceId = invInfo.lastInsertRowid;
    const insertItem = db.prepare(`
      INSERT INTO invoice_items (invoice_id, service_id, description, unit_price_cents, quantity, line_total_cents)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const item of items) {
      insertItem.run(invoiceId, item.serviceId, item.description, item.unitPriceCents, item.quantity, item.lineTotalCents);
    }

    if (couponValidation) {
      redeemCouponTx(db, {
        couponRow: couponValidation.couponRow,
        invoiceId,
        discountCents: couponDiscountCents,
        actor,
      });
    }

    logFinancialAudit(db, {
      actor,
      action: 'INVOICE_CREATED',
      entityType: 'invoice',
      entityId: invoiceId,
      details: `Created invoice ${invoiceNumber} (${initialStatus}) for ${customerName}: $${toMajorUnits(totalCents).toFixed(2)}`,
      metadata: { invoiceNumber, appointmentId, totalCents, couponCode: couponValidation?.coupon.code || null },
    });

    return getInvoiceById(db, invoiceId);
  });

  return tx();
}

function listInvoices(db, query = {}) {
  syncOverdueInvoices(db);
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 20);
  const conditions = [];
  const params = [];

  if (query.status && query.status !== 'all') {
    if (!INVOICE_STATUSES.includes(query.status)) {
      throw new AppError(`Invalid status filter. Allowed: ${INVOICE_STATUSES.join(', ')}`, 400);
    }
    conditions.push('i.status = ?');
    params.push(query.status);
  }
  if (query.providerId && query.providerId !== 'all') {
    const pid = parsePositiveInt(query.providerId, 'providerId');
    conditions.push('i.provider_id = ?');
    params.push(pid);
  }
  if (query.startDate) {
    if (!isValidDate(query.startDate)) throw new AppError('Invalid startDate', 400);
    conditions.push('i.issue_date >= ?');
    params.push(query.startDate);
  }
  if (query.endDate) {
    if (!isValidDate(query.endDate)) throw new AppError('Invalid endDate', 400);
    conditions.push('i.issue_date <= ?');
    params.push(query.endDate);
  }
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const term = query.search.trim().replace(/[!%_]/g, '!$&');
    conditions.push(`(i.invoice_number LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
      OR i.customer_name LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
      OR i.customer_email LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE)`);
    params.push(term, term, term);
  }

  const sortColumns = {
    issue_date: 'i.issue_date',
    due_date: 'i.due_date',
    total_cents: 'i.total_cents',
    balance_due_cents: 'i.balance_due_cents',
    id: 'i.id',
  };
  const sortBy = sortColumns[query.sortBy] || 'i.id';
  const sortOrder = query.sortOrder === 'asc' ? 'ASC' : 'DESC';

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS count FROM invoices i ${whereSql}`).get(...params).count;

  const rows = db.prepare(`
    SELECT i.*, p.name AS provider_name, a.booking_code
    FROM invoices i
    LEFT JOIN providers p ON i.provider_id = p.id
    LEFT JOIN appointments a ON i.appointment_id = a.id
    ${whereSql}
    ORDER BY ${sortBy} ${sortOrder}, i.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  return {
    invoices: rows.map(serializeInvoice),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

function getInvoiceById(db, id) {
  const invoiceId = parsePositiveInt(id, 'invoice id');
  syncOverdueInvoices(db);

  const row = db.prepare(`
    SELECT i.*, p.name AS provider_name, a.booking_code
    FROM invoices i
    LEFT JOIN providers p ON i.provider_id = p.id
    LEFT JOIN appointments a ON i.appointment_id = a.id
    WHERE i.id = ?
  `).get(invoiceId);
  if (!row) throw new AppError('Invoice not found', 404);

  const items = db.prepare(`
    SELECT ii.*, s.name AS current_service_name
    FROM invoice_items ii
    LEFT JOIN services s ON ii.service_id = s.id
    WHERE ii.invoice_id = ?
    ORDER BY ii.id ASC
  `).all(invoiceId).map(it => ({
    id: it.id,
    serviceId: it.service_id,
    description: it.description,
    unitPriceCents: it.unit_price_cents,
    unitPrice: toMajorUnits(it.unit_price_cents),
    quantity: it.quantity,
    lineTotalCents: it.line_total_cents,
    lineTotal: toMajorUnits(it.line_total_cents),
  }));

  const payments = db.prepare(`
    SELECT * FROM payments WHERE invoice_id = ? ORDER BY id DESC
  `).all(invoiceId).map(p => ({
    id: p.id,
    paymentReference: p.payment_reference,
    amountCents: p.amount_cents,
    amount: toMajorUnits(p.amount_cents),
    method: p.method,
    recordSource: p.record_source,
    gatewayVerified: Boolean(p.gateway_verified),
    status: p.status,
    paymentDate: p.payment_date,
    notes: p.notes || '',
    recordedBy: p.recorded_by,
    createdAt: p.created_at,
  }));

  const refunds = db.prepare(`
    SELECT * FROM refunds WHERE invoice_id = ? ORDER BY id DESC
  `).all(invoiceId).map(r => ({
    id: r.id,
    refundReference: r.refund_reference,
    paymentId: r.payment_id,
    amountCents: r.amount_cents,
    amount: toMajorUnits(r.amount_cents),
    reason: r.reason,
    status: r.status,
    isGatewayConfirmed: Boolean(r.is_gateway_confirmed),
    gatewayNote: r.gateway_note,
    createdAt: r.created_at,
  }));

  return {
    invoice: serializeInvoice(row),
    items,
    payments,
    refunds,
  };
}

function updateInvoice(db, id, body = {}, actor = 'System') {
  const invoiceId = parsePositiveInt(id, 'invoice id');
  const existing = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  if (!existing) throw new AppError('Invoice not found', 404);
  if (existing.status === 'void') throw new AppError('Voided invoices cannot be modified', 400);

  const nextDueDate = body.dueDate !== undefined ? body.dueDate : existing.due_date;
  if (!isValidDate(nextDueDate) || !isValidDateRange(existing.issue_date, nextDueDate)) {
    throw new AppError('Invalid dueDate (must be >= issueDate)', 400);
  }

  let nextStatus = existing.status;
  if (body.status !== undefined) {
    if (existing.status === 'draft' && body.status === 'issued') {
      nextStatus = 'issued';
    } else if (body.status !== existing.status) {
      throw new AppError(`Invalid invoice status transition from '${existing.status}' to '${body.status}'`, 400);
    }
  }

  const nextNotes = body.notes !== undefined ? String(body.notes).trim() : existing.notes;

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE invoices
      SET due_date = ?, status = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextDueDate, nextStatus, nextNotes, invoiceId);

    logFinancialAudit(db, {
      actor,
      action: 'INVOICE_UPDATED',
      entityType: 'invoice',
      entityId: invoiceId,
      details: `Updated invoice ${existing.invoice_number} (status=${nextStatus}, dueDate=${nextDueDate})`,
    });

    return getInvoiceById(db, invoiceId);
  });

  return tx();
}

function voidInvoice(db, id, reason, actor = 'System') {
  const invoiceId = parsePositiveInt(id, 'invoice id');
  const voidReason = assertNonEmptyText(reason || 'Voided by administrator', 'reason');

  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
    if (!existing) throw new AppError('Invoice not found', 404);
    if (existing.status === 'void') throw new AppError('Invoice is already void', 400);

    const netCollected = existing.paid_cents - existing.refunded_cents;
    if (netCollected > 0) {
      throw new AppError('Cannot void an invoice with active collected payments. Process refunds first.', 409);
    }

    db.prepare(`
      UPDATE invoices
      SET status = 'void', balance_due_cents = 0, void_reason = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(voidReason, invoiceId);

    releaseCouponOnVoidTx(db, invoiceId);

    logFinancialAudit(db, {
      actor,
      action: 'INVOICE_VOIDED',
      entityType: 'invoice',
      entityId: invoiceId,
      details: `Voided invoice ${existing.invoice_number}: ${voidReason}`,
    });

    return getInvoiceById(db, invoiceId);
  });

  return tx();
}

module.exports = {
  serializeInvoice,
  syncOverdueInvoices,
  createInvoice,
  listInvoices,
  getInvoiceById,
  updateInvoice,
  voidInvoice,
};
