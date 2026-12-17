(function () {
  'use strict';

  async function renderAnalyticsTab(container) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading customer intelligence & analytics...');

    try {
      const data = await window.SlotSyncCrmAPI.getAnalytics();
      const s = data.summary || {};
      const acq = data.acquisitionTrends || [];
      const inact = data.inactivityDistribution || [];
      const svcs = data.preferredServices || [];
      const provs = data.preferredProviders || [];

      const collectedText = s.actualCollectedRevenue?.available
        ? `$${Number(s.actualCollectedRevenue.amount).toFixed(2)}`
        : 'Unavailable';

      container.innerHTML = `
        <div class="crm-kpi-grid">
          <article class="crm-kpi-card"><div class="crm-kpi-label">New vs Returning</div><div class="crm-kpi-value">${s.newCustomers || 0} / ${s.returningCustomers || 0}</div><div class="crm-kpi-meta">Retention: ${s.retentionRatePct || 0}%</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Est. Booking Value (CLV)</div><div class="crm-kpi-value">$${Number(s.estimatedBookingValueTotal || 0).toFixed(2)}</div><div class="crm-kpi-meta">Avg Est. CLV: $${Number(s.averageEstimatedClv || 0).toFixed(2)}</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Actual Collected Revenue</div><div class="crm-kpi-value">${collectedText}</div><div class="crm-kpi-meta">Distinct from catalog booking estimates</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Follow-Up Completion</div><div class="crm-kpi-value">${s.followupCompletionRatePct || 0}%</div><div class="crm-kpi-meta">Repeated cancellations: ${s.customersWithRepeatedCancellations || 0}</div></article>
        </div>

        <div class="crm-grid-2">
          <div class="panel">
            <div class="panel-header"><h3 class="panel-title">Customer Acquisition Trends</h3></div>
            <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="crmChartAcquisition"></canvas></div></div>
          </div>
          <div class="panel">
            <div class="panel-header"><h3 class="panel-title">Customer Inactivity Distribution</h3></div>
            <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="crmChartInactivity"></canvas></div></div>
          </div>
        </div>

        <div class="crm-grid-2">
          <div class="panel">
            <div class="panel-header"><h3 class="panel-title">Preferred Services</h3></div>
            <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="crmChartPrefServices"></canvas></div></div>
          </div>
          <div class="panel">
            <div class="panel-header"><h3 class="panel-title">Preferred Providers</h3></div>
            <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="crmChartPrefProviders"></canvas></div></div>
          </div>
        </div>
      `;

      const charts = window.SlotSyncCrmCharts;
      const c = charts.getThemeColors();

      charts.renderChart('crmChartAcquisition', {
        type: 'line',
        data: {
          labels: acq.map(a => a.month),
          datasets: [{ label: 'New Customers', data: acq.map(a => a.count), borderColor: c.primary, tension: 0.25 }],
        },
      });

      charts.renderChart('crmChartInactivity', {
        type: 'doughnut',
        data: {
          labels: inact.map(i => i.bucket),
          datasets: [{ data: inact.map(i => i.count), backgroundColor: [c.success, c.warning, c.danger, '#64748b'] }],
        },
      });

      charts.renderChart('crmChartPrefServices', {
        type: 'bar',
        data: {
          labels: svcs.map(x => x.name),
          datasets: [{ label: 'Bookings', data: svcs.map(x => x.bookings), backgroundColor: c.primary }],
        },
      });

      charts.renderChart('crmChartPrefProviders', {
        type: 'bar',
        data: {
          labels: provs.map(x => x.name),
          datasets: [{ label: 'Bookings', data: provs.map(x => x.bookings), backgroundColor: c.success }],
        },
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderAnalyticsTab(container));
    }
  }

  window.SlotSyncCrmAnalytics = { renderAnalyticsTab };
})();
