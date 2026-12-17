(function () {
  'use strict';

  function getCookie(name) {
    const prefix = `${name}=`;
    const parts = document.cookie ? document.cookie.split(';') : [];
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
    return '';
  }

  function getCsrfToken() {
    return getCookie('slotsync_csrf');
  }

  async function requestAuth(path, options = {}) {
    const headers = new Headers(options.headers || {});
    const method = (options.method || 'GET').toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const csrf = getCsrfToken();
      if (csrf) headers.set('X-CSRF-Token', csrf);
    }

    let body = options.body;
    if (body && typeof body === 'object') {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(body);
    }

    const res = await fetch(`/api/auth${path}`, {
      method,
      headers,
      body,
      credentials: 'same-origin',
    });

    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    if (!res.ok) {
      const err = new Error((data && data.error) || res.statusText || 'Authentication request failed');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function getCurrentUser() {
    try {
      const data = await requestAuth('/me');
      return data.user || null;
    } catch {
      return null;
    }
  }

  async function logout() {
    try {
      await requestAuth('/logout', { method: 'POST' });
    } catch {
      // Ignore if session already expired
    }
  }

  function sanitizeLocalRedirect(target, fallback = '/index.html') {
    if (typeof target !== 'string') return fallback;
    const t = target.trim();
    if (!t.startsWith('/') || t.startsWith('//') || t.includes('\\')) return fallback;
    return t;
  }

  async function hydrateWorkspaceHeader(topbarRightSelector, sidebarSelector) {
    const user = await getCurrentUser();
    if (!user) return null;

    const topbarRight = document.querySelector(topbarRightSelector);
    if (topbarRight && !document.getElementById('workspaceUserChip')) {
      const chip = document.createElement('div');
      chip.id = 'workspaceUserChip';
      chip.className = 'nav-user-info';
      chip.style.display = 'inline-flex';
      chip.style.alignItems = 'center';
      chip.style.gap = '0.45rem';
      chip.innerHTML = `<span class="badge badge-info"></span><button type="button" class="btn btn-secondary btn-sm" id="workspaceLogoutBtn">Sign Out</button>`;
      chip.querySelector('.badge').textContent = `${user.fullName} (${user.role})`;
      topbarRight.prepend(chip);

      document.getElementById('workspaceLogoutBtn')?.addEventListener('click', async () => {
        await logout();
        window.location.href = '/login.html';
      });
    }

    if (sidebarSelector && window.SlotSyncPermissions) {
      const pageMap = {
        'index.html': 'client',
        'provider.html': 'provider',
        'reception.html': 'reception',
        'admin.html': 'admin',
        'analytics.html': 'analytics',
        'finance.html': 'finance',
        'customers.html': 'customers',
        'waitlist.html': 'waitlist',
      };
      document.querySelectorAll(`${sidebarSelector} a[href]`).forEach(link => {
        const href = (link.getAttribute('href') || '').split('/').pop();
        const key = pageMap[href];
        if (key && !window.SlotSyncPermissions.canAccessDashboard(user, key)) {
          link.style.display = 'none';
        }
      });
    }

    return user;
  }

  window.SlotSyncAuth = {
    getCookie,
    getCsrfToken,
    requestAuth,
    getCurrentUser,
    logout,
    sanitizeLocalRedirect,
    hydrateWorkspaceHeader,
  };
})();
