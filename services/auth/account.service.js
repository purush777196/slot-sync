const { AppError } = require('../../middleware/errorHandler');
const { parsePositiveInt, parsePaginationParams } = require('../../utils/validators');
const { getUserRolesAndPermissions } = require('./permission.service');
const { revokeAllUserSessions } = require('./session.service');
const { logSecurityAudit } = require('./audit.service');

function countActiveAdmins(db, excludeUserId = null) {
  const row = db.prepare(`
    SELECT COUNT(DISTINCT u.id) AS count
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON ur.role_id = r.id
    WHERE r.name = 'ADMIN' AND u.status = 'active' AND (? IS NULL OR u.id != ?)
  `).get(excludeUserId, excludeUserId);
  return row.count || 0;
}

function listUsers(db, query = {}) {
  const { page, limit, offset } = parsePaginationParams(query.page, query.limit ?? 20);
  const conditions = [];
  const params = [];

  if (query.status && query.status !== 'all') {
    if (!['active', 'inactive', 'locked'].includes(query.status)) {
      throw new AppError('Invalid status filter', 400);
    }
    conditions.push('u.status = ?');
    params.push(query.status);
  }

  if (query.role && query.role !== 'all') {
    conditions.push(`EXISTS (
      SELECT 1 FROM user_roles ur JOIN roles r ON ur.role_id = r.id
      WHERE ur.user_id = u.id AND r.name = ?
    )`);
    params.push(String(query.role).trim().toUpperCase());
  }

  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const term = query.search.trim().replace(/[!%_]/g, '!$&');
    conditions.push("(u.full_name LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE OR u.email LIKE '%' || ? || '%' ESCAPE '!' COLLATE NOCASE)");
    params.push(term, term);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS count FROM users u ${whereSql}`).get(...params).count;

  const nowIso = new Date().toISOString();
  const rows = db.prepare(`
    SELECT
      u.id, u.email, u.full_name, u.status, u.provider_id, u.customer_id,
      u.failed_login_count, u.locked_until, u.last_login_at, u.created_at, u.updated_at,
      (SELECT COUNT(*) FROM user_sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > ?) AS active_sessions
    FROM users u
    ${whereSql}
    ORDER BY u.id DESC
    LIMIT ? OFFSET ?
  `).all(nowIso, ...params, limit, offset);

  const users = rows.map(u => {
    const { primaryRole, roles } = getUserRolesAndPermissions(db, u.id);
    const isLocked = Boolean(u.locked_until && u.locked_until > nowIso);
    return {
      id: u.id,
      email: u.email,
      fullName: u.full_name,
      status: isLocked ? 'locked' : u.status,
      accountStatus: u.status,
      isLocked,
      lockedUntil: u.locked_until,
      primaryRole,
      roles,
      providerId: u.provider_id,
      customerId: u.customer_id,
      failedLoginCount: u.failed_login_count || 0,
      lastLoginAt: u.last_login_at,
      activeSessions: u.active_sessions || 0,
      createdAt: u.created_at,
    };
  });

  return {
    users,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

function getUserDetail(db, idParam) {
  const userId = parsePositiveInt(idParam, 'user id');
  const row = db.prepare(`
    SELECT id, email, full_name, status, provider_id, customer_id,
           failed_login_count, locked_until, last_login_at, password_updated_at, created_at
    FROM users WHERE id = ?
  `).get(userId);
  if (!row) throw new AppError('User not found', 404);

  const { primaryRole, roles, permissions } = getUserRolesAndPermissions(db, userId);
  const recentLogins = db.prepare(`
    SELECT id, ip_address, success, failure_reason, created_at
    FROM login_attempts
    WHERE user_id = ? OR LOWER(email) = LOWER(?)
    ORDER BY id DESC LIMIT 15
  `).all(userId, row.email);

  const auditHistory = db.prepare(`
    SELECT id, actor_email, action, resource_type, resource_id, outcome, details, created_at
    FROM security_audit_logs
    WHERE actor_user_id = ? OR (resource_type = 'user' AND resource_id = ?)
    ORDER BY id DESC LIMIT 20
  `).all(userId, String(userId));

  return {
    user: {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      status: row.status,
      primaryRole,
      roles,
      permissions,
      providerId: row.provider_id,
      customerId: row.customer_id,
      failedLoginCount: row.failed_login_count,
      lockedUntil: row.locked_until,
      lastLoginAt: row.last_login_at,
      passwordUpdatedAt: row.password_updated_at,
      createdAt: row.created_at,
    },
    recentLogins,
    auditHistory,
  };
}

function updateUserRole(db, targetUserIdParam, body = {}, actorUser, ipAddress = '') {
  const targetUserId = parsePositiveInt(targetUserIdParam, 'user id');
  const roleName = typeof body.role === 'string' ? body.role.trim().toUpperCase() : '';
  const roleRow = db.prepare('SELECT id, name FROM roles WHERE name = ?').get(roleName);
  if (!roleRow) {
    throw new AppError('Invalid role name', 400);
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
  if (!target) throw new AppError('User not found', 404);

  const currentRoles = getUserRolesAndPermissions(db, targetUserId).roles;
  if (currentRoles.includes('ADMIN') && roleName !== 'ADMIN') {
    if (countActiveAdmins(db, targetUserId) === 0) {
      throw new AppError('Cannot remove ADMIN role from the last active administrator', 409);
    }
  }

  let providerId = target.provider_id;
  if (body.providerId !== undefined) {
    providerId = body.providerId === null || body.providerId === '' ? null : parsePositiveInt(body.providerId, 'providerId');
    if (providerId && !db.prepare('SELECT 1 FROM providers WHERE id = ?').get(providerId)) {
      throw new AppError('Referenced provider not found', 404);
    }
  }

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(targetUserId);
    db.prepare('INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES (?, ?, ?)').run(
      targetUserId,
      roleRow.id,
      actorUser?.id ?? null
    );
    db.prepare('UPDATE users SET provider_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(providerId, targetUserId);

    logSecurityAudit(db, {
      actorUserId: actorUser?.id ?? null,
      actorEmail: actorUser?.email ?? null,
      action: 'USER_ROLE_CHANGED',
      resourceType: 'user',
      resourceId: targetUserId,
      outcome: 'success',
      ipAddress,
      details: `Changed role for ${target.email} from [${currentRoles.join(',')}] to ${roleName}`,
    });

    return getUserDetail(db, targetUserId);
  });

  return tx();
}

function updateUserStatus(db, targetUserIdParam, body = {}, actorUser, ipAddress = '') {
  const targetUserId = parsePositiveInt(targetUserIdParam, 'user id');
  const nextStatus = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';
  if (!['active', 'inactive'].includes(nextStatus)) {
    throw new AppError("status must be 'active' or 'inactive'", 400);
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
  if (!target) throw new AppError('User not found', 404);

  const currentRoles = getUserRolesAndPermissions(db, targetUserId).roles;
  if (nextStatus === 'inactive' && currentRoles.includes('ADMIN')) {
    if (countActiveAdmins(db, targetUserId) === 0) {
      throw new AppError('Cannot deactivate the last active administrator', 409);
    }
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET status = ?, failed_login_count = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextStatus, targetUserId);

    if (nextStatus === 'inactive') {
      revokeAllUserSessions(db, targetUserId);
    }

    logSecurityAudit(db, {
      actorUserId: actorUser?.id ?? null,
      actorEmail: actorUser?.email ?? null,
      action: 'USER_STATUS_CHANGED',
      resourceType: 'user',
      resourceId: targetUserId,
      outcome: 'success',
      ipAddress,
      details: `Updated status for ${target.email} to ${nextStatus}`,
    });

    return getUserDetail(db, targetUserId);
  });

  return tx();
}

function adminRevokeUserSessions(db, targetUserIdParam, actorUser, ipAddress = '') {
  const targetUserId = parsePositiveInt(targetUserIdParam, 'user id');
  const target = db.prepare('SELECT id, email FROM users WHERE id = ?').get(targetUserId);
  if (!target) throw new AppError('User not found', 404);

  const revokedCount = revokeAllUserSessions(db, targetUserId);
  logSecurityAudit(db, {
    actorUserId: actorUser?.id ?? null,
    actorEmail: actorUser?.email ?? null,
    action: 'SESSIONS_REVOKED',
    resourceType: 'user',
    resourceId: targetUserId,
    outcome: 'success',
    ipAddress,
    details: `Revoked ${revokedCount} active session(s) for ${target.email}`,
  });

  return { userId: targetUserId, revokedCount };
}

module.exports = {
  countActiveAdmins,
  listUsers,
  getUserDetail,
  updateUserRole,
  updateUserStatus,
  adminRevokeUserSessions,
};
