(function () {
  'use strict';

  function renderCustomers(container, data) {
    if (!container) return;
    if (!data || (data.uniqueCustomers === 0 && (data.unidentifiedBookingsCount || 0) === 0)) {
      window.SlotSyncUI.showEmpty(container, 'No customer activity in selected period');
      return;
    }

    const ltv = data.lifetimeValueEstimates || {};
    const segments = data.segmentation || [];
    const trends = data.activityTrends || [];

    container.innerHTML = `
      <div class="analytics-kpi-grid" style="margin-bottom:1.25rem;">
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Unique Customers</div>
          <div class="analytics-kpi-value">${data.uniqueCustomers}</div>
          <div class="analytics-kpi-meta">${data.unidentifiedBookingsCount || 0} anonymous/walk-in bookings</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">New vs Returning</div>
          <div class="analytics-kpi-value">${data.newCustomers} / ${data.returningCustomers}</div>
          <div class="analytics-kpi-meta">Retention rate: ${data.retentionRatePct}%</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Repeat Booking Rate</div>
          <div class="analytics-kpi-value">${data.repeatBookingRatePct}%</div>
          <div class="analytics-kpi-meta">Avg ${data.averageBookingFrequency} bookings/customer in range</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Aggregate Est. CLV</div>
          <div class="analytics-kpi-value">$${Number(ltv.totalEstimatedValue || 0).toFixed(2)}</div>
          <div class="analytics-kpi-meta">Avg: $${Number(ltv.averageEstimatedValue || 0).toFixed(2)} | Median: $${Number(ltv.medianEstimatedValue || 0).toFixed(2)} (Estimate)</div>
        </article>
      </div>

      <div class="analytics-grid-2">
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Customer Segmentation (Booking Frequency)</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap compact"><canvas id="chartCustomerSegments"></canvas></div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">New vs Returning Activity Trends</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap compact"><canvas id="chartCustomerTrends"></canvas></div></div>
        </div>
      </div>
    `;

    const charts = window.SlotSyncAnalyticsCharts;
    const colors = charts.getThemeColors();

    charts.renderChart('chartCustomerSegments', {
      type: 'doughnut',
      data: {
        labels: segments.map(s => s.segment),
        datasets: [{
          data: segments.map(s => s.count),
          backgroundColor: [colors.primary, colors.success, colors.warning],
        }],
      },
    });

    charts.renderChart('chartCustomerTrends', {
      type: 'bar',
      data: {
        labels: trends.map(t => t.period),
        datasets: [
          { label: 'New Customers', data: trends.map(t => t.newCustomers), backgroundColor: colors.primary },
          { label: 'Returning Customers', data: trends.map(t => t.returningCustomers), backgroundColor: colors.success },
        ],
      },
    });
  }

  window.SlotSyncCustomersModule = { renderCustomers };
})();
