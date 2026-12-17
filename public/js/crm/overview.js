(function () {
  'use strict';

  function renderOverview(container, data) {
    if (!container) return;
    const k = data?.kpis;
    if (!k) {
      window.SlotSyncUI.showEmpty(container, 'No CRM overview metrics available');
      return;
    }

    const cards = [
      { label: 'Total Customers', value: k.totalCustomers, meta: 'All registered profiles' },
      { label: 'Active Customers', value: k.activeCustomers, meta: 'Active status' },
      { label: 'New This Month', value: k.newCustomersThisMonth, meta: 'Registered this calendar month' },
      { label: 'Returning Customers', value: k.returningCustomers, meta: '2+ non-cancelled bookings' },
      { label: 'Inactive Customers', value: k.inactiveCustomers, meta: 'Marked inactive' },
      { label: 'Repeat Booking Rate', value: `${k.repeatBookingRatePct}%`, meta: 'Returning / non-archived' },
      { label: 'Avg Appointments / Customer', value: k.averageAppointmentsPerCustomer, meta: 'Active bookings per profile' },
      { label: 'Customer Retention Rate', value: `${k.retentionRatePct}%`, meta: 'Multi-visit retention share' },
      { label: 'Avg Est. Booking Value', value: `$${Number(k.averageCustomerBookingValue).toFixed(2)}`, meta: 'Estimated service catalog value' },
      { label: 'Open Support Tickets', value: k.openSupportTickets, meta: 'Open, assigned, or in progress' },
      { label: 'Pending Follow-Ups', value: k.pendingFollowups, meta: 'Staff tasks awaiting completion' },
      {
        label: 'Satisfaction Score',
        value: k.customerSatisfactionScore !== null ? `${k.customerSatisfactionScore} / 5` : 'N/A',
        meta: `${k.feedbackCount} feedback submission(s)`,
      },
    ];

    container.innerHTML = `
      <div class="crm-kpi-grid">
        ${cards.map(c => `
          <article class="crm-kpi-card">
            <div class="crm-kpi-label">${c.label}</div>
            <div class="crm-kpi-value">${c.value}</div>
            <div class="crm-kpi-meta">${c.meta}</div>
          </article>
        `).join('')}
      </div>
    `;
  }

  window.SlotSyncCrmOverview = { renderOverview };
})();
