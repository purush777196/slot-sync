(function () {
  'use strict';

  function renderAnalyticsTab(container, { trends, analytics }) {
    if (!container) return;
    if (!trends || !analytics) {
      window.SlotSyncUI.showEmpty(container, 'No financial analytics data available');
      return;
    }

    const series = trends.series || [];
    const byProvider = analytics.revenueByProvider || [];
    const byService = analytics.revenueByService || [];
    const methods = analytics.paymentMethods || [];
    const expCats = analytics.expenseCategories || [];
    const aging = analytics.invoiceAging || [];
    const commissions = analytics.providerCommissions || [];

    container.innerHTML = `
      <div class="finance-grid-2">
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Revenue vs Expenses &amp; Net Income (${trends.groupBy})</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="finChartRevVsExp"></canvas></div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Payment Method Distribution</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="finChartMethods"></canvas></div></div>
        </div>
      </div>

      <div class="finance-grid-2">
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Revenue by Provider (Collected vs Invoiced)</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="finChartByProvider"></canvas></div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Revenue by Service</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="finChartByService"></canvas></div></div>
        </div>
      </div>

      <div class="finance-grid-2">
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Expense Category Distribution</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="finChartExpenseCats"></canvas></div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Outstanding Invoice Aging</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="finChartAging"></canvas></div></div>
        </div>
      </div>

      <div class="finance-grid-2">
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Provider Commission Comparison</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="finChartCommissions"></canvas></div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Refund Trends</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="finChartRefunds"></canvas></div></div>
        </div>
      </div>
    `;

    const charts = window.SlotSyncFinanceCharts;
    const c = charts.getThemeColors();

    charts.renderChart('finChartRevVsExp', {
      type: 'line',
      data: {
        labels: series.map(s => s.period),
        datasets: [
          { label: 'Net Revenue ($)', data: series.map(s => s.netRevenue), borderColor: c.primary, tension: 0.25 },
          { label: 'Expenses ($)', data: series.map(s => s.expenses), borderColor: c.danger, tension: 0.25 },
          { label: 'Net Income ($)', data: series.map(s => s.netIncome), borderColor: c.success, tension: 0.25 },
        ],
      },
    });

    charts.renderChart('finChartMethods', {
      type: 'doughnut',
      data: {
        labels: methods.map(m => m.method),
        datasets: [{ data: methods.map(m => m.total), backgroundColor: charts.palette }],
      },
    });

    charts.renderChart('finChartByProvider', {
      type: 'bar',
      data: {
        labels: byProvider.map(p => p.providerName),
        datasets: [
          { label: 'Collected ($)', data: byProvider.map(p => p.collected), backgroundColor: c.success },
          { label: 'Invoiced ($)', data: byProvider.map(p => p.invoiced), backgroundColor: c.primary },
        ],
      },
    });

    charts.renderChart('finChartByService', {
      type: 'bar',
      data: {
        labels: byService.map(s => s.serviceName),
        datasets: [{ label: 'Invoiced ($)', data: byService.map(s => s.invoiced), backgroundColor: c.primary }],
      },
    });

    charts.renderChart('finChartExpenseCats', {
      type: 'doughnut',
      data: {
        labels: expCats.map(e => e.categoryName),
        datasets: [{ data: expCats.map(e => e.total), backgroundColor: charts.palette }],
      },
    });

    charts.renderChart('finChartAging', {
      type: 'bar',
      data: {
        labels: aging.map(a => a.bucket),
        datasets: [{ label: 'Balance Due ($)', data: aging.map(a => a.total), backgroundColor: c.warning }],
      },
    });

    charts.renderChart('finChartCommissions', {
      type: 'bar',
      data: {
        labels: commissions.map(p => p.providerName),
        datasets: [
          { label: 'Pending ($)', data: commissions.map(p => p.pending), backgroundColor: c.warning },
          { label: 'Settled ($)', data: commissions.map(p => p.settled), backgroundColor: c.success },
        ],
      },
    });

    charts.renderChart('finChartRefunds', {
      type: 'line',
      data: {
        labels: series.map(s => s.period),
        datasets: [{ label: 'Refunds ($)', data: series.map(s => s.refunds), borderColor: c.danger, tension: 0.25 }],
      },
    });
  }

  window.SlotSyncFinanceAnalytics = { renderAnalyticsTab };
})();
