(function () {
  'use strict';

  function isoDate(d) {
    return d.toISOString().slice(0, 10);
  }

  function computePreset(preset) {
    const now = new Date();
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const start = new Date(end);
    if (preset === '7d') start.setUTCDate(start.getUTCDate() - 6);
    else if (preset === '90d') start.setUTCDate(start.getUTCDate() - 89);
    else if (preset === 'mtd') start.setUTCDate(1);
    else start.setUTCDate(start.getUTCDate() - 29);
    return { startDate: isoDate(start), endDate: isoDate(end) };
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  const init = computePreset('30d');
  const state = {
    preset: '30d',
    startDate: init.startDate,
    endDate: init.endDate,
    groupBy: 'day',
    providers: [],
    services: [],
  };

  function syncUi() {
    const startEl = document.getElementById('finStartDate');
    const endEl = document.getElementById('finEndDate');
    const groupEl = document.getElementById('finGroupBy');
    if (startEl) startEl.value = state.startDate;
    if (endEl) endEl.value = state.endDate;
    if (groupEl) groupEl.value = state.groupBy;

    document.querySelectorAll('#financePresetGroup [data-preset]').forEach(btn => {
      const active = btn.dataset.preset === state.preset;
      btn.classList.toggle('btn-primary', active);
      btn.classList.toggle('btn-secondary', !active);
    });

    const summary = document.getElementById('finAppliedSummary');
    if (summary) {
      summary.innerHTML = [
        `Window: ${state.startDate} to ${state.endDate}`,
        `Trend Granularity: ${state.groupBy}`,
      ].map(s => `<span class="badge badge-info">${escapeHtml(s)}</span>`).join('');
    }
  }

  function initFilters(onChange) {
    syncUi();

    document.querySelectorAll('#financePresetGroup [data-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.preset;
        const dates = computePreset(preset);
        state.preset = preset;
        state.startDate = dates.startDate;
        state.endDate = dates.endDate;
        syncUi();
        onChange(getFilters());
      });
    });

    document.getElementById('financeFiltersForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const s = document.getElementById('finStartDate').value;
      const en = document.getElementById('finEndDate').value;
      if (s && en && s > en) {
        window.SlotSyncToast?.error('End date must not be before start date.');
        return;
      }
      state.preset = 'custom';
      state.startDate = s;
      state.endDate = en;
      state.groupBy = document.getElementById('finGroupBy').value || 'day';
      syncUi();
      onChange(getFilters());
    });

    document.getElementById('finResetFiltersBtn')?.addEventListener('click', () => {
      const dates = computePreset('30d');
      state.preset = '30d';
      state.startDate = dates.startDate;
      state.endDate = dates.endDate;
      state.groupBy = 'day';
      syncUi();
      onChange(getFilters());
    });
  }

  function getFilters() {
    return {
      startDate: state.startDate,
      endDate: state.endDate,
      groupBy: state.groupBy,
    };
  }

  function setCatalog(providers, services) {
    state.providers = providers || [];
    state.services = services || [];
  }

  function getCatalog() {
    return { providers: state.providers, services: state.services };
  }

  window.SlotSyncFinanceFilters = {
    initFilters,
    getFilters,
    setCatalog,
    getCatalog,
  };
})();
