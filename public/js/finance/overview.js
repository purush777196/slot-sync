(function () {
  'use strict';

  function fmtMoney(v) {
    return `$${Number(v || 0).toFixed(2)}`;
  }

  function renderOverview(container, data) {
    if (!container) return;
    const k = data?.kpis;
    if (!k) {
      window.SlotSyncUI.showEmpty(container, 'No financial overview metrics available');
      return;
    }

    const cards = [
      { label: 'Total Collected Revenue', value: fmtMoney(k.totalCollectedRevenue), meta: `Gross: ${fmtMoney(k.grossCollectedPayments)} - Refunds: ${fmtMoney(k.totalRefunds)}` },
      { label: "Today's Collected Revenue", value: fmtMoney(k.todaysCollectedRevenue), meta: 'Completed payments today' },
      { label: 'Weekly Revenue', value: fmtMoney(k.weeklyRevenue), meta: 'Trailing 7 days collected' },
      { label: 'Monthly Revenue', value: fmtMoney(k.monthlyRevenue), meta: 'Month-to-date collected' },
      { label: 'Invoiced Amount (Period)', value: fmtMoney(k.invoicedAmount), meta: 'Non-void invoices issued' },
      { label: 'Est. Appointment Revenue', value: fmtMoney(k.estimatedAppointmentRevenue), meta: 'Catalog estimate (not collected cash)' },
      { label: 'Outstanding Payments', value: fmtMoney(k.outstandingPayments), meta: `${k.unpaidInvoices} unpaid, ${k.overdueInvoices} overdue` },
      { label: 'Total Expenses', value: fmtMoney(k.totalExpenses), meta: 'Approved business expenses' },
      { label: 'Net Income', value: fmtMoney(k.netIncome), meta: 'Collected revenue minus expenses' },
      { label: 'Total Refunds', value: fmtMoney(k.totalRefunds), meta: 'Processed refunds in period' },
      { label: 'Commission Liabilities', value: fmtMoney(k.providerCommissionLiabilities), meta: 'Pending unsettled provider payouts' },
      { label: 'Paid / Unpaid / Overdue', value: `${k.paidInvoices} / ${k.unpaidInvoices} / ${k.overdueInvoices}`, meta: 'Invoice status breakdown' },
      { label: 'Avg Transaction Value', value: fmtMoney(k.averageTransactionValue), meta: `${k.transactionCount} completed payment(s)` },
      {
        label: 'Revenue Growth',
        value: k.revenueGrowthPct === null ? 'N/A' : `${k.revenueGrowthPct > 0 ? '+' : ''}${k.revenueGrowthPct}%`,
        meta: k.revenueGrowthPct === null ? '0 baseline in prior period' : 'vs preceding window',
      },
    ];

    container.innerHTML = `
      <div class="alert alert-info mb-2">
        <div class="alert-content">
          <div class="alert-title">Financial Basis Distinction</div>
          <div class="alert-message">
            Collected Revenue (${fmtMoney(k.totalCollectedRevenue)}) reflects completed payments minus processed refunds (Manual: ${fmtMoney(k.manualCollectedCents / 100)}, Gateway-Verified: ${fmtMoney(k.gatewayCollectedCents / 100)}), separate from Invoiced Amounts (${fmtMoney(k.invoicedAmount)}) and Estimated Appointment Revenue (${fmtMoney(k.estimatedAppointmentRevenue)}).
          </div>
        </div>
      </div>
      <div class="finance-kpi-grid">
        ${cards.map(c => `
          <article class="finance-kpi-card">
            <div class="finance-kpi-label">${c.label}</div>
            <div class="finance-kpi-value">${c.value}</div>
            <div class="finance-kpi-meta">${c.meta}</div>
          </article>
        `).join('')}
      </div>
    `;
  }

  window.SlotSyncFinanceOverview = { renderOverview };
})();
