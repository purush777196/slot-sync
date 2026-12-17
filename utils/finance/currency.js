const { AppError } = require('../../middleware/errorHandler');

/**
 * Converts major currency units (e.g., 150.25 dollars) to integer minor units (15025 cents).
 * @param {number|string} majorValue
 * @returns {number}
 */
function toMinorUnits(majorValue) {
  const num = Number(majorValue);
  if (!Number.isFinite(num)) {
    throw new AppError('Invalid monetary amount', 400);
  }
  return Math.round((num + Number.EPSILON) * 100);
}

/**
 * Converts integer minor units (cents) to major currency units (dollars) rounded to 2 decimals.
 * @param {number} minorValue
 * @returns {number}
 */
function toMajorUnits(minorValue) {
  if (!Number.isFinite(minorValue)) return 0;
  return Number((minorValue / 100).toFixed(2));
}

/**
 * Formats integer minor units as fixed 2-decimal string (e.g., "150.00").
 * @param {number} minorValue
 * @returns {string}
 */
function formatMinorUnits(minorValue) {
  return toMajorUnits(minorValue).toFixed(2);
}

/**
 * Parses either `amountCents` (integer minor units) or `amount` (major units) from request payload.
 * @param {Object} payload
 * @param {{ centsKey?: string, majorKey?: string, fieldLabel?: string, allowZero?: boolean }} [options]
 * @returns {number} Integer minor units
 */
function parseMonetaryInput(payload, options = {}) {
  const {
    centsKey = 'amountCents',
    majorKey = 'amount',
    fieldLabel = 'amount',
    allowZero = false,
  } = options;

  let cents;
  if (payload[centsKey] !== undefined && payload[centsKey] !== null && payload[centsKey] !== '') {
    const raw = Number(payload[centsKey]);
    if (!Number.isSafeInteger(raw)) {
      throw new AppError(`${centsKey} must be an integer in minor units`, 400);
    }
    cents = raw;
  } else if (payload[majorKey] !== undefined && payload[majorKey] !== null && payload[majorKey] !== '') {
    cents = toMinorUnits(payload[majorKey]);
  } else {
    throw new AppError(`${fieldLabel} is required`, 400);
  }

  if (allowZero ? cents < 0 : cents <= 0) {
    throw new AppError(
      allowZero ? `${fieldLabel} cannot be negative` : `${fieldLabel} must be greater than zero`,
      400
    );
  }

  return cents;
}

module.exports = {
  toMinorUnits,
  toMajorUnits,
  formatMinorUnits,
  parseMonetaryInput,
};
