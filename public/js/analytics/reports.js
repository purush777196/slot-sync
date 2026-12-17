(function () {
  'use strict';

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  function renderReports(container, { filters, generatedAt }) {
    if (!container) return;
    const exportCards = [
      { type: 'summary', title: 'Executive KPI Summary (CSV)', desc: 'Exports overview KPIs, applied filter metadata, and revenue estimates.' },
      { type: 'providers', title: 'Provider Performance (CSV)', desc: 'Exports utilization, completion rates, and estimated revenue per provider.' },
      { type: 'services', title: 'Service Performance (CSV)', desc: 'Exports booking volume, duration, and estimated revenue per service.' },
      { type: 'appointments', title: 'Appointments Detail (CSV)', desc: 'Exports filtered schedule records without exposing private customer emails.' },
    ];

    container.innerHTML = `
      <div class="panel">
        <div class="panel-header">
          <div>
            <h3 class="panel-title">Export &amp; Printable Management Report</h3>
            <p class="filter-meta-text">Generated: ${escapeHtml(generatedAt || new Date().toISOString())} | Range: ${escapeHtml(filters.startDate)} to ${escapeHtml(filters.endDate)} (${escapeHtml(filters.groupBy)})</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="reportsPrintBtn">Print Management Report</button>
        </div>
        <div class="panel-body">
          <div class="report-export-grid">
            ${exportCards.map(card => `
              <article class="report-action-card">
                <div>
                  <h3>${escapeHtml(card.title)}</h3>
                  <p>${escapeHtml(card.desc)}</p>
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-export-type="${escapeHtml(card.type)}">Download CSV</button>
              </article>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    document.getElementById('reportsPrintBtn')?.addEventListener('click', () => {
      window.print();
    });

    container.querySelectorAll('[data-export-type]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const reportType = btn.dataset.exportType;
        const activeFilters = window.SlotSyncAnalyticsFilters.getActiveFilters();
        window.SlotSyncUI.setButtonLoading(btn, true, 'Exporting...');
        try {
          const filename = await window.SlotSyncAnalyticsAPI.downloadCsvReport({
            ...activeFilters,
            reportType,
          });
          window.SlotSyncToast?.success(`Downloaded ${filename}`);
        } catch (err) {
          window.SlotSyncToast?.error(err.message || 'CSV export failed');
        } finally {
          window.SlotSyncUI.setButtonLoading(btn, false);
        }
      });
    });
  }

  window.SlotSyncReportsModule = { renderReports };
})();
