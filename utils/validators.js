const { AppError } = require('../middleware/errorHandler');

/**
 * Checks if a date string is valid YYYY-MM-DD format and represents a real calendar date.
 * @param {string} dateStr - Date string in YYYY-MM-DD format
 * @returns {boolean} True if valid date, false otherwise
 */
function isValidDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return false;
  const regex = /^\d{4}-\d{2}-\d{2}$/;
  if (!regex.test(dateStr)) return false;

  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(year, month - 1, day);

  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/**
 * Checks whether both dates are valid and the end date is not before the start date.
 * @param {string} startDate - Start date in YYYY-MM-DD format
 * @param {string} endDate - End date in YYYY-MM-DD format
 * @returns {boolean} True if the range is valid, false otherwise
 */
function isValidDateRange(startDate, endDate) {
  if (!isValidDate(startDate) || !isValidDate(endDate)) return false;
  return startDate <= endDate;
}

/**
 * Checks if a time string is valid 24-hour HH:MM format (00:00 to 23:59).
 * @param {string} timeStr - Time string in HH:MM format
 * @returns {boolean} True if valid time, false otherwise
 */
function isValidTime(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return false;
  const regex = /^([01]\d|2[0-3]):([0-5]\d)$/;
  return regex.test(timeStr);
}

/**
 * Basic RFC-safe email format validation.
 * @param {string} email - Email string to validate
 * @returns {boolean} True if valid email format, false otherwise
 */
function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const value = email.trim();
  if (!value || /\s/.test(value)) return false;

  const regex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/;
  return regex.test(value) && value.length <= 254;
}

/**
 * Checks whether a phone number contains 7 to 15 digits with supported formatting.
 * @param {string} phone - Phone number with optional formatting
 * @returns {boolean} True if valid, false otherwise
 */
function isValidPhoneNumber(phone) {
  if (typeof phone !== 'string') return false;
  const value = phone.trim();
  if (!/^\+?[\d\s()-]+$/.test(value)) return false;

  const digits = value.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

/**
 * Checks whether a password meets the required length and character categories.
 * @param {string} password - Password to validate
 * @returns {boolean} True if strong, false otherwise
 */
function isStrongPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 64) {
    return false;
  }

  return (
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9\s]/.test(password) &&
    !/\s/.test(password)
  );
}

/**
 * Parses and validates a positive integer ID.
 * @param {string|number} value - Value to parse
 * @param {string} fieldName - Field name for error message
 * @returns {number} Parsed positive integer
 * @throws {AppError} If value is not a valid positive integer
 */
function parsePositiveInt(value, fieldName = 'ID') {
  const isIntegerValue =
    (typeof value === 'number' && Number.isInteger(value)) ||
    (typeof value === 'string' && /^\d+$/.test(value));
  const parsed = isIntegerValue ? Number(value) : NaN;

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new AppError(`Invalid ${fieldName}`, 400);
  }
  return parsed;
}

/**
 * Checks that every listed key exists in obj and is a non-empty string/number.
 * @param {Object} obj - Object to validate
 * @param {string[]} fields - Required field names
 * @throws {AppError} If any required fields are missing or empty
 */
function requireFields(obj, fields) {
  const missing = [];
  for (const field of fields) {
    const value = obj[field];
    if (value === undefined || value === null || value === '') {
      missing.push(field);
    }
  }
  if (missing.length > 0) {
    throw new AppError(`Missing required fields: ${missing.join(', ')}`, 400);
  }
}

/**
 * Checks if a date string (YYYY-MM-DD) is strictly earlier than today's local date.
 * @param {string} dateStr - Date string in YYYY-MM-DD format
 * @returns {boolean} True if date is in the past, false otherwise (including invalid dates)
 */
function isPastDate(dateStr) {
  if (!isValidDate(dateStr)) return false;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(year, month - 1, day);

  return date < today;
}

module.exports = {
  isValidDate,
  isValidDateRange,
  isValidTime,
  isValidEmail,
  isValidPhoneNumber,
  isStrongPassword,
  parsePositiveInt,
  requireFields,
  isPastDate,
};
