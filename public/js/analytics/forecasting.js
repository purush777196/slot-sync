(function () {
  'use strict';

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  function renderForecasting(container, { forecast, insights }) {
    if (!container) return;
    if (!forecast) {
      window.SlotSyncUI.showEmpty(container, 'Forecasting data unavailable');
      return;
    }

    const f7 = forecast.forecast7Day || {};
    const f30 = forecast.forecast30Day || {};
    const hist = forecast.historicalSummary || {};
    const workload = forecast.providerWorkloadForecast || [];
    const insightCards = insights?.insights || [];

    const insufficientNotice = forecast.insufficientHistoricalData
      ? `<div class="alert alert-info" style="margin-bottom:1rem;">
           <div class="alert-content">
             <div class="alert-title">Limited Historical Data (${hist.activeDaysWithBookings || 0} active days observed)</div>
             <div class="alert-message">At least ${forecast.minimumRecommendedActiveDays || 7} active booking days are recommended for stronger estimates. Values below are statistical estimates.</div>
           </div>
         </div>`
      : '';

    container.innerHTML = `
      ${insufficientNotice}
      <div class="analytics-kpi-grid" style="margin-bottom:1.25rem;">
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">7-Day Demand Estimate</div>
          <div class="analytics-kpi-value">${f7.estimatedTotalAppointments ?? 0}</div>
          <div class="analytics-kpi-meta">~${f7.estimatedDailyAverage ?? 0}/day (${escapeHtml(f7.startDate || '')} to ${escapeHtml(f7.endDate || '')})</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">30-Day Demand Estimate</div>
          <div class="analytics-kpi-value">${f30.estimatedTotalAppointments ?? 0}</div>
          <div class="analytics-kpi-meta">~${f30.estimatedDailyAverage ?? 0}/day (Statistical estimate)</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">7-Day / 14-Day Moving Avg</div>
          <div class="analytics-kpi-value">${hist.movingAverage7Day ?? 0} / ${hist.movingAverage14Day ?? 0}</div>
          <div class="analytics-kpi-meta">Confidence: ${escapeHtml(forecast.confidence || 'Low')}</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Peak Hour Demand</div>
          <div class="analytics-kpi-value">${escapeHtml(forecast.peakHourDemand?.hour || 'N/A')}</div>
          <div class="analytics-kpi-meta">Busiest weekday: ${escapeHtml(forecast.busiestWeekday?.weekday || 'N/A')}</div>
        </article>
      </div>

      <div class="analytics-grid-2">
        <div class="panel">
          <div class="panel-header">
            <h3 class="panel-title">30-Day Appointment Forecast (Estimate)</h3>
            <span class="badge badge-warning">Estimate</span>
          </div>
          <div class="panel-body"><div class="chart-canvas-wrap compact"><canvas id="chartForecast30"></canvas></div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Provider Workload Forecast (Next 7d &amp; 30d Estimates)</h3></div>
          <div class="panel-body">
            ${workload.length === 0
              ? '<p class="text-muted">No active providers available for workload forecast.</p>'
              : `<div class="table-container"><table class="table"><thead><tr><th>Provider</th><th>Historical Share</th><th>Est. Next 7d</th><th>Est. Next 30d</th></tr></thead><tbody>
                ${workload.map(w => `<tr><td>${escapeHtml(w.name)}</td><td>${w.historicalSharePct}%</td><td>${w.projectedNext7Days}</td><td>${w.projectedNext30Days}</td></tr>`).join('')}
              </tbody></table></div>`}
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">Automated Business Insights</h3>
          <span class="filter-meta-text">${escapeHtml(forecast.methodology || '')}</span>
        </div>
        <div class="panel-body">
          <div class="insights-grid">
            ${insightCards.map(card => `
              <article class="insight-card severity-${escapeHtml(card.severity || 'info')}">
                <div class="insight-header">
                  <span class="insight-category">${escapeHtml(card.category)}</span>
                  <span class="badge badge-info">${escapeHtml(card.metric)}</span>
                </div>
                <h4 class="insight-title">${escapeHtml(card.title)}</h4>
                <p class="insight-desc">${escapeHtml(card.description)}</p>
              </article>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    const series30 = f30.dailySeries || [];
    const charts = window.SlotSyncAnalyticsCharts;
    const colors = charts.getThemeColors();
    charts.renderChart('chartForecast30', {
      type: 'line',
      data: {
        labels: series30.map(d => d.date),
        datasets: [{
          label: 'Estimated Daily Bookings',
          data: series30.map(d => d.predictedAppointments),
          borderColor: colors.warning,
          backgroundColor: 'rgba(245, 158, 11, 0.14)',
          borderDash: [4, 4],
          fill: true,
          tension: 0.25,
        }],
      },
    });
  }

  window.SlotSyncForecastingModule = { renderForecasting };
})();
