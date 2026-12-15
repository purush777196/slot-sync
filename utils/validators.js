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

function isValidUUID(value) {
  return typeof value === 'string' &&
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value);
}

function isValidSortOrder(value) {
  return typeof value === 'string' && /^(asc|desc)$/i.test(value);
}

function isValidFileExtension(filename, allowedExtensions) {
  if (typeof filename !== 'string' || !filename.trim() || filename.startsWith('.') || !Array.isArray(allowedExtensions)) {
    return false;
  }

  const lastPeriod = filename.lastIndexOf('.');
  if (lastPeriod <= 0 || lastPeriod === filename.length - 1) return false;

  const extension = filename.slice(lastPeriod + 1);
  if (!/^[a-z\d]+$/i.test(extension)) return false;

  const validExtensions = allowedExtensions
    .filter(value => typeof value === 'string')
    .map(value => value.trim().replace(/^\./, ''))
    .filter(value => /^[a-z\d]+$/i.test(value));

  return validExtensions.some(value => value.toLowerCase() === extension.toLowerCase());
}

function isValidArray(value, allowEmpty = true) {
  return Array.isArray(value) && (allowEmpty || value.length > 0);
}

function isValidObject(value, allowEmpty = true) {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (allowEmpty || Object.keys(value).length > 0)
  );
}

function isValidBoolean(value) {
  return typeof value === 'boolean';
}

function isValidNumber(value, allowDecimal = true) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  return allowDecimal || Number.isSafeInteger(value);
}

function isValidEnumValue(value, allowedValues) {
  return Array.isArray(allowedValues) &&
    allowedValues.length > 0 &&
    allowedValues.some(allowedValue => allowedValue === value);
}

function isValidBooleanString(value) {
  return typeof value === 'string' && ['true', 'false'].includes(value.toLowerCase());
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPositiveDecimal(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value < 0;
}

function isValidCurrencyAmount(value) {
  const amountPattern = /^\d+(?:\.\d{1,2})?$/;

  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return false;
    return Number.isInteger(value) || amountPattern.test(String(value));
  }

  return typeof value === 'string' &&
    amountPattern.test(value) &&
    Number(value) > 0;
}

function isValidPostalCode(value) {
  if (typeof value === 'string') return /^[1-9]\d{5}$/.test(value);
  return typeof value === 'number' && Number.isInteger(value) && value >= 100000 && value <= 999999;
}

function isValidJSONString(value) {
  if (typeof value !== 'string') return false;

  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

function isValidStringLength(value, minLength, maxLength) {
  if (typeof value !== 'string') return false;
  if (
    !Number.isSafeInteger(minLength) || minLength < 0 ||
    !Number.isSafeInteger(maxLength) || maxLength < 0 ||
    minLength > maxLength
  ) return false;

  const length = value.trim().length;
  return length >= minLength && length <= maxLength;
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

function isValidTimeFormat(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);
}

function isValidTimeRange(startTime, endTime) {
  if (!isValidTimeFormat(startTime) || !isValidTimeFormat(endTime)) return false;

  const [startHour, startMinute] = startTime.split(':').map(Number);
  const [endHour, endMinute] = endTime.split(':').map(Number);
  return endHour > startHour || (endHour === startHour && endMinute > startMinute);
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
 * Checks whether a string is an HTTP or HTTPS URL with a hostname.
 * @param {string} url - URL to validate
 * @returns {boolean} True if valid, false otherwise
 */
function isValidUrl(url) {
  if (typeof url !== 'string') return false;
  const value = url.trim();
  if (!value || /\s/.test(value)) return false;

  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) return false;

    const hostname = parsed.hostname;
    if (hostname.startsWith('[')) return true;
    const domain = hostname.endsWith('.') ? hostname.slice(0, -1) : hostname;
    return domain.length <= 253 && domain.split('.').every(label =>
      label.length > 0 && label.length <= 63 &&
      /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(label)
    );
  } catch {
    return false;
  }
}

/**
 * Checks whether a username is 3 to 20 English letters, numbers, or underscores, starting with a letter.
 * @param {string} username - Username to validate
 * @returns {boolean} True if valid, false otherwise
 */
function isValidUsername(username) {
  if (typeof username !== 'string') return false;
  const value = username.trim();
  return /^[A-Za-z][A-Za-z0-9_]{2,19}$/.test(value);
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
 * Parses page and limit values and calculates a safe result offset.
 * @param {string|number|undefined} page - Requested page, defaulting to 1
 * @param {string|number|undefined} limit - Requested page size, defaulting to 10
 * @returns {{page: number, limit: number, offset: number}} Validated pagination values
 * @throws {AppError} If either value is invalid, the limit exceeds 100, or the offset is unsafe
 */
function parsePaginationParams(page, limit) {
  const parsedPage = page === undefined ? 1 : parsePositiveInt(page, 'page');
  const parsedLimit = limit === undefined ? 10 : parsePositiveInt(limit, 'limit');

  if (parsedLimit > 100) {
    throw new AppError('Invalid limit', 400);
  }

  const offset = (parsedPage - 1) * parsedLimit;
  if (!Number.isSafeInteger(offset)) {
    throw new AppError('Invalid pagination offset', 400);
  }

  return { page: parsedPage, limit: parsedLimit, offset };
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
  isValidUUID,
  isValidSortOrder,
  isValidFileExtension,
  isValidArray,
  isValidObject,
  isValidBoolean,
  isValidNumber,
  isValidEnumValue,
  isValidBooleanString,
  isNonEmptyString,
  isPositiveDecimal,
  isNegativeNumber,
  isValidCurrencyAmount,
  isValidPostalCode,
  isValidJSONString,
  isValidStringLength,
  isValidTime,
  isValidTimeFormat,
  isValidTimeRange,
  isValidEmail,
  isValidUsername,
  isValidPhoneNumber,
  isStrongPassword,
  isValidUrl,
  parsePositiveInt,
  parsePaginationParams,
  requireFields,
  isPastDate,
};
