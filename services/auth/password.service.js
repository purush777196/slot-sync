const crypto = require('crypto');
const { AppError } = require('../../middleware/errorHandler');
const { isStrongPassword } = require('../../utils/validators');

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
const RESET_TOKEN_TTL_MINUTES = 30;

/**
 * Validates password strength reusing SlotSync's password policy
 * (8-64 chars, upper, lower, digit, special char, no whitespace).
 */
function assertStrongPassword(password) {
  if (!isStrongPassword(password)) {
    throw new AppError(
      'Password must be 8-64 characters and include uppercase, lowercase, number, and special character without spaces.',
      400
    );
  }
}

/**
 * Hashes a password with Node's memory-hard crypto.scrypt and a 128-bit random salt.
 * @param {string} password
 * @returns {string}
 */
function hashPassword(password) {
  assertStrongPassword(password);
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash in constant time.
 * @param {string} password
 * @param {string} storedHash
 * @returns {boolean}
 */
function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];

  if (!salt || !expectedHex || !Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) {
    return false;
  }

  try {
    const derived = crypto.scryptSync(password, salt, KEY_LEN, { N, r, p });
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashResetToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function isResetDeliveryConfigured() {
  return process.env.PASSWORD_RESET_DELIVERY_ENABLED === 'true';
}

/**
 * Creates a single-use, expiring password reset token hash in SQLite.
 * Only exposed internally or via a verified delivery channel adapter.
 */
function createPasswordResetToken(db, userId, { ttlMinutes = RESET_TOKEN_TTL_MINUTES, deliveryChannel = 'verified_email' } = {}) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashResetToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();

  // Invalidate previous unused tokens for this user
  db.prepare(`
    UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP
    WHERE user_id = ? AND used_at IS NULL
  `).run(userId);

  db.prepare(`
    INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, delivery_channel)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, userId, expiresAt, deliveryChannel);

  return { rawToken, expiresAt };
}

/**
 * Consumes a single-use, non-expired password reset token and updates the password hash.
 */
function consumePasswordResetToken(db, rawToken, newPassword) {
  if (!rawToken || typeof rawToken !== 'string') {
    throw new AppError('Reset token is required', 400);
  }
  assertStrongPassword(newPassword);

  const tokenHash = hashResetToken(rawToken.trim());
  const nowIso = new Date().toISOString();

  const tx = db.transaction(() => {
    const tokenRow = db.prepare(`
      SELECT * FROM password_reset_tokens WHERE token_hash = ?
    `).get(tokenHash);

    if (!tokenRow || tokenRow.used_at !== null || tokenRow.expires_at <= nowIso) {
      throw new AppError('Password reset token is invalid or expired', 400);
    }

    const passwordHash = hashPassword(newPassword);
    db.prepare(`
      UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(tokenRow.id);

    db.prepare(`
      UPDATE users
      SET password_hash = ?, password_updated_at = CURRENT_TIMESTAMP,
          failed_login_count = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(passwordHash, tokenRow.user_id);

    // Revoke all active sessions after password reset
    db.prepare(`
      UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP
      WHERE user_id = ? AND revoked_at IS NULL
    `).run(tokenRow.user_id);

    return tokenRow.user_id;
  });

  return tx();
}

module.exports = {
  assertStrongPassword,
  hashPassword,
  verifyPassword,
  hashResetToken,
  isResetDeliveryConfigured,
  createPasswordResetToken,
  consumePasswordResetToken,
};
