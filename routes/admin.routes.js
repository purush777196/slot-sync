const express = require('express');
const defaultDb = require('../database');
const { AppError } = require('../middleware/errorHandler');
const { syncCustomerFromAppointment } = require('../services/crm/sync');
const {
  isNonEmptyString,
  isValidDate,
  isValidDateRange,
  isValidTime,
  isValidTimeRange,
  parsePositiveInt,
  requireFields,
} = require('../utils/validators');

function createAdminRouter(db = defaultDb) {
  const router = express.Router();

// Admin & Analytics Routes - Member 4
// Mounted at: /api/admin
// Dashboard: Admin & Analytics (admin.html)

function getIsoDateStr(offsetDays = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().split('T')[0];
}

function resolveDateRangeFilter(rawRange) {
  const range = (rawRange || 'all').toLowerCase();
  if (!['7d', '30d', 'all'].includes(range)) {
    throw new AppError('Invalid range filter. Use 7d, 30d, or all.', 400);
  }
  if (range === '7d') {
    return { range, startDate: getIsoDateStr(-6) };
  }
  if (range === '30d') {
    return { range, startDate: getIsoDateStr(-29) };
  }
  return { range, startDate: null };
}

function logAudit(action, entityType, entityId, details, actor = 'Admin') {
  db.prepare(`
    INSERT INTO audit_logs (actor, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?)
  `).run(actor, action, entityType, entityId ?? null, details);
}

// GET /api/admin/kpis - Totals, completion rate, cancellation rate, peak hour & summary counts
// Optional query: range=7d|30d|all (default: all)
router.get('/kpis', (req, res, next) => {
  try {
    const { range, startDate } = resolveDateRangeFilter(req.query.range);
    const dateFilterSql = startDate ? 'WHERE a.date >= ?' : '';
    const params = startDate ? [startDate] : [];

    const totals = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN a.status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed,
        SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
        SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show,
        COALESCE(SUM(CASE WHEN a.status = 'Completed' THEN s.price ELSE 0 END), 0) AS completed_revenue
      FROM appointments a
      LEFT JOIN services s ON a.service_id = s.id
      ${dateFilterSql}
    `).get(...params);

    const total = totals.total || 0;
    const confirmed = totals.confirmed || 0;
    const completed = totals.completed || 0;
    const cancelled = totals.cancelled || 0;
    const noShow = totals.no_show || 0;

    const completionRate = total > 0 ? Number(((completed / total) * 100).toFixed(1)) : 0;
    const cancellationRate = total > 0 ? Number(((cancelled / total) * 100).toFixed(1)) : 0;

    const peakHourRow = db.prepare(`
      SELECT substr(a.time_slot, 1, 2) || ':00' AS hour, COUNT(*) AS count
      FROM appointments a
      ${dateFilterSql ? `${dateFilterSql} AND a.status != 'Cancelled'` : `WHERE a.status != 'Cancelled'`}
      GROUP BY substr(a.time_slot, 1, 2)
      ORDER BY count DESC, hour ASC
      LIMIT 1
    `).get(...params);

    const today = new Date().toISOString().split('T')[0];
    const todayTotals = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed,
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled
      FROM appointments
      WHERE date = ?
    `).get(today);

    const providerStats = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) AS active
      FROM providers
    `).get();

    const serviceCount = db.prepare('SELECT COUNT(*) AS total FROM services').get().total;
    const waitlistStats = db.prepare(`
      SELECT
        SUM(CASE WHEN status = 'Waiting' THEN 1 ELSE 0 END) AS waiting_total,
        SUM(CASE WHEN status = 'Waiting' AND requested_date = ? THEN 1 ELSE 0 END) AS waiting_today
      FROM waitlist
    `).get(today);

    res.json({
      range,
      kpis: {
        totalAppointments: total,
        confirmed,
        completed,
        cancelled,
        noShow,
        completionRate,
        cancellationRate,
        completedRevenue: Number((totals.completed_revenue || 0).toFixed(2)),
        peakHour: peakHourRow ? { hour: peakHourRow.hour, count: peakHourRow.count } : null,
        today: {
          date: today,
          total: todayTotals.total || 0,
          confirmed: todayTotals.confirmed || 0,
          completed: todayTotals.completed || 0,
          cancelled: todayTotals.cancelled || 0,
        },
        providers: {
          total: providerStats.total || 0,
          active: providerStats.active || 0,
        },
        services: {
          total: serviceCount || 0,
        },
        waitlist: {
          waitingTotal: waitlistStats.waiting_total || 0,
          waitingToday: waitlistStats.waiting_today || 0,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

function normalizeHourTime(value) {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 23) {
    return `${String(value).padStart(2, '0')}:00`;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{1,2}$/.test(trimmed)) {
      const h = Number(trimmed);
      if (h >= 0 && h <= 23) return `${String(h).padStart(2, '0')}:00`;
    }
    if (/^\d{1}:\d{2}$/.test(trimmed)) {
      return `0${trimmed}`;
    }
    return trimmed;
  }
  return '';
}

// GET /api/admin/providers - List all providers with today's appointment count
router.get('/providers', (req, res, next) => {
  try {
    const today = getIsoDateStr(0);
    const providers = db.prepare(`
      SELECT
        p.id,
        p.name,
        p.specialty,
        p.start_hour,
        p.end_hour,
        p.slot_duration,
        p.buffer_minutes,
        p.active,
        p.created_at,
        COUNT(CASE WHEN a.date = ? AND a.status != 'Cancelled' THEN 1 END) AS appointments_today
      FROM providers p
      LEFT JOIN appointments a ON a.provider_id = p.id
      GROUP BY p.id
      ORDER BY p.id ASC
    `).all(today);

    res.json({ providers });
  } catch (err) {
    next(err);
  }
});

function validateProviderInput(body, defaultBuffer = 10) {
  requireFields(body, ['name', 'specialty', 'start_hour', 'end_hour', 'slot_duration']);

  if (!isNonEmptyString(body.name) || !isNonEmptyString(body.specialty)) {
    throw new AppError('Provider name and specialty must be non-empty strings', 400);
  }

  const startHour = normalizeHourTime(body.start_hour);
  const endHour = normalizeHourTime(body.end_hour);
  if (!isValidTime(startHour) || !isValidTime(endHour)) {
    throw new AppError('Invalid start_hour or end_hour format (expected HH:MM)', 400);
  }
  if (!isValidTimeRange(startHour, endHour)) {
    throw new AppError('end_hour must be after start_hour', 400);
  }

  const slotDuration = parsePositiveInt(body.slot_duration, 'slot_duration');
  if (slotDuration < 5 || slotDuration > 240) {
    throw new AppError('slot_duration must be between 5 and 240 minutes', 400);
  }

  const bufferMinutes = body.buffer_minutes !== undefined ? Number(body.buffer_minutes) : defaultBuffer;
  if (!Number.isInteger(bufferMinutes) || bufferMinutes < 0 || bufferMinutes > 60) {
    throw new AppError('buffer_minutes must be an integer between 0 and 60', 400);
  }

  return {
    name: body.name.trim(),
    specialty: body.specialty.trim(),
    startHour,
    endHour,
    slotDuration,
    bufferMinutes,
  };
}

// POST /api/admin/providers - Create a new provider
router.post('/providers', (req, res, next) => {
  try {
    const validated = validateProviderInput(req.body || {});
    const result = db.prepare(`
      INSERT INTO providers (name, specialty, start_hour, end_hour, slot_duration, buffer_minutes, active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run(
      validated.name,
      validated.specialty,
      validated.startHour,
      validated.endHour,
      validated.slotDuration,
      validated.bufferMinutes
    );

    const provider = db.prepare('SELECT * FROM providers WHERE id = ?').get(result.lastInsertRowid);
    logAudit('PROVIDER_CREATED', 'provider', provider.id, `Created provider ${provider.name} (${provider.specialty})`);
    res.status(201).json({ provider });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/providers/:id - Update provider details
router.put('/providers/:id', (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id, 'provider id');
    const existing = db.prepare('SELECT * FROM providers WHERE id = ?').get(id);
    if (!existing) {
      throw new AppError('Provider not found', 404);
    }

    const validated = validateProviderInput(req.body || {}, existing.buffer_minutes);
    db.prepare(`
      UPDATE providers
      SET name = ?, specialty = ?, start_hour = ?, end_hour = ?, slot_duration = ?, buffer_minutes = ?
      WHERE id = ?
    `).run(
      validated.name,
      validated.specialty,
      validated.startHour,
      validated.endHour,
      validated.slotDuration,
      validated.bufferMinutes,
      id
    );

    const provider = db.prepare('SELECT * FROM providers WHERE id = ?').get(id);
    logAudit('PROVIDER_UPDATED', 'provider', id, `Updated provider ${provider.name} (${provider.start_hour}-${provider.end_hour}, ${provider.slot_duration}m)`);
    res.json({ provider });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/providers/:id/toggle - Toggle provider active/inactive status
router.patch('/providers/:id/toggle', (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id, 'provider id');
    const existing = db.prepare('SELECT * FROM providers WHERE id = ?').get(id);
    if (!existing) {
      throw new AppError('Provider not found', 404);
    }

    const nextActive = typeof req.body?.active === 'boolean'
      ? (req.body.active ? 1 : 0)
      : (existing.active ? 0 : 1);

    db.prepare('UPDATE providers SET active = ? WHERE id = ?').run(nextActive, id);
    const provider = db.prepare('SELECT * FROM providers WHERE id = ?').get(id);
    logAudit('PROVIDER_TOGGLED', 'provider', id, `${provider.name} marked ${provider.active ? 'Active' : 'Inactive'}`);
    res.json({ provider });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/services - List all services with appointment counts
router.get('/services', (req, res, next) => {
  try {
    const services = db.prepare(`
      SELECT
        s.id,
        s.name,
        s.duration_minutes,
        s.price,
        s.created_at,
        COUNT(a.id) AS appointments_count
      FROM services s
      LEFT JOIN appointments a ON a.service_id = s.id
      GROUP BY s.id
      ORDER BY s.id ASC
    `).all();

    res.json({ services });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/services - Create a new service
router.post('/services', (req, res, next) => {
  try {
    const body = req.body || {};
    requireFields(body, ['name', 'duration_minutes', 'price']);

    if (!isNonEmptyString(body.name)) {
      throw new AppError('Service name must be a non-empty string', 400);
    }

    const durationMinutes = parsePositiveInt(body.duration_minutes, 'duration_minutes');
    if (durationMinutes < 5 || durationMinutes > 480) {
      throw new AppError('duration_minutes must be between 5 and 480 minutes', 400);
    }

    const price = Number(body.price);
    if (!Number.isFinite(price) || price < 0) {
      throw new AppError('price must be a valid non-negative number', 400);
    }

    const result = db.prepare(`
      INSERT INTO services (name, duration_minutes, price)
      VALUES (?, ?, ?)
    `).run(body.name.trim(), durationMinutes, Number(price.toFixed(2)));

    const service = db.prepare('SELECT * FROM services WHERE id = ?').get(result.lastInsertRowid);
    logAudit('SERVICE_CREATED', 'service', service.id, `Created service ${service.name} (${service.duration_minutes}m, $${service.price})`);
    res.status(201).json({ service });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/services/:id - Delete a service
router.delete('/services/:id', (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id, 'service id');
    const existing = db.prepare('SELECT * FROM services WHERE id = ?').get(id);
    if (!existing) {
      throw new AppError('Service not found', 404);
    }

    db.prepare('DELETE FROM services WHERE id = ?').run(id);
    logAudit('SERVICE_DELETED', 'service', id, `Deleted service ${existing.name}`);
    res.json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/analytics/providers - Bookings & revenue per provider
// Optional query: range=7d|30d|all (default: all)
router.get('/analytics/providers', (req, res, next) => {
  try {
    const { range, startDate } = resolveDateRangeFilter(req.query.range);
    const joinDateClause = startDate ? 'AND a.date >= ?' : '';
    const params = startDate ? [startDate] : [];

    const rows = db.prepare(`
      SELECT
        p.id,
        p.name,
        p.specialty,
        p.active,
        COUNT(a.id) AS total_bookings,
        SUM(CASE WHEN a.status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed,
        SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
        SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show,
        SUM(CASE WHEN a.status != 'Cancelled' THEN 1 ELSE 0 END) AS active_bookings,
        COALESCE(SUM(CASE WHEN a.status = 'Completed' THEN s.price ELSE 0 END), 0) AS revenue,
        COALESCE(SUM(CASE WHEN a.status != 'Cancelled' THEN s.price ELSE 0 END), 0) AS projected_revenue
      FROM providers p
      LEFT JOIN appointments a ON a.provider_id = p.id ${joinDateClause}
      LEFT JOIN services s ON a.service_id = s.id
      GROUP BY p.id
      ORDER BY active_bookings DESC, p.name ASC
    `).all(...params);

    const maxBookings = rows.reduce((max, r) => Math.max(max, r.active_bookings || 0), 0);
    const providers = rows.map(r => ({
      id: r.id,
      name: r.name,
      specialty: r.specialty,
      active: Boolean(r.active),
      totalBookings: r.total_bookings || 0,
      activeBookings: r.active_bookings || 0,
      confirmed: r.confirmed || 0,
      completed: r.completed || 0,
      cancelled: r.cancelled || 0,
      noShow: r.no_show || 0,
      revenue: Number((r.revenue || 0).toFixed(2)),
      projectedRevenue: Number((r.projected_revenue || 0).toFixed(2)),
      utilizationPct: maxBookings > 0 ? Math.round(((r.active_bookings || 0) / maxBookings) * 100) : 0,
    }));

    res.json({ range, providers });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/analytics/hourly - Bookings grouped by hour of day
// Optional query: range=7d|30d|all (default: all)
router.get('/analytics/hourly', (req, res, next) => {
  try {
    const { range, startDate } = resolveDateRangeFilter(req.query.range);
    const whereClause = startDate
      ? "WHERE status != 'Cancelled' AND date >= ?"
      : "WHERE status != 'Cancelled'";
    const params = startDate ? [startDate] : [];

    const rows = db.prepare(`
      SELECT
        substr(time_slot, 1, 2) || ':00' AS hour,
        COUNT(*) AS count,
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed
      FROM appointments
      ${whereClause}
      GROUP BY substr(time_slot, 1, 2)
      ORDER BY hour ASC
    `).all(...params);

    const maxCount = rows.reduce((max, r) => Math.max(max, r.count || 0), 0);
    const hours = rows.map(r => ({
      hour: r.hour,
      count: r.count || 0,
      completed: r.completed || 0,
      pct: maxCount > 0 ? Math.round((r.count / maxCount) * 100) : 0,
    }));

    res.json({ range, hours });
  } catch (err) {
    next(err);
  }
});

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// GET /api/admin/export/csv - Download filtered appointments as CSV
// Optional query: range=7d|30d|all, from=YYYY-MM-DD, to=YYYY-MM-DD, providerId, status
router.get('/export/csv', (req, res, next) => {
  try {
    const { range, startDate } = resolveDateRangeFilter(req.query.range);
    const { from, to, providerId, status } = req.query;

    const conditions = [];
    const params = [];

    if (from || to) {
      if (from && !isValidDate(from)) {
        throw new AppError('Invalid from date (expected YYYY-MM-DD)', 400);
      }
      if (to && !isValidDate(to)) {
        throw new AppError('Invalid to date (expected YYYY-MM-DD)', 400);
      }
      if (from && to && !isValidDateRange(from, to)) {
        throw new AppError('to date must not be before from date', 400);
      }
      if (from) {
        conditions.push('a.date >= ?');
        params.push(from);
      }
      if (to) {
        conditions.push('a.date <= ?');
        params.push(to);
      }
    } else if (startDate) {
      conditions.push('a.date >= ?');
      params.push(startDate);
    }

    if (providerId !== undefined && providerId !== '' && providerId !== 'all') {
      const parsedProviderId = parsePositiveInt(providerId, 'providerId');
      conditions.push('a.provider_id = ?');
      params.push(parsedProviderId);
    }

    if (status && status !== 'all') {
      if (!['Confirmed', 'Completed', 'Cancelled', 'No-Show'].includes(status)) {
        throw new AppError('Invalid status filter', 400);
      }
      conditions.push('a.status = ?');
      params.push(status);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT
        a.id,
        a.booking_code,
        a.date,
        a.time_slot,
        a.status,
        a.queue_status,
        a.client_name,
        a.client_email,
        p.name AS provider_name,
        p.specialty AS provider_specialty,
        s.name AS service_name,
        s.price AS service_price,
        a.notes,
        a.created_at
      FROM appointments a
      JOIN providers p ON a.provider_id = p.id
      LEFT JOIN services s ON a.service_id = s.id
      ${whereSql}
      ORDER BY a.date DESC, a.time_slot ASC, a.id DESC
    `).all(...params);

    const headers = [
      'ID',
      'Booking Code',
      'Date',
      'Time',
      'Status',
      'Queue Status',
      'Client Name',
      'Client Email',
      'Provider',
      'Specialty',
      'Service',
      'Price',
      'Notes',
      'Created At',
    ];

    const lines = [
      headers.join(','),
      ...rows.map(r => [
        r.id,
        r.booking_code,
        r.date,
        r.time_slot,
        r.status,
        r.queue_status,
        r.client_name,
        r.client_email,
        r.provider_name,
        r.provider_specialty,
        r.service_name || '',
        r.service_price !== null && r.service_price !== undefined ? Number(r.service_price).toFixed(2) : '',
        r.notes || '',
        r.created_at || '',
      ].map(escapeCsvCell).join(',')),
    ];

    const filename = `appointments-${range}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/audit-logs - Fetch recent audit log entries
// Optional query: limit (default 25, max 100), entityType
router.get('/audit-logs', (req, res, next) => {
  try {
    const rawLimit = req.query.limit !== undefined ? parsePositiveInt(req.query.limit, 'limit') : 25;
    const limit = Math.min(rawLimit, 100);
    const entityType = req.query.entityType ? String(req.query.entityType).trim() : '';

    let query = 'SELECT id, actor, action, entity_type, entity_id, details, created_at FROM audit_logs';
    const params = [];

    if (entityType) {
      query += ' WHERE entity_type = ?';
      params.push(entityType);
    }

    query += ' ORDER BY id DESC LIMIT ?';
    params.push(limit);

    const logs = db.prepare(query).all(...params);
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/settings - Fetch clinic settings
router.get('/settings', (req, res, next) => {
  try {
    const settings = db.prepare('SELECT id, business_name, timezone, max_advance_days, updated_at FROM clinic_settings WHERE id = 1').get();
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/settings - Update clinic settings
router.put('/settings', (req, res, next) => {
  try {
    const body = req.body || {};
    requireFields(body, ['business_name', 'timezone', 'max_advance_days']);

    if (!isNonEmptyString(body.business_name) || !isNonEmptyString(body.timezone)) {
      throw new AppError('business_name and timezone must be non-empty strings', 400);
    }

    const maxAdvanceDays = parsePositiveInt(body.max_advance_days, 'max_advance_days');
    if (maxAdvanceDays < 1 || maxAdvanceDays > 365) {
      throw new AppError('max_advance_days must be between 1 and 365', 400);
    }

    db.prepare(`
      UPDATE clinic_settings
      SET business_name = ?, timezone = ?, max_advance_days = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = 1
    `).run(body.business_name.trim(), body.timezone.trim(), maxAdvanceDays);

    const settings = db.prepare('SELECT id, business_name, timezone, max_advance_days, updated_at FROM clinic_settings WHERE id = 1').get();
    logAudit('SETTINGS_UPDATED', 'settings', 1, `Updated clinic settings: ${settings.business_name}, ${settings.timezone}, max ${settings.max_advance_days} days`);
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/backup - Export full SQLite database snapshot as JSON
router.get('/backup', (req, res, next) => {
  try {
    const readSnapshot = db.transaction(() => {
      const tables = db.prepare(`
        SELECT name FROM sqlite_master
        WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
        ORDER BY name ASC
      `).all().map(r => r.name);

      const data = {};
      const counts = {};
      for (const table of tables) {
        const rows = db.prepare(`SELECT * FROM "${table}"`).all();
        data[table] = rows;
        counts[table] = rows.length;
      }

      return { tables, counts, data };
    });

    const snapshot = readSnapshot();
    const today = getIsoDateStr(0);
    logAudit('BACKUP_EXPORTED', 'database', null, `Exported JSON backup (${snapshot.tables.length} tables)`);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="slotsync-backup-${today}.json"`);
    res.send(JSON.stringify({
      exportedAt: new Date().toISOString(),
      database: 'slotsync',
      counts: snapshot.counts,
      data: snapshot.data,
    }, null, 2));
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/appointments - Search and filter clinic appointments
router.get('/appointments', (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const providerId = req.query.providerId;
    const rawLimit = req.query.limit !== undefined ? parsePositiveInt(req.query.limit, 'limit') : 30;
    const limit = Math.min(rawLimit, 100);

    const conditions = [];
    const params = [];
    if (status && status !== 'all') {
      if (!['Confirmed', 'Completed', 'Cancelled', 'No-Show'].includes(status)) {
        throw new AppError('Invalid status filter', 400);
      }
      conditions.push('a.status = ?');
      params.push(status);
    }
    if (providerId && providerId !== 'all') {
      conditions.push('a.provider_id = ?');
      params.push(parsePositiveInt(providerId, 'providerId'));
    }
    if (search) {
      const term = search.replace(/[!%_]/g, '!$&');
      conditions.push(`(a.client_name LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
        OR a.client_email LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
        OR a.booking_code LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE)`);
      params.push(term, term, term);
    }

    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const appointments = db.prepare(`
      SELECT a.id, a.booking_code, a.provider_id, p.name AS provider_name,
             a.service_id, s.name AS service_name, s.price AS service_price,
             a.client_name, a.client_email, a.date, a.time_slot, a.status, a.queue_status
      FROM appointments a
      JOIN providers p ON a.provider_id = p.id
      LEFT JOIN services s ON a.service_id = s.id
      ${whereSql}
      ORDER BY a.date DESC, a.time_slot DESC, a.id DESC
      LIMIT ?
    `).all(...params, limit);

    res.json({ appointments });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/appointments/:id/status - Admin appointment status override
router.patch('/appointments/:id/status', (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id, 'appointment id');
    const nextStatus = req.body?.status;
    if (!['Confirmed', 'Completed', 'Cancelled', 'No-Show'].includes(nextStatus)) {
      throw new AppError('Invalid status. Must be Confirmed, Completed, Cancelled, or No-Show', 400);
    }

    const updated = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
      if (!existing) throw new AppError('Appointment not found', 404);

      const queueStatus = nextStatus === 'Completed' ? 'Completed' : existing.queue_status;
      db.prepare('UPDATE appointments SET status = ?, queue_status = ? WHERE id = ?')
        .run(nextStatus, queueStatus, id);

      logAudit(
        'APPOINTMENT_STATUS_UPDATED',
        'appointment',
        id,
        `Appointment ${existing.booking_code} status changed from ${existing.status} to ${nextStatus}`,
        req.user?.email || 'Admin'
      );

      if (existing.client_email) {
        syncCustomerFromAppointment(db, {
          clientName: existing.client_name,
          clientEmail: existing.client_email,
          activityType: `APPOINTMENT_${nextStatus.toUpperCase().replace('-', '_')}`,
          appointmentId: id,
          summary: `Admin marked appointment ${existing.booking_code} as ${nextStatus}`,
          actor: req.user?.email || 'Admin',
        });
      }

      return db.prepare(`
        SELECT a.*, p.name AS provider_name, s.name AS service_name
        FROM appointments a
        JOIN providers p ON a.provider_id = p.id
        LEFT JOIN services s ON a.service_id = s.id
        WHERE a.id = ?
      `).get(id);
    })();

    res.json({ appointment: updated });
  } catch (err) {
    next(err);
  }
});

  return router;
}

const defaultRouter = createAdminRouter(defaultDb);
defaultRouter.createAdminRouter = createAdminRouter;
module.exports = defaultRouter;
