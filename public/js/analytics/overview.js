(function () {
  'use strict';

  function formatGrowth(value) {
    if (value === null || value === undefined) return 'New baseline (0 prior)';
    const sign = value > 0 ? '+' : '';
    return `${sign}${value}% vs prior period`;
  }

  function renderOverview(container, data) {
    if (!container) return;
    const k = data?.kpis;
    if (!k) {
      window.SlotSyncUI.showEmpty(container, 'No overview metrics available');
      return;
    }

    const growthTone = k.periodGrowthPct === null ? '' : (k.periodGrowthPct >= 0 ? 'positive' : 'negative');
    const cards = [
      { label: 'Total Appointments', value: k.totalAppointments, meta: `Prior period: ${k.previousPeriod.totalAppointments}` },
      { label: "Today's Appointments", value: k.todaysAppointments, meta: 'Scheduled for today' },
      { label: 'Confirmed', value: k.confirmedAppointments, meta: 'Active upcoming/open' },
      { label: 'Completed', value: k.completedAppointments, meta: `${k.completionRatePct}% completion rate` },
      { label: 'Cancelled', value: k.cancelledAppointments, meta: `${k.cancellationRatePct}% cancellation rate` },
      { label: 'No-Show', value: k.noShowAppointments, meta: k.noShowSupported ? `${k.noShowRatePct}% no-show rate` : 'Not tracked' },
      { label: 'Unique Customers', value: k.uniqueCustomers, meta: 'Distinct client emails' },
      { label: 'Active Providers', value: k.activeProviders, meta: 'Filtered active roster' },
      { label: 'Avg Duration', value: `${k.averageAppointmentDurationMinutes} min`, meta: 'Scheduled slot/service avg' },
      {
        label: 'Estimated Revenue',
        value: `$${Number(k.estimatedAppointmentRevenue).toFixed(2)}`,
        meta: `Completed: $${Number(k.completedEstimatedValue).toFixed(2)} (Estimate, not collected payments)`,
      },
      {
        label: 'Actual Collected Payments',
        value: 'Unavailable',
        meta: 'Payment transactions not tracked in schema',
      },
      { label: 'Completion Rate', value: `${k.completionRatePct}%`, meta: 'Completed / total appointments' },
      { label: 'Cancellation Rate', value: `${k.cancellationRatePct}%`, meta: 'Cancelled / total appointments' },
      {
        label: 'Period Growth',
        value: k.periodGrowthPct === null ? 'N/A' : `${k.periodGrowthPct > 0 ? '+' : ''}${k.periodGrowthPct}%`,
        meta: formatGrowth(k.periodGrowthPct),
        tone: growthTone,
      },
    ];

    container.innerHTML = `
      <div class="analytics-kpi-grid">
        ${cards.map(card => `
          <article class="analytics-kpi-card">
            <div class="analytics-kpi-label">${card.label}</div>
            <div class="analytics-kpi-value">${card.value}</div>
            <div class="analytics-kpi-meta ${card.tone ? `kpi-trend ${card.tone}` : ''}">${card.meta}</div>
          </article>
        `).join('')}
      </div>
    `;
  }

  window.SlotSyncOverviewModule = { renderOverview };
})();
