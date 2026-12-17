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

  async function requestFinance(path, options = {}) {
    const url = `/api/finance${path}`;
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

    const res = await fetch(url, {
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
        window.dispatchEvent(new CustomEvent('finance:auth-required', { detail: { status: res.status, message: msg } }));
      }
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    window.dispatchEvent(new CustomEvent('finance:auth-ok'));
    return data;
  }

  async function downloadCsv(path, params = {}, defaultName = 'slotsync-finance.csv') {
    const headers = {};
    if (sessionToken) {
      headers.Authorization = `Bearer ${sessionToken}`;
    }
    const res = await fetch(`/api/finance${path}${buildQuery(params)}`, {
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
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    const blob = await res.blob();
    const disp = res.headers.get('content-disposition') || '';
    const match = disp.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : defaultName;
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

  window.SlotSyncFinanceAPI = {
    setToken(t) { sessionToken = typeof t === 'string' ? t.trim() : ''; },
    getOverview: (params) => requestFinance(`/overview${buildQuery(params)}`),
    getTrends: (params) => requestFinance(`/trends${buildQuery(params)}`),
    getAnalytics: (params) => requestFinance(`/analytics${buildQuery(params)}`),
    getBillableAppointments: () => requestFinance('/billable-appointments'),

    getInvoices: (params) => requestFinance(`/invoices${buildQuery(params)}`),
    createInvoice: (body) => requestFinance('/invoices', { method: 'POST', body }),
    getInvoice: (id) => requestFinance(`/invoices/${id}`),
    updateInvoice: (id, body) => requestFinance(`/invoices/${id}`, { method: 'PATCH', body }),
    voidInvoice: (id, reason) => requestFinance(`/invoices/${id}/void`, { method: 'POST', body: { reason } }),

    getPayments: (params) => requestFinance(`/payments${buildQuery(params)}`),
    recordPayment: (body) => requestFinance('/payments', { method: 'POST', body }),
    getPayment: (id) => requestFinance(`/payments/${id}`),

    getRefunds: (params) => requestFinance(`/refunds${buildQuery(params)}`),
    createRefund: (body) => requestFinance('/refunds', { method: 'POST', body }),
    updateRefundStatus: (id, body) => requestFinance(`/refunds/${id}/status`, { method: 'PATCH', body }),

    getExpenses: (params) => requestFinance(`/expenses${buildQuery(params)}`),
    createExpense: (body) => requestFinance('/expenses', { method: 'POST', body }),
    updateExpense: (id, body) => requestFinance(`/expenses/${id}`, { method: 'PATCH', body }),
    voidExpense: (id, reason) => requestFinance(`/expenses/${id}/void`, { method: 'POST', body: { reason } }),
    getExpenseCategories: () => requestFinance('/expense-categories'),
    createExpenseCategory: (body) => requestFinance('/expense-categories', { method: 'POST', body }),
    exportExpensesCsv: (params) => downloadCsv('/expenses/export', params, 'slotsync-expenses.csv'),

    getCommissions: (params) => requestFinance(`/commissions${buildQuery(params)}`),
    getProviderCommission: (id, params) => requestFinance(`/commissions/providers/${id}${buildQuery(params)}`),
    setCommissionRule: (body) => requestFinance('/commissions/rules', { method: 'POST', body }),
    createSettlement: (body) => requestFinance('/commissions/settlements', { method: 'POST', body }),

    getCoupons: (params) => requestFinance(`/coupons${buildQuery(params)}`),
    createCoupon: (body) => requestFinance('/coupons', { method: 'POST', body }),
    updateCoupon: (id, body) => requestFinance(`/coupons/${id}`, { method: 'PATCH', body }),
    validateCoupon: (body) => requestFinance('/coupons/validate', { method: 'POST', body }),

    getReports: (params) => requestFinance(`/reports${buildQuery(params)}`),
    getProfitLoss: (params) => requestFinance(`/reports/profit-loss${buildQuery(params)}`),
    exportReportCsv: (params) => downloadCsv('/reports/export', params, 'slotsync-finance-report.csv'),

    getReconciliation: (params) => requestFinance(`/reconciliation${buildQuery(params)}`),
    saveReconciliation: (body) => requestFinance('/reconciliation', { method: 'POST', body }),
    getAuditLogs: (params) => requestFinance(`/audit-logs${buildQuery(params)}`),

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
