const { validateCustomerImportCsv } = require('../../utils/crm/importValidation');
const { generateCrmReference } = require('../../utils/crm/ticketReference');
const { getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { buildCsv } = require('../../utils/analytics/csvExport');
const { logCustomerActivity } = require('./activityTimeline.service');

function getImportTemplateCsv() {
  return buildCsv(
    ['full_name', 'email', 'phone', 'email_opt_in', 'sms_opt_in'],
    [
      ['Jane Doe', 'jane.doe@example.com', '+15551234567', 'true', 'false'],
    ]
  );
}

function previewCustomerImport(db, body = {}) {
  const preview = validateCustomerImportCsv(db, body.csvContent);
  return {
    totalRows: preview.totalRows,
    validCount: preview.validRecords.length,
    duplicateCount: preview.duplicates.length,
    invalidCount: preview.invalid.length,
    validRecords: preview.validRecords,
    duplicates: preview.duplicates,
    invalid: preview.invalid,
  };
}

function executeCustomerImport(db, body = {}, actor = 'Staff') {
  const filename = typeof body.filename === 'string' && body.filename.trim() ? body.filename.trim() : 'import.csv';
  const preview = validateCustomerImportCsv(db, body.csvContent);
  const today = getTodayIsoDate();

  const tx = db.transaction(() => {
    const insertCust = db.prepare(`
      INSERT INTO customers (customer_code, full_name, email, phone, status, registered_at, created_by)
      VALUES (?, ?, ?, ?, 'active', ?, ?)
    `);
    const insertPrefs = db.prepare(`
      INSERT INTO customer_preferences (customer_id, email_opt_in, sms_opt_in, marketing_opt_in, preferred_channel)
      VALUES (?, ?, ?, 0, ?)
    `);

    const imported = [];
    for (const rec of preview.validRecords) {
      const code = generateCrmReference(db, 'customers', 'customer_code', 'CUST');
      const info = insertCust.run(code, rec.fullName, rec.email, rec.phone, today, actor);
      const cid = info.lastInsertRowid;
      insertPrefs.run(cid, rec.emailOptIn ? 1 : 0, rec.smsOptIn ? 1 : 0, rec.emailOptIn ? 'email' : 'none');

      logCustomerActivity(db, {
        customerId: cid,
        actor,
        activityType: 'CUSTOMER_IMPORTED',
        entityType: 'import',
        entityId: cid,
        summary: `Imported customer via CSV (${filename})`,
      });
      imported.push({ id: cid, customerCode: code, fullName: rec.fullName, email: rec.email });
    }

    const batchRef = generateCrmReference(db, 'customer_import_history', 'batch_reference', 'IMP');
    db.prepare(`
      INSERT INTO customer_import_history (
        batch_reference, filename, total_rows, imported_count, skipped_duplicate_count, invalid_count, errors_json, imported_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      batchRef,
      filename,
      preview.totalRows,
      imported.length,
      preview.duplicates.length,
      preview.invalid.length,
      JSON.stringify({ duplicates: preview.duplicates, invalid: preview.invalid }),
      actor
    );

    return {
      batchReference: batchRef,
      filename,
      totalRows: preview.totalRows,
      importedCount: imported.length,
      skippedDuplicateCount: preview.duplicates.length,
      invalidCount: preview.invalid.length,
      imported,
      duplicates: preview.duplicates,
      invalid: preview.invalid,
    };
  });

  return tx();
}

function listImportHistory(db) {
  const history = db.prepare(`
    SELECT id, batch_reference, filename, total_rows, imported_count, skipped_duplicate_count, invalid_count, imported_by, created_at
    FROM customer_import_history
    ORDER BY id DESC
    LIMIT 30
  `).all().map(r => ({
    id: r.id,
    batchReference: r.batch_reference,
    filename: r.filename,
    totalRows: r.total_rows,
    importedCount: r.imported_count,
    skippedDuplicateCount: r.skipped_duplicate_count,
    invalidCount: r.invalid_count,
    importedBy: r.imported_by,
    createdAt: r.created_at,
  }));

  return { history };
}

module.exports = {
  getImportTemplateCsv,
  previewCustomerImport,
  executeCustomerImport,
  listImportHistory,
};
