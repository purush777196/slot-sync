const { AppError } = require('../../middleware/errorHandler');
const { isValidDate, parsePositiveInt } = require('../../utils/validators');
const { parseMonetaryInput, toMajorUnits } = require('../../utils/finance/currency');
const { generateUniqueReference } = require('../../utils/finance/invoiceNumber');
const { getTodayIsoDate } = require('../../utils/analytics/dateRange');
const {
  EXPENSE_APPROVAL_STATUSES,
  RECURRENCE_INTERVALS,
  parsePaginationParams,
  assertNonEmptyText,
} = require('../../utils/finance/financialValidation');
const { buildCsv } = require('../../utils/analytics/csvExport');
const { logFinancialAudit } = require('./audit.service');

function serializeExpense(row) {
  return {
    id: row.id,
    expenseReference: row.expense_reference,
    categoryId: row.category_id,
    categoryName: row.category_name || null,
    vendorName: row.vendor_name,
    description: row.description,
    amountCents: row.amount_cents,
    amount: toMajorUnits(row.amount_cents),
    expenseDate: row.expense_date,
    isRecurring: Boolean(row.is_recurring),
    recurrenceInterval: row.recurrence_interval,
    approvalStatus: row.approval_status,
    notes: row.notes || '',
    voidReason: row.void_reason || '',
    createdBy: row.created_by,
    approvedBy: row.approved_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listExpenseCategories(db) {
  const categories = db.prepare(`
    SELECT
      ec.*,
      COUNT(CASE WHEN e.approval_status != 'void' THEN 1 END) AS expense_count,
      COALESCE(SUM(CASE WHEN e.approval_status = 'approved' THEN e.amount_cents ELSE 0 END), 0) AS total_cents
    FROM expense_categories ec
    LEFT JOIN expenses e ON e.category_id = ec.id
    GROUP BY ec.id
    ORDER BY ec.is_default DESC, ec.name ASC
  `).all().map(c => ({
    id: c.id,
    name: c.name,
    description: c.description || '',
    isDefault: Boolean(c.is_default),
    active: Boolean(c.active),
    expenseCount: c.expense_count || 0,
    totalCents: c.total_cents || 0,
    total: toMajorUnits(c.total_cents || 0),
  }));

  return { categories };
}

function createExpenseCategory(db, body = {}, actor = 'System') {
  const name = assertNonEmptyText(body.name, 'name');
  const description = typeof body.description === 'string' ? body.description.trim() : '';

  const exists = db.prepare('SELECT 1 FROM expense_categories WHERE LOWER(name) = LOWER(?)').get(name);
  if (exists) {
    throw new AppError(`Expense category '${name}' already exists`, 409);
  }

  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO expense_categories (name, description, is_default, active)
      VALUES (?, ?, 0, 1)
    `).run(name, description);

    logFinancialAudit(db, {
      actor,
      action: 'EXPENSE_CATEGORY_CREATED',
      entityType: 'expense_category',
      entityId: info.lastInsertRowid,
      details: `Created expense category '${name}'`,
    });

    return db.prepare('SELECT * FROM expense_categories WHERE id = ?').get(info.lastInsertRowid);
  });

  const created = tx();
  return {
    id: created.id,
    name: created.name,
    description: created.description || '',
    isDefault: Boolean(created.is_default),
    active: Boolean(created.active),
  };
}

function createExpense(db, body = {}, actor = 'System') {
  const categoryId = parsePositiveInt(body.categoryId, 'categoryId');
  const category = db.prepare('SELECT id, name, active FROM expense_categories WHERE id = ?').get(categoryId);
  if (!category) throw new AppError('Expense category not found', 404);

  const vendorName = assertNonEmptyText(body.vendorName, 'vendorName');
  const description = assertNonEmptyText(body.description, 'description');
  const amountCents = parseMonetaryInput(body, { fieldLabel: 'expense amount' });

  const expenseDate = body.expenseDate || getTodayIsoDate();
  if (!isValidDate(expenseDate)) {
    throw new AppError('Invalid expenseDate (expected YYYY-MM-DD)', 400);
  }

  const isRecurring = body.isRecurring === true || body.isRecurring === 1 ? 1 : 0;
  const recurrenceInterval = isRecurring
    ? (body.recurrenceInterval && body.recurrenceInterval !== 'none' ? body.recurrenceInterval : 'monthly')
    : 'none';
  if (!RECURRENCE_INTERVALS.includes(recurrenceInterval)) {
    throw new AppError(`Invalid recurrenceInterval. Allowed: ${RECURRENCE_INTERVALS.join(', ')}`, 400);
  }

  const approvalStatus = body.approvalStatus === 'pending' ? 'pending' : 'approved';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

  const tx = db.transaction(() => {
    const expenseReference = generateUniqueReference(db, 'expenses', 'expense_reference', 'EXP');
    const info = db.prepare(`
      INSERT INTO expenses (
        expense_reference, category_id, vendor_name, description, amount_cents,
        expense_date, is_recurring, recurrence_interval, approval_status,
        notes, created_by, approved_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      expenseReference,
      categoryId,
      vendorName,
      description,
      amountCents,
      expenseDate,
      isRecurring,
      recurrenceInterval,
      approvalStatus,
      notes,
      actor,
      approvalStatus === 'approved' ? actor : null
    );

    logFinancialAudit(db, {
      actor,
      action: 'EXPENSE_CREATED',
      entityType: 'expense',
      entityId: info.lastInsertRowid,
      details: `Created expense ${expenseReference} (${category.name}) for ${vendorName}: $${toMajorUnits(amountCents).toFixed(2)}`,
      metadata: { expenseReference, categoryId, amountCents, approvalStatus },
    });

    const row = db.prepare(`
      SELECT e.*, ec.name AS category_name
      FROM expenses e JOIN expense_categories ec ON e.category_id = ec.id
      WHERE e.id = ?
    `).get(info.lastInsertRowid);

    return serializeExpense(row);
  });

  return tx();
}

function updateExpense(db, id, body = {}, actor = 'System') {
  const expenseId = parsePositiveInt(id, 'expense id');
  const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(expenseId);
  if (!existing) throw new AppError('Expense not found', 404);
  if (existing.approval_status === 'void') {
    throw new AppError('Voided expenses cannot be edited', 400);
  }

  let categoryId = existing.category_id;
  if (body.categoryId !== undefined && body.categoryId !== null && body.categoryId !== '') {
    categoryId = parsePositiveInt(body.categoryId, 'categoryId');
    if (!db.prepare('SELECT 1 FROM expense_categories WHERE id = ?').get(categoryId)) {
      throw new AppError('Expense category not found', 404);
    }
  }

  const vendorName = body.vendorName !== undefined ? assertNonEmptyText(body.vendorName, 'vendorName') : existing.vendor_name;
  const description = body.description !== undefined ? assertNonEmptyText(body.description, 'description') : existing.description;

  let amountCents = existing.amount_cents;
  if (body.amountCents !== undefined || body.amount !== undefined) {
    amountCents = parseMonetaryInput(body, { fieldLabel: 'expense amount' });
  }

  const expenseDate = body.expenseDate !== undefined ? body.expenseDate : existing.expense_date;
  if (!isValidDate(expenseDate)) {
    throw new AppError('Invalid expenseDate (expected YYYY-MM-DD)', 400);
  }

  const isRecurring = body.isRecurring !== undefined ? (body.isRecurring ? 1 : 0) : existing.is_recurring;
  const recurrenceInterval = body.recurrenceInterval !== undefined
    ? body.recurrenceInterval
    : (isRecurring ? (existing.recurrence_interval === 'none' ? 'monthly' : existing.recurrence_interval) : 'none');
  if (!RECURRENCE_INTERVALS.includes(recurrenceInterval)) {
    throw new AppError('Invalid recurrenceInterval', 400);
  }

  let approvalStatus = existing.approval_status;
  if (body.approvalStatus !== undefined) {
    if (!['pending', 'approved', 'rejected'].includes(body.approvalStatus)) {
      throw new AppError('Use void endpoint to void expenses; approvalStatus must be pending, approved, or rejected', 400);
    }
    approvalStatus = body.approvalStatus;
  }

  const notes = body.notes !== undefined ? String(body.notes).trim() : existing.notes;

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE expenses
      SET category_id = ?, vendor_name = ?, description = ?, amount_cents = ?,
          expense_date = ?, is_recurring = ?, recurrence_interval = ?,
          approval_status = ?, notes = ?,
          approved_by = CASE WHEN ? = 'approved' THEN COALESCE(approved_by, ?) ELSE approved_by END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      categoryId, vendorName, description, amountCents,
      expenseDate, isRecurring, recurrenceInterval,
      approvalStatus, notes, approvalStatus, actor, expenseId
    );

    logFinancialAudit(db, {
      actor,
      action: 'EXPENSE_UPDATED',
      entityType: 'expense',
      entityId: expenseId,
      details: `Updated expense ${existing.expense_reference} ($${toMajorUnits(amountCents).toFixed(2)}, ${approvalStatus})`,
    });

    const row = db.prepare(`
      SELECT e.*, ec.name AS category_name
      FROM expenses e JOIN expense_categories ec ON e.category_id = ec.id
      WHERE e.id = ?
    `).get(expenseId);
    return serializeExpense(row);
  });

  return tx();
}

function voidExpense(db, id, reason, actor = 'System') {
  const expenseId = parsePositiveInt(id, 'expense id');
  const voidReason = assertNonEmptyText(reason || 'Voided by administrator', 'reason');

  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(expenseId);
    if (!existing) throw new AppError('Expense not found', 404);
    if (existing.approval_status === 'void') throw new AppError('Expense is already void', 400);

    db.prepare(`
      UPDATE expenses
      SET approval_status = 'void', void_reason = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(voidReason, expenseId);

    logFinancialAudit(db, {
      actor,
      action: 'EXPENSE_VOIDED',
      entityType: 'expense',
      entityId: expenseId,
      details: `Voided expense ${existing.expense_reference}: ${voidReason}`,
    });

    const row = db.prepare(`
      SELECT e.*, ec.name AS category_name
      FROM expenses e JOIN expense_categories ec ON e.category_id = ec.id
      WHERE e.id = ?
    `).get(expenseId);
    return serializeExpense(row);
  });

  return tx();
}

function buildExpenseWhere(query = {}) {
  const conditions = [];
  const params = [];

  if (query.categoryId && query.categoryId !== 'all') {
    conditions.push('e.category_id = ?');
    params.push(parsePositiveInt(query.categoryId, 'categoryId'));
  }
  if (query.approvalStatus && query.approvalStatus !== 'all') {
    if (!EXPENSE_APPROVAL_STATUSES.includes(query.approvalStatus)) {
      throw new AppError(`Invalid approvalStatus. Allowed: ${EXPENSE_APPROVAL_STATUSES.join(', ')}`, 400);
    }
    conditions.push('e.approval_status = ?');
    params.push(query.approvalStatus);
  }
  if (query.startDate) {
    if (!isValidDate(query.startDate)) throw new AppError('Invalid startDate', 400);
    conditions.push('e.expense_date >= ?');
    params.push(query.startDate);
  }
  if (query.endDate) {
    if (!isValidDate(query.endDate)) throw new AppError('Invalid endDate', 400);
    conditions.push('e.expense_date <= ?');
    params.push(query.endDate);
  }
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const term = query.search.trim().replace(/[!%_]/g, '!$&');
    conditions.push(`(e.expense_reference LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
      OR e.vendor_name LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
      OR e.description LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE)`);
    params.push(term, term, term);
  }

  return {
    whereSql: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
}

function listExpenses(db, query = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 20);
  const { whereSql, params } = buildExpenseWhere(query);

  const total = db.prepare(`SELECT COUNT(*) AS count FROM expenses e ${whereSql}`).get(...params).count;
  const rows = db.prepare(`
    SELECT e.*, ec.name AS category_name
    FROM expenses e
    JOIN expense_categories ec ON e.category_id = ec.id
    ${whereSql}
    ORDER BY e.expense_date DESC, e.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const categoryBreakdown = db.prepare(`
    SELECT
      ec.id AS category_id,
      ec.name AS category_name,
      COUNT(e.id) AS count,
      COALESCE(SUM(CASE WHEN e.approval_status = 'approved' THEN e.amount_cents ELSE 0 END), 0) AS total_cents
    FROM expenses e
    JOIN expense_categories ec ON e.category_id = ec.id
    ${whereSql}
    GROUP BY ec.id, ec.name
    ORDER BY total_cents DESC
  `).all(...params).map(r => ({
    categoryId: r.category_id,
    categoryName: r.category_name,
    count: r.count,
    totalCents: r.total_cents,
    total: toMajorUnits(r.total_cents),
  }));

  const monthlyBreakdown = db.prepare(`
    SELECT
      strftime('%Y-%m', e.expense_date) AS month,
      COUNT(*) AS count,
      COALESCE(SUM(CASE WHEN e.approval_status = 'approved' THEN e.amount_cents ELSE 0 END), 0) AS total_cents
    FROM expenses e
    ${whereSql}
    GROUP BY month
    ORDER BY month ASC
  `).all(...params).map(r => ({
    month: r.month,
    count: r.count,
    totalCents: r.total_cents,
    total: toMajorUnits(r.total_cents),
  }));

  return {
    expenses: rows.map(serializeExpense),
    categoryBreakdown,
    monthlyBreakdown,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

function exportExpensesCsv(db, query = {}) {
  const { whereSql, params } = buildExpenseWhere(query);
  const rows = db.prepare(`
    SELECT e.*, ec.name AS category_name
    FROM expenses e
    JOIN expense_categories ec ON e.category_id = ec.id
    ${whereSql}
    ORDER BY e.expense_date DESC, e.id DESC
  `).all(...params);

  const headers = [
    'Expense Ref',
    'Date',
    'Category',
    'Vendor',
    'Description',
    'Amount ($)',
    'Recurring',
    'Interval',
    'Status',
    'Notes',
  ];
  const csvRows = rows.map(r => [
    r.expense_reference,
    r.expense_date,
    r.category_name,
    r.vendor_name,
    r.description,
    toMajorUnits(r.amount_cents).toFixed(2),
    r.is_recurring ? 'Yes' : 'No',
    r.recurrence_interval,
    r.approval_status,
    r.notes || '',
  ]);

  return buildCsv(headers, csvRows);
}

module.exports = {
  listExpenseCategories,
  createExpenseCategory,
  createExpense,
  updateExpense,
  voidExpense,
  listExpenses,
  exportExpensesCsv,
};
