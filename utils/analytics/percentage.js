/**
 * Rounds a finite number to the requested number of decimal places.
 * Returns 0 for non-finite inputs.
 * @param {number} value
 * @param {number} [decimals=1]
 * @returns {number}
 */
function roundTo(value, decimals = 1) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Performs safe division, returning fallback when denominator is 0 or invalid.
 * @param {number} numerator
 * @param {number} denominator
 * @param {number} [fallback=0]
 * @returns {number}
 */
function safeDivide(numerator, denominator, fallback = 0) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return fallback;
  }
  return numerator / denominator;
}

/**
 * Calculates a percentage (0-100+ bounded if clamped).
 * @param {number} part
 * @param {number} total
 * @param {{ decimals?: number, clampMax?: number|null }} [options]
 * @returns {number}
 */
function calculatePercentage(part, total, { decimals = 1, clampMax = null } = {}) {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }
  let pct = (part / total) * 100;
  if (clampMax !== null && pct > clampMax) {
    pct = clampMax;
  }
  return roundTo(pct, decimals);
}

/**
 * Calculates period-over-period growth percentage.
 * Returns null when previous is 0 and current > 0 (new growth from zero baseline),
 * or 0 when both periods are 0.
 * @param {number} current
 * @param {number} previous
 * @param {number} [decimals=1]
 * @returns {number|null}
 */
function calculateGrowthRate(current, previous, decimals = 1) {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return 0;
  if (previous === 0) {
    return current === 0 ? 0 : null;
  }
  return roundTo(((current - previous) / previous) * 100, decimals);
}

module.exports = {
  roundTo,
  safeDivide,
  calculatePercentage,
  calculateGrowthRate,
};
