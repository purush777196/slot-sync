const { AppError } = require('../../middleware/errorHandler');
const { isValidDate, isValidDateRange, parsePositiveInt } = require('../../utils/validators');
const { toMinorUnits, toMajorUnits } = require('../../utils/finance/currency');
const { calculateDiscountCents } = require('../../utils/finance/discountCalculator');
const { getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { assertNonEmptyText } = require('../../utils/finance/financialValidation');
const { logFinancialAudit } = require('./audit.service');

function serializeCoupon(row) {
  const isPercentage = row.discount_type === 'percentage';
  return {
    id: row.id,
    code: row.code,
    discountType: row.discount_type,
    discountValue: row.discount_value,
    discountDisplay: isPercentage ? `${(row.discount_value / 100).toFixed(2)}%` : `$${toMajorUnits(row.discount_value).toFixed(2)}`,
    maxDiscountCents: row.max_discount_cents,
    maxDiscount: row.max_discount_cents !== null ? toMajorUnits(row.max_discount_cents) : null,
    minInvoiceCents: row.min_invoice_cents,
    minInvoice: toMajorUnits(row.min_invoice_cents),
    usageLimit: row.usage_limit,
    usedCount: row.used_count,
    serviceId: row.service_id,
    serviceName: row.service_name || null,
    startDate: row.start_date,
    expiryDate: row.expiry_date,
    active: Boolean(row.active),
    totalDiscountGrantedCents: row.total_discount_granted_cents || 0,
    totalDiscountGranted: toMajorUnits(row.total_discount_granted_cents || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listCoupons(db, query = {}) {
  const conditions = [];
  const params = [];
  if (query.active === 'true' || query.active === '1') {
    conditions.push('c.active = 1');
  } else if (query.active === 'false' || query.active === '0') {
    conditions.push('c.active = 0');
  }
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT
      c.*,
      s.name AS service_name,
      COALESCE(SUM(r.discount_applied_cents), 0) AS total_discount_granted_cents
    FROM discount_coupons c
    LEFT JOIN services s ON c.service_id = s.id
    LEFT JOIN coupon_redemptions r ON r.coupon_id = c.id
    ${whereSql}
    GROUP BY c.id
    ORDER BY c.id DESC
  `).all(...params);

  const coupons = rows.map(serializeCoupon);
  const totalRedemptions = coupons.reduce((sum, c) => sum + c.usedCount, 0);
  const totalDiscountGrantedCents = coupons.reduce((sum, c) => sum + c.totalDiscountGrantedCents, 0);

  return {
    coupons,
    summary: {
      totalCoupons: coupons.length,
      activeCoupons: coupons.filter(c => c.active).length,
      totalRedemptions,
      totalDiscountGrantedCents,
      totalDiscountGranted: toMajorUnits(totalDiscountGrantedCents),
    },
  };
}

function createCoupon(db, body = {}, actor = 'System') {
  const code = assertNonEmptyText(body.code, 'code').toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
    throw new AppError('Coupon code must be 3-32 alphanumeric, dash, or underscore characters', 400);
  }

  const discountType = body.discountType;
  if (!['fixed', 'percentage'].includes(discountType)) {
    throw new AppError("discountType must be 'fixed' or 'percentage'", 400);
  }

  let discountValue;
  if (discountType === 'fixed') {
    discountValue = body.discountValueCents !== undefined
      ? Number(body.discountValueCents)
      : toMinorUnits(body.discountValue);
    if (!Number.isSafeInteger(discountValue) || discountValue <= 0) {
      throw new AppError('Fixed discount value must be greater than zero', 400);
    }
  } else {
    // Allow either discountValueBps (1..10000) or discountValue percentage (0.01..100)
    if (body.discountValueBps !== undefined) {
      discountValue = Number(body.discountValueBps);
    } else {
      const pct = Number(body.discountValue);
      if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
        throw new AppError('Percentage discount must be between 0.01 and 100', 400);
      }
      discountValue = Math.round((pct + Number.EPSILON) * 100);
    }
    if (!Number.isInteger(discountValue) || discountValue <= 0 || discountValue > 10000) {
      throw new AppError('Percentage discount basis points must be between 1 and 10000', 400);
    }
  }

  let maxDiscountCents = null;
  if (body.maxDiscountCents !== undefined && body.maxDiscountCents !== null && body.maxDiscountCents !== '') {
    maxDiscountCents = Number(body.maxDiscountCents);
  } else if (body.maxDiscount !== undefined && body.maxDiscount !== null && body.maxDiscount !== '') {
    maxDiscountCents = toMinorUnits(body.maxDiscount);
  }
  if (maxDiscountCents !== null && (!Number.isSafeInteger(maxDiscountCents) || maxDiscountCents < 0)) {
    throw new AppError('maxDiscount must be non-negative', 400);
  }

  let minInvoiceCents = 0;
  if (body.minInvoiceCents !== undefined && body.minInvoiceCents !== null && body.minInvoiceCents !== '') {
    minInvoiceCents = Number(body.minInvoiceCents);
  } else if (body.minInvoice !== undefined && body.minInvoice !== null && body.minInvoice !== '') {
    minInvoiceCents = toMinorUnits(body.minInvoice);
  }
  if (!Number.isSafeInteger(minInvoiceCents) || minInvoiceCents < 0) {
    throw new AppError('minInvoice must be non-negative', 400);
  }

  let usageLimit = null;
  if (body.usageLimit !== undefined && body.usageLimit !== null && body.usageLimit !== '') {
    usageLimit = parsePositiveInt(body.usageLimit, 'usageLimit');
  }

  let serviceId = null;
  if (body.serviceId !== undefined && body.serviceId !== null && body.serviceId !== '') {
    serviceId = parsePositiveInt(body.serviceId, 'serviceId');
    if (!db.prepare('SELECT 1 FROM services WHERE id = ?').get(serviceId)) {
      throw new AppError('Referenced service not found', 404);
    }
  }

  const startDate = body.startDate || getTodayIsoDate();
  const expiryDate = body.expiryDate;
  if (!isValidDate(startDate) || !isValidDate(expiryDate) || !isValidDateRange(startDate, expiryDate)) {
    throw new AppError('Valid startDate and expiryDate (YYYY-MM-DD, expiry >= start) are required', 400);
  }

  const existing = db.prepare('SELECT 1 FROM discount_coupons WHERE UPPER(code) = UPPER(?)').get(code);
  if (existing) {
    throw new AppError(`Coupon code '${code}' already exists`, 409);
  }

  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO discount_coupons (
        code, discount_type, discount_value, max_discount_cents, min_invoice_cents,
        usage_limit, used_count, service_id, start_date, expiry_date, active
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).run(
      code,
      discountType,
      discountValue,
      maxDiscountCents,
      minInvoiceCents,
      usageLimit,
      serviceId,
      startDate,
      expiryDate,
      body.active === false ? 0 : 1
    );

    logFinancialAudit(db, {
      actor,
      action: 'COUPON_CREATED',
      entityType: 'coupon',
      entityId: info.lastInsertRowid,
      details: `Created coupon ${code} (${discountType})`,
    });

    return db.prepare(`
      SELECT c.*, s.name AS service_name, 0 AS total_discount_granted_cents
      FROM discount_coupons c LEFT JOIN services s ON c.service_id = s.id WHERE c.id = ?
    `).get(info.lastInsertRowid);
  });

  return serializeCoupon(tx());
}

function updateCoupon(db, id, body = {}, actor = 'System') {
  const couponId = parsePositiveInt(id, 'coupon id');
  const existing = db.prepare('SELECT * FROM discount_coupons WHERE id = ?').get(couponId);
  if (!existing) throw new AppError('Coupon not found', 404);

  const nextActive = typeof body.active === 'boolean' ? (body.active ? 1 : 0) : existing.active;
  const nextExpiry = body.expiryDate !== undefined ? body.expiryDate : existing.expiry_date;
  if (!isValidDate(nextExpiry) || !isValidDateRange(existing.start_date, nextExpiry)) {
    throw new AppError('Invalid expiryDate', 400);
  }

  let nextUsageLimit = existing.usage_limit;
  if (body.usageLimit !== undefined) {
    nextUsageLimit = body.usageLimit === null || body.usageLimit === '' ? null : parsePositiveInt(body.usageLimit, 'usageLimit');
    if (nextUsageLimit !== null && nextUsageLimit < existing.used_count) {
      throw new AppError('usageLimit cannot be lower than already redeemed count', 400);
    }
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE discount_coupons
      SET active = ?, expiry_date = ?, usage_limit = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextActive, nextExpiry, nextUsageLimit, couponId);

    logFinancialAudit(db, {
      actor,
      action: 'COUPON_UPDATED',
      entityType: 'coupon',
      entityId: couponId,
      details: `Updated coupon ${existing.code} (active=${Boolean(nextActive)}, expiry=${nextExpiry})`,
    });

    return db.prepare(`
      SELECT c.*, s.name AS service_name,
        COALESCE((SELECT SUM(discount_applied_cents) FROM coupon_redemptions WHERE coupon_id = c.id), 0) AS total_discount_granted_cents
      FROM discount_coupons c LEFT JOIN services s ON c.service_id = s.id WHERE c.id = ?
    `).get(couponId);
  });

  return serializeCoupon(tx());
}

/**
 * Validates a coupon code against subtotal, serviceIds, and date.
 */
function validateCouponForInvoice(db, { code, subtotalCents, serviceIds = [], date = getTodayIsoDate() }) {
  const normalizedCode = assertNonEmptyText(code, 'code').toUpperCase();
  const coupon = db.prepare('SELECT * FROM discount_coupons WHERE UPPER(code) = UPPER(?)').get(normalizedCode);

  if (!coupon) throw new AppError('Coupon code not found', 404);
  if (!coupon.active) throw new AppError('Coupon is inactive', 400);
  if (date < coupon.start_date) throw new AppError(`Coupon is not valid until ${coupon.start_date}`, 400);
  if (date > coupon.expiry_date) throw new AppError(`Coupon expired on ${coupon.expiry_date}`, 400);
  if (coupon.usage_limit !== null && coupon.used_count >= coupon.usage_limit) {
    throw new AppError('Coupon usage limit has been reached', 409);
  }
  if (subtotalCents < coupon.min_invoice_cents) {
    throw new AppError(`Minimum invoice subtotal of $${toMajorUnits(coupon.min_invoice_cents).toFixed(2)} required for this coupon`, 400);
  }
  if (coupon.service_id !== null && !serviceIds.includes(coupon.service_id)) {
    throw new AppError('Coupon is restricted to a specific service not present on this invoice', 400);
  }

  const discountCents = calculateDiscountCents({
    subtotalCents,
    discountType: coupon.discount_type,
    discountValue: coupon.discount_value,
    maxDiscountCents: coupon.max_discount_cents,
  });

  return {
    valid: true,
    coupon: serializeCoupon(coupon),
    couponRow: coupon,
    discountCents,
    discountAmount: toMajorUnits(discountCents),
  };
}

function redeemCouponTx(db, { couponRow, invoiceId, discountCents, actor }) {
  const updateResult = db.prepare(`
    UPDATE discount_coupons
    SET used_count = used_count + 1, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND active = 1 AND (usage_limit IS NULL OR used_count < usage_limit)
  `).run(couponRow.id);

  if (updateResult.changes === 0) {
    throw new AppError('Coupon could not be redeemed (inactive or usage limit reached)', 409);
  }

  db.prepare(`
    INSERT INTO coupon_redemptions (coupon_id, invoice_id, discount_applied_cents, redeemed_by)
    VALUES (?, ?, ?, ?)
  `).run(couponRow.id, invoiceId, discountCents, actor);
}

function releaseCouponOnVoidTx(db, invoiceId) {
  const redemption = db.prepare('SELECT * FROM coupon_redemptions WHERE invoice_id = ?').get(invoiceId);
  if (!redemption) return;
  db.prepare('DELETE FROM coupon_redemptions WHERE id = ?').run(redemption.id);
  db.prepare(`
    UPDATE discount_coupons
    SET used_count = CASE WHEN used_count > 0 THEN used_count - 1 ELSE 0 END,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(redemption.coupon_id);
}

module.exports = {
  listCoupons,
  createCoupon,
  updateCoupon,
  validateCouponForInvoice,
  redeemCouponTx,
  releaseCouponOnVoidTx,
};
