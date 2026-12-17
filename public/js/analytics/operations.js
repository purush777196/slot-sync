(function () {
  'use strict';

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  function renderOperations(container, { utilization, cancellations, waitlist }) {
    if (!container) return;
    if (!utilization && !cancellations && !waitlist) {
      window.SlotSyncUI.showEmpty(container, 'No operational analytics available');
      return;
    }

    const eff = utilization?.operationalEfficiency || {};
    const blocked = utilization?.blockedSlotImpact || {};
    const queue = utilization?.queueDistribution || [];
    const dailyWorkload = utilization?.dailyWorkload || [];
    const cancelReasons = cancellations?.reasons || [];

    container.innerHTML = `
      <div class="analytics-kpi-grid" style="margin-bottom:1.25rem;">
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Slot Availability Utilization</div>
          <div class="analytics-kpi-value">${utilization?.overallUtilizationPct ?? 0}%</div>
          <div class="analytics-kpi-meta">${utilization?.totalBookedMinutes ?? 0} / ${utilization?.totalAvailableMinutes ?? 0} working min</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Cancellations &amp; No-Shows</div>
          <div class="analytics-kpi-value">${cancellations?.cancelledCount ?? 0} / ${cancellations?.noShowCount ?? 0}</div>
          <div class="analytics-kpi-meta">Cancel: ${cancellations?.cancellationRatePct ?? 0}% | No-Show: ${cancellations?.noShowRatePct ?? 0}%</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Waitlist Demand</div>
          <div class="analytics-kpi-value">${waitlist?.totalRequests ?? 0}</div>
          <div class="analytics-kpi-meta">Waiting: ${waitlist?.waitingCount ?? 0} | High Priority: ${waitlist?.highPriorityCount ?? 0} | Promoted: ${waitlist?.promotionRatePct ?? 0}%</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Blocked-Slot Impact</div>
          <div class="analytics-kpi-value">${blocked.blockedProviderDays ?? 0} day(s)</div>
          <div class="analytics-kpi-meta">~${blocked.estimatedLostHours ?? 0} hrs (${blocked.estimatedLostSlots ?? 0} slots)</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Average Waiting Time</div>
          <div class="analytics-kpi-value">Unavailable</div>
          <div class="analytics-kpi-meta">${escapeHtml(utilization?.averageWaitingTime?.reason || 'Wait timestamps not recorded')}</div>
        </article>
        <article class="analytics-kpi-card">
          <div class="analytics-kpi-label">Completion Efficiency</div>
          <div class="analytics-kpi-value">${eff.completedVsScheduledPct ?? 0}%</div>
          <div class="analytics-kpi-meta">Avg daily active: ${eff.averageDailyActiveAppointments ?? 0}</div>
        </article>
      </div>

      <div class="analytics-grid-2">
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Queue Status Distribution</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap compact"><canvas id="chartQueueDistribution"></canvas></div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Daily Workload Comparison</h3></div>
          <div class="panel-body"><div class="chart-canvas-wrap compact"><canvas id="chartDailyWorkload"></canvas></div></div>
        </div>
      </div>

      <div class="analytics-grid-2">
        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Cancellation Reasons &amp; Trends</h3></div>
          <div class="panel-body">
            ${cancelReasons.length === 0
              ? '<p class="text-muted">No cancellations recorded in this period.</p>'
              : `<div class="table-container"><table class="table"><thead><tr><th>Reason</th><th>Count</th><th>Share</th></tr></thead><tbody>
                ${cancelReasons.map(r => `<tr><td>${escapeHtml(r.reason)}</td><td>${r.count}</td><td>${r.percentage}%</td></tr>`).join('')}
              </tbody></table></div>`}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h3 class="panel-title">Waitlist Demand by Provider</h3></div>
          <div class="panel-body">
            ${(waitlist?.byProvider?.length || 0) === 0
              ? '<p class="text-muted">No waitlist requests in this period.</p>'
              : `<div class="table-container"><table class="table"><thead><tr><th>Provider</th><th>Total</th><th>Waiting</th><th>High Priority</th><th>Promoted</th></tr></thead><tbody>
                ${waitlist.byProvider.map(w => `<tr><td>${escapeHtml(w.providerName)}</td><td>${w.total}</td><td>${w.waiting}</td><td>${w.highPriority}</td><td>${w.promoted}</td></tr>`).join('')}
              </tbody></table></div>`}
          </div>
        </div>
      </div>
    `;

    const charts = window.SlotSyncAnalyticsCharts;
    const colors = charts.getThemeColors();

    charts.renderChart('chartQueueDistribution', {
      type: 'doughnut',
      data: {
        labels: queue.map(q => q.queueStatus),
        datasets: [{
          data: queue.map(q => q.count),
          backgroundColor: [colors.primary, colors.warning, '#7c3aed', colors.success],
        }],
      },
    });

    charts.renderChart('chartDailyWorkload', {
      type: 'bar',
      data: {
        labels: dailyWorkload.map(d => d.date),
        datasets: [{
          label: 'Active Appointments',
          data: dailyWorkload.map(d => d.activeAppointments),
          backgroundColor: colors.primary,
        }],
      },
    });
  }

  window.SlotSyncOperationsModule = { renderOperations };
})();
