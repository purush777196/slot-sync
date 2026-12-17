const { AppError } = require('../../middleware/errorHandler');
const { getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { isValidDate } = require('../../utils/validators');
const {
  COMMUNICATION_CHANNELS,
  CUSTOMER_STATUSES,
  validateCustomerInput,
  parsePositiveInt,
  parsePaginationParams,
} = require('../../utils/crm/customerValidation');
const { calculateProfileCompletion, calculatePercentage, roundTo, safeDivide } = require('../../utils/crm/customerStatistics');
const { generateCrmReference } = require('../../utils/crm/ticketReference');
const { recalculateAutomaticSegments } = require('./segmentation.service');
const { logCustomerActivity } = require('./activityTimeline.service');

function serializeCustomerRow(row, { includeContactInfo = true } = {}) {
  return {
    id: row.id,
    customerCode: row.customer_code,
    fullName: row.full_name,
    email: includeContactInfo ? (row.email || '') : undefined,
    phone: includeContactInfo ? (row.phone || '') : undefined,
    preferredProviderId: row.preferred_provider_id,
    preferredProviderName: row.preferred_provider_name || null,
    preferredServiceId: row.preferred_service_id,
    preferredServiceName: row.preferred_service_name || null,
    status: row.status,
    registeredAt: row.registered_at,
    archivedAt: row.archived_at,
    lastAppointmentDate: row.last_appointment_date || null,
    totalBookings: row.total_bookings || 0,
    estimatedValue: roundTo(row.estimated_value || 0, 2),
    profileCompletionPct: row.profile_completion_pct ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getCrmOverview(db) {
  const today = getTodayIsoDate();
  const monthStart = `${today.slice(0, 7)}-01`;

  const custCounts = db.prepare(`
    SELECT
      COUNT(*) AS total_customers,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_customers,
      SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END) AS inactive_customers,
      SUM(CASE WHEN status != 'archived' AND registered_at >= ? THEN 1 ELSE 0 END) AS new_this_month
    FROM customers
  `).get(monthStart);

  const apptStats = db.prepare(`
    SELECT
      c.id,
      COUNT(CASE WHEN a.status != 'Cancelled' THEN 1 END) AS active_bookings,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS est_value
    FROM customers c
    LEFT JOIN appointments a ON TRIM(COALESCE(c.email, '')) != '' AND LOWER(TRIM(a.client_email)) = LOWER(TRIM(c.email))
    LEFT JOIN services s ON a.service_id = s.id
    WHERE c.status != 'archived'
    GROUP BY c.id
  `).all();

  const nonArchived = apptStats.length;
  const returningCustomers = apptStats.filter(r => r.active_bookings >= 2).length;
  const totalBookings = apptStats.reduce((s, r) => s + (r.active_bookings || 0), 0);
  const totalEstValue = apptStats.reduce((s, r) => s + (r.est_value || 0), 0);

  const openTickets = db.prepare(`
    SELECT COUNT(*) AS count FROM support_tickets WHERE status IN ('open', 'assigned', 'in_progress')
  `).get().count || 0;

  const pendingFollowups = db.prepare(`
    SELECT COUNT(*) AS count FROM customer_followups WHERE status = 'pending'
  `).get().count || 0;

  const satRow = db.prepare(`
    SELECT AVG(overall_rating) AS avg_rating, COUNT(*) AS count
    FROM customer_feedback
    WHERE status IN ('published', 'pending')
  `).get();

  return {
    kpis: {
      totalCustomers: custCounts.total_customers || 0,
      activeCustomers: custCounts.active_customers || 0,
      newCustomersThisMonth: custCounts.new_this_month || 0,
      returningCustomers,
      inactiveCustomers: custCounts.inactive_customers || 0,
      repeatBookingRatePct: calculatePercentage(returningCustomers, nonArchived, { decimals: 1 }),
      averageAppointmentsPerCustomer: roundTo(safeDivide(totalBookings, nonArchived, 0), 2),
      retentionRatePct: calculatePercentage(returningCustomers, nonArchived, { decimals: 1 }),
      averageCustomerBookingValue: roundTo(safeDivide(totalEstValue, nonArchived, 0), 2),
      openSupportTickets: openTickets,
      pendingFollowups,
      customerSatisfactionScore: satRow.avg_rating !== null ? roundTo(satRow.avg_rating, 2) : null,
      feedbackCount: satRow.count || 0,
    },
  };
}

function listCustomers(db, query = {}, { includeContactInfo = true } = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 20);
  const conditions = [];
  const params = [];

  if (query.status && query.status !== 'all') {
    if (!CUSTOMER_STATUSES.includes(query.status)) {
      throw new AppError(`Invalid status filter. Allowed: ${CUSTOMER_STATUSES.join(', ')}`, 400);
    }
    conditions.push('c.status = ?');
    params.push(query.status);
  } else {
    conditions.push("c.status != 'archived'");
  }

  if (query.registeredFrom) {
    if (!isValidDate(query.registeredFrom)) throw new AppError('Invalid registeredFrom date', 400);
    conditions.push('c.registered_at >= ?');
    params.push(query.registeredFrom);
  }
  if (query.registeredTo) {
    if (!isValidDate(query.registeredTo)) throw new AppError('Invalid registeredTo date', 400);
    conditions.push('c.registered_at <= ?');
    params.push(query.registeredTo);
  }
  if (query.preferredProviderId && query.preferredProviderId !== 'all') {
    conditions.push('c.preferred_provider_id = ?');
    params.push(parsePositiveInt(query.preferredProviderId, 'preferredProviderId'));
  }
  if (query.segmentId && query.segmentId !== 'all') {
    const segId = parsePositiveInt(query.segmentId, 'segmentId');
    recalculateAutomaticSegments(db);
    conditions.push('EXISTS (SELECT 1 FROM customer_segment_members m WHERE m.customer_id = c.id AND m.segment_id = ?)');
    params.push(segId);
  }
  if (query.tagId && query.tagId !== 'all') {
    const tagId = parsePositiveInt(query.tagId, 'tagId');
    conditions.push('EXISTS (SELECT 1 FROM customer_tag_assignments ta WHERE ta.customer_id = c.id AND ta.tag_id = ?)');
    params.push(tagId);
  }
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const term = query.search.trim().replace(/[!%_]/g, '!$&');
    if (includeContactInfo) {
      conditions.push(`(c.full_name LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
        OR c.email LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
        OR c.phone LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
        OR c.customer_code LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE)`);
      params.push(term, term, term, term);
    } else {
      conditions.push(`(c.full_name LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
        OR c.customer_code LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE)`);
      params.push(term, term);
    }
  }

  const sortCols = {
    full_name: 'c.full_name',
    registered_at: 'c.registered_at',
    status: 'c.status',
    total_bookings: 'total_bookings',
    last_appointment_date: 'last_appointment_date',
    id: 'c.id',
  };
  const sortBy = sortCols[query.sortBy] || 'c.id';
  const sortOrder = query.sortOrder === 'asc' ? 'ASC' : 'DESC';

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS count FROM customers c ${whereSql}`).get(...params).count;

  const rows = db.prepare(`
    SELECT
      c.*,
      p.name AS preferred_provider_name,
      s.name AS preferred_service_name,
      COUNT(CASE WHEN a.status != 'Cancelled' THEN 1 END) AS total_bookings,
      MAX(CASE WHEN a.status != 'Cancelled' THEN a.date END) AS last_appointment_date,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(sv.price, 0) ELSE 0 END), 0) AS estimated_value
    FROM customers c
    LEFT JOIN providers p ON c.preferred_provider_id = p.id
    LEFT JOIN services s ON c.preferred_service_id = s.id
    LEFT JOIN appointments a ON TRIM(COALESCE(c.email, '')) != '' AND LOWER(TRIM(a.client_email)) = LOWER(TRIM(c.email))
    LEFT JOIN services sv ON a.service_id = sv.id
    ${whereSql}
    GROUP BY c.id
    ORDER BY ${sortBy} ${sortOrder}, c.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  return {
    customers: rows.map(r => serializeCustomerRow(r, { includeContactInfo })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

function findPotentialDuplicates(db, { email, phone, fullName, excludeId = null }) {
  const duplicates = [];
  if (email && email.trim()) {
    const emailMatch = db.prepare(`
      SELECT id, customer_code, full_name, email FROM customers
      WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND (? IS NULL OR id != ?)
    `).get(email, excludeId, excludeId);
    if (emailMatch) {
      duplicates.push({ matchType: 'email', exact: true, customer: emailMatch });
    }
  }
  if (phone && phone.trim()) {
    const phoneMatches = db.prepare(`
      SELECT id, customer_code, full_name, phone FROM customers
      WHERE TRIM(phone) = TRIM(?) AND (? IS NULL OR id != ?)
    `).all(phone, excludeId, excludeId);
    for (const m of phoneMatches) {
      duplicates.push({ matchType: 'phone', exact: false, customer: m });
    }
  }
  if (fullName && fullName.trim()) {
    const nameMatches = db.prepare(`
      SELECT id, customer_code, full_name, email FROM customers
      WHERE LOWER(TRIM(full_name)) = LOWER(TRIM(?)) AND (? IS NULL OR id != ?)
    `).all(fullName, excludeId, excludeId);
    for (const m of nameMatches) {
      // Name matches are flagged as warnings only — never auto-merged
      if (!duplicates.some(d => d.customer.id === m.id)) {
        duplicates.push({ matchType: 'name_warning', exact: false, customer: m });
      }
    }
  }
  return duplicates;
}

function createCustomer(db, body = {}, actor = 'System') {
  const validated = validateCustomerInput(body, { partial: false });

  if (validated.preferredProviderId && !db.prepare('SELECT 1 FROM providers WHERE id = ?').get(validated.preferredProviderId)) {
    throw new AppError('Preferred provider not found', 404);
  }
  if (validated.preferredServiceId && !db.prepare('SELECT 1 FROM services WHERE id = ?').get(validated.preferredServiceId)) {
    throw new AppError('Preferred service not found', 404);
  }

  if (validated.email) {
    const dupEmail = db.prepare('SELECT id, customer_code FROM customers WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))').get(validated.email);
    if (dupEmail) {
      throw new AppError(`A customer with email '${validated.email}' already exists (${dupEmail.customer_code})`, 409);
    }
  }

  const warnings = findPotentialDuplicates(db, {
    email: validated.email,
    phone: validated.phone,
    fullName: validated.fullName,
  });

  const registeredAt = validated.registeredAt || getTodayIsoDate();
  const status = validated.status || 'active';

  const tx = db.transaction(() => {
    const code = generateCrmReference(db, 'customers', 'customer_code', 'CUST');
    const info = db.prepare(`
      INSERT INTO customers (
        customer_code, full_name, email, phone, preferred_provider_id, preferred_service_id,
        status, registered_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      code,
      validated.fullName,
      validated.email || '',
      validated.phone || '',
      validated.preferredProviderId ?? null,
      validated.preferredServiceId ?? null,
      status,
      registeredAt,
      actor
    );

    const customerId = info.lastInsertRowid;
    const prefs = body.preferences || {};
    const channel = COMMUNICATION_CHANNELS.includes(prefs.preferredChannel) ? prefs.preferredChannel : 'email';

    db.prepare(`
      INSERT INTO customer_preferences (customer_id, email_opt_in, sms_opt_in, marketing_opt_in, preferred_channel, reminder_hours_before)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      customerId,
      prefs.emailOptIn === false ? 0 : 1,
      prefs.smsOptIn === true ? 1 : 0,
      prefs.marketingOptIn === true ? 1 : 0,
      channel,
      Number.isInteger(prefs.reminderHoursBefore) ? prefs.reminderHoursBefore : 24
    );

    logCustomerActivity(db, {
      customerId,
      actor,
      activityType: 'CUSTOMER_REGISTERED',
      entityType: 'customer',
      entityId: customerId,
      summary: `Registered customer ${validated.fullName} (${code})`,
    });

    return { ...getCustomerById(db, customerId), duplicateWarnings: warnings };
  });

  return tx();
}

function getCustomerById(db, idParam, { includeContactInfo = true, includePrivate = true } = {}) {
  const customerId = parsePositiveInt(idParam, 'customer id');
  const row = db.prepare(`
    SELECT
      c.*,
      p.name AS preferred_provider_name,
      s.name AS preferred_service_name,
      COUNT(CASE WHEN a.status != 'Cancelled' THEN 1 END) AS total_bookings,
      MAX(CASE WHEN a.status != 'Cancelled' THEN a.date END) AS last_appointment_date,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(sv.price, 0) ELSE 0 END), 0) AS estimated_value
    FROM customers c
    LEFT JOIN providers p ON c.preferred_provider_id = p.id
    LEFT JOIN services s ON c.preferred_service_id = s.id
    LEFT JOIN appointments a ON TRIM(COALESCE(c.email, '')) != '' AND LOWER(TRIM(a.client_email)) = LOWER(TRIM(c.email))
    LEFT JOIN services sv ON a.service_id = sv.id
    WHERE c.id = ?
    GROUP BY c.id
  `).get(customerId);

  if (!row) throw new AppError('Customer not found', 404);

  const prefs = db.prepare('SELECT * FROM customer_preferences WHERE customer_id = ?').get(customerId);
  const tags = db.prepare(`
    SELECT t.id, t.name, t.color
    FROM customer_tag_assignments a
    JOIN customer_tags t ON a.tag_id = t.id
    WHERE a.customer_id = ?
    ORDER BY t.name ASC
  `).all(customerId);

  const segments = db.prepare(`
    SELECT s.id, s.name, s.slug, s.segment_type, m.source
    FROM customer_segment_members m
    JOIN customer_segments s ON m.segment_id = s.id
    WHERE m.customer_id = ?
    ORDER BY s.name ASC
  `).all(customerId);

  const serialized = serializeCustomerRow(row, { includeContactInfo });
  serialized.profileCompletionPct = calculateProfileCompletion(row, prefs);

  const duplicateWarnings = includePrivate
    ? findPotentialDuplicates(db, { email: row.email, phone: row.phone, fullName: row.full_name, excludeId: customerId })
    : [];

  return {
    customer: serialized,
    preferences: prefs ? {
      emailOptIn: Boolean(prefs.email_opt_in),
      smsOptIn: Boolean(prefs.sms_opt_in),
      marketingOptIn: Boolean(prefs.marketing_opt_in),
      preferredChannel: prefs.preferred_channel,
      reminderHoursBefore: prefs.reminder_hours_before,
      updatedAt: prefs.updated_at,
    } : null,
    tags,
    segments,
    duplicateWarnings,
  };
}

function updateCustomer(db, idParam, body = {}, actor = 'System') {
  const customerId = parsePositiveInt(idParam, 'customer id');
  const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!existing) throw new AppError('Customer not found', 404);

  const validated = validateCustomerInput(body, { partial: true });
  if (validated.email) {
    const dup = db.prepare('SELECT id FROM customers WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND id != ?').get(validated.email, customerId);
    if (dup) throw new AppError(`Another customer already uses email '${validated.email}'`, 409);
  }

  const nextName = validated.fullName ?? existing.full_name;
  const nextEmail = validated.email !== undefined ? validated.email : existing.email;
  const nextPhone = validated.phone !== undefined ? validated.phone : existing.phone;
  const nextProviderId = validated.preferredProviderId !== undefined ? validated.preferredProviderId : existing.preferred_provider_id;
  const nextServiceId = validated.preferredServiceId !== undefined ? validated.preferredServiceId : existing.preferred_service_id;
  const nextStatus = validated.status ?? existing.status;

  if (nextProviderId && !db.prepare('SELECT 1 FROM providers WHERE id = ?').get(nextProviderId)) {
    throw new AppError('Preferred provider not found', 404);
  }
  if (nextServiceId && !db.prepare('SELECT 1 FROM services WHERE id = ?').get(nextServiceId)) {
    throw new AppError('Preferred service not found', 404);
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE customers
      SET full_name = ?, email = ?, phone = ?, preferred_provider_id = ?, preferred_service_id = ?,
          status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextName, nextEmail, nextPhone, nextProviderId, nextServiceId, nextStatus, customerId);

    if (body.preferences) {
      updateCustomerPreferencesTx(db, customerId, body.preferences);
    }

    logCustomerActivity(db, {
      customerId,
      actor,
      activityType: 'PROFILE_UPDATED',
      entityType: 'customer',
      entityId: customerId,
      summary: `Updated customer profile (${nextName})`,
    });

    return getCustomerById(db, customerId);
  });

  return tx();
}

function updateCustomerPreferencesTx(db, customerId, prefs = {}) {
  const existing = db.prepare('SELECT * FROM customer_preferences WHERE customer_id = ?').get(customerId);
  const emailOptIn = prefs.emailOptIn !== undefined ? (prefs.emailOptIn ? 1 : 0) : (existing?.email_opt_in ?? 1);
  const smsOptIn = prefs.smsOptIn !== undefined ? (prefs.smsOptIn ? 1 : 0) : (existing?.sms_opt_in ?? 0);
  const marketingOptIn = prefs.marketingOptIn !== undefined ? (prefs.marketingOptIn ? 1 : 0) : (existing?.marketing_opt_in ?? 0);
  const channel = prefs.preferredChannel !== undefined ? prefs.preferredChannel : (existing?.preferred_channel ?? 'email');
  if (!COMMUNICATION_CHANNELS.includes(channel)) {
    throw new AppError(`Invalid preferredChannel. Allowed: ${COMMUNICATION_CHANNELS.join(', ')}`, 400);
  }
  const reminderHours = prefs.reminderHoursBefore !== undefined ? Number(prefs.reminderHoursBefore) : (existing?.reminder_hours_before ?? 24);
  if (!Number.isInteger(reminderHours) || reminderHours < 1 || reminderHours > 168) {
    throw new AppError('reminderHoursBefore must be an integer between 1 and 168', 400);
  }

  if (existing) {
    db.prepare(`
      UPDATE customer_preferences
      SET email_opt_in = ?, sms_opt_in = ?, marketing_opt_in = ?, preferred_channel = ?, reminder_hours_before = ?, updated_at = CURRENT_TIMESTAMP
      WHERE customer_id = ?
    `).run(emailOptIn, smsOptIn, marketingOptIn, channel, reminderHours, customerId);
  } else {
    db.prepare(`
      INSERT INTO customer_preferences (customer_id, email_opt_in, sms_opt_in, marketing_opt_in, preferred_channel, reminder_hours_before)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(customerId, emailOptIn, smsOptIn, marketingOptIn, channel, reminderHours);
  }
}

function getCustomerPreferences(db, idParam) {
  const customerId = parsePositiveInt(idParam, 'customer id');
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(customerId)) {
    throw new AppError('Customer not found', 404);
  }
  const prefs = db.prepare('SELECT * FROM customer_preferences WHERE customer_id = ?').get(customerId);
  return {
    customerId,
    preferences: prefs ? {
      emailOptIn: Boolean(prefs.email_opt_in),
      smsOptIn: Boolean(prefs.sms_opt_in),
      marketingOptIn: Boolean(prefs.marketing_opt_in),
      preferredChannel: prefs.preferred_channel,
      reminderHoursBefore: prefs.reminder_hours_before,
      updatedAt: prefs.updated_at,
    } : null,
  };
}

function archiveCustomer(db, idParam, actor = 'System') {
  const customerId = parsePositiveInt(idParam, 'customer id');
  const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!existing) throw new AppError('Customer not found', 404);
  if (existing.status === 'archived') throw new AppError('Customer is already archived', 400);

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE customers SET status = 'archived', archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(customerId);

    logCustomerActivity(db, {
      customerId,
      actor,
      activityType: 'CUSTOMER_ARCHIVED',
      entityType: 'customer',
      entityId: customerId,
      summary: `Archived customer ${existing.full_name}`,
    });

    return getCustomerById(db, customerId);
  });

  return tx();
}

function restoreCustomer(db, idParam, actor = 'System') {
  const customerId = parsePositiveInt(idParam, 'customer id');
  const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!existing) throw new AppError('Customer not found', 404);
  if (existing.status !== 'archived') throw new AppError('Only archived customers can be restored', 400);

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE customers SET status = 'active', archived_at = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(customerId);

    logCustomerActivity(db, {
      customerId,
      actor,
      activityType: 'CUSTOMER_RESTORED',
      entityType: 'customer',
      entityId: customerId,
      summary: `Restored customer ${existing.full_name} to active`,
    });

    return getCustomerById(db, customerId);
  });

  return tx();
}

module.exports = {
  getCrmOverview,
  listCustomers,
  createCustomer,
  getCustomerById,
  updateCustomer,
  updateCustomerPreferencesTx,
  getCustomerPreferences,
  archiveCustomer,
  restoreCustomer,
};
