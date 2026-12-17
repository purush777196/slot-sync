(function () {
  'use strict';

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  function renderAppointments(container, { trends, statusDist, peakData }) {
    if (!container) return;
    const series = trends?.series || [];
    const dist = statusDist?.distribution || [];
    const peakHours = peakData?.peakHours || [];
    const weekdays = peakData?.weekdays || [];
    const upcoming = trends?.upcomingDistribution || [];
    const heatmap = peakData?.heatmap;

    if (series.length === 0 && (statusDist?.total || 0) === 0) {
      window.SlotSyncUI.showEmpty(container, 'No appointment data in selected range', 'Adjust filters to view trends and distribution.');
      return;
    }

    const maxHeat = Math.max(1, heatmap?.maxCount || 0);
    const heatmapHtml = heatmap && heatmap.matrix?.length
      ? `
        <div class="heatmap-wrap">
          <table class="heatmap-table" aria-label="Appointment demand heatmap by weekday and hour">
            <thead>
              <tr>
                <th class="day-col">Weekday</th>
                ${heatmap.hours.map(h => `<th>${escapeHtml(h.label.slice(0, 2))}h</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${heatmap.matrix.map(row => `
                <tr>
                  <th class="day-col">${escapeHtml(row.shortName)}</th>
                  ${row.cells.map(cell => {
                    const ratio = cell.count / maxHeat;
                    const alpha = cell.count === 0 ? 0.04 : (0.18 + ratio * 0.72);
                    const bg = `rgba(37, 99, 235, ${alpha.toFixed(2)})`;
                    const color = ratio > 0.55 ? '#ffffff' : 'inherit';
                    return `<td class="heatmap-cell" style="background:${bg};color:${color};" title="${escapeHtml(row.weekday)} ${escapeHtml(cell.hour)}: ${cell.count} active">${cell.count}</td>`;
                  }).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `
      : '<p class="text-muted">No active bookings for heatmap.</p>';

    container.innerHTML = `
      <div class="analytics-grid-2">
        <div class="panel">
          <div class="panel-header">
            <h3 class="panel-title">Appointment Trends &amp; 7-Period Moving Avg (${escapeHtml(trends?.groupBy || 'day')})</h3>
            <span class="badge badge-info">Current: ${trends?.comparison?.currentPeriodTotal ?? 0} vs Prior: ${trends?.comparison?.previousPeriodTotal ?? 0}</span>
          </div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="chartAppointmentTrends"></canvas></div></div>
        </div>

        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Appointment Status Distribution</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="chartStatusDistribution"></canvas></div></div>
        </div>
      </div>

      <div class="analytics-grid-2">
        <div class="panel">
          <div class="panel-header">
            <h3 class="panel-title">Peak Booking Hours</h3>
            ${peakData?.topPeakHour ? `<span class="badge badge-info">Peak: ${escapeHtml(peakData.topPeakHour.hour)} (${peakData.topPeakHour.activeCount})</span>` : ''}
          </div>
          <div class="panel-body"><div class="chart-canvas-wrap compact"><canvas id="chartPeakHours"></canvas></div></div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h3 class="panel-title">Busiest Weekdays</h3>
            ${peakData?.busiestWeekday ? `<span class="badge badge-info">Top: ${escapeHtml(peakData.busiestWeekday.weekday)}</span>` : ''}
          </div>
          <div class="panel-body"><div class="chart-canvas-wrap compact"><canvas id="chartWeekdays"></canvas></div></div>
        </div>
      </div>

      <div class="analytics-grid-2">
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Upcoming 14-Day Appointment Distribution</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap compact"><canvas id="chartUpcomingDist"></canvas></div></div>
        </div>

        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Appointment Demand Heatmap (Weekday × Hour)</h3></div>
          <div class="panel-body">${heatmapHtml}</div>
        </div>
      </div>
    `;

    const charts = window.SlotSyncAnalyticsCharts;
    const colors = charts.getThemeColors();

    charts.renderChart('chartAppointmentTrends', {
      type: 'line',
      data: {
        labels: series.map(s => s.period),
        datasets: [
          { label: 'Total Appointments', data: series.map(s => s.total), borderColor: colors.primary, backgroundColor: 'rgba(37, 99, 235, 0.14)', fill: true, tension: 0.25 },
          { label: 'Completed', data: series.map(s => s.completed), borderColor: colors.success, tension: 0.25 },
          { label: '7-Period Moving Avg', data: series.map(s => s.movingAverage7), borderColor: colors.warning, borderDash: [5, 5], tension: 0.25 },
        ],
      },
    });

    charts.renderChart('chartStatusDistribution', {
      type: 'doughnut',
      data: {
        labels: dist.map(d => d.status),
        datasets: [{
          data: dist.map(d => d.count),
          backgroundColor: [colors.primary, colors.success, colors.danger, colors.warning],
        }],
      },
    });

    charts.renderChart('chartPeakHours', {
      type: 'bar',
      data: {
        labels: peakHours.map(h => h.hour),
        datasets: [{ label: 'Active Appointments', data: peakHours.map(h => h.activeCount), backgroundColor: colors.primary }],
      },
    });

    charts.renderChart('chartWeekdays', {
      type: 'bar',
      data: {
        labels: weekdays.map(w => w.shortName),
        datasets: [{ label: 'Active Appointments', data: weekdays.map(w => w.activeCount), backgroundColor: colors.success }],
      },
    });

    charts.renderChart('chartUpcomingDist', {
      type: 'bar',
      data: {
        labels: upcoming.map(u => u.date),
        datasets: [{ label: 'Scheduled Appointments', data: upcoming.map(u => u.count), backgroundColor: colors.warning }],
      },
    });
  }

  window.SlotSyncAppointmentsModule = { renderAppointments };
})();
