const ROLES_CATALOG = [
  ['CUSTOMER', 'Client portal customer with self-service appointment, support, and feedback access'],
  ['PROVIDER', 'Healthcare/service provider with access to own schedule and patient CRM notes'],
  ['RECEPTIONIST', 'Front-desk operator managing daily queue, check-ins, walk-ins, and CRM directory'],
  ['ADMIN', 'System administrator with full access including user and security governance'],
  ['ANALYTICS_MANAGER', 'Business intelligence manager with access to analytics dashboards and exports'],
  ['FINANCE_MANAGER', 'Finance manager with access to billing, payments, refunds, expenses, and reports'],
  ['CRM_MANAGER', 'Customer relationship manager with full CRM, support, feedback, and import/export access'],
];

const PERMISSIONS_CATALOG = [
  ['client:portal', 'Access client booking portal'],
  ['appointment:own', 'Book and manage own appointments'],
  ['provider:read', 'View provider schedules and stats'],
  ['provider:write', 'Update provider schedule, notes, and appointment status'],
  ['reception:read', 'View clinic reception schedule'],
  ['reception:write', 'Update queue status and book walk-ins'],
  ['admin:read', 'View admin dashboard metrics and audit logs'],
  ['admin:write', 'Manage providers, services, and clinic settings'],
  ['admin:users', 'Manage user accounts, roles, status, and sessions'],
  ['admin:security', 'View security overview and security audit logs'],
  ['analytics:read', 'View business analytics and forecasting'],
  ['analytics:export', 'Export business analytics CSV reports'],
  ['finance:read', 'View financial overview, ledgers, and reports'],
  ['finance:write', 'Create/update invoices, payments, refunds, expenses, commissions, coupons'],
  ['finance:export', 'Export financial CSV statements'],
  ['crm:read', 'View CRM overview, directory, segments, feedback, tickets, follow-ups'],
  ['crm:write', 'Create/update CRM customers, segments, tickets, follow-ups'],
  ['crm:export', 'Export CRM customer directories and reports'],
  ['crm:notes', 'View and author internal staff notes'],
  ['crm:pii', 'View customer contact information (email/phone)'],
  ['customer:self', 'View/edit own customer profile and preferences'],
  ['support:self', 'Create and view own support tickets'],
  ['feedback:self', 'Submit feedback for own completed appointments'],
];

const ROLE_PERMISSION_MAP = {
  CUSTOMER: ['client:portal', 'appointment:own', 'customer:self', 'support:self', 'feedback:self'],
  PROVIDER: ['client:portal', 'provider:read', 'provider:write', 'crm:read', 'crm:notes', 'crm:pii'],
  RECEPTIONIST: ['client:portal', 'reception:read', 'reception:write', 'crm:read', 'crm:write', 'crm:pii'],
  ANALYTICS_MANAGER: ['analytics:read', 'analytics:export'],
  FINANCE_MANAGER: ['finance:read', 'finance:write', 'finance:export'],
  CRM_MANAGER: ['crm:read', 'crm:write', 'crm:export', 'crm:notes', 'crm:pii'],
  ADMIN: PERMISSIONS_CATALOG.map(([name]) => name),
};

/**
 * Applies idempotent authentication, RBAC, session, login tracking,
 * password reset, and security audit tables to the SQLite database.
 * Preserves all existing operational records.
 *
 * @param {import('better-sqlite3').Database} targetDb
 */
function ensureAuthSchema(targetDb) {
  targetDb.pragma('foreign_keys = ON');

  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'locked')),
      provider_id INTEGER REFERENCES providers(id) ON DELETE SET NULL,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      failed_login_count INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT DEFAULT NULL,
      last_login_at TEXT DEFAULT NULL,
      password_updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_users_status
      ON users(status);

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS user_roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, role_id)
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      csrf_token TEXT NOT NULL,
      ip_address TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      expires_at TEXT NOT NULL,
      revoked_at TEXT DEFAULT NULL,
      last_seen_at TEXT DEFAULT CURRENT_TIMESTAMP,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_user_sessions_user
      ON user_sessions(user_id, revoked_at);

    CREATE INDEX IF NOT EXISTS idx_user_sessions_expires
      ON user_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS login_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ip_address TEXT DEFAULT '',
      success INTEGER NOT NULL CHECK(success IN (0, 1)),
      failure_reason TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_login_attempts_email_created
      ON login_attempts(LOWER(email), created_at DESC);

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      delivery_channel TEXT DEFAULT 'none',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_reset_tokens_user
      ON password_reset_tokens(user_id, used_at);

    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_email TEXT DEFAULT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT DEFAULT NULL,
      outcome TEXT NOT NULL DEFAULT 'success' CHECK(outcome IN ('success', 'failure', 'denied')),
      ip_address TEXT DEFAULT '',
      details TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_security_audit_created
      ON security_audit_logs(created_at DESC, action, outcome);
  `);

  const seedTx = targetDb.transaction(() => {
    const insertRole = targetDb.prepare('INSERT OR IGNORE INTO roles (name, description) VALUES (?, ?)');
    for (const [name, desc] of ROLES_CATALOG) {
      insertRole.run(name, desc);
    }

    const insertPerm = targetDb.prepare('INSERT OR IGNORE INTO permissions (name, description) VALUES (?, ?)');
    for (const [name, desc] of PERMISSIONS_CATALOG) {
      insertPerm.run(name, desc);
    }

    const getRole = targetDb.prepare('SELECT id FROM roles WHERE name = ?');
    const getPerm = targetDb.prepare('SELECT id FROM permissions WHERE name = ?');
    const insertRolePerm = targetDb.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');

    for (const [roleName, permNames] of Object.entries(ROLE_PERMISSION_MAP)) {
      const roleRow = getRole.get(roleName);
      if (!roleRow) continue;
      for (const permName of permNames) {
        const permRow = getPerm.get(permName);
        if (permRow) {
          insertRolePerm.run(roleRow.id, permRow.id);
        }
      }
    }
  });

  seedTx();
}

module.exports = {
  ROLES_CATALOG,
  PERMISSIONS_CATALOG,
  ROLE_PERMISSION_MAP,
  ensureAuthSchema,
};
