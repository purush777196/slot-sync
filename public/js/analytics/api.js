(function () {
  'use strict';

  let sessionToken = '';

  function buildQueryString(params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        search.set(key, String(value));
      }
    });
    const qs = search.toString();
    return qs ? `?${qs}` : '';
  }

  async function requestAnalytics(endpoint, params = {}) {
    const url = `/api/analytics${endpoint}${buildQueryString(params)}`;
    const headers = {};
    if (sessionToken) {
      headers.Authorization = `Bearer ${sessionToken}`;
    }

    if (window.SlotSyncAPI && typeof window.SlotSyncAPI.get === 'function' && !sessionToken) {
      return window.SlotSyncAPI.get(url);
    }

    const response = await fetch(url, {
      method: 'GET',
      headers,
      credentials: 'same-origin',
    });

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      const error = new Error((data && data.error) || response.statusText || 'Request failed');
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return data;
  }

  async function downloadCsvReport(params = {}) {
    const url = `/api/analytics/export${buildQueryString(params)}`;
    const headers = {};
    if (sessionToken) {
      headers.Authorization = `Bearer ${sessionToken}`;
    }

    const response = await fetch(url, {
      method: 'GET',
      headers,
      credentials: 'same-origin',
    });

    if (!response.ok) {
      let msg = 'CSV export failed';
      try {
        const errBody = await response.json();
        msg = errBody.error || msg;
      } catch {
        // ignore parse failure
      }
      const err = new Error(msg);
      err.status = response.status;
      throw err;
    }

    const blob = await response.blob();
    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : 'slotsync-analytics-report.csv';

    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
    return filename;
  }

  window.SlotSyncAnalyticsAPI = {
    setToken(token) {
      sessionToken = typeof token === 'string' ? token.trim() : '';
    },
    hasToken() {
      return Boolean(sessionToken);
    },
    fetchOverview: (filters) => requestAnalytics('/overview', filters),
    fetchAppointmentTrends: (filters) => requestAnalytics('/appointment-trends', filters),
    fetchStatusDistribution: (filters) => requestAnalytics('/status-distribution', filters),
    fetchProviders: (filters) => requestAnalytics('/providers', filters),
    fetchServices: (filters) => requestAnalytics('/services', filters),
    fetchCustomers: (filters) => requestAnalytics('/customers', filters),
    fetchPeakHours: (filters) => requestAnalytics('/peak-hours', filters),
    fetchUtilization: (filters) => requestAnalytics('/utilization', filters),
    fetchCancellations: (filters) => requestAnalytics('/cancellations', filters),
    fetchWaitlist: (filters) => requestAnalytics('/waitlist', filters),
    fetchForecast: (filters) => requestAnalytics('/forecast', filters),
    fetchInsights: (filters) => requestAnalytics('/insights', filters),
    downloadCsvReport,
    async fetchCatalogOptions() {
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
