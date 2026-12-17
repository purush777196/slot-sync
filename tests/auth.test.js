const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Database = require('better-sqlite3');
const express = require('express');

const { notFoundHandler, errorHandler } = require('../middleware/errorHandler');
const { securityHeaders, csrfProtection, sanitizeRedirectTarget } = require('../middleware/security.middleware');
const { createSessionAttacher, createRequireAuth, createDashboardGuard } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/role.middleware');
const { resetRateLimiterStore } = require('../middleware/rateLimit.middleware');

const { ensureFinanceSchema } = require('../services/finance/schema');
const { ensureCrmSchema } = require('../services/crm/schema');
const { ensureAuthSchema } = require('../services/auth/schema');
const {
  hashPassword,
  verifyPassword,
  createPasswordResetToken,
  consumePasswordResetToken,
} = require('../services/auth/password.service');
const { createSession, getValidSessionByCookie } = require('../services/auth/session.service');
const { updateUserRole, updateUserStatus } = require('../services/auth/account.service');

const { createAuthRouter } = require('../routes/auth.routes');
const { createSecurityRouter } = require('../routes/security.routes');
const { createAnalyticsRouter } = require('../routes/analytics.routes');
const { createFinanceRouter } = require('../routes/finance.routes');
const { createCrmRouter } = require('../routes/crm.routes');
const { createCustomerRouter } = require('../routes/customer.routes');

function createFullTestDb() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      specialty TEXT NOT NULL,
      start_hour TEXT NOT NULL DEFAULT '09:00',
      end_hour TEXT NOT NULL DEFAULT '17:00',
      slot_duration INTEGER NOT NULL DEFAULT 30,
      buffer_minutes INTEGER NOT NULL DEFAULT 10,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      price REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT NOT NULL UNIQUE,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Confirmed' CHECK(status IN ('Confirmed', 'Completed', 'Cancelled', 'No-Show')),
      queue_status TEXT NOT NULL DEFAULT 'Expected' CHECK(queue_status IN ('Expected', 'Waiting', 'In-Session', 'Completed')),
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE blocked_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      reason TEXT DEFAULT 'Time Off',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(provider_id, date)
    );
    CREATE TABLE notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
      recipient TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('Confirmation', 'Reminder', 'Cancellation', 'Waitlist')),
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Sent' CHECK(status IN ('Queued', 'Sent', 'Failed')),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  db.prepare(`INSERT INTO providers (id, name, specialty) VALUES (1, 'Dr. Sarah Chen', 'Dermatology'), (2, 'Dr. Marcus Johnson', 'Cardiology')`).run();
  db.prepare(`INSERT INTO services (id, name, duration_minutes, price) VALUES (1, 'Consultation', 30, 150.00)`).run();

  ensureFinanceSchema(db);
  ensureCrmSchema(db);
  ensureAuthSchema(db);
  return db;
}

function createUserWithRole(db, { email, password, fullName, roleName, providerId = null }) {
  const hash = hashPassword(password);
  const info = db.prepare(`
    INSERT INTO users (email, password_hash, full_name, status, provider_id)
    VALUES (?, ?, ?, 'active', ?)
  `).run(email.toLowerCase(), hash, fullName, providerId);
  const roleRow = db.prepare('SELECT id FROM roles WHERE name = ?').get(roleName);
  db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(info.lastInsertRowid, roleRow.id);
  return info.lastInsertRowid;
}

function startSecuredTestServer(db) {
  const app = express();
  const attachSession = createSessionAttacher(db);
  const requireAuth = createRequireAuth(db);
  const dashboardGuard = createDashboardGuard(db);

  app.use(securityHeaders);
  app.use(express.json({ limit: '1mb' }));
  app.use(attachSession);
  app.use(csrfProtection);
  app.use(dashboardGuard);
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/admin', requireAuth, requireRole(['ADMIN'], db), createSecurityRouter(db));
  app.use('/api/analytics', createAnalyticsRouter(db));
  app.use('/api/finance', createFinanceRouter(db));
  app.use('/api/crm', createCrmRouter(db));
  app.use('/api/customers', createCustomerRouter(db));

  // Simulated provider resource restriction endpoint for testing
  app.get('/api/provider/:id/schedule', requireAuth, requireRole(['PROVIDER', 'ADMIN'], db), (req, res) => {
    if (req.user.role === 'PROVIDER' && req.user.providerId && Number(req.params.id) !== Number(req.user.providerId)) {
      return res.status(403).json({ error: 'Forbidden: own provider schedule only', code: 'FORBIDDEN' });
    }
    return res.json({ providerId: Number(req.params.id), appointments: [] });
  });

  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

function extractCookieJar(res) {
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const map = {};
  for (const line of setCookies) {
    const first = line.split(';')[0];
    const idx = first.indexOf('=');
    if (idx > 0) map[first.slice(0, idx).trim()] = first.slice(idx + 1).trim();
  }
  return map;
}

function toCookieHeader(jar) {
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
}

test('Password hashing uses salted scrypt, rejects weak passwords, and reset tokens expire & are single-use', () => {
  const db = createFullTestDb();
  const uid = createUserWithRole(db, {
    email: 'user1@example.com',
    password: 'StrongPassword1!',
    fullName: 'User One',
    roleName: 'CUSTOMER',
  });

  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(uid);
  assert.ok(row.password_hash.startsWith('scrypt$'));
  assert.notEqual(row.password_hash, 'StrongPassword1!');
  assert.equal(verifyPassword('StrongPassword1!', row.password_hash), true);
  assert.equal(verifyPassword('WrongPassword1!', row.password_hash), false);

  assert.throws(() => hashPassword('weak'), /Password must be/);

  // Single-use token
  const { rawToken } = createPasswordResetToken(db, uid, { ttlMinutes: 15 });
  consumePasswordResetToken(db, rawToken, 'NewStrongPass2@');
  assert.throws(() => consumePasswordResetToken(db, rawToken, 'AnotherPass3#'), /invalid or expired/);

  // Expired token
  const { rawToken: expiredToken } = createPasswordResetToken(db, uid, { ttlMinutes: -5 });
  assert.throws(() => consumePasswordResetToken(db, expiredToken, 'AnotherPass4$'), /invalid or expired/);
});

test('Registration prevents privilege escalation and duplicate emails', async () => {
  resetRateLimiterStore();
  const db = createFullTestDb();
  const { server, baseUrl } = await startSecuredTestServer(db);

  try {
    // Privilege escalation attempt -> 403
    const escRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Attacker',
        email: 'attacker@example.com',
        password: 'StrongPassword1!',
        role: 'ADMIN',
      }),
    });
    assert.equal(escRes.status, 403);

    // Valid customer registration -> 201 + CUSTOMER role
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Alice Customer',
        email: 'alice@example.com',
        password: 'StrongPassword1!',
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.equal(regJson.user.role, 'CUSTOMER');
    assert.ok(regJson.user.customerId > 0);

    // Duplicate registration -> 409
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Alice Duplicate',
        email: 'ALICE@example.com',
        password: 'StrongPassword1!',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Disabled forgot-password endpoint must not expose tokens (503)
    const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com' }),
    });
    assert.equal(forgotRes.status, 503);
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('Login, session rotation, account lockout, logout invalidation, session expiration, and CSRF protection', async () => {
  resetRateLimiterStore();
  const db = createFullTestDb();
  const uid = createUserWithRole(db, {
    email: 'locktest@example.com',
    password: 'ValidPassword1!',
    fullName: 'Lock Test',
    roleName: 'ADMIN',
  });

  const { server, baseUrl } = await startSecuredTestServer(db);
  try {
    // 4 failed attempts -> 401, 5th -> 423 Locked
    for (let i = 0; i < 4; i += 1) {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'locktest@example.com', password: 'WrongPassword1!' }),
      });
      assert.equal(r.status, 401);
    }
    const lockRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'locktest@example.com', password: 'WrongPassword1!' }),
    });
    assert.equal(lockRes.status, 423);

    // Clear lock for valid login test
    db.prepare('UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?').run(uid);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'locktest@example.com', password: 'ValidPassword1!' }),
    });
    assert.equal(loginRes.status, 200);
    const jar1 = extractCookieJar(loginRes);
    assert.ok(jar1.slotsync_sid);
    assert.ok(jar1.slotsync_csrf);

    // Session rotation on re-login invalidates previous cookie
    const loginRes2 = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: toCookieHeader(jar1),
        'X-CSRF-Token': jar1.slotsync_csrf,
      },
      body: JSON.stringify({ email: 'locktest@example.com', password: 'ValidPassword1!' }),
    });
    assert.equal(loginRes2.status, 200);
    const jar2 = extractCookieJar(loginRes2);
    assert.notEqual(jar2.slotsync_sid, jar1.slotsync_sid);
    assert.equal(getValidSessionByCookie(db, jar1.slotsync_sid), null);

    // CSRF protection: cookie-authenticated POST without X-CSRF-Token -> 403
    const noCsrf = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: toCookieHeader(jar2) },
    });
    assert.equal(noCsrf.status, 403);

    // Logout with valid X-CSRF-Token -> 200 and session revoked
    const okLogout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: toCookieHeader(jar2),
        'X-CSRF-Token': jar2.slotsync_csrf,
      },
    });
    assert.equal(okLogout.status, 200);

    const afterLogoutMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: toCookieHeader(jar2) },
    });
    assert.equal(afterLogoutMe.status, 401);

    // Session expiration check
    const expiredSess = createSession(db, { userId: uid, ttlMs: -60_000 });
    assert.equal(getValidSessionByCookie(db, expiredSess.signedCookie), null);
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('Role-based API, dashboard guards, provider restriction, last-admin protection, and SQLi safety', async () => {
  resetRateLimiterStore();
  const db = createFullTestDb();

  const adminId = createUserWithRole(db, {
    email: 'admin@example.com',
    password: 'AdminPassword1!',
    fullName: 'Chief Admin',
    roleName: 'ADMIN',
  });
  createUserWithRole(db, {
    email: 'fin@example.com',
    password: 'FinPassword1!',
    fullName: 'Finance Mgr',
    roleName: 'FINANCE_MANAGER',
  });
  createUserWithRole(db, {
    email: 'prov1@example.com',
    password: 'ProvPassword1!',
    fullName: 'Provider One',
    roleName: 'PROVIDER',
    providerId: 1,
  });
  createUserWithRole(db, {
    email: 'crm@example.com',
    password: 'CrmPassword1!',
    fullName: 'CRM Mgr',
    roleName: 'CRM_MANAGER',
  });

  // Last-admin protection
  assert.throws(() => updateUserStatus(db, adminId, { status: 'inactive' }, { id: adminId, email: 'admin@example.com' }), /last active administrator/);
  assert.throws(() => updateUserRole(db, adminId, { role: 'CUSTOMER' }, { id: adminId, email: 'admin@example.com' }), /last active administrator/);

  // Open-redirect prevention
  assert.equal(sanitizeRedirectTarget('https://evil.com/phish'), '/index.html');
  assert.equal(sanitizeRedirectTarget('//evil.com'), '/index.html');
  assert.equal(sanitizeRedirectTarget('/admin.html'), '/admin.html');

  const { server, baseUrl } = await startSecuredTestServer(db);
  try {
    // Unauthenticated dashboard redirect -> 302 to /login.html
    const unauthDash = await fetch(`${baseUrl}/admin.html`, { redirect: 'manual' });
    assert.equal(unauthDash.status, 302);
    assert.match(unauthDash.headers.get('location'), /^\/login\.html/);

    // SQLi attempt in login email fails cleanly with 401
    const sqliLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: "' OR 1=1 --", password: 'AdminPassword1!' }),
    });
    assert.equal(sqliLogin.status, 401);

    // Login as FINANCE_MANAGER
    const finLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'fin@example.com', password: 'FinPassword1!' }),
    });
    const finJar = extractCookieJar(finLogin);

    // Finance allowed; CRM & Admin denied; admin dashboard redirects to access-denied
    assert.equal((await fetch(`${baseUrl}/api/finance/overview`, { headers: { Cookie: toCookieHeader(finJar) } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/crm/overview`, { headers: { Cookie: toCookieHeader(finJar) } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: toCookieHeader(finJar) } })).status, 403);

    const finToAdminDash = await fetch(`${baseUrl}/admin.html`, {
      headers: { Cookie: toCookieHeader(finJar) },
      redirect: 'manual',
    });
    assert.equal(finToAdminDash.status, 302);
    assert.match(finToAdminDash.headers.get('location'), /^\/access-denied\.html/);

    // Login as PROVIDER #1 -> allowed on provider #1, denied 403 on provider #2
    const provLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'prov1@example.com', password: 'ProvPassword1!' }),
    });
    const provJar = extractCookieJar(provLogin);
    assert.equal((await fetch(`${baseUrl}/api/provider/1/schedule`, { headers: { Cookie: toCookieHeader(provJar) } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/provider/2/schedule`, { headers: { Cookie: toCookieHeader(provJar) } })).status, 403);

    // Login as CRM_MANAGER -> CRM allowed, Finance denied
    const crmLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'crm@example.com', password: 'CrmPassword1!' }),
    });
    const crmJar = extractCookieJar(crmLogin);
    assert.equal((await fetch(`${baseUrl}/api/crm/overview`, { headers: { Cookie: toCookieHeader(crmJar) } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/finance/overview`, { headers: { Cookie: toCookieHeader(crmJar) } })).status, 403);

    // Login as ADMIN -> Admin security endpoints allowed
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@example.com', password: 'AdminPassword1!' }),
    });
    const adminJar = extractCookieJar(adminLogin);
    assert.equal((await fetch(`${baseUrl}/api/admin/users`, { headers: { Cookie: toCookieHeader(adminJar) } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/admin/security/audit-logs`, { headers: { Cookie: toCookieHeader(adminJar) } })).status, 200);
  } finally {
    await new Promise(r => server.close(r));
  }
});
