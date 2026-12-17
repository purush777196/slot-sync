(function () {
  'use strict';

  function initSidebar() {
    const sidebar = document.getElementById('analyticsSidebar');
    const toggleBtn = document.getElementById('sidebarToggleBtn');
    const closeBtn = document.getElementById('sidebarCloseBtn');
    const backdrop = document.getElementById('sidebarBackdrop');

    function setOpen(isOpen) {
      if (!sidebar || !backdrop) return;
      sidebar.classList.toggle('is-open', isOpen);
      backdrop.hidden = !isOpen;
      toggleBtn?.setAttribute('aria-expanded', String(isOpen));
    }

    toggleBtn?.addEventListener('click', () => setOpen(true));
    closeBtn?.addEventListener('click', () => setOpen(false));
    backdrop?.addEventListener('click', () => setOpen(false));

    document.querySelectorAll('.sidebar-link[data-section]').forEach(link => {
      link.addEventListener('click', () => {
        document.querySelectorAll('.sidebar-link[data-section]').forEach(l => l.classList.remove('active'));
        link.classList.add('active');
        setOpen(false);
      });
    });
  }

  function initThemeToggle(onThemeChanged) {
    const btn = document.getElementById('analyticsThemeToggle');
    const label = document.getElementById('themeToggleLabel');

    function syncLabel() {
      const current = localStorage.getItem('slotsync-theme') || 'light';
      const isDark = current === 'dark';
      document.documentElement.setAttribute('data-theme', current);
      if (label) label.textContent = isDark ? 'Light' : 'Dark';
      btn?.setAttribute('aria-pressed', String(isDark));
    }

    syncLabel();
    btn?.addEventListener('click', () => {
      const current = localStorage.getItem('slotsync-theme') || 'light';
      const next = current === 'dark' ? 'light' : 'dark';
      localStorage.setItem('slotsync-theme', next);
      syncLabel();
      onThemeChanged?.();
    });
  }

  async function updateHealthBadge() {
    const badge = document.getElementById('analyticsStatusBadge');
    if (!badge) return;
    try {
      const health = await window.SlotSyncAPI.checkHealth();
      if (health && health.status === 'ok') {
        badge.className = 'ss-status-badge is-online';
        badge.title = `SQLite ${health.database} • Uptime: ${health.uptimeSeconds}s`;
        badge.querySelector('.ss-status-text').textContent = 'API Online';
      } else {
        throw new Error('Unexpected health payload');
      }
    } catch {
      badge.className = 'ss-status-badge is-offline';
      badge.title = 'Server unreachable';
      badge.querySelector('.ss-status-text').textContent = 'API Offline';
    }
  }

  function setAuthGateVisible(visible, message) {
    const panel = document.getElementById('authGatePanel');
    const msgEl = document.getElementById('authGateMessage');
    if (!panel) return;
    panel.classList.toggle('hidden', !visible);
    if (visible && msgEl && message) {
      msgEl.textContent = message;
    }
  }

  const sectionContainers = [
    { id: 'overviewContainer', label: 'overview metrics' },
    { id: 'appointmentsContainer', label: 'appointment analytics' },
    { id: 'providersContainer', label: 'provider performance' },
    { id: 'servicesContainer', label: 'service analytics' },
    { id: 'customersContainer', label: 'customer intelligence' },
    { id: 'operationsContainer', label: 'operational analytics' },
    { id: 'forecastingContainer', label: 'forecasting & insights' },
    { id: 'reportsContainer', label: 'reporting controls' },
  ];

  let lastLoadedBundle = null;

  function renderBundle(bundle, filters) {
    lastLoadedBundle = { bundle, filters };
    window.SlotSyncOverviewModule.renderOverview(document.getElementById('overviewContainer'), bundle.overview);
    window.SlotSyncAppointmentsModule.renderAppointments(document.getElementById('appointmentsContainer'), {
      trends: bundle.trends,
      statusDist: bundle.statusDist,
      peakData: bundle.peakData,
    });
    window.SlotSyncProvidersModule.renderProviders(document.getElementById('providersContainer'), bundle.providers);
    window.SlotSyncServicesModule.renderServices(document.getElementById('servicesContainer'), bundle.services);
    window.SlotSyncCustomersModule.renderCustomers(document.getElementById('customersContainer'), bundle.customers);
    window.SlotSyncOperationsModule.renderOperations(document.getElementById('operationsContainer'), {
      utilization: bundle.utilization,
      cancellations: bundle.cancellations,
      waitlist: bundle.waitlist,
    });
    window.SlotSyncForecastingModule.renderForecasting(document.getElementById('forecastingContainer'), {
      forecast: bundle.forecast,
      insights: bundle.insights,
    });
    window.SlotSyncReportsModule.renderReports(document.getElementById('reportsContainer'), {
      filters,
      generatedAt: bundle.generatedAt,
    });
  }

  async function loadDashboard() {
    const filters = window.SlotSyncAnalyticsFilters.getActiveFilters();
    const api = window.SlotSyncAnalyticsAPI;
    const refreshBtn = document.getElementById('refreshAnalyticsBtn');

    sectionContainers.forEach(s => {
      window.SlotSyncUI.showLoading(document.getElementById(s.id), `Loading ${s.label}...`);
    });
    if (refreshBtn) window.SlotSyncUI.setButtonLoading(refreshBtn, true, 'Refreshing...');

    try {
      const [
        overview,
        trends,
        statusDist,
        providers,
        services,
        customers,
        peakData,
        utilization,
        cancellations,
        waitlist,
        forecast,
        insights,
      ] = await Promise.all([
        api.fetchOverview(filters),
        api.fetchAppointmentTrends(filters),
        api.fetchStatusDistribution(filters),
        api.fetchProviders(filters),
        api.fetchServices(filters),
        api.fetchCustomers(filters),
        api.fetchPeakHours(filters),
        api.fetchUtilization(filters),
        api.fetchCancellations(filters),
        api.fetchWaitlist(filters),
        api.fetchForecast(filters),
        api.fetchInsights(filters),
      ]);

      setAuthGateVisible(false);
      const generatedAt = overview?.meta?.generatedAt || new Date().toISOString();
      const tsEl = document.getElementById('reportTimestampText');
      if (tsEl) tsEl.textContent = `Report timestamp: ${generatedAt}`;

      renderBundle({
        overview,
        trends,
        statusDist,
        providers,
        services,
        customers,
        peakData,
        utilization,
        cancellations,
        waitlist,
        forecast,
        insights,
        generatedAt,
      }, filters);
    } catch (err) {
      const isAuthErr = err.status === 401 || err.status === 403;
      setAuthGateVisible(isAuthErr, err.message);

      const tsEl = document.getElementById('reportTimestampText');
      if (tsEl) tsEl.textContent = isAuthErr ? 'Report timestamp: Authorization required' : 'Report timestamp: Load failed';

      sectionContainers.forEach(s => {
        window.SlotSyncUI.showError(
          document.getElementById(s.id),
          err.message || `Failed to load ${s.label}`,
          loadDashboard
        );
      });
    } finally {
      if (refreshBtn) window.SlotSyncUI.setButtonLoading(refreshBtn, false);
    }
  }

  async function initDashboard() {
    initSidebar();
    window.SlotSyncAuth?.hydrateWorkspaceHeader('.topbar-right', '#analyticsSidebar');
    initThemeToggle(() => {
      if (lastLoadedBundle) {
        renderBundle(lastLoadedBundle.bundle, lastLoadedBundle.filters);
      }
    });

    updateHealthBadge();
    setInterval(updateHealthBadge, 30000);

    window.SlotSyncAnalyticsFilters.initFilters(() => {
      loadDashboard();
    });

    document.getElementById('refreshAnalyticsBtn')?.addEventListener('click', () => {
      loadDashboard();
    });

    document.getElementById('printReportBtn')?.addEventListener('click', () => {
      window.print();
    });

    document.getElementById('analyticsAuthForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('analyticsTokenInput');
      const token = input?.value?.trim() || '';
      window.SlotSyncAnalyticsAPI.setToken(token);
      if (input) input.value = '';
      loadDashboard();
    });

    try {
      const catalog = await window.SlotSyncAnalyticsAPI.fetchCatalogOptions();
      window.SlotSyncAnalyticsFilters.populateCatalogOptions(catalog.providers, catalog.services);
    } catch {
      // Non-fatal if catalog dropdowns fail to prefill
    }

    await loadDashboard();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDashboard);
  } else {
    initDashboard();
  }
})();
