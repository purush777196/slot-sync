const { parsePaginationParams } = require('../../utils/finance/financialValidation');

/**
 * Inserts an immutable financial audit log entry.
 * @param {import('better-sqlite3').Database} db
 * @param {{ actor?: string, action: string, entityType: string, entityId?: number|null, details: string, metadata?: Object }} entry
 */
function logFinancialAudit(db, { actor = 'System', action, entityType, entityId = null, details, metadata = {} }) {
  db.prepare(`
    INSERT INTO financial_audit_logs (actor, action, entity_type, entity_id, details, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    String(actor || 'System'),
    action,
    entityType,
    entityId ?? null,
    details,
    JSON.stringify(metadata || {})
  );
}

/**
 * Lists financial audit logs with pagination and optional entityType/actor filters.
 * @param {import('better-sqlite3').Database} db
 * @param {Object} query
 */
function getFinancialAuditLogs(db, query = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 25);
  const conditions = [];
  const params = [];

  if (query.entityType && query.entityType !== 'all') {
    conditions.push('entity_type = ?');
    params.push(String(query.entityType).trim());
  }
  if (query.action && query.action !== 'all') {
    conditions.push('action = ?');
    params.push(String(query.action).trim());
  }
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const term = query.search.trim().replace(/[!%_]/g, '!$&');
    conditions.push("(details LIKE '%' || ? || '%' ESCAPE '!' OR actor LIKE '%' || ? || '%' ESCAPE '!')");
    params.push(term, term);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS count FROM financial_audit_logs ${whereSql}`).get(...params).count;

  const logs = db.prepare(`
    SELECT id, actor, action, entity_type, entity_id, details, metadata_json, created_at
    FROM financial_audit_logs
    ${whereSql}
    ORDER BY id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset).map(row => {
    let metadata = {};
    try {
      metadata = JSON.parse(row.metadata_json || '{}');
    } catch {
      metadata = {};
    }
    return {
      id: row.id,
      actor: row.actor,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      details: row.details,
      metadata,
      createdAt: row.created_at,
    };
  });

  return {
    logs,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

module.exports = {
  logFinancialAudit,
  getFinancialAuditLogs,
};
