const { AppError } = require('../../middleware/errorHandler');
const { isNonEmptyString } = require('../../utils/validators');
const { getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { evaluateSegmentRule } = require('../../utils/crm/segmentationRules');
const { parsePositiveInt, parsePaginationParams } = require('../../utils/crm/customerValidation');

/**
 * Computes metrics per customer and recalculates automatic segment memberships.
 */
function recalculateAutomaticSegments(db, today = getTodayIsoDate()) {
  const customers = db.prepare(`
    SELECT c.id, c.email, c.status, c.registered_at
    FROM customers c
  `).all();

  const apptRows = db.prepare(`
    SELECT
      LOWER(TRIM(a.client_email)) AS norm_email,
      SUM(CASE WHEN a.status != 'Cancelled' THEN 1 ELSE 0 END) AS active_bookings,
      SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled_bookings,
      MAX(CASE WHEN a.status != 'Cancelled' THEN a.date END) AS last_appt_date,
      COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS est_value
    FROM appointments a
    LEFT JOIN services s ON a.service_id = s.id
    WHERE TRIM(COALESCE(a.client_email, '')) != ''
    GROUP BY LOWER(TRIM(a.client_email))
  `).all();
  const apptMap = new Map(apptRows.map(r => [r.norm_email, r]));

  const fuRows = db.prepare(`
    SELECT customer_id, COUNT(*) AS pending_count
    FROM customer_followups
    WHERE status = 'pending'
    GROUP BY customer_id
  `).all();
  const fuMap = new Map(fuRows.map(r => [r.customer_id, r.pending_count]));

  const autoSegments = db.prepare(`
    SELECT id, slug, rules_json
    FROM customer_segments
    WHERE segment_type = 'automatic' AND active = 1
  `).all();

  const deleteAuto = db.prepare(`
    DELETE FROM customer_segment_members WHERE segment_id = ? AND source = 'automatic'
  `);
  const insertMember = db.prepare(`
    INSERT OR IGNORE INTO customer_segment_members (segment_id, customer_id, source, added_by)
    VALUES (?, ?, 'automatic', 'RuleEngine')
  `);

  const tx = db.transaction(() => {
    for (const seg of autoSegments) {
      let rules = {};
      try {
        rules = JSON.parse(seg.rules_json || '{}');
      } catch {
        rules = {};
      }
      deleteAuto.run(seg.id);

      for (const cust of customers) {
        const normEmail = (cust.email || '').trim().toLowerCase();
        const stats = normEmail ? apptMap.get(normEmail) : null;
        const metrics = {
          status: cust.status,
          registeredAt: cust.registered_at,
          activeBookings: stats?.active_bookings || 0,
          cancelledBookings: stats?.cancelled_bookings || 0,
          lastAppointmentDate: stats?.last_appt_date || null,
          estimatedBookingValue: stats?.est_value || 0,
          collectedRevenue: 0,
          pendingFollowups: fuMap.get(cust.id) || 0,
        };

        if (evaluateSegmentRule(metrics, rules, today)) {
          insertMember.run(seg.id, cust.id);
        }
      }
    }
  });
  tx();
}

function listSegments(db) {
  recalculateAutomaticSegments(db);

  const rows = db.prepare(`
    SELECT s.*, COUNT(m.id) AS member_count
    FROM customer_segments s
    LEFT JOIN customer_segment_members m ON m.segment_id = s.id
    GROUP BY s.id
    ORDER BY s.segment_type ASC, s.name ASC
  `).all();

  return {
    segments: rows.map(r => {
      let rules = {};
      try {
        rules = JSON.parse(r.rules_json || '{}');
      } catch {
        rules = {};
      }
      return {
        id: r.id,
        name: r.name,
        slug: r.slug,
        description: r.description || '',
        segmentType: r.segment_type,
        rules,
        active: Boolean(r.active),
        memberCount: r.member_count || 0,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    }),
  };
}

function createSegment(db, body = {}, actor = 'System') {
  if (!isNonEmptyString(body.name)) throw new AppError('Segment name is required', 400);
  const name = body.name.trim();
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `seg-${Date.now()}`;
  const segmentType = body.segmentType === 'manual' ? 'manual' : 'automatic';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const rules = body.rules && typeof body.rules === 'object' ? body.rules : {};

  if (db.prepare('SELECT 1 FROM customer_segments WHERE LOWER(name) = LOWER(?) OR slug = ?').get(name, slug)) {
    throw new AppError(`Segment '${name}' already exists`, 409);
  }

  const info = db.prepare(`
    INSERT INTO customer_segments (name, slug, description, segment_type, rules_json, active)
    VALUES (?, ?, ?, ?, ?, 1)
  `).run(name, slug, description, segmentType, JSON.stringify(rules));

  if (Array.isArray(body.customerIds) && segmentType === 'manual') {
    const insertMem = db.prepare(`
      INSERT OR IGNORE INTO customer_segment_members (segment_id, customer_id, source, added_by)
      VALUES (?, ?, 'manual', ?)
    `);
    for (const cid of body.customerIds) {
      const parsedId = parsePositiveInt(cid, 'customerId');
      if (db.prepare('SELECT 1 FROM customers WHERE id = ?').get(parsedId)) {
        insertMem.run(info.lastInsertRowid, parsedId, actor);
      }
    }
  }

  recalculateAutomaticSegments(db);
  return listSegments(db).segments.find(s => s.id === info.lastInsertRowid);
}

function updateSegment(db, idParam, body = {}, actor = 'System') {
  const segmentId = parsePositiveInt(idParam, 'segment id');
  const existing = db.prepare('SELECT * FROM customer_segments WHERE id = ?').get(segmentId);
  if (!existing) throw new AppError('Segment not found', 404);

  const name = body.name !== undefined ? (isNonEmptyString(body.name) ? body.name.trim() : null) : existing.name;
  if (!name) throw new AppError('Segment name cannot be empty', 400);
  const description = body.description !== undefined ? String(body.description).trim() : existing.description;
  const active = body.active !== undefined ? (body.active ? 1 : 0) : existing.active;
  const rulesJson = body.rules !== undefined ? JSON.stringify(body.rules || {}) : existing.rules_json;

  db.prepare(`
    UPDATE customer_segments
    SET name = ?, description = ?, rules_json = ?, active = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(name, description, rulesJson, active, segmentId);

  if (Array.isArray(body.addCustomerIds)) {
    const insertMem = db.prepare(`
      INSERT OR IGNORE INTO customer_segment_members (segment_id, customer_id, source, added_by)
      VALUES (?, ?, 'manual', ?)
    `);
    for (const cid of body.addCustomerIds) {
      insertMem.run(segmentId, parsePositiveInt(cid, 'customerId'), actor);
    }
  }

  if (Array.isArray(body.removeCustomerIds)) {
    const delMem = db.prepare('DELETE FROM customer_segment_members WHERE segment_id = ? AND customer_id = ?');
    for (const cid of body.removeCustomerIds) {
      delMem.run(segmentId, parsePositiveInt(cid, 'customerId'));
    }
  }

  recalculateAutomaticSegments(db);
  return listSegments(db).segments.find(s => s.id === segmentId);
}

function getSegmentCustomers(db, idParam, query = {}, { includeContactInfo = true } = {}) {
  const segmentId = parsePositiveInt(idParam, 'segment id');
  const seg = db.prepare('SELECT * FROM customer_segments WHERE id = ?').get(segmentId);
  if (!seg) throw new AppError('Segment not found', 404);

  recalculateAutomaticSegments(db);
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 25);

  const total = db.prepare('SELECT COUNT(*) AS count FROM customer_segment_members WHERE segment_id = ?').get(segmentId).count;
  const rows = db.prepare(`
    SELECT c.id, c.customer_code, c.full_name, c.email, c.phone, c.status, c.registered_at, m.source
    FROM customer_segment_members m
    JOIN customers c ON m.customer_id = c.id
    WHERE m.segment_id = ?
    ORDER BY c.full_name ASC
    LIMIT ? OFFSET ?
  `).all(segmentId, limit, offset);

  return {
    segment: {
      id: seg.id,
      name: seg.name,
      slug: seg.slug,
      segmentType: seg.segment_type,
      description: seg.description,
    },
    customers: rows.map(r => ({
      id: r.id,
      customerCode: r.customer_code,
      fullName: r.full_name,
      email: includeContactInfo ? r.email : undefined,
      phone: includeContactInfo ? r.phone : undefined,
      status: r.status,
      registeredAt: r.registered_at,
      membershipSource: r.source,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

module.exports = {
  recalculateAutomaticSegments,
  listSegments,
  createSegment,
  updateSegment,
  getSegmentCustomers,
};
