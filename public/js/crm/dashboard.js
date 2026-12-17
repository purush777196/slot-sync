(function () {
  'use strict';

  let activeTab = 'overview';
  let activeProfileId = null;

  function initSidebar() {
    const sidebar = document.getElementById('crmSidebar');
    const toggle = document.getElementById('crmSidebarToggleBtn');
    const close = document.getElementById('crmSidebarCloseBtn');
    const backdrop = document.getElementById('crmSidebarBackdrop');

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
    const btn = document.getElementById('crmThemeToggle');
    const label = document.getElementById('crmThemeLabel');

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
      if (['analytics', 'segmentation', 'feedback'].includes(activeTab)) {
        loadTab(activeTab);
      }
    });
  }

  async function updateHealthBadge() {
    const badge = document.getElementById('crmStatusBadge');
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
    const panel = document.getElementById('crmAuthGatePanel');
    const msgEl = document.getElementById('crmAuthGateMessage');
    if (!panel) return;
    panel.classList.toggle('hidden', !visible);
    if (visible && msgEl && msg) msgEl.textContent = msg;
  }

  function switchTab(tabId, profileId = null) {
    activeTab = tabId;
    activeProfileId = profileId;

    const navTab = tabId === 'profile' ? 'directory' : tabId;
    document.querySelectorAll('#crmTabNav [data-tab]').forEach(el => {
      el.classList.toggle('active', el.dataset.tab === navTab);
    });
    document.querySelectorAll('#crmTopTabs [data-tab]').forEach(el => {
      const isAct = el.dataset.tab === navTab;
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

    const openProfile = (cid) => switchTab('profile', cid);
    const backToDir = () => switchTab('directory');
    const refreshOverviewIfNeeded = () => {
      if (activeTab === 'overview') loadTab('overview');
    };

    if (tabId === 'overview') {
      window.SlotSyncUI.showLoading(panel, 'Loading CRM overview...');
      try {
        const data = await window.SlotSyncCrmAPI.getOverview();
        window.SlotSyncCrmOverview.renderOverview(panel, data);
      } catch (err) {
        window.SlotSyncUI.showError(panel, err.message, () => loadTab('overview'));
      }
      return;
    }

    if (tabId === 'directory') {
      return window.SlotSyncCrmDirectory.renderDirectory(panel, {
        onOpenProfile: openProfile,
        onRefreshOverview: refreshOverviewIfNeeded,
      });
    }
    if (tabId === 'profile' && activeProfileId) {
      return window.SlotSyncCrmProfile.renderCustomerProfile(panel, activeProfileId, backToDir);
    }
    if (tabId === 'segmentation') return window.SlotSyncCrmSegmentation.renderSegmentationTab(panel, openProfile);
    if (tabId === 'feedback') return window.SlotSyncCrmFeedback.renderFeedbackTab(panel, refreshOverviewIfNeeded);
    if (tabId === 'support') return window.SlotSyncCrmSupport.renderSupportTab(panel, refreshOverviewIfNeeded);
    if (tabId === 'followups') return window.SlotSyncCrmFollowups.renderFollowupsTab(panel, refreshOverviewIfNeeded);
    if (tabId === 'communications') return window.SlotSyncCrmCommunications.renderCommunicationsTab(panel);
    if (tabId === 'analytics') return window.SlotSyncCrmAnalytics.renderAnalyticsTab(panel);
    if (tabId === 'recommendations') return window.SlotSyncCrmRecommendations.renderRecommendationsTab(panel);
    if (tabId === 'importExport') return window.SlotSyncCrmImportExport.renderImportExportTab(panel, refreshOverviewIfNeeded);
  }

  async function initDashboard() {
    initSidebar();
    window.SlotSyncAuth?.hydrateWorkspaceHeader('.topbar-right', '#crmSidebar');
    initThemeToggle();
    updateHealthBadge();
    setInterval(updateHealthBadge, 30000);

    window.addEventListener('crm:auth-required', (e) => {
      setAuthGate(true, e.detail?.message);
    });
    window.addEventListener('crm:auth-ok', () => {
      setAuthGate(false);
    });

    document.querySelectorAll('[data-tab]').forEach(el => {
      el.addEventListener('click', () => switchTab(el.dataset.tab));
    });

    document.getElementById('refreshCrmBtn')?.addEventListener('click', () => loadTab(activeTab));

    document.getElementById('crmAuthForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('crmTokenInput');
      const token = input?.value?.trim() || '';
      window.SlotSyncCrmAPI.setToken(token);
      if (input) input.value = '';
      loadTab(activeTab);
    });

    try {
      const cat = await window.SlotSyncCrmAPI.getCatalog();
      window.SlotSyncCrmFilters.setCatalog(cat);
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
