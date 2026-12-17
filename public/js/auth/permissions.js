(function () {
  'use strict';

  const DASHBOARD_ROLES = {
    client: ['CUSTOMER', 'PROVIDER', 'RECEPTIONIST', 'ADMIN'],
    provider: ['PROVIDER', 'ADMIN'],
    reception: ['RECEPTIONIST', 'ADMIN'],
    admin: ['ADMIN'],
    analytics: ['ANALYTICS_MANAGER', 'ADMIN'],
    finance: ['FINANCE_MANAGER', 'ADMIN'],
    customers: ['CRM_MANAGER', 'RECEPTIONIST', 'PROVIDER', 'ADMIN'],
    waitlist: ['RECEPTIONIST', 'CRM_MANAGER', 'ADMIN'],
  };

  function canAccessDashboard(user, dashboardId) {
    if (!user) return false;
    const allowed = DASHBOARD_ROLES[dashboardId];
    if (!allowed) return true;
    const roles = Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];
    return roles.some(r => allowed.includes(String(r).toUpperCase()));
  }

  function hasPermission(user, perm) {
    if (!user) return false;
    const roles = Array.isArray(user.roles) ? user.roles : [user.role];
    if (roles.includes('ADMIN')) return true;
    return Array.isArray(user.permissions) && user.permissions.includes(perm);
  }

  window.SlotSyncPermissions = {
    DASHBOARD_ROLES,
    canAccessDashboard,
    hasPermission,
  };
})();
