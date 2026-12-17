const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateMean, calculateMovingAverage, calculateLinearTrend } = require('../../utils/analytics/statistics');
const { roundTo, safeDivide, calculatePercentage, calculateGrowthRate } = require('../../utils/analytics/percentage');
const { parseAnalyticsFilters } = require('../../utils/analytics/dateRange');
const { evaluateSegmentRule } = require('../../utils/crm/segmentationRules');

test('Statistics & percentage helpers compute exact trends and guard division by zero', () => {
  assert.equal(calculateMean([]), 0);
  assert.equal(calculateMean([10, 20, 30]), 20);
  assert.deepEqual(calculateMovingAverage([2, 4, 6, 8], 2), [2, 3, 5, 7]);

  const flat = calculateLinearTrend([5]);
  assert.deepEqual(flat, { slope: 0, intercept: 5 });

  const rising = calculateLinearTrend([10, 20, 30]);
  assert.equal(roundTo(rising.slope, 2), 10);
  assert.equal(roundTo(rising.intercept, 2), 10);

  assert.equal(safeDivide(10, 0, -1), -1);
  assert.equal(calculatePercentage(3, 4), 75);
  assert.equal(calculateGrowthRate(150, 100), 50);
  assert.equal(calculateGrowthRate(10, 0), null);
});

test('Analytics date-range validation accepts defaults and rejects invalid spans', () => {
  const def = parseAnalyticsFilters({});
  assert.match(def.startDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(def.endDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(def.groupBy, 'day');

  assert.throws(() => parseAnalyticsFilters({ startDate: '2026-05-10', endDate: '2026-05-01' }), { statusCode: 400 });
  assert.throws(() => parseAnalyticsFilters({ groupBy: 'decade' }), { statusCode: 400 });
});

test('CRM segmentation rule evaluator classifies new, returning, high-value, and inactive rules', () => {
  const today = '2026-12-17';
  assert.equal(evaluateSegmentRule({ registeredAt: '2026-12-10', activeBookings: 1 }, { type: 'new' }, today), true);
  assert.equal(evaluateSegmentRule({ registeredAt: '2026-12-10', activeBookings: 3 }, { type: 'returning' }, today), true);
  assert.equal(evaluateSegmentRule({ estimatedBookingValue: 600, collectedRevenue: 0 }, { type: 'high_value' }, today), true);
  assert.equal(evaluateSegmentRule({ status: 'active', lastAppointmentDate: '2025-01-01' }, { type: 'inactive', inactiveDays: 60 }, today), true);
  assert.equal(evaluateSegmentRule({ cancelledBookings: 2 }, { type: 'repeated_cancellations' }, today), true);
  assert.equal(evaluateSegmentRule({ pendingFollowups: 1 }, { type: 'requires_followup' }, today), true);
});
