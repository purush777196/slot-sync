(function () {
  'use strict';

  const API_BASE = '';
  const REQUEST_TIMEOUT_MS = 10_000;

  function getCookieValue(name) {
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

  async function request(path, options = {}) {
    const url = `${API_BASE}${path}`;
    const headers = new Headers(options.headers || {});
    const method = (options.method || 'GET').toUpperCase();

    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const csrf = getCookieValue('slotsync_csrf');
      if (csrf && !headers.has('X-CSRF-Token')) {
        headers.set('X-CSRF-Token', csrf);
      }
    }

    if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
      options.body = JSON.stringify(options.body);
    }

    const fetchOptions = {
      method: options.method || 'GET',
      headers,
      credentials: 'same-origin',
      ...options,
    };
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    fetchOptions.signal = controller.signal;

    if (options.body) {
      fetchOptions.body = options.body;
    }

    try {
      const response = await fetch(url, fetchOptions);

      if (response.status === 204) {
        return null;
      }

      let data;
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        data = await response.json();
      } else {
        data = await response.text();
      }

      if (!response.ok) {
        if (response.status === 401 && !path.startsWith('/api/auth/') && path !== '/api/health') {
          const current = window.location.pathname || '/index.html';
          if (!current.endsWith('/login.html') && !current.endsWith('/register.html')) {
            window.location.href = `/login.html?next=${encodeURIComponent(current)}`;
          }
        }
        const message = (data && data.error) || response.statusText || 'Request failed';
        const error = new Error(message);
        error.status = response.status;
        error.data = data;
        throw error;
      }

      return data;
    } catch (err) {
      if (timedOut) {
        const error = new Error('Request timed out');
        error.status = 408;
        throw error;
      }
      if (err.status) {
        throw err;
      }
      const error = new Error(err.message || 'Network error');
      error.status = 0;
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  const SlotSyncAPI = {
    get(path) {
      return request(path, { method: 'GET' });
    },

    post(path, body) {
      return request(path, { method: 'POST', body });
    },

    put(path, body) {
      return request(path, { method: 'PUT', body });
    },

    patch(path, body) {
      return request(path, { method: 'PATCH', body });
    },

    del(path) {
      return request(path, { method: 'DELETE' });
    },

    async checkHealth() {
      return this.get('/api/health');
    },
  };

  window.SlotSyncAPI = SlotSyncAPI;
})();
