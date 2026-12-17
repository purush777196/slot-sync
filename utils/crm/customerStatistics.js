const { roundTo, calculatePercentage, safeDivide } = require('../analytics/percentage');

/**
 * Computes profile completion percentage (0..100) from core customer fields and preferences.
 */
function calculateProfileCompletion(customer, prefs) {
  const checks = [
    Boolean(customer.full_name && customer.full_name.trim()),
    Boolean(customer.email && customer.email.trim()),
    Boolean(customer.phone && customer.phone.trim()),
    Boolean(customer.preferred_provider_id),
    Boolean(customer.preferred_service_id),
    Boolean(prefs && prefs.preferred_channel && prefs.preferred_channel !== 'none'),
  ];
  const completed = checks.filter(Boolean).length;
  return calculatePercentage(completed, checks.length, { decimals: 0 });
}

module.exports = {
  roundTo,
  calculatePercentage,
  safeDivide,
  calculateProfileCompletion,
};
