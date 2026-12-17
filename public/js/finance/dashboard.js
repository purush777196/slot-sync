(function () {
  'use strict';

  let activeTab = 'overview';

  function initSidebar() {
    const sidebar = document.getElementById('financeSidebar');
    const toggle = document.getElementById('financeSidebarToggleBtn');
    const close = document.getElementById('financeSidebarCloseBtn');
    const backdrop = document.getElementById('financeSidebarBackdrop');

    function setOpen(open) {
      if (!sidebar || !backdrop) return;
      sidebar.classList.toggle('is-open', open);
      backdrop.hidden = !open;
      toggle?.setAttribute('aria-expanded', String(open));
    }

    toggle?.addEventListener('click', () => setOpen(true));
    close?.addEventListener('click', () => setOpen(false));
    backdrop?.addEventListener('click', () => setOpen(false));
  }

  function initThemeToggle() {
    const btn = document.getElementById('financeThemeToggle');
    const label = document.getElementById('financeThemeLabel');

    function sync() {
      const theme = localStorage.getItem('slotsync-theme') || 'light';
      const dark = theme === 'dark';
      document.documentElement.setAttribute('data-theme', theme);
      if (label) label.textContent = dark ? 'Light' : 'Dark';
      btn?.setAttribute('aria-pressed', String(dark));
    }

    sync();
    btn?.addEventListener('click', () => {
      const cur = localStorage.getItem('slotsync-theme') || 'light';
      localStorage.setItem('slotsync-theme', cur === 'dark' ? 'light' : 'dark');
      sync();
      if (activeTab === 'analytics') loadTab('analytics');
    });
  }

  async function updateHealthBadge() {
    const badge = document.getElementById('financeStatusBadge');
    if (!badge) return;
    try {
      const h = await window.SlotSyncAPI.checkHealth();
      badge.className = 'ss-status-badge is-online';
      badge.querySelector('.ss-status-text').textContent = 'API Online';
      badge.title = `SQLite ${h.database} • Uptime: ${h.uptimeSeconds}s`;
    } catch {
      badge.className = 'ss-status-badge is-offline';
      badge.querySelector('.ss-status-text').textContent = 'API Offline';
    }
  }

  function setAuthGate(visible, msg) {
    const panel = document.getElementById('financeAuthGatePanel');
    const msgEl = document.getElementById('financeAuthGateMessage');
    if (!panel) return;
    panel.classList.toggle('hidden', !visible);
    if (visible && msgEl && msg) msgEl.textContent = msg;
  }

  function switchTab(tabId) {
    activeTab = tabId;
    document.querySelectorAll('#financeTabNav [data-tab]').forEach(el => {
      el.classList.toggle('active', el.dataset.tab === tabId);
    });
    document.querySelectorAll('#financeTopTabs [data-tab]').forEach(el => {
      const isAct = el.dataset.tab === tabId;
      el.classList.toggle('active', isAct);
      el.setAttribute('aria-selected', String(isAct));
    });
    document.querySelectorAll('.tab-panel').forEach(panel => {
      const match = panel.id === `tab-${tabId}`;
      panel.hidden = !match;
      panel.classList.toggle('active', match);
    });
    loadTab(tabId);
  }

  async function loadTab(tabId) {
    const panel = document.getElementById(`tab-${tabId}`);
    if (!panel) return;
    const filters = window.SlotSyncFinanceFilters.getFilters();
    const api = window.SlotSyncFinanceAPI;

    const refreshAll = () => loadTab(activeTab);

    if (tabId === 'overview') {
      window.SlotSyncUI.showLoading(panel, 'Loading financial overview...');
      try {
        const data = await api.getOverview(filters);
        setAuthGate(false);
        const ts = document.getElementById('financeTimestampText');
        if (ts) ts.textContent = `Last updated: ${data.generatedAt || new Date().toISOString()}`;
        window.SlotSyncFinanceOverview.renderOverview(panel, data);
      } catch (err) {
        const isAuth = err.status === 401 || err.status === 403;
        setAuthGate(isAuth, err.message);
        window.SlotSyncUI.showError(panel, err.message, () => loadTab('overview'));
      }
      return;
    }

    if (tabId === 'invoices') return window.SlotSyncFinanceInvoices.renderInvoicesTab(panel, refreshAll);
    if (tabId === 'payments') return window.SlotSyncFinancePayments.renderPaymentsTab(panel, refreshAll);
    if (tabId === 'refunds') return window.SlotSyncFinanceRefunds.renderRefundsTab(panel, refreshAll);
    if (tabId === 'expenses') return window.SlotSyncFinanceExpenses.renderExpensesTab(panel, refreshAll);
    if (tabId === 'commissions') return window.SlotSyncFinanceCommissions.renderCommissionsTab(panel, refreshAll);
    if (tabId === 'coupons') return window.SlotSyncFinanceCoupons.renderCouponsTab(panel, refreshAll);
    if (tabId === 'reconciliation') return window.SlotSyncFinanceReconciliation.renderReconciliationTab(panel);
    if (tabId === 'reports') return window.SlotSyncFinanceReports.renderReportsTab(panel);

    if (tabId === 'analytics') {
      window.SlotSyncUI.showLoading(panel, 'Loading financial charts...');
      try {
        const [trends, analytics] = await Promise.all([
          api.getTrends(filters),
          api.getAnalytics(filters),
        ]);
        setAuthGate(false);
        window.SlotSyncFinanceAnalytics.renderAnalyticsTab(panel, { trends, analytics });
      } catch (err) {
        const isAuth = err.status === 401 || err.status === 403;
        setAuthGate(isAuth, err.message);
        window.SlotSyncUI.showError(panel, err.message, () => loadTab('analytics'));
      }
    }
  }

  async function initDashboard() {
    initSidebar();
    window.SlotSyncAuth?.hydrateWorkspaceHeader('.topbar-right', '#financeSidebar');
    initThemeToggle();
    updateHealthBadge();
    setInterval(updateHealthBadge, 30000);

    window.SlotSyncFinanceFilters.initFilters(() => loadTab(activeTab));

    document.querySelectorAll('[data-tab]').forEach(el => {
      el.addEventListener('click', () => switchTab(el.dataset.tab));
    });

    document.getElementById('refreshFinanceBtn')?.addEventListener('click', () => loadTab(activeTab));
    document.getElementById('printFinanceBtn')?.addEventListener('click', () => window.print());

    window.addEventListener('finance:auth-required', (e) => {
      setAuthGate(true, e.detail?.message);
    });
    window.addEventListener('finance:auth-ok', () => {
      setAuthGate(false);
    });

    document.getElementById('financeAuthForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('financeTokenInput');
      const token = input?.value?.trim() || '';
      window.SlotSyncFinanceAPI.setToken(token);
      if (input) input.value = '';
      loadTab(activeTab);
    });

    try {
      const cat = await window.SlotSyncFinanceAPI.getCatalog();
      window.SlotSyncFinanceFilters.setCatalog(cat.providers, cat.services);
    } catch {
      // Non-fatal
    }

    await loadTab('overview');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDashboard);
  } else {
    initDashboard();
  }
})();
