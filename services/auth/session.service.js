const crypto = require('crypto');

const SESSION_COOKIE_NAME = 'slotsync_sid';
const CSRF_COOKIE_NAME = 'slotsync_csrf';
const DEFAULT_SESSION_TTL_HOURS = 12;

let ephemeralFallbackSecret = null;

function getSessionSecret() {
  const envSecret = typeof process.env.SESSION_SECRET === 'string' ? process.env.SESSION_SECRET.trim() : '';
  if (envSecret && envSecret.length >= 16) return envSecret;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET environment variable (min 16 chars) is required in production.');
  }
  if (!ephemeralFallbackSecret) {
    ephemeralFallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralFallbackSecret;
}

function getSessionTtlMs() {
  const hours = Number(process.env.SESSION_TTL_HOURS || DEFAULT_SESSION_TTL_HOURS);
  if (!Number.isFinite(hours) || hours <= 0) return DEFAULT_SESSION_TTL_HOURS * 3_600_000;
  return Math.floor(hours * 3_600_000);
}

function hashSessionId(rawSessionId) {
  return crypto.createHash('sha256').update(String(rawSessionId)).digest('hex');
}

function signSessionId(rawSessionId) {
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(rawSessionId).digest('hex');
  return `${rawSessionId}.${sig}`;
}

function verifySignedSessionCookie(cookieValue) {
  if (typeof cookieValue !== 'string' || !cookieValue.includes('.')) return null;
  const idx = cookieValue.lastIndexOf('.');
  const rawSid = cookieValue.slice(0, idx);
  const providedSig = cookieValue.slice(idx + 1);
  if (!rawSid || !providedSig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(rawSid).digest('hex');
  try {
    const a = Buffer.from(providedSig, 'hex');
    const b = Buffer.from(expectedSig, 'hex');
    if (a.length !== b.length || a.length === 0) return null;
    return crypto.timingSafeEqual(a, b) ? rawSid : null;
  } catch {
    return null;
  }
}

function cleanupExpiredSessions(db) {
  const nowIso = new Date().toISOString();
  db.prepare(`DELETE FROM user_sessions WHERE expires_at <= ?`).run(nowIso);
}

function createSession(db, { userId, ipAddress = '', userAgent = '', ttlMs = getSessionTtlMs() }) {
  cleanupExpiredSessions(db);
  const rawSid = crypto.randomBytes(32).toString('hex');
  const sidHash = hashSessionId(rawSid);
  const csrfToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  const info = db.prepare(`
    INSERT INTO user_sessions (session_id_hash, user_id, csrf_token, ip_address, user_agent, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(sidHash, userId, csrfToken, String(ipAddress || '').slice(0, 64), String(userAgent || '').slice(0, 200), expiresAt);

  return {
    id: info.lastInsertRowid,
    signedCookie: signSessionId(rawSid),
    csrfToken,
    expiresAt,
  };
}

function getValidSessionByCookie(db, cookieValue) {
  const rawSid = verifySignedSessionCookie(cookieValue);
  if (!rawSid) return null;

  const sidHash = hashSessionId(rawSid);
  const nowIso = new Date().toISOString();
  const row = db.prepare(`
    SELECT * FROM user_sessions
    WHERE session_id_hash = ? AND revoked_at IS NULL AND expires_at > ?
  `).get(sidHash, nowIso);

  if (!row) return null;

  db.prepare('UPDATE user_sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?').run(row.id);
  return row;
}

function revokeSessionByCookie(db, cookieValue) {
  const rawSid = verifySignedSessionCookie(cookieValue);
  if (!rawSid) return false;
  const sidHash = hashSessionId(rawSid);
  const res = db.prepare(`
    UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP
    WHERE session_id_hash = ? AND revoked_at IS NULL
  `).run(sidHash);
  return res.changes > 0;
}

function revokeSessionById(db, sessionId, userId = null) {
  const sql = userId !== null
    ? 'UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ? AND revoked_at IS NULL'
    : 'UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND revoked_at IS NULL';
  const res = userId !== null ? db.prepare(sql).run(sessionId, userId) : db.prepare(sql).run(sessionId);
  return res.changes > 0;
}

function revokeAllUserSessions(db, userId) {
  const res = db.prepare(`
    UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP
    WHERE user_id = ? AND revoked_at IS NULL
  `).run(userId);
  return res.changes;
}

function listUserSessions(db, userId, currentSessionId = null) {
  const nowIso = new Date().toISOString();
  return db.prepare(`
    SELECT id, ip_address, user_agent, expires_at, revoked_at, last_seen_at, created_at
    FROM user_sessions
    WHERE user_id = ? AND expires_at > ?
    ORDER BY id DESC
  `).all(userId, nowIso).map(s => ({
    id: s.id,
    ipAddress: s.ip_address || '',
    userAgent: s.user_agent || '',
    expiresAt: s.expires_at,
    revoked: Boolean(s.revoked_at),
    isCurrent: currentSessionId !== null && s.id === currentSessionId,
    lastSeenAt: s.last_seen_at,
    createdAt: s.created_at,
  }));
}

function getCookieOptions({ httpOnly = true } = {}) {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: getSessionTtlMs(),
  };
}

module.exports = {
  SESSION_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  getSessionSecret,
  createSession,
  getValidSessionByCookie,
  revokeSessionByCookie,
  revokeSessionById,
  revokeAllUserSessions,
  listUserSessions,
  cleanupExpiredSessions,
  getCookieOptions,
};
