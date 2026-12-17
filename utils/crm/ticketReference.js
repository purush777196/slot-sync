const crypto = require('crypto');

function generateCrmReference(db, table, column, prefix) {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const stmt = db.prepare(`SELECT 1 FROM "${table}" WHERE "${column}" = ?`);

  for (let i = 0; i < 15; i += 1) {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const candidate = `${prefix}-${datePart}-${suffix}`;
    if (!stmt.get(candidate)) return candidate;
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}

module.exports = {
  generateCrmReference,
};
