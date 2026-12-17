(function () {
  'use strict';

  let providerSearch = '';
  let providerSortBy = 'totalAppointments';
  let providerSortOrder = 'desc';
  let lastProvidersPayload = null;

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  function applyLocalFilterAndSort(providers) {
    const term = providerSearch.trim().toLowerCase();
    let list = term
      ? providers.filter(p => p.name.toLowerCase().includes(term) || p.specialty.toLowerCase().includes(term))
      : [...providers];

    list.sort((a, b) => {
      const valA = providerSortBy === 'name' ? a.name.toLowerCase() : (a[providerSortBy] ?? 0);
      const valB = providerSortBy === 'name' ? b.name.toLowerCase() : (b[providerSortBy] ?? 0);
      if (valA < valB) return providerSortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return providerSortOrder === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }

  function renderProviders(container, data) {
    if (!container) return;
    lastProvidersPayload = data;
    const allProviders = data?.providers || [];
    if (allProviders.length === 0) {
      window.SlotSyncUI.showEmpty(container, 'No providers found', 'Adjust provider filters to view performance metrics.');
      return;
    }

    const filtered = applyLocalFilterAndSort(allProviders);

    container.innerHTML = `
      <div class="analytics-grid-2">
        <div class="panel">
          <div class="panel-header">
            <h3 class="panel-title">Provider Performance Comparison</h3>
            <span class="badge badge-info">Overall Utilization: ${data.summary?.overallUtilizationPct ?? 0}%</span>
          </div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="chartProviderComparison"></canvas></div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Utilization vs Estimated Revenue</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="chartProviderUtilization"></canvas></div></div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">Provider Performance Table</h3>
          <span class="unavailable-note">Actual session duration: Unavailable (start/end timestamps not stored)</span>
        </div>
        <div class="panel-body">
          <div class="provider-controls">
            <input type="search" id="providerTableSearch" class="form-input" placeholder="Search provider or specialty..." value="${escapeHtml(providerSearch)}">
            <select id="providerTableSort" class="form-select" aria-label="Sort providers by">
              <option value="totalAppointments" ${providerSortBy === 'totalAppointments' ? 'selected' : ''}>Sort: Appointments</option>
              <option value="utilizationPct" ${providerSortBy === 'utilizationPct' ? 'selected' : ''}>Sort: Utilization %</option>
              <option value="completionRatePct" ${providerSortBy === 'completionRatePct' ? 'selected' : ''}>Sort: Completion Rate</option>
              <option value="cancellationRatePct" ${providerSortBy === 'cancellationRatePct' ? 'selected' : ''}>Sort: Cancellation Rate</option>
              <option value="estimatedRevenue" ${providerSortBy === 'estimatedRevenue' ? 'selected' : ''}>Sort: Est. Revenue</option>
              <option value="name" ${providerSortBy === 'name' ? 'selected' : ''}>Sort: Name</option>
            </select>
            <button type="button" id="providerSortOrderBtn" class="btn btn-secondary btn-sm">${providerSortOrder === 'asc' ? 'Asc ↑' : 'Desc ↓'}</button>
          </div>

          <div class="table-container">
            <table class="table">
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Specialty</th>
                  <th>Hours</th>
                  <th>Total</th>
                  <th>Completed</th>
                  <th>Cancelled</th>
                  <th>Completion</th>
                  <th>Cancellation</th>
                  <th>Utilization</th>
                  <th>Est. Revenue</th>
                  <th>Avg Scheduled</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.length === 0
                  ? '<tr><td colspan="11" class="text-center">No providers match your search.</td></tr>'
                  : filtered.map(p => `
                    <tr>
                      <td><strong>${escapeHtml(p.name)}</strong> ${p.active ? '' : '<span class="badge badge-warning">Inactive</span>'}</td>
                      <td>${escapeHtml(p.specialty)}</td>
                      <td>${escapeHtml(p.workingHours)}</td>
                      <td>${p.totalAppointments}</td>
                      <td>${p.completed}</td>
                      <td>${p.cancelled}</td>
                      <td>${p.completionRatePct}%</td>
                      <td>${p.cancellationRatePct}%</td>
                      <td>${p.utilizationPct}% <small>(${p.bookedMinutes}/${p.availableWorkingMinutes}m)</small></td>
                      <td>$${Number(p.estimatedRevenue).toFixed(2)}</td>
                      <td>${p.avgScheduledDurationMinutes} min</td>
                    </tr>
                  `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    document.getElementById('providerTableSearch')?.addEventListener('input', (e) => {
      const caret = e.target.selectionStart;
      providerSearch = e.target.value;
      renderProviders(container, lastProvidersPayload);
      const nextInput = document.getElementById('providerTableSearch');
      if (nextInput) {
        nextInput.focus();
        if (caret !== null) nextInput.setSelectionRange(caret, caret);
      }
    });
    document.getElementById('providerTableSort')?.addEventListener('change', (e) => {
      providerSortBy = e.target.value;
      renderProviders(container, lastProvidersPayload);
    });
    document.getElementById('providerSortOrderBtn')?.addEventListener('click', () => {
      providerSortOrder = providerSortOrder === 'asc' ? 'desc' : 'asc';
      renderProviders(container, lastProvidersPayload);
    });

    const charts = window.SlotSyncAnalyticsCharts;
    const colors = charts.getThemeColors();
    charts.renderChart('chartProviderComparison', {
      type: 'bar',
      data: {
        labels: filtered.map(p => p.name),
        datasets: [
          { label: 'Completed', data: filtered.map(p => p.completed), backgroundColor: colors.success },
          { label: 'Confirmed', data: filtered.map(p => p.confirmed), backgroundColor: colors.primary },
          { label: 'Cancelled', data: filtered.map(p => p.cancelled), backgroundColor: colors.danger },
        ],
      },
    });

    charts.renderChart('chartProviderUtilization', {
      type: 'bar',
      data: {
        labels: filtered.map(p => p.name),
        datasets: [
          { label: 'Utilization (%)', data: filtered.map(p => p.utilizationPct), backgroundColor: colors.primary },
        ],
      },
      options: { scales: { y: { max: 100 } } },
    });
  }

  window.SlotSyncProvidersModule = { renderProviders };
})();
