(function () {
  'use strict';

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  function renderServices(container, data) {
    if (!container) return;
    const services = data?.services || [];
    const summary = data?.summary || {};
    const trends = data?.trends || [];

    if (services.length === 0) {
      window.SlotSyncUI.showEmpty(container, 'No service metrics available');
      return;
    }

    container.innerHTML = `
      <div class="analytics-kpi-grid" style="margin-bottom:1.25rem;">
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Most Popular Service</div>
          <div class="analytics-kpi-value" style="font-size:1.15rem;">${escapeHtml(summary.mostPopularService?.name || 'None')}</div>
          <div class="analytics-kpi-meta">${summary.mostPopularService ? `${summary.mostPopularService.totalAppointments} bookings (${summary.mostPopularService.sharePct}%)` : 'No bookings in range'}</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Least Booked Service</div>
          <div class="analytics-kpi-value" style="font-size:1.15rem;">${escapeHtml(summary.leastBookedService?.name || 'None')}</div>
          <div class="analytics-kpi-meta">${summary.leastBookedService ? `${summary.leastBookedService.totalAppointments} bookings` : 'N/A'}</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Average Service Duration</div>
          <div class="analytics-kpi-value">${summary.averageServiceDurationMinutes ?? 0} min</div>
          <div class="analytics-kpi-meta">Weighted by appointment volume</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Service Est. Revenue</div>
          <div class="analytics-kpi-value">$${Number(summary.totalEstimatedRevenue || 0).toFixed(2)}</div>
          <div class="analytics-kpi-meta">Confirmed &amp; completed bookings</div>
        </article>
      </div>

      <div class="analytics-grid-2">
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Service Popularity &amp; Distribution</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="chartServicePopularity"></canvas></div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Service Demand Trends</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="chartServiceTrends"></canvas></div></div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header"><h3 class="panel-title">Service Performance Comparison</h3></div>
        <div class="panel-body">
          <div class="table-container">
            <table class="table">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Duration</th>
                  <th>Unit Price</th>
                  <th>Bookings</th>
                  <th>Share</th>
                  <th>Completed</th>
                  <th>Cancelled</th>
                  <th>Completion</th>
                  <th>Est. Revenue</th>
                </tr>
              </thead>
              <tbody>
                ${services.map(s => `
                  <tr>
                    <td><strong>${escapeHtml(s.name)}</strong></td>
                    <td>${s.durationMinutes} min</td>
                    <td>$${Number(s.unitPrice).toFixed(2)}</td>
                    <td>${s.totalAppointments}</td>
                    <td>${s.sharePct}%</td>
                    <td>${s.completed}</td>
                    <td>${s.cancelled}</td>
                    <td>${s.completionRatePct}%</td>
                    <td>$${Number(s.estimatedRevenue).toFixed(2)} (${s.revenueSharePct}%)</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const charts = window.SlotSyncAnalyticsCharts;
    charts.renderChart('chartServicePopularity', {
      type: 'doughnut',
      data: {
        labels: services.map(s => s.name),
        datasets: [{
          data: services.map(s => s.totalAppointments),
          backgroundColor: charts.palette,
        }],
      },
    });

    // Pivot trends by period and service
    const periods = [...new Set(trends.map(t => t.period))];
    const serviceNames = [...new Set(trends.map(t => t.service_name))];
    const datasets = serviceNames.map((name, idx) => ({
      label: name,
      data: periods.map(p => trends.find(t => t.period === p && t.service_name === name)?.count || 0),
      borderColor: charts.palette[idx % charts.palette.length],
      backgroundColor: charts.palette[idx % charts.palette.length],
      tension: 0.25,
    }));

    charts.renderChart('chartServiceTrends', {
      type: 'line',
      data: { labels: periods, datasets },
    });
  }

  window.SlotSyncServicesModule = { renderServices };
})();
