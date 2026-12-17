const { AppError } = require('../../middleware/errorHandler');

/**
 * Calculates discount in integer minor units (cents), respecting fixed/percentage
 * type, optional maximum cap, and clamping to subtotal.
 *
 * @param {{
 *   subtotalCents: number,
 *   discountType: 'fixed'|'percentage',
 *   discountValue: number,
 *   maxDiscountCents?: number|null
 * }} params
 * @returns {number}
 */
function calculateDiscountCents({ subtotalCents, discountType, discountValue, maxDiscountCents = null }) {
  if (!Number.isFinite(subtotalCents) || subtotalCents <= 0) return 0;

  let discount = 0;
  if (discountType === 'fixed') {
    discount = Math.round(discountValue);
  } else if (discountType === 'percentage') {
    // discountValue is in basis points (e.g., 1500 = 15.00%)
    discount = Math.round((subtotalCents * discountValue) / 10000);
  } else {
    throw new AppError("discountType must be 'fixed' or 'percentage'", 400);
  }

  if (maxDiscountCents !== null && maxDiscountCents !== undefined) {
    discount = Math.min(discount, maxDiscountCents);
  }

  return Math.max(0, Math.min(discount, subtotalCents));
}

module.exports = {
  calculateDiscountCents,
};
