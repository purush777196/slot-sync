(function () {
  'use strict';

  let sessionToken = '';

  function buildQuery(params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        search.set(k, String(v));
      }
    });
    const qs = search.toString();
    return qs ? `?${qs}` : '';
  }

  function getCookie(name) {
    const prefix = `${name}=`;
    const parts = document.cookie ? document.cookie.split(';') : [];
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
    }
    return '';
  }

  async function requestCrm(path, options = {}) {
    const headers = new Headers(options.headers || {});
    const method = (options.method || 'GET').toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const csrf = getCookie('slotsync_csrf');
      if (csrf && !headers.has('X-CSRF-Token')) headers.set('X-CSRF-Token', csrf);
    }
    if (sessionToken) {
      headers.set('Authorization', `Bearer ${sessionToken}`);
    }
    let body = options.body;
    if (body && typeof body === 'object' && !(body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(body);
    }

    const res = await fetch(`/api/crm${path}`, {
      method: options.method || 'GET',
      headers,
      body,
      credentials: 'same-origin',
    });

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();
    if (!res.ok) {
      const msg = (data && data.error) || res.statusText || 'Request failed';
      if (res.status === 401 || res.status === 403) {
        window.dispatchEvent(new CustomEvent('crm:auth-required', { detail: { status: res.status, message: msg } }));
      }
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    window.dispatchEvent(new CustomEvent('crm:auth-ok'));
    return data;
  }

  async function downloadCsv(path, params = {}, defaultName = 'slotsync-crm.csv') {
    const headers = {};
    if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
    const res = await fetch(`/api/crm${path}${buildQuery(params)}`, {
      method: 'GET',
      headers,
      credentials: 'same-origin',
    });
    if (!res.ok) {
      let msg = 'CSV export failed';
      try {
        const j = await res.json();
        msg = j.error || msg;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const disp = res.headers.get('content-disposition') || '';
    const m = disp.match(/filename="([^"]+)"/);
    const filename = m ? m[1] : defaultName;
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objUrl);
    return filename;
  }

  window.SlotSyncCrmAPI = {
    setToken(t) { sessionToken = typeof t === 'string' ? t.trim() : ''; },
    getOverview: () => requestCrm('/overview'),
    getCustomers: (params) => requestCrm(`/customers${buildQuery(params)}`),
    createCustomer: (body) => requestCrm('/customers', { method: 'POST', body }),
    getCustomer: (id) => requestCrm(`/customers/${id}`),
    updateCustomer: (id, body) => requestCrm(`/customers/${id}`, { method: 'PATCH', body }),
    archiveCustomer: (id) => requestCrm(`/customers/${id}/archive`, { method: 'POST' }),
    restoreCustomer: (id) => requestCrm(`/customers/${id}/restore`, { method: 'POST' }),

    getCustomerAppointments: (id, params) => requestCrm(`/customers/${id}/appointments${buildQuery(params)}`),
    getCustomerTimeline: (id, params) => requestCrm(`/customers/${id}/timeline${buildQuery(params)}`),
    getCustomerPreferences: (id) => requestCrm(`/customers/${id}/preferences`),
    updateCustomerPreferences: (id, body) => requestCrm(`/customers/${id}/preferences`, { method: 'PATCH', body }),

    getSegments: () => requestCrm('/segments'),
    createSegment: (body) => requestCrm('/segments', { method: 'POST', body }),
    updateSegment: (id, body) => requestCrm(`/segments/${id}`, { method: 'PATCH', body }),
    getSegmentCustomers: (id, params) => requestCrm(`/segments/${id}/customers${buildQuery(params)}`),

    getFeedback: (params) => requestCrm(`/feedback${buildQuery(params)}`),
    submitFeedback: (body) => requestCrm('/feedback', { method: 'POST', body }),
    updateFeedbackStatus: (id, status) => requestCrm(`/feedback/${id}/status`, { method: 'PATCH', body: { status } }),
    respondToFeedback: (id, response) => requestCrm(`/feedback/${id}/respond`, { method: 'POST', body: { response } }),

    getTickets: (params) => requestCrm(`/tickets${buildQuery(params)}`),
    createTicket: (body) => requestCrm('/tickets', { method: 'POST', body }),
    getTicket: (id) => requestCrm(`/tickets/${id}`),
    updateTicketStatus: (id, body) => requestCrm(`/tickets/${id}/status`, { method: 'PATCH', body }),
    assignTicket: (id, assignedTo) => requestCrm(`/tickets/${id}/assign`, { method: 'PATCH', body: { assignedTo } }),
    addTicketMessage: (id, body) => requestCrm(`/tickets/${id}/messages`, { method: 'POST', body }),

    getFollowups: (params) => requestCrm(`/followups${buildQuery(params)}`),
    createFollowup: (body) => requestCrm('/followups', { method: 'POST', body }),
    updateFollowup: (id, body) => requestCrm(`/followups/${id}`, { method: 'PATCH', body }),
    completeFollowup: (id, outcome) => requestCrm(`/followups/${id}/complete`, { method: 'POST', body: { outcome } }),

    getCustomerNotes: (id) => requestCrm(`/customers/${id}/notes`),
    createCustomerNote: (id, body) => requestCrm(`/customers/${id}/notes`, { method: 'POST', body }),
    updateCustomerNote: (id, noteId, body) => requestCrm(`/customers/${id}/notes/${noteId}`, { method: 'PATCH', body }),
    getTags: () => requestCrm('/tags'),
    createTag: (body) => requestCrm('/tags', { method: 'POST', body }),
    assignCustomerTag: (id, tagId) => requestCrm(`/customers/${id}/tags`, { method: 'POST', body: { tagId } }),
    removeCustomerTag: (id, tagId) => requestCrm(`/customers/${id}/tags/${tagId}`, { method: 'DELETE' }),

    getCommunications: (params) => requestCrm(`/communications${buildQuery(params)}`),
    logCommunication: (body) => requestCrm('/communications', { method: 'POST', body }),

    getAnalytics: (params) => requestCrm(`/analytics${buildQuery(params)}`),
    getRecommendations: (params) => requestCrm(`/recommendations${buildQuery(params)}`),
    dismissRecommendation: (body) => requestCrm('/recommendations/dismiss', { method: 'POST', body }),

    exportCsv: (params) => downloadCsv('/export', params, 'slotsync-crm.csv'),
    downloadImportTemplate: () => downloadCsv('/import/template', {}, 'slotsync-customer-import-template.csv'),
    getImportHistory: () => requestCrm('/import/history'),
    previewImport: (body) => requestCrm('/import/preview', { method: 'POST', body }),
    executeImport: (body) => requestCrm('/import/execute', { method: 'POST', body }),

    async getCatalog() {
      const [providersRes, servicesRes] = await Promise.all([
        window.SlotSyncAPI.get('/api/providers'),
        window.SlotSyncAPI.get('/api/services'),
      ]);
      return {
        providers: providersRes.providers || [],
        services: servicesRes.services || [],
      };
    },
  };
})();
