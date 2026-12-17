const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (OWASP CSV injection) and
 * properly quotes CSV cells according to RFC 4180.
 *
 * Any string whose trimmed or raw value starts with =, +, -, @, tab, or CR
 * is prefixed with a leading single quote (') before quoting.
 *
 * @param {unknown} value
 * @returns {string}
 */
function escapeCsvFormulaCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);

  if (FORMULA_PREFIX_RE.test(str) || FORMULA_PREFIX_RE.test(str.trimStart())) {
    str = `'${str}`;
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serializes headers and 2D row arrays into a formula-safe CSV string.
 * @param {string[]} headers
 * @param {Array<Array<unknown>>} rows
 * @returns {string}
 */
function buildCsv(headers, rows) {
  const headerLine = headers.map(escapeCsvFormulaCell).join(',');
  const dataLines = rows.map(row => row.map(escapeCsvFormulaCell).join(','));
  return [headerLine, ...dataLines].join('\r\n') + '\r\n';
}

module.exports = {
  escapeCsvFormulaCell,
  buildCsv,
};
