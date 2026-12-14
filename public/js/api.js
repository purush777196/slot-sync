(function () {
  'use strict';

  const API_BASE = '';

  async function request(path, options = {}) {
    const url = `${API_BASE}${path}`;
    const headers = new Headers(options.headers || {});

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
        const message = (data && data.error) || response.statusText || 'Request failed';
        const error = new Error(message);
        error.status = response.status;
        error.data = data;
        throw error;
      }

      return data;
    } catch (err) {
      if (err.status) {
        throw err;
      }
      const error = new Error(err.message || 'Network error');
      error.status = 0;
      throw error;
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