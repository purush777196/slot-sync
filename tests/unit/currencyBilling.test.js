const test = require('node:test');
const assert = require('node:assert/strict');
const { createIsolatedTestDb } = require('../helpers/testDatabase');
const { toMinorUnits, toMajorUnits, formatMinorUnits, parseMonetaryInput } = require('../../utils/finance/currency');
const { resolveTaxRateBps, calculateTaxCents } = require('../../utils/finance/taxCalculator');
const { calculateDiscountCents } = require('../../utils/finance/discountCalculator');
const { generateUniqueInvoiceNumber } = require('../../utils/finance/invoiceNumber');
const { escapeCsvFormulaCell, buildCsv } = require('../../utils/analytics/csvExport');

test('Currency integer minor-unit conversions avoid floating-point precision drift', () => {
  assert.equal(toMinorUnits(19.99) + toMinorUnits(0.01), 2000);
  assert.equal(toMinorUnits('150.25'), 15025);
  assert.equal(toMajorUnits(15025), 150.25);
  assert.equal(formatMinorUnits(500), '5.00');
  assert.throws(() => toMinorUnits('abc'), { statusCode: 400 });

  assert.equal(parseMonetaryInput({ amountCents: 2500 }), 2500);
  assert.equal(parseMonetaryInput({ amount: 25.5 }), 2550);
  assert.equal(parseMonetaryInput({ amountCents: 0 }, { allowZero: true }), 0);
  assert.throws(() => parseMonetaryInput({ amountCents: 12.5 }), { statusCode: 400 });
  assert.throws(() => parseMonetaryInput({ amount: -1 }), { statusCode: 400 });
});

test('Tax & discount calculators clamp correctly and invoice numbers are unique', () => {
  const { db, cleanup } = createIsolatedTestDb({ seedCatalog: false });
  try {
    assert.equal(resolveTaxRateBps(8.25), 825);
    assert.equal(resolveTaxRateBps(undefined, 1000), 1000);
    assert.throws(() => resolveTaxRateBps(105), { statusCode: 400 });
    assert.equal(calculateTaxCents(10000, 825), 825);
    assert.equal(calculateTaxCents(0, 825), 0);

    assert.equal(
      calculateDiscountCents({ subtotalCents: 10000, discountType: 'percentage', discountValue: 2000, maxDiscountCents: 1500 }),
      1500
    );
    assert.equal(
      calculateDiscountCents({ subtotalCents: 500, discountType: 'fixed', discountValue: 900 }),
      500
    );
    assert.throws(() => calculateDiscountCents({ subtotalCents: 500, discountType: 'bogus', discountValue: 10 }), { statusCode: 400 });

    const invNum1 = generateUniqueInvoiceNumber(db);
    const invNum2 = generateUniqueInvoiceNumber(db);
    assert.match(invNum1, /^INV-\d{8}-[A-F0-9]{6}$/);
    assert.notEqual(invNum1, invNum2);
  } finally {
    cleanup();
  }
});

test('CSV utilities neutralize dangerous formula prefixes cleanly', () => {
  for (const dangerous of ['=SUM(A1:A2)', '+CMD', '-1+1', '@IMPORT', '\tcmd', '\rcmd']) {
    const out = escapeCsvFormulaCell(dangerous);
    assert.ok(out.startsWith("'") || out.startsWith('"\''), `Expected formula neutral prefix for ${dangerous}, got ${out}`);
  }
  const csv = buildCsv(['Name', 'Formula'], [['Alice', '=1+1']]);
  assert.ok(csv.includes("'=1+1"));
});
