(function () {
  'use strict';

  function isoDate(date) {
    return date.toISOString().slice(0, 10);
  }

  function computePresetDates(preset) {
    const now = new Date();
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const start = new Date(end);

    if (preset === '7d') {
      start.setUTCDate(start.getUTCDate() - 6);
    } else if (preset === '90d') {
      start.setUTCDate(start.getUTCDate() - 89);
    } else if (preset === 'mtd') {
      start.setUTCDate(1);
    } else {
      start.setUTCDate(start.getUTCDate() - 29);
    }

    return { startDate: isoDate(start), endDate: isoDate(end) };
  }

  function escapeHtml(value) {
    const div = document.createElement('div');
    div.textContent = String(value ?? '');
    return div.innerHTML;
  }

  const defaultDates = computePresetDates('30d');
  const state = {
    preset: '30d',
    startDate: defaultDates.startDate,
    endDate: defaultDates.endDate,
    groupBy: 'day',
    providerId: '',
    serviceId: '',
    providers: [],
    services: [],
  };

  function syncInputsFromState() {
    const startInput = document.getElementById('filterStartDate');
    const endInput = document.getElementById('filterEndDate');
    const groupInput = document.getElementById('filterGroupBy');
    const providerInput = document.getElementById('filterProvider');
    const serviceInput = document.getElementById('filterService');

    if (startInput) startInput.value = state.startDate;
    if (endInput) endInput.value = state.endDate;
    if (groupInput) groupInput.value = state.groupBy;
    if (providerInput) providerInput.value = state.providerId;
    if (serviceInput) serviceInput.value = state.serviceId;

    document.querySelectorAll('#datePresetGroup [data-preset]').forEach(btn => {
      const active = btn.dataset.preset === state.preset;
      btn.classList.toggle('btn-primary', active);
      btn.classList.toggle('btn-secondary', !active);
    });

    renderAppliedSummary();
  }

  function renderAppliedSummary() {
    const summaryEl = document.getElementById('appliedFiltersSummary');
    if (!summaryEl) return;

    const providerObj = state.providers.find(p => String(p.id) === String(state.providerId));
    const serviceObj = state.services.find(s => String(s.id) === String(state.serviceId));

    const pills = [
      `Range: ${state.startDate} to ${state.endDate}`,
      `Granularity: ${state.groupBy}`,
      `Provider: ${providerObj ? providerObj.name : 'All Providers'}`,
      `Service: ${serviceObj ? serviceObj.name : 'All Services'}`,
    ];

    summaryEl.innerHTML = pills
      .map(text => `<span class="badge badge-info">${escapeHtml(text)}</span>`)
      .join('');
  }

  function populateCatalogOptions(providers = [], services = []) {
    state.providers = providers;
    state.services = services;

    const providerSelect = document.getElementById('filterProvider');
    const serviceSelect = document.getElementById('filterService');

    if (providerSelect) {
      const current = state.providerId;
      providerSelect.innerHTML = '<option value="">All Providers</option>' + providers
        .map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${escapeHtml(p.specialty)})</option>`)
        .join('');
      providerSelect.value = current;
    }

    if (serviceSelect) {
      const current = state.serviceId;
      serviceSelect.innerHTML = '<option value="">All Services</option>' + services
        .map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(s.duration_minutes)}m)</option>`)
        .join('');
      serviceSelect.value = current;
    }

    renderAppliedSummary();
  }

  function getActiveFilters() {
    return {
      startDate: state.startDate,
      endDate: state.endDate,
      groupBy: state.groupBy,
      providerId: state.providerId,
      serviceId: state.serviceId,
    };
  }

  function initFilters(onChange) {
    syncInputsFromState();

    document.querySelectorAll('#datePresetGroup [data-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.preset;
        const dates = computePresetDates(preset);
        state.preset = preset;
        state.startDate = dates.startDate;
        state.endDate = dates.endDate;
        syncInputsFromState();
        onChange(getActiveFilters());
      });
    });

    const form = document.getElementById('analyticsFiltersForm');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const start = document.getElementById('filterStartDate').value;
        const end = document.getElementById('filterEndDate').value;
        if (start && end && start > end) {
          window.SlotSyncToast?.error('End date must not be before start date.');
          return;
        }
        state.preset = 'custom';
        state.startDate = start;
        state.endDate = end;
        state.groupBy = document.getElementById('filterGroupBy').value || 'day';
        state.providerId = document.getElementById('filterProvider').value || '';
        state.serviceId = document.getElementById('filterService').value || '';
        syncInputsFromState();
        onChange(getActiveFilters());
      });
    }

    const resetBtn = document.getElementById('resetFiltersBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        const dates = computePresetDates('30d');
        state.preset = '30d';
        state.startDate = dates.startDate;
        state.endDate = dates.endDate;
        state.groupBy = 'day';
        state.providerId = '';
        state.serviceId = '';
        syncInputsFromState();
        onChange(getActiveFilters());
      });
    }
  }

  window.SlotSyncAnalyticsFilters = {
    initFilters,
    populateCatalogOptions,
    getActiveFilters,
    renderAppliedSummary,
  };
})();
