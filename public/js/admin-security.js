(function () {
  'use strict';

  const ALL_ROLES = [
    'CUSTOMER',
    'PROVIDER',
    'RECEPTIONIST',
    'ADMIN',
    'ANALYTICS_MANAGER',
    'FINANCE_MANAGER',
    'CRM_MANAGER',
  ];

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  async function loadSecurityOverview() {
    const el = document.getElementById('securityOverviewText');
    if (!el) return;
    try {
      const data = await window.SlotSyncAPI.get('/api/admin/security/overview');
      const o = data.overview;
      el.textContent = `Users: ${o.totalUsers} (${o.activeUsers} active, ${o.inactiveUsers} inactive, ${o.lockedUsers} locked) | Active Sessions: ${o.activeSessions} | Failed Logins (24h): ${o.failedLogins24h} | Denied Events (24h): ${o.deniedEvents24h}`;
    } catch {
      el.textContent = 'Security overview unavailable.';
    }
  }

  async function loadUsersTable() {
    const tbody = document.getElementById('adminUsersTableBody');
    if (!tbody) return;
    const search = document.getElementById('userSearchInput')?.value || '';
    const role = document.getElementById('userRoleFilter')?.value || 'all';
    const status = document.getElementById('userStatusFilter')?.value || 'all';
    const qs = new URLSearchParams({ search, role, status, limit: '25' });

    try {
      const data = await window.SlotSyncAPI.get(`/api/admin/users?${qs.toString()}`);
      const users = data.users || [];
      tbody.innerHTML = users.length === 0
        ? '<tr><td colspan="8" class="text-center">No user accounts found.</td></tr>'
        : users.map(u => `
          <tr>
            <td><strong>${escapeHtml(u.fullName)}</strong><br><small>${escapeHtml(u.email)}</small></td>
            <td>
              <select class="form-select" data-user-role="${u.id}" data-prev-role="${escapeHtml(u.primaryRole)}" style="width:auto;">
                ${ALL_ROLES.map(r => `<option value="${r}" ${u.primaryRole === r ? 'selected' : ''}>${r}</option>`).join('')}
              </select>
            </td>
            <td><span class="badge badge-${u.status === 'active' ? 'success' : 'danger'}">${escapeHtml(u.status)}</span></td>
            <td>${escapeHtml(u.lastLoginAt || 'Never')}</td>
            <td>${u.failedLoginCount}</td>
            <td>${u.activeSessions}</td>
            <td>${escapeHtml(u.createdAt)}</td>
            <td class="flex gap-1" style="flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-sm" data-toggle-user-status="${u.id}" data-next-status="${u.accountStatus === 'active' ? 'inactive' : 'active'}">${u.accountStatus === 'active' ? 'Deactivate' : 'Activate'}</button>
              <button type="button" class="btn btn-warning btn-sm" data-revoke-sessions="${u.id}">Revoke Sessions</button>
              <button type="button" class="btn btn-secondary btn-sm" data-user-history="${u.id}">Activity</button>
            </td>
          </tr>
        `).join('');

      tbody.querySelectorAll('[data-user-role]').forEach(sel => {
        sel.addEventListener('change', async () => {
          const userId = sel.dataset.userRole;
          const nextRole = sel.value;
          const prevRole = sel.dataset.prevRole;
          if (!window.confirm(`Confirm changing user #${userId} role to ${nextRole}?`)) {
            sel.value = prevRole;
            return;
          }
          try {
            await window.SlotSyncAPI.patch(`/api/admin/users/${userId}/role`, { role: nextRole });
            window.SlotSyncToast?.success(`Role updated to ${nextRole}`);
            await Promise.all([loadUsersTable(), loadSecurityAuditLogs(), loadSecurityOverview()]);
          } catch (err) {
            sel.value = prevRole;
            window.SlotSyncToast?.error(err.message);
          }
        });
      });

      tbody.querySelectorAll('[data-toggle-user-status]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const userId = btn.dataset.toggleUserStatus;
          const nextStatus = btn.dataset.nextStatus;
          if (!window.confirm(`Confirm setting user #${userId} status to ${nextStatus}?`)) return;
          try {
            await window.SlotSyncAPI.patch(`/api/admin/users/${userId}/status`, { status: nextStatus });
            window.SlotSyncToast?.success(`Account marked ${nextStatus}`);
            await Promise.all([loadUsersTable(), loadSecurityAuditLogs(), loadSecurityOverview()]);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });

      tbody.querySelectorAll('[data-revoke-sessions]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const userId = btn.dataset.revokeSessions;
          if (!window.confirm(`Revoke all active sessions for user #${userId}?`)) return;
          try {
            const res = await window.SlotSyncAPI.post(`/api/admin/users/${userId}/revoke-sessions`, {});
            window.SlotSyncToast?.success(`Revoked ${res.revokedCount} session(s)`);
            await Promise.all([loadUsersTable(), loadSecurityAuditLogs(), loadSecurityOverview()]);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });

      tbody.querySelectorAll('[data-user-history]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            const detail = await window.SlotSyncAPI.get(`/api/admin/users/${btn.dataset.userHistory}`);
            const logins = detail.recentLogins || [];
            const summary = logins.slice(0, 5).map(l => `${l.created_at}: ${l.success ? 'SUCCESS' : l.failure_reason} (${l.ip_address})`).join('\n');
            window.alert(`Security Activity for ${detail.user.email}\n\nRecent Logins:\n${summary || 'None'}`);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  async function loadSecurityAuditLogs() {
    const tbody = document.getElementById('securityAuditTableBody');
    if (!tbody) return;
    const search = document.getElementById('secAuditSearchInput')?.value || '';
    const outcome = document.getElementById('secAuditOutcomeFilter')?.value || 'all';
    const qs = new URLSearchParams({ search, outcome, limit: '25' });

    try {
      const data = await window.SlotSyncAPI.get(`/api/admin/security/audit-logs?${qs.toString()}`);
      const logs = data.logs || [];
      tbody.innerHTML = logs.length === 0
        ? '<tr><td colspan="6" class="text-center">No security audit logs found.</td></tr>'
        : logs.map(l => `
          <tr>
            <td>${escapeHtml(l.createdAt)}</td>
            <td>${escapeHtml(l.actorEmail || 'Anonymous')}</td>
            <td><span class="badge badge-info">${escapeHtml(l.action)}</span></td>
            <td>${escapeHtml(l.resourceType)} ${l.resourceId ? `#${escapeHtml(l.resourceId)}` : ''}</td>
            <td><span class="badge badge-${l.outcome === 'success' ? 'success' : (l.outcome === 'denied' ? 'danger' : 'warning')}">${escapeHtml(l.outcome)}</span></td>
            <td>${escapeHtml(l.details)}</td>
          </tr>
        `).join('');
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (!document.getElementById('adminSecuritySection')) return;
    loadSecurityOverview();
    loadUsersTable();
    loadSecurityAuditLogs();

    document.getElementById('refreshUsersBtn')?.addEventListener('click', () => {
      loadSecurityOverview();
      loadUsersTable();
    });
    let userSearchTimer;
    document.getElementById('userSearchInput')?.addEventListener('input', () => {
      clearTimeout(userSearchTimer);
      userSearchTimer = setTimeout(loadUsersTable, 250);
    });
    document.getElementById('userRoleFilter')?.addEventListener('change', loadUsersTable);
    document.getElementById('userStatusFilter')?.addEventListener('change', loadUsersTable);
    document.getElementById('secAuditOutcomeFilter')?.addEventListener('change', loadSecurityAuditLogs);
    document.getElementById('secAuditFilterBtn')?.addEventListener('click', loadSecurityAuditLogs);
  });
})();
