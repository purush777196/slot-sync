const { hashPassword } = require('../../services/auth/password.service');
const { createSession } = require('../../services/auth/session.service');

let userSeq = 1;

function createUserWithRole(db, roleName = 'CUSTOMER', overrides = {}) {
  const n = userSeq++;
  const email = overrides.email || `${roleName.toLowerCase()}.${n}@example.com`;
  const password = overrides.password || 'StrongPass1!';
  const fullName = overrides.fullName || `${roleName} User ${n}`;

  let customerId = overrides.customerId ?? null;
  if (roleName === 'CUSTOMER' && customerId === null) {
    const cInfo = db.prepare(`
      INSERT INTO customers (customer_code, full_name, email, phone, status, registered_at, created_by)
      VALUES (?, ?, ?, '', 'active', ?, 'TestAuth')
    `).run(`CUST-A${String(n).padStart(4, '0')}`, fullName, email, new Date().toISOString().slice(0, 10));
    customerId = cInfo.lastInsertRowid;
    db.prepare(`
      INSERT OR IGNORE INTO customer_preferences (customer_id, email_opt_in, sms_opt_in, marketing_opt_in, preferred_channel)
      VALUES (?, 1, 0, 0, 'email')
    `).run(customerId);
  }

  const uid = db.prepare(`
    INSERT INTO users (email, password_hash, full_name, status, provider_id, customer_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    email,
    hashPassword(password),
    fullName,
    overrides.status || 'active',
    overrides.providerId ?? null,
    customerId
  ).lastInsertRowid;

  const roleId = db.prepare('SELECT id FROM roles WHERE name = ?').pluck().get(roleName);
  if (!roleId) throw new Error(`Unknown test role: ${roleName}`);
  db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(uid, roleId);

  const session = createSession(db, { userId: uid, ipAddress: '127.0.0.1' });
  const jar = {
    slotsync_sid: session.signedCookie,
    slotsync_csrf: session.csrfToken,
  };

  return {
    id: uid,
    email,
    password,
    fullName,
    role: roleName,
    providerId: overrides.providerId ?? null,
    customerId,
    jar,
    session,
  };
}

function parseSetCookies(res) {
  const jar = {};
  const raw = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const entry of raw) {
    const [pair] = entry.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) jar[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
  }
  return jar;
}

function cookieHeader(jar = {}) {
  return Object.entries(jar).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');
}

function authHeaders(userOrJar, extra = {}) {
  const jar = userOrJar?.jar ? userOrJar.jar : (userOrJar || {});
  const headers = { ...extra };
  if (Object.keys(jar).length) headers.Cookie = cookieHeader(jar);
  if (jar.slotsync_csrf) headers['X-CSRF-Token'] = jar.slotsync_csrf;
  return headers;
}

async function apiJson(baseUrl, path, { method = 'GET', user = null, body = null, headers = {} } = {}) {
  const reqHeaders = authHeaders(user, { ...headers });
  const opts = { method, headers: reqHeaders };
  if (body !== null && body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${path}`, opts);
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, headers: res.headers, data, jar: parseSetCookies(res) };
}

module.exports = {
  createUserWithRole,
  parseSetCookies,
  cookieHeader,
  authHeaders,
  apiJson,
};
