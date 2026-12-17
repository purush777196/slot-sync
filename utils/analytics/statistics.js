const { roundTo } = require('./percentage');

/**
 * Calculates arithmetic mean of numeric values.
 * @param {number[]} values
 * @returns {number}
 */
function calculateMean(values) {
  if (!Array.isArray(values) || values.length === 0) return 0;
  const sum = values.reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
  return sum / values.length;
}

/**
 * Calculates a trailing simple moving average series for a numeric array.
 * @param {number[]} values
 * @param {number} [windowSize=7]
 * @returns {number[]}
 */
function calculateMovingAverage(values, windowSize = 7) {
  if (!Array.isArray(values) || values.length === 0) return [];
  const size = Math.max(1, Math.floor(windowSize));
  const result = [];
  let runningSum = 0;

  for (let i = 0; i < values.length; i += 1) {
    runningSum += Number.isFinite(values[i]) ? values[i] : 0;
    if (i >= size) {
      runningSum -= Number.isFinite(values[i - size]) ? values[i - size] : 0;
    }
    const count = Math.min(i + 1, size);
    result.push(roundTo(runningSum / count, 2));
  }

  return result;
}

/**
 * Fits an ordinary least squares linear trend y = intercept + slope * x
 * over indices 0..n-1.
 * @param {number[]} values
 * @returns {{ slope: number, intercept: number }}
 */
function calculateLinearTrend(values) {
  if (!Array.isArray(values) || values.length === 0) {
    return { slope: 0, intercept: 0 };
  }
  if (values.length === 1) {
    return { slope: 0, intercept: Number.isFinite(values[0]) ? values[0] : 0 };
  }

  const n = values.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;

  for (let i = 0; i < n; i += 1) {
    const y = Number.isFinite(values[i]) ? values[i] : 0;
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }

  const denominator = n * sumXX - sumX * sumX;
  if (denominator === 0) {
    return { slope: 0, intercept: sumY / n };
  }

  const slope = (n * sumXY - sumX * sumY) / denominator;
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
}

module.exports = {
  calculateMean,
  calculateMovingAverage,
  calculateLinearTrend,
};
