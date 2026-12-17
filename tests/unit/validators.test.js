const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isValidDate,
  isValidDateRange,
  isPastDate,
  isValidTime,
  isValidTimeRange,
  isValidEmail,
  isValidPhoneNumber,
  isValidNumber,
  isPositiveDecimal,
  isNegativeNumber,
  isValidCurrencyAmount,
  isValidEnumValue,
  isValidBoolean,
  isValidUUID,
  isValidSortOrder,
  isValidFileExtension,
  isValidArray,
  isValidObject,
  isValidBooleanString,
  isValidPostalCode,
  isValidJSONString,
  isValidStringLength,
  isValidUsername,
  isValidUrl,
  isStrongPassword,
  parsePositiveInt,
  parsePaginationParams,
  requireFields,
} = require('../../utils/validators');

test('Date and date-range validators handle boundaries and leap years', () => {
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2025-02-29'), false);
  assert.equal(isValidDate('2026-13-01'), false);
  assert.equal(isValidDate('2026-04-31'), false);
  assert.equal(isValidDate('26-01-01'), false);
  assert.equal(isValidDate(null), false);

  assert.equal(isValidDateRange('2026-01-01', '2026-01-01'), true);
  assert.equal(isValidDateRange('2026-01-01', '2026-02-01'), true);
  assert.equal(isValidDateRange('2026-02-01', '2026-01-01'), false);

  assert.equal(isPastDate('2020-01-01'), true);
  assert.equal(isPastDate('2099-01-01'), false);
  assert.equal(isPastDate('invalid'), false);
});

test('Time and time-range validators reject malformed and reversed intervals', () => {
  assert.equal(isValidTime('00:00'), true);
  assert.equal(isValidTime('23:59'), true);
  assert.equal(isValidTime('24:00'), false);
  assert.equal(isValidTime('9:00'), false);
  assert.equal(isValidTime('12:60'), false);

  assert.equal(isValidTimeRange('09:00', '17:00'), true);
  assert.equal(isValidTimeRange('09:00', '09:00'), false);
  assert.equal(isValidTimeRange('17:00', '09:00'), false);
});

test('Email, phone, UUID, password, numeric, and enum validators handle edge cases', () => {
  assert.equal(isValidEmail('patient@clinic.org'), true);
  assert.equal(isValidEmail('bad-email'), false);
  assert.equal(isValidEmail('spaces in@mail.com'), false);

  assert.equal(isValidPhoneNumber('+1 555-123-4567'), true);
  assert.equal(isValidPhoneNumber('abc'), false);

  assert.equal(isValidUUID('123e4567-e89b-12d3-a456-426614174000'), true);
  assert.equal(isValidUUID('not-a-uuid'), false);

  assert.equal(isStrongPassword('ValidPass1!'), true);
  assert.equal(isStrongPassword('weak'), false);

  assert.equal(isValidNumber(42, false), true);
  assert.equal(isValidNumber(42.5, false), false);
  assert.equal(isValidNumber(NaN), false);
  assert.equal(isPositiveDecimal(0.5), true);
  assert.equal(isPositiveDecimal(0), false);
  assert.equal(isNegativeNumber(-1), true);
  assert.equal(isNegativeNumber(0), false);
  assert.equal(isValidCurrencyAmount('120.50'), true);
  assert.equal(isValidCurrencyAmount('0'), false);
  assert.equal(isValidCurrencyAmount('12.999'), false);
  assert.equal(isValidBoolean(false), true);
  assert.equal(isValidBoolean('false'), false);
  assert.equal(isValidEnumValue('Confirmed', ['Confirmed', 'Cancelled']), true);
  assert.equal(isValidEnumValue('Other', ['Confirmed', 'Cancelled']), false);
});

test('parsePositiveInt, parsePaginationParams, and requireFields throw AppError on invalid inputs', () => {
  assert.equal(parsePositiveInt('42'), 42);
  assert.throws(() => parsePositiveInt('0'), { statusCode: 400 });
  assert.throws(() => parsePositiveInt('-5'), { statusCode: 400 });
  assert.throws(() => parsePositiveInt(1.5), { statusCode: 400 });

  assert.deepEqual(parsePaginationParams(undefined, undefined), { page: 1, limit: 10, offset: 0 });
  assert.deepEqual(parsePaginationParams(3, 25), { page: 3, limit: 25, offset: 50 });
  assert.throws(() => parsePaginationParams(1, 101), { statusCode: 400 });
  assert.throws(() => parsePaginationParams(0, 10), { statusCode: 400 });

  assert.doesNotThrow(() => requireFields({ a: 0, b: 'ok' }, ['a', 'b']));
  assert.throws(() => requireFields({ a: '' }, ['a', 'b']), { statusCode: 400 });

  assert.equal(isValidSortOrder('asc'), true);
  assert.equal(isValidSortOrder('random'), false);
  assert.equal(isValidFileExtension('report.csv', ['csv', '.txt']), true);
  assert.equal(isValidFileExtension('.hidden', ['csv']), false);
  assert.equal(isValidArray([1], false), true);
  assert.equal(isValidArray([], false), false);
  assert.equal(isValidObject({ a: 1 }, false), true);
  assert.equal(isValidObject([], true), false);
  assert.equal(isValidBooleanString('TRUE'), true);
  assert.equal(isValidPostalCode('560001'), true);
  assert.equal(isValidPostalCode('012345'), false);
  assert.equal(isValidJSONString('{"ok":true}'), true);
  assert.equal(isValidJSONString('{bad'), false);
  assert.equal(isValidStringLength('hello', 2, 10), true);
  assert.equal(isValidUsername('alice_01'), true);
  assert.equal(isValidUsername('1bad'), false);
  assert.equal(isValidUrl('https://slotsync.example/path'), true);
  assert.equal(isValidUrl('not-a-url'), false);
});
