const { parsePaginationParams } = require('../../utils/validators');

/**
 * Records a security audit event without ever storing passwords, tokens, or session secrets.
 */
function logSecurityAudit(db, {
  actorUserId = null,
  actorEmail = null,
  action,
  resourceType,
  resourceId = null,
  outcome = 'success',
  ipAddress = '',
  details = '',
}) {
  db.prepare(`
    INSERT INTO security_audit_logs (
      actor_user_id, actor_email, action, resource_type, resource_id, outcome, ip_address, details
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    actorUserId ?? null,
    actorEmail ? String(actorEmail).slice(0, 120) : null,
    String(action),
    String(resourceType),
    resourceId !== null && resourceId !== undefined ? String(resourceId) : null,
    ['success', 'failure', 'denied'].includes(outcome) ? outcome : 'success',
    String(ipAddress || '').slice(0, 64),
    String(details || '')
  );
}

function listSecurityAuditLogs(db, query = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 25);
  const conditions = [];
  const params = [];

  if (query.action && query.action !== 'all') {
    conditions.push('action = ?');
    params.push(String(query.action).trim());
  }
  if (query.outcome && query.outcome !== 'all') {
    conditions.push('outcome = ?');
    params.push(String(query.outcome).trim());
  }
  if (query.actorUserId) {
    conditions.push('actor_user_id = ?');
    params.push(Number(query.actorUserId));
  }
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const term = query.search.trim().replace(/[!%_]/g, '!$&');
    conditions.push(`(details LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
      OR actor_email LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE
      OR action LIKE '%' || ? || '%' ESCAPE '!')`);
    params.push(term, term, term);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS count FROM security_audit_logs ${whereSql}`).get(...params).count;

  const logs = db.prepare(`
    SELECT id, actor_user_id, actor_email, action, resource_type, resource_id, outcome, ip_address, details, created_at
    FROM security_audit_logs
    ${whereSql}
    ORDER BY id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset).map(r => ({
    id: r.id,
    actorUserId: r.actor_user_id,
    actorEmail: r.actor_email,
    action: r.action,
    resourceType: r.resource_type,
    resourceId: r.resource_id,
    outcome: r.outcome,
    ipAddress: r.ip_address,
    details: r.details,
    createdAt: r.created_at,
  }));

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

function getSecurityOverview(db) {
  const nowIso = new Date().toISOString();
  const oneDayAgo = new Date(Date.now() - 86_400_000).toISOString();

  const userCounts = db.prepare(`
    SELECT
      COUNT(*) AS total_users,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_users,
      SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END) AS inactive_users,
      SUM(CASE WHEN locked_until IS NOT NULL AND locked_until > ? THEN 1 ELSE 0 END) AS locked_users
    FROM users
  `).get(nowIso);

  const activeSessions = db.prepare(`
    SELECT COUNT(*) AS count FROM user_sessions WHERE revoked_at IS NULL AND expires_at > ?
  `).get(nowIso).count || 0;

  const failedLogins24h = db.prepare(`
    SELECT COUNT(*) AS count FROM login_attempts WHERE success = 0 AND created_at >= ?
  `).get(oneDayAgo.slice(0, 19).replace('T', ' ')).count || 0;

  const deniedEvents24h = db.prepare(`
    SELECT COUNT(*) AS count FROM security_audit_logs WHERE outcome = 'denied' AND created_at >= ?
  `).get(oneDayAgo.slice(0, 19).replace('T', ' ')).count || 0;

  const roleCounts = db.prepare(`
    SELECT r.name AS role, COUNT(ur.user_id) AS count
    FROM roles r
    LEFT JOIN user_roles ur ON ur.role_id = r.id
    GROUP BY r.id, r.name
    ORDER BY r.id ASC
  `).all();

  return {
    totalUsers: userCounts.total_users || 0,
    activeUsers: userCounts.active_users || 0,
    inactiveUsers: userCounts.inactive_users || 0,
    lockedUsers: userCounts.locked_users || 0,
    activeSessions,
    failedLogins24h,
    deniedEvents24h,
    roleCounts,
  };
}

module.exports = {
  logSecurityAudit,
  listSecurityAuditLogs,
  getSecurityOverview,
};
