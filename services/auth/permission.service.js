const DASHBOARD_ACCESS_MAP = {
  'index.html': ['CUSTOMER', 'PROVIDER', 'RECEPTIONIST', 'ADMIN'],
  'provider.html': ['PROVIDER', 'ADMIN'],
  'reception.html': ['RECEPTIONIST', 'ADMIN'],
  'admin.html': ['ADMIN'],
  'analytics.html': ['ANALYTICS_MANAGER', 'ADMIN'],
  'finance.html': ['FINANCE_MANAGER', 'ADMIN'],
  'customers.html': ['CRM_MANAGER', 'RECEPTIONIST', 'PROVIDER', 'ADMIN'],
  'waitlist.html': ['RECEPTIONIST', 'CRM_MANAGER', 'ADMIN'],
};

const ROLE_DEFAULT_DASHBOARD = {
  CUSTOMER: '/index.html',
  PROVIDER: '/provider.html',
  RECEPTIONIST: '/reception.html',
  ADMIN: '/admin.html',
  ANALYTICS_MANAGER: '/analytics.html',
  FINANCE_MANAGER: '/finance.html',
  CRM_MANAGER: '/customers.html',
};

function getUserRolesAndPermissions(db, userId) {
  const roleRows = db.prepare(`
    SELECT r.name
    FROM user_roles ur
    JOIN roles r ON ur.role_id = r.id
    WHERE ur.user_id = ?
    ORDER BY r.id ASC
  `).all(userId);

  const permRows = db.prepare(`
    SELECT DISTINCT p.name
    FROM user_roles ur
    JOIN role_permissions rp ON ur.role_id = rp.role_id
    JOIN permissions p ON rp.permission_id = p.id
    WHERE ur.user_id = ?
  `).all(userId);

  const roles = roleRows.map(r => r.name);
  const permissions = permRows.map(p => p.name);
  return {
    primaryRole: roles[0] || 'CUSTOMER',
    roles,
    permissions,
  };
}

function getDefaultDashboardForRoles(roles = []) {
  for (const r of roles) {
    if (ROLE_DEFAULT_DASHBOARD[r]) return ROLE_DEFAULT_DASHBOARD[r];
  }
  return '/index.html';
}

function canRolesAccessDashboard(roles = [], pageName) {
  const allowed = DASHBOARD_ACCESS_MAP[pageName];
  if (!allowed) return true;
  return roles.some(r => allowed.includes(r));
}

module.exports = {
  DASHBOARD_ACCESS_MAP,
  ROLE_DEFAULT_DASHBOARD,
  getUserRolesAndPermissions,
  getDefaultDashboardForRoles,
  canRolesAccessDashboard,
};
