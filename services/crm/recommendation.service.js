const { AppError } = require('../../middleware/errorHandler');
const { addDays, getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { generateSlots, slotsOverlap, timeToMinutes, minutesToTime } = require('../../utils/slotEngine');
const { parsePositiveInt } = require('../../utils/crm/customerValidation');
const { logCustomerActivity } = require('./activityTimeline.service');

/**
 * Generates lightweight, rule-based customer recommendations from actual
 * booking history, provider/service preferences, inactivity thresholds,
 * open slot availability, and communication consent settings.
 * No external AI service is used.
 */
function getCustomerRecommendations(db, query = {}) {
  const today = getTodayIsoDate();
  const nextWeekDate = addDays(today, 3);
  const customerIdFilter = query.customerId ? parsePositiveInt(query.customerId, 'customerId') : null;

  const customers = customerIdFilter
    ? db.prepare(`
        SELECT c.*, cp.email_opt_in, cp.sms_opt_in, cp.preferred_channel, cp.marketing_opt_in
        FROM customers c
        LEFT JOIN customer_preferences cp ON cp.customer_id = c.id
        WHERE c.id = ? AND c.status != 'archived'
      `).all(customerIdFilter)
    : db.prepare(`
        SELECT c.*, cp.email_opt_in, cp.sms_opt_in, cp.preferred_channel, cp.marketing_opt_in
        FROM customers c
        LEFT JOIN customer_preferences cp ON cp.customer_id = c.id
        WHERE c.status != 'archived'
        ORDER BY c.id DESC
        LIMIT 25
      `).all();

  if (customerIdFilter && customers.length === 0) {
    throw new AppError('Customer not found or archived', 404);
  }

  // Track dismissed recommendation keys from customer_activity_logs
  const dismissedRows = db.prepare(`
    SELECT customer_id, metadata_json FROM customer_activity_logs
    WHERE activity_type = 'RECOMMENDATION_DISMISSED'
  `).all();
  const dismissedSet = new Set();
  for (const d of dismissedRows) {
    try {
      const meta = JSON.parse(d.metadata_json || '{}');
      if (meta.recommendationKey) dismissedSet.add(`${d.customer_id}:${meta.recommendationKey}`);
    } catch {
      // ignore
    }
  }

  const recommendations = [];

  for (const cust of customers) {
    const hasEmail = Boolean(cust.email && cust.email.trim());
    const appts = hasEmail
      ? db.prepare(`
          SELECT a.provider_id, a.service_id, a.date, a.status,
                 p.name AS provider_name, p.start_hour, p.end_hour, p.slot_duration, p.buffer_minutes,
                 s.name AS service_name, s.duration_minutes
          FROM appointments a
          JOIN providers p ON a.provider_id = p.id
          LEFT JOIN services s ON a.service_id = s.id
          WHERE LOWER(TRIM(a.client_email)) = LOWER(TRIM(?)) AND a.status != 'Cancelled'
          ORDER BY a.date DESC
        `).all(cust.email)
      : [];

    const canContact = cust.preferred_channel !== 'none' && (cust.email_opt_in !== 0 || cust.sms_opt_in === 1);

    // 1. Top frequent service & provider recommendation
    if (appts.length > 0) {
      const svcCounts = new Map();
      const provCounts = new Map();
      for (const a of appts) {
        if (a.service_id) {
          const prev = svcCounts.get(a.service_id) || { id: a.service_id, name: a.service_name, duration: a.duration_minutes, count: 0 };
          prev.count += 1;
          svcCounts.set(a.service_id, prev);
        }
        const pPrev = provCounts.get(a.provider_id) || {
          id: a.provider_id,
          name: a.provider_name,
          startHour: a.start_hour,
          endHour: a.end_hour,
          slotDuration: a.slot_duration,
          bufferMinutes: a.buffer_minutes,
          count: 0,
        };
        pPrev.count += 1;
        provCounts.set(a.provider_id, pPrev);
      }

      const topService = [...svcCounts.values()].sort((a, b) => b.count - a.count)[0];
      const topProvider = [...provCounts.values()].sort((a, b) => b.count - a.count)[0];

      if (topService && topProvider) {
        const key = `repeat-${topProvider.id}-${topService.id}`;
        if (!dismissedSet.has(`${cust.id}:${key}`)) {
          // Check open slot on target upcoming date using slotEngine
          const isBlocked = Boolean(db.prepare('SELECT 1 FROM blocked_slots WHERE provider_id = ? AND date = ?').get(topProvider.id, nextWeekDate));
          let suggestedSlot = null;
          if (!isBlocked) {
            const candidates = generateSlots({
              startHour: topProvider.startHour,
              endHour: topProvider.endHour,
              slotDuration: topProvider.slotDuration,
              bufferMinutes: topProvider.bufferMinutes,
              serviceDuration: topService.duration,
            });
            const booked = db.prepare(`
              SELECT a.time_slot, COALESCE(s.duration_minutes, ?) AS duration
              FROM appointments a LEFT JOIN services s ON a.service_id = s.id
              WHERE a.provider_id = ? AND a.date = ? AND a.status != 'Cancelled'
            `).all(topProvider.slotDuration, topProvider.id, nextWeekDate);

            const open = candidates.find(slot => !booked.some(b => {
              const bEnd = minutesToTime(timeToMinutes(b.time_slot) + b.duration);
              return slotsOverlap(slot.start, slot.end, b.time_slot, bEnd);
            }));
            if (open) suggestedSlot = `${nextWeekDate} at ${open.start}`;
          }

          recommendations.push({
            recommendationKey: key,
            customerId: cust.id,
            customerName: cust.full_name,
            type: 'repeat_booking_suggestion',
            title: `Book ${topService.name} with ${topProvider.name}`,
            explanation: `Customer has booked ${topService.name} ${topService.count} time(s) and prefers ${topProvider.name} (${topProvider.count} visit(s)).${suggestedSlot ? ` Next open slot: ${suggestedSlot}.` : ''}`,
            respectsConsent: canContact,
            preferredChannel: cust.preferred_channel || 'email',
            suggestedSlot,
          });
        }
      }

      // 2. Inactive re-engagement suggestion (>= 45 days since last appointment)
      const lastDate = appts[0].date;
      const daysSince = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${lastDate}T00:00:00Z`)) / 86_400_000);
      if (daysSince >= 45) {
        const key = `reengage-${lastDate}`;
        if (!dismissedSet.has(`${cust.id}:${key}`)) {
          recommendations.push({
            recommendationKey: key,
            customerId: cust.id,
            customerName: cust.full_name,
            type: 'reengagement',
            title: `Re-engage ${cust.full_name} (${daysSince} days inactive)`,
            explanation: canContact
              ? `Last appointment was on ${lastDate}. Reach out via ${cust.preferred_channel || 'email'} for a follow-up visit.`
              : `Last appointment was on ${lastDate}, but customer has opted out of proactive outreach.`,
            respectsConsent: canContact && cust.marketing_opt_in === 1,
            preferredChannel: cust.preferred_channel || 'email',
            suggestedSlot: null,
          });
        }
      }
    } else if (cust.preferred_provider_id || cust.preferred_service_id) {
      const key = `pref-onboarding-${cust.id}`;
      if (!dismissedSet.has(`${cust.id}:${key}`)) {
        recommendations.push({
          recommendationKey: key,
          customerId: cust.id,
          customerName: cust.full_name,
          type: 'preference_onboarding',
          title: `Schedule initial visit for ${cust.full_name}`,
          explanation: 'Customer profile lists preferred provider/service but has no bookings yet.',
          respectsConsent: canContact,
          preferredChannel: cust.preferred_channel || 'email',
          suggestedSlot: null,
        });
      }
    }
  }

  return {
    recommendations,
    historyCount: dismissedRows.length,
  };
}

function dismissRecommendation(db, { customerId, recommendationKey }, actor = 'Staff') {
  const cid = parsePositiveInt(customerId, 'customerId');
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(cid)) {
    throw new AppError('Customer not found', 404);
  }
  if (!recommendationKey || typeof recommendationKey !== 'string') {
    throw new AppError('recommendationKey is required', 400);
  }

  logCustomerActivity(db, {
    customerId: cid,
    actor,
    activityType: 'RECOMMENDATION_DISMISSED',
    entityType: 'recommendation',
    entityId: cid,
    summary: `Dismissed recommendation '${recommendationKey}'`,
    metadata: { recommendationKey },
  });

  return { dismissed: true, customerId: cid, recommendationKey };
}

module.exports = {
  getCustomerRecommendations,
  dismissRecommendation,
};
