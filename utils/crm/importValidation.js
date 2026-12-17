const { AppError } = require('../../middleware/errorHandler');
const { isNonEmptyString, isValidEmail, isValidPhoneNumber } = require('../validators');

const MAX_IMPORT_BYTES = 512 * 1024; // 512 KB
const MAX_IMPORT_ROWS = 1000;

/**
 * Minimal RFC-4180 CSV parser supporting quoted fields and escaped quotes.
 * @param {string} csvText
 * @returns {string[][]}
 */
function parseCsvRows(csvText) {
  if (typeof csvText !== 'string') {
    throw new AppError('csvContent must be a string', 400);
  }
  if (Buffer.byteLength(csvText, 'utf8') > MAX_IMPORT_BYTES) {
    throw new AppError(`CSV payload exceeds maximum limit of ${MAX_IMPORT_BYTES / 1024} KB`, 413);
  }

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter(r => r.some(cell => cell !== ''));
}

function parseBooleanFlag(val, defaultVal = false) {
  if (val === undefined || val === null || val === '') return defaultVal;
  const s = String(val).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y'].includes(s)) return true;
  if (['0', 'false', 'no', 'n'].includes(s)) return false;
  return defaultVal;
}

/**
 * Validates parsed CSV rows into preview objects, detecting invalid rows and duplicates.
 */
function validateCustomerImportCsv(db, csvText) {
  const rawRows = parseCsvRows(csvText);
  if (rawRows.length < 2) {
    throw new AppError('CSV must include a header row and at least one customer data row', 400);
  }

  const headers = rawRows[0].map(h => h.toLowerCase().replace(/\s+/g, '_'));
  const dataRows = rawRows.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new AppError(`CSV exceeds maximum row limit of ${MAX_IMPORT_ROWS}`, 400);
  }

  const idxName = headers.findIndex(h => ['full_name', 'name', 'customer_name'].includes(h));
  const idxEmail = headers.findIndex(h => ['email', 'client_email'].includes(h));
  const idxPhone = headers.findIndex(h => ['phone', 'phone_number'].includes(h));
  const idxEmailOpt = headers.findIndex(h => ['email_opt_in', 'email_consent'].includes(h));
  const idxSmsOpt = headers.findIndex(h => ['sms_opt_in', 'sms_consent'].includes(h));

  if (idxName === -1 || idxEmail === -1) {
    throw new AppError('CSV header must contain full_name (or name) and email columns', 400);
  }

  const existingEmails = new Set(
    db.prepare("SELECT LOWER(TRIM(email)) AS e FROM customers WHERE TRIM(COALESCE(email, '')) != ''")
      .all()
      .map(r => r.e)
  );
  const seenInBatch = new Set();

  const validRecords = [];
  const duplicates = [];
  const invalid = [];

  dataRows.forEach((cells, i) => {
    const rowNumber = i + 2;
    const fullName = cells[idxName] || '';
    const email = (cells[idxEmail] || '').trim();
    const phone = idxPhone >= 0 ? (cells[idxPhone] || '').trim() : '';
    const emailOptIn = idxEmailOpt >= 0 ? parseBooleanFlag(cells[idxEmailOpt], true) : true;
    const smsOptIn = idxSmsOpt >= 0 ? parseBooleanFlag(cells[idxSmsOpt], false) : false;

    const errors = [];
    if (!isNonEmptyString(fullName)) errors.push('Missing full_name');
    if (!email || !isValidEmail(email)) errors.push('Invalid or missing email');
    if (phone && !isValidPhoneNumber(phone)) errors.push('Invalid phone format');

    if (errors.length > 0) {
      invalid.push({ rowNumber, fullName, email, phone, errors });
      return;
    }

    const normEmail = email.toLowerCase();
    if (existingEmails.has(normEmail) || seenInBatch.has(normEmail)) {
      duplicates.push({
        rowNumber,
        fullName,
        email,
        reason: existingEmails.has(normEmail) ? 'Email already exists in CRM' : 'Duplicate email in CSV file',
      });
      return;
    }

    seenInBatch.add(normEmail);
    validRecords.push({
      rowNumber,
      fullName: fullName.trim(),
      email,
      phone,
      emailOptIn,
      smsOptIn,
    });
  });

  return {
    totalRows: dataRows.length,
    validRecords,
    duplicates,
    invalid,
  };
}

module.exports = {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  parseCsvRows,
  validateCustomerImportCsv,
};
