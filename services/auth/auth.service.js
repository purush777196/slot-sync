const { AppError } = require('../../middleware/errorHandler');
const { isNonEmptyString, isValidEmail } = require('../../utils/validators');
const {
  hashPassword,
  verifyPassword,
  assertStrongPassword,
  isResetDeliveryConfigured,
  createPasswordResetToken,
  consumePasswordResetToken,
} = require('./password.service');
const {
  createSession,
  revokeSessionByCookie,
  revokeAllUserSessions,
} = require('./session.service');
const { getUserRolesAndPermissions, getDefaultDashboardForRoles } = require('./permission.service');
const { logSecurityAudit } = require('./audit.service');

const MAX_FAILED_LOGIN_ATTEMPTS = Number(process.env.MAX_FAILED_LOGIN_ATTEMPTS || 5);
const LOCKOUT_MINUTES = Number(process.env.ACCOUNT_LOCKOUT_MINUTES || 15);

function buildAuthUserPayload(db, userRow) {
  const { primaryRole, roles, permissions } = getUserRolesAndPermissions(db, userRow.id);
  return {
    id: userRow.id,
    email: userRow.email,
    fullName: userRow.full_name,
    status: userRow.status,
    role: primaryRole,
    roles,
    permissions,
    providerId: userRow.provider_id ?? null,
    customerId: userRow.customer_id ?? null,
    defaultDashboard: getDefaultDashboardForRoles(roles),
    lastLoginAt: userRow.last_login_at,
  };
}

function linkOrCreateCustomerProfile(db, { fullName, email }) {
  const hasCustomers = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='customers'").get();
  if (!hasCustomers) return null;

  const existing = db.prepare('SELECT id FROM customers WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))').get(email);
  if (existing) return existing.id;

  const seq = (db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM customers').get().m || 0) + 1;
  const code = `CUST-${String(seq).padStart(5, '0')}`;
  const today = new Date().toISOString().slice(0, 10);
  const info = db.prepare(`
    INSERT INTO customers (customer_code, full_name, email, phone, status, registered_at, created_by)
    VALUES (?, ?, ?, '', 'active', ?, 'SelfRegister')
  `).run(code, fullName, email, today);
  db.prepare(`
    INSERT OR IGNORE INTO customer_preferences (customer_id, email_opt_in, sms_opt_in, marketing_opt_in, preferred_channel)
    VALUES (?, 1, 0, 0, 'email')
  `).run(info.lastInsertRowid);
  return info.lastInsertRowid;
}

function registerUser(db, body = {}, { ipAddress = '', userAgent = '' } = {}) {
  // Public registration must NEVER allow assigning privileged roles
  if (body.role !== undefined && String(body.role).trim().toUpperCase() !== 'CUSTOMER') {
    throw new AppError('Public registration is restricted to CUSTOMER accounts only', 403);
  }
  if (Array.isArray(body.roles) && body.roles.some(r => String(r).trim().toUpperCase() !== 'CUSTOMER')) {
    throw new AppError('Public registration is restricted to CUSTOMER accounts only', 403);
  }

  if (!isNonEmptyString(body.fullName)) {
    throw new AppError('fullName is required', 400);
  }
  const fullName = body.fullName.trim();
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || !isValidEmail(email)) {
    throw new AppError('Valid email address is required', 400);
  }

  const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email);
  if (existing) {
    throw new AppError('An account with this email already exists', 409);
  }

  const passwordHash = hashPassword(body.password);

  const tx = db.transaction(() => {
    const customerId = linkOrCreateCustomerProfile(db, { fullName, email });
    const info = db.prepare(`
      INSERT INTO users (email, password_hash, full_name, status, customer_id)
      VALUES (?, ?, ?, 'active', ?)
    `).run(email, passwordHash, fullName, customerId);

    const userId = info.lastInsertRowid;
    const customerRole = db.prepare("SELECT id FROM roles WHERE name = 'CUSTOMER'").get();
    if (!customerRole) throw new AppError('CUSTOMER role is not seeded', 500);
    db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(userId, customerRole.id);

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    const session = createSession(db, { userId, ipAddress, userAgent });

    logSecurityAudit(db, {
      actorUserId: userId,
      actorEmail: email,
      action: 'USER_REGISTERED',
      resourceType: 'user',
      resourceId: userId,
      outcome: 'success',
      ipAddress,
      details: `Registered customer account ${email}`,
    });

    return {
      user: buildAuthUserPayload(db, userRow),
      session,
    };
  });

  return tx();
}

function loginUser(db, body = {}, { ipAddress = '', userAgent = '', existingCookie = null } = {}) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    throw new AppError('Email and password are required', 400);
  }

  const user = db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(email);
  const nowIso = new Date().toISOString();

  if (!user) {
    db.prepare(`
      INSERT INTO login_attempts (email, user_id, ip_address, success, failure_reason)
      VALUES (?, NULL, ?, 0, 'USER_NOT_FOUND')
    `).run(email, ipAddress);
    logSecurityAudit(db, {
      actorEmail: email,
      action: 'LOGIN_FAILED',
      resourceType: 'session',
      outcome: 'failure',
      ipAddress,
      details: `Failed login attempt for unknown email ${email}`,
    });
    throw new AppError('Invalid email or password', 401);
  }

  if (user.status === 'inactive') {
    db.prepare(`
      INSERT INTO login_attempts (email, user_id, ip_address, success, failure_reason)
      VALUES (?, ?, ?, 0, 'ACCOUNT_INACTIVE')
    `).run(email, user.id, ipAddress);
    logSecurityAudit(db, {
      actorUserId: user.id,
      actorEmail: email,
      action: 'LOGIN_DENIED_INACTIVE',
      resourceType: 'user',
      resourceId: user.id,
      outcome: 'denied',
      ipAddress,
      details: `Login blocked for deactivated account ${email}`,
    });
    throw new AppError('Account is deactivated. Contact an administrator.', 403);
  }

  if (user.locked_until && user.locked_until > nowIso) {
    db.prepare(`
      INSERT INTO login_attempts (email, user_id, ip_address, success, failure_reason)
      VALUES (?, ?, ?, 0, 'ACCOUNT_LOCKED')
    `).run(email, user.id, ipAddress);
    logSecurityAudit(db, {
      actorUserId: user.id,
      actorEmail: email,
      action: 'LOGIN_LOCKED',
      resourceType: 'user',
      resourceId: user.id,
      outcome: 'denied',
      ipAddress,
      details: `Login attempt during temporary lockout for ${email}`,
    });
    throw new AppError('Account temporarily locked due to repeated failed login attempts. Try again later.', 423);
  }

  if (!verifyPassword(password, user.password_hash)) {
    const nextFailures = (user.failed_login_count || 0) + 1;
    const shouldLock = nextFailures >= MAX_FAILED_LOGIN_ATTEMPTS;
    const lockedUntil = shouldLock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000).toISOString() : null;

    db.prepare(`
      UPDATE users
      SET failed_login_count = ?, locked_until = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextFailures, lockedUntil, user.id);

    db.prepare(`
      INSERT INTO login_attempts (email, user_id, ip_address, success, failure_reason)
      VALUES (?, ?, ?, 0, ?)
    `).run(email, user.id, ipAddress, shouldLock ? 'LOCKOUT_TRIGGERED' : 'INVALID_PASSWORD');

    logSecurityAudit(db, {
      actorUserId: user.id,
      actorEmail: email,
      action: shouldLock ? 'ACCOUNT_LOCKOUT' : 'LOGIN_FAILED',
      resourceType: 'user',
      resourceId: user.id,
      outcome: 'failure',
      ipAddress,
      details: shouldLock
        ? `Locked account ${email} after ${nextFailures} failed attempts`
        : `Failed login attempt #${nextFailures} for ${email}`,
    });

    if (shouldLock) {
      throw new AppError('Account temporarily locked due to repeated failed login attempts. Try again later.', 423);
    }
    throw new AppError('Invalid email or password', 401);
  }

  // Successful credential verification -> rotate session & reset counters
  const tx = db.transaction(() => {
    if (existingCookie) {
      revokeSessionByCookie(db, existingCookie);
    }

    db.prepare(`
      UPDATE users
      SET failed_login_count = 0, locked_until = NULL, last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(user.id);

    db.prepare(`
      INSERT INTO login_attempts (email, user_id, ip_address, success, failure_reason)
      VALUES (?, ?, ?, 1, '')
    `).run(email, user.id, ipAddress);

    const session = createSession(db, { userId: user.id, ipAddress, userAgent });
    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);

    logSecurityAudit(db, {
      actorUserId: user.id,
      actorEmail: email,
      action: 'LOGIN_SUCCESS',
      resourceType: 'session',
      resourceId: session.id,
      outcome: 'success',
      ipAddress,
      details: `User ${email} logged in`,
    });

    return {
      user: buildAuthUserPayload(db, updatedUser),
      session,
    };
  });

  return tx();
}

function logoutUser(db, { cookieValue, actorUser, ipAddress = '' }) {
  const revoked = cookieValue ? revokeSessionByCookie(db, cookieValue) : false;
  if (actorUser) {
    logSecurityAudit(db, {
      actorUserId: actorUser.id,
      actorEmail: actorUser.email,
      action: 'LOGOUT',
      resourceType: 'session',
      resourceId: actorUser.sessionId ?? null,
      outcome: 'success',
      ipAddress,
      details: `User ${actorUser.email} logged out`,
    });
  }
  return { loggedOut: true, revoked };
}

function changeUserPassword(db, { userId, currentPassword, newPassword, ipAddress = '' }) {
  if (!currentPassword || !newPassword) {
    throw new AppError('currentPassword and newPassword are required', 400);
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) throw new AppError('User not found', 404);

  if (!verifyPassword(currentPassword, user.password_hash)) {
    logSecurityAudit(db, {
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'PASSWORD_CHANGE_FAILED',
      resourceType: 'user',
      resourceId: user.id,
      outcome: 'failure',
      ipAddress,
      details: 'Password change rejected due to incorrect current password',
    });
    throw new AppError('Current password is incorrect', 401);
  }

  assertStrongPassword(newPassword);
  const newHash = hashPassword(newPassword);

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET password_hash = ?, password_updated_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newHash, user.id);

    const revokedCount = revokeAllUserSessions(db, user.id);
    logSecurityAudit(db, {
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'PASSWORD_CHANGED',
      resourceType: 'user',
      resourceId: user.id,
      outcome: 'success',
      ipAddress,
      details: `Password updated and ${revokedCount} active session(s) revoked`,
    });
  });

  tx();
  return { changed: true, sessionsRevoked: true };
}

function requestPasswordReset(db, emailInput, { ipAddress = '', deliveryTransport = null } = {}) {
  if (!isResetDeliveryConfigured() && typeof deliveryTransport !== 'function') {
    throw new AppError(
      'Password reset is currently disabled because no verified email delivery channel is configured. Contact an administrator.',
      503
    );
  }
  const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : '';
  if (!email || !isValidEmail(email)) {
    throw new AppError('Valid email address is required', 400);
  }

  const user = db.prepare('SELECT id, email, status FROM users WHERE LOWER(email) = LOWER(?)').get(email);
  if (user && user.status === 'active') {
    const { rawToken, expiresAt } = createPasswordResetToken(db, user.id);
    if (typeof deliveryTransport === 'function') {
      deliveryTransport({ email: user.email, rawToken, expiresAt });
    }
    logSecurityAudit(db, {
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'PASSWORD_RESET_REQUESTED',
      resourceType: 'user',
      resourceId: user.id,
      outcome: 'success',
      ipAddress,
      details: 'Password reset token dispatched via verified delivery channel',
    });
  }

  // Uniform non-enumerating response; never returns reset token in HTTP body
  return {
    message: 'If an active account matches that email, password reset instructions have been sent.',
  };
}

function completePasswordReset(db, { token, newPassword, ipAddress = '' }) {
  if (!isResetDeliveryConfigured() && process.env.ALLOW_RESET_TOKEN_TESTS !== 'true') {
    throw new AppError(
      'Password reset is currently disabled because no verified email delivery channel is configured.',
      503
    );
  }
  const userId = consumePasswordResetToken(db, token, newPassword);
  const user = db.prepare('SELECT email FROM users WHERE id = ?').get(userId);

  logSecurityAudit(db, {
    actorUserId: userId,
    actorEmail: user?.email || null,
    action: 'PASSWORD_RESET_COMPLETED',
    resourceType: 'user',
    resourceId: userId,
    outcome: 'success',
    ipAddress,
    details: 'Password reset completed using single-use token; active sessions revoked',
  });

  return { reset: true };
}

/**
 * Optionally creates an initial ADMIN account solely from environment variables
 * (`ADMIN_BOOTSTRAP_EMAIL` + `ADMIN_BOOTSTRAP_PASSWORD`). Never embeds hardcoded passwords.
 */
function bootstrapAdminIfConfigured(db) {
  const email = typeof process.env.ADMIN_BOOTSTRAP_EMAIL === 'string'
    ? process.env.ADMIN_BOOTSTRAP_EMAIL.trim().toLowerCase()
    : '';
  const password = typeof process.env.ADMIN_BOOTSTRAP_PASSWORD === 'string'
    ? process.env.ADMIN_BOOTSTRAP_PASSWORD
    : '';
  if (!email || !password) return null;

  const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email);
  if (existing) return existing.id;

  const hash = hashPassword(password);
  const info = db.prepare(`
    INSERT INTO users (email, password_hash, full_name, status)
    VALUES (?, ?, 'System Administrator', 'active')
  `).run(email, hash);
  const adminRole = db.prepare("SELECT id FROM roles WHERE name = 'ADMIN'").get();
  if (adminRole) {
    db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)').run(info.lastInsertRowid, adminRole.id);
  }
  return info.lastInsertRowid;
}

module.exports = {
  MAX_FAILED_LOGIN_ATTEMPTS,
  LOCKOUT_MINUTES,
  buildAuthUserPayload,
  registerUser,
  loginUser,
  logoutUser,
  changeUserPassword,
  requestPasswordReset,
  completePasswordReset,
  bootstrapAdminIfConfigured,
};
