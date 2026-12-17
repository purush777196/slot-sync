const { AppError } = require('../../middleware/errorHandler');

/**
 * Parses tax rate percentage (e.g. 8.25) or basis points (825) into integer basis points (0..10000).
 * @param {number|string|undefined} taxRatePct
 * @param {number|string|undefined} taxRateBps
 * @returns {number}
 */
function resolveTaxRateBps(taxRatePct, taxRateBps) {
  if (taxRateBps !== undefined && taxRateBps !== null && taxRateBps !== '') {
    const bps = Number(taxRateBps);
    if (!Number.isInteger(bps) || bps < 0 || bps > 10000) {
      throw new AppError('taxRateBps must be an integer between 0 and 10000', 400);
    }
    return bps;
  }

  if (taxRatePct !== undefined && taxRatePct !== null && taxRatePct !== '') {
    const pct = Number(taxRatePct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      throw new AppError('taxRatePct must be between 0 and 100', 400);
    }
    return Math.round((pct + Number.EPSILON) * 100);
  }

  return 0;
}

/**
 * Calculates tax in integer minor units (cents) on taxable amount using basis points.
 * @param {number} taxableCents
 * @param {number} taxRateBps
 * @returns {number}
 */
function calculateTaxCents(taxableCents, taxRateBps) {
  if (!Number.isFinite(taxableCents) || taxableCents <= 0 || !Number.isFinite(taxRateBps) || taxRateBps <= 0) {
    return 0;
  }
  return Math.round((taxableCents * taxRateBps) / 10000);
}

module.exports = {
  resolveTaxRateBps,
  calculateTaxCents,
};
