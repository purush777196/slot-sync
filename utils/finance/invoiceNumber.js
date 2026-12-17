const crypto = require('crypto');

/**
 * Generates a unique formatted reference string using a collision-check statement.
 * @param {import('better-sqlite3').Database} db
 * @param {string} table
 * @param {string} column
 * @param {string} prefix
 * @returns {string}
 */
function generateUniqueReference(db, table, column, prefix) {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const checkStmt = db.prepare(`SELECT 1 FROM "${table}" WHERE "${column}" = ?`);

  for (let i = 0; i < 15; i += 1) {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const candidate = `${prefix}-${datePart}-${suffix}`;
    if (!checkStmt.get(candidate)) {
      return candidate;
    }
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}

/**
 * Generates a unique invoice number in format INV-YYYYMMDD-XXXXXX.
 * @param {import('better-sqlite3').Database} db
 * @returns {string}
 */
function generateUniqueInvoiceNumber(db) {
  return generateUniqueReference(db, 'invoices', 'invoice_number', 'INV');
}

module.exports = {
  generateUniqueReference,
  generateUniqueInvoiceNumber,
};
