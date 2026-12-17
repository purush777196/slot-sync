const { toMajorUnits, toMinorUnits } = require('../../utils/finance/currency');
const { addDays, enumerateDates, getTodayIsoDate } = require('../../utils/analytics/dateRange');
const { calculateGrowthRate } = require('../../utils/analytics/percentage');
const { syncOverdueInvoices } = require('./invoice.service');

/**
 * Computes Financial Overview KPIs cleanly distinguishing:
 * - Collected payments (completed payments minus processed refunds)
 * - Invoiced amounts (non-void invoices)
 * - Estimated appointment revenue (from appointments + services catalog)
 */
function getFinancialOverview(db, filters) {
  syncOverdueInvoices(db, filters.today);

  const { startDate, endDate, today } = filters;
  const dayCount = Math.floor((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1;
  const prevEnd = addDays(startDate, -1);
  const prevStart = addDays(prevEnd, -(dayCount - 1));
  const weekStart = addDays(today, -6);
  const monthStart = `${today.slice(0, 7)}-01`;

  // Collected payments in filtered range
  const payRangeRow = db.prepare(`
    SELECT
      COUNT(*) AS tx_count,
      COALESCE(SUM(amount_cents), 0) AS gross_collected_cents,
      COALESCE(AVG(amount_cents), 0) AS avg_tx_cents,
      COALESCE(SUM(CASE WHEN record_source = 'manual' THEN amount_cents ELSE 0 END), 0) AS manual_collected_cents,
      COALESCE(SUM(CASE WHEN record_source = 'gateway_verified' THEN amount_cents ELSE 0 END), 0) AS gateway_collected_cents
    FROM payments
    WHERE status = 'completed' AND payment_date >= ? AND payment_date <= ?
  `).get(startDate, endDate);

  const prevPayRow = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS gross_collected_cents
    FROM payments
    WHERE status = 'completed' AND payment_date >= ? AND payment_date <= ?
  `).get(prevStart, prevEnd);

  const todayCollectedCents = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total_cents
    FROM payments WHERE status = 'completed' AND payment_date = ?
  `).get(today).total_cents || 0;

  const weeklyCollectedCents = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total_cents
    FROM payments WHERE status = 'completed' AND payment_date >= ? AND payment_date <= ?
  `).get(weekStart, today).total_cents || 0;

  const monthlyCollectedCents = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total_cents
    FROM payments WHERE status = 'completed' AND payment_date >= ? AND payment_date <= ?
  `).get(monthStart, today).total_cents || 0;

  // Processed refunds in filtered range
  const refundRow = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total_refunds_cents
    FROM refunds
    WHERE status = 'processed' AND date(COALESCE(processed_at, updated_at)) >= ? AND date(COALESCE(processed_at, updated_at)) <= ?
  `).get(startDate, endDate);

  // Invoice counts and outstanding balances
  const invoiceRow = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN status != 'void' AND issue_date >= ? AND issue_date <= ? THEN total_cents ELSE 0 END), 0) AS invoiced_total_cents,
      COALESCE(SUM(CASE WHEN status IN ('issued', 'partially_paid', 'overdue') THEN balance_due_cents ELSE 0 END), 0) AS outstanding_cents,
      SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_invoices,
      SUM(CASE WHEN status IN ('issued', 'partially_paid') THEN 1 ELSE 0 END) AS unpaid_invoices,
      SUM(CASE WHEN status = 'overdue' THEN 1 ELSE 0 END) AS overdue_invoices
    FROM invoices
  `).get(startDate, endDate);

  // Approved expenses in filtered range
  const expenseRow = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total_expenses_cents
    FROM expenses
    WHERE approval_status = 'approved' AND expense_date >= ? AND expense_date <= ?
  `).get(startDate, endDate);

  // Pending provider commission liabilities (unsettled)
  const commissionRow = db.prepare(`
    SELECT COALESCE(SUM(net_commission_cents), 0) AS pending_commission_cents
    FROM provider_commissions
    WHERE status = 'pending'
  `).get();

  // Estimated appointment revenue (from appointments + services, distinct from collected payments)
  const estimatedApptRow = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN a.status IN ('Confirmed', 'Completed') THEN COALESCE(s.price, 0) ELSE 0 END), 0) AS est_dollars
    FROM appointments a
    LEFT JOIN services s ON a.service_id = s.id
    WHERE a.date >= ? AND a.date <= ?
  `).get(startDate, endDate);
  const estimatedAppointmentRevenueCents = toMinorUnits(estimatedApptRow.est_dollars || 0);

  const grossCollectedCents = payRangeRow.gross_collected_cents || 0;
  const totalRefundsCents = refundRow.total_refunds_cents || 0;
  const netCollectedRevenueCents = grossCollectedCents - totalRefundsCents;
  const totalExpensesCents = expenseRow.total_expenses_cents || 0;
  const netIncomeCents = netCollectedRevenueCents - totalExpensesCents;

  return {
    filters: { startDate, endDate, previousStartDate: prevStart, previousEndDate: prevEnd },
    kpis: {
      totalCollectedRevenueCents: netCollectedRevenueCents,
      totalCollectedRevenue: toMajorUnits(netCollectedRevenueCents),
      grossCollectedPaymentsCents: grossCollectedCents,
      grossCollectedPayments: toMajorUnits(grossCollectedCents),
      manualCollectedCents: payRangeRow.manual_collected_cents || 0,
      gatewayCollectedCents: payRangeRow.gateway_collected_cents || 0,
      todaysCollectedRevenueCents: todayCollectedCents,
      todaysCollectedRevenue: toMajorUnits(todayCollectedCents),
      weeklyRevenueCents: weeklyCollectedCents,
      weeklyRevenue: toMajorUnits(weeklyCollectedCents),
      monthlyRevenueCents: monthlyCollectedCents,
      monthlyRevenue: toMajorUnits(monthlyCollectedCents),
      invoicedAmountCents: invoiceRow.invoiced_total_cents || 0,
      invoicedAmount: toMajorUnits(invoiceRow.invoiced_total_cents || 0),
      estimatedAppointmentRevenueCents,
      estimatedAppointmentRevenue: toMajorUnits(estimatedAppointmentRevenueCents),
      outstandingPaymentsCents: invoiceRow.outstanding_cents || 0,
      outstandingPayments: toMajorUnits(invoiceRow.outstanding_cents || 0),
      totalExpensesCents,
      totalExpenses: toMajorUnits(totalExpensesCents),
      netIncomeCents,
      netIncome: toMajorUnits(netIncomeCents),
      totalRefundsCents,
      totalRefunds: toMajorUnits(totalRefundsCents),
      providerCommissionLiabilitiesCents: commissionRow.pending_commission_cents || 0,
      providerCommissionLiabilities: toMajorUnits(commissionRow.pending_commission_cents || 0),
      paidInvoices: invoiceRow.paid_invoices || 0,
      unpaidInvoices: invoiceRow.unpaid_invoices || 0,
      overdueInvoices: invoiceRow.overdue_invoices || 0,
      transactionCount: payRangeRow.tx_count || 0,
      averageTransactionValueCents: Math.round(payRangeRow.avg_tx_cents || 0),
      averageTransactionValue: toMajorUnits(Math.round(payRangeRow.avg_tx_cents || 0)),
      revenueGrowthPct: calculateGrowthRate(grossCollectedCents, prevPayRow.gross_collected_cents || 0, 1),
    },
  };
}

function getPeriodExpression(col, groupBy) {
  if (groupBy === 'week') {
    return `date(${col}, '-' || ((CAST(strftime('%w', ${col}) AS INTEGER) + 6) % 7) || ' days')`;
  }
  if (groupBy === 'month') {
    return `strftime('%Y-%m', ${col})`;
  }
  return col;
}

/**
 * Computes daily, weekly, or monthly revenue, expense, refund, and net income trends.
 */
function getFinancialTrends(db, filters, groupBy = 'day') {
  const { startDate, endDate } = filters;
  const payExpr = getPeriodExpression('payment_date', groupBy);
  const expExpr = getPeriodExpression('expense_date', groupBy);
  const refExpr = getPeriodExpression('date(COALESCE(processed_at, updated_at))', groupBy);

  const payRows = db.prepare(`
    SELECT ${payExpr} AS period, COALESCE(SUM(amount_cents), 0) AS revenue_cents
    FROM payments WHERE status = 'completed' AND payment_date >= ? AND payment_date <= ?
    GROUP BY period ORDER BY period ASC
  `).all(startDate, endDate);

  const expRows = db.prepare(`
    SELECT ${expExpr} AS period, COALESCE(SUM(amount_cents), 0) AS expense_cents
    FROM expenses WHERE approval_status = 'approved' AND expense_date >= ? AND expense_date <= ?
    GROUP BY period ORDER BY period ASC
  `).all(startDate, endDate);

  const refRows = db.prepare(`
    SELECT ${refExpr} AS period, COALESCE(SUM(amount_cents), 0) AS refund_cents
    FROM refunds
    WHERE status = 'processed' AND date(COALESCE(processed_at, updated_at)) >= ? AND date(COALESCE(processed_at, updated_at)) <= ?
    GROUP BY period ORDER BY period ASC
  `).all(startDate, endDate);

  const payMap = new Map(payRows.map(r => [r.period, r.revenue_cents]));
  const expMap = new Map(expRows.map(r => [r.period, r.expense_cents]));
  const refMap = new Map(refRows.map(r => [r.period, r.refund_cents]));

  const periods = groupBy === 'day'
    ? enumerateDates(startDate, endDate)
    : [...new Set([...payMap.keys(), ...expMap.keys(), ...refMap.keys()])].sort();

  const series = periods.map(period => {
    const grossRevenueCents = payMap.get(period) || 0;
    const refundsCents = refMap.get(period) || 0;
    const netRevenueCents = grossRevenueCents - refundsCents;
    const expensesCents = expMap.get(period) || 0;
    const netIncomeCents = netRevenueCents - expensesCents;
    return {
      period,
      grossRevenue: toMajorUnits(grossRevenueCents),
      refunds: toMajorUnits(refundsCents),
      netRevenue: toMajorUnits(netRevenueCents),
      expenses: toMajorUnits(expensesCents),
      netIncome: toMajorUnits(netIncomeCents),
    };
  });

  return { groupBy, series };
}

/**
 * Computes multi-dimensional financial chart datasets:
 * revenue by provider, revenue by service, payment method distribution,
 * expense category distribution, outstanding invoice aging, provider commissions,
 * and month-over-month performance.
 */
function getFinancialAnalytics(db, filters) {
  syncOverdueInvoices(db, filters.today);
  const { startDate, endDate, today } = filters;

  const revenueByProvider = db.prepare(`
    SELECT
      p.id AS provider_id,
      p.name AS provider_name,
      COALESCE(SUM(pay.amount_cents), 0) AS collected_cents,
      COALESCE(SUM(i.total_cents), 0) AS invoiced_cents
    FROM providers p
    LEFT JOIN invoices i ON i.provider_id = p.id AND i.status != 'void' AND i.issue_date >= ? AND i.issue_date <= ?
    LEFT JOIN payments pay ON pay.invoice_id = i.id AND pay.status = 'completed' AND pay.payment_date >= ? AND pay.payment_date <= ?
    GROUP BY p.id, p.name
    ORDER BY collected_cents DESC, p.name ASC
  `).all(startDate, endDate, startDate, endDate).map(r => ({
    providerId: r.provider_id,
    providerName: r.provider_name,
    collected: toMajorUnits(r.collected_cents),
    invoiced: toMajorUnits(r.invoiced_cents),
  }));

  const revenueByService = db.prepare(`
    SELECT
      COALESCE(s.name, ii.description) AS service_name,
      COALESCE(SUM(ii.line_total_cents), 0) AS invoiced_cents,
      SUM(ii.quantity) AS quantity_billed
    FROM invoice_items ii
    JOIN invoices i ON ii.invoice_id = i.id
    LEFT JOIN services s ON ii.service_id = s.id
    WHERE i.status != 'void' AND i.issue_date >= ? AND i.issue_date <= ?
    GROUP BY COALESCE(s.name, ii.description)
    ORDER BY invoiced_cents DESC
  `).all(startDate, endDate).map(r => ({
    serviceName: r.service_name,
    invoiced: toMajorUnits(r.invoiced_cents),
    quantityBilled: r.quantity_billed || 0,
  }));

  const paymentMethods = db.prepare(`
    SELECT method, COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total_cents
    FROM payments
    WHERE status = 'completed' AND payment_date >= ? AND payment_date <= ?
    GROUP BY method
    ORDER BY total_cents DESC
  `).all(startDate, endDate).map(r => ({
    method: r.method,
    count: r.count,
    total: toMajorUnits(r.total_cents),
  }));

  const expenseCategories = db.prepare(`
    SELECT ec.name AS category_name, COALESCE(SUM(e.amount_cents), 0) AS total_cents
    FROM expenses e
    JOIN expense_categories ec ON e.category_id = ec.id
    WHERE e.approval_status = 'approved' AND e.expense_date >= ? AND e.expense_date <= ?
    GROUP BY ec.id, ec.name
    ORDER BY total_cents DESC
  `).all(startDate, endDate).map(r => ({
    categoryName: r.category_name,
    total: toMajorUnits(r.total_cents),
  }));

  // Outstanding invoice aging buckets relative to today
  const openInvoices = db.prepare(`
    SELECT due_date, balance_due_cents
    FROM invoices
    WHERE status IN ('issued', 'partially_paid', 'overdue') AND balance_due_cents > 0
  `).all();

  const agingBuckets = {
    current: { label: 'Current (Not Due)', count: 0, cents: 0 },
    days1to30: { label: '1-30 Days Overdue', count: 0, cents: 0 },
    days31to60: { label: '31-60 Days Overdue', count: 0, cents: 0 },
    days61Plus: { label: '61+ Days Overdue', count: 0, cents: 0 },
  };
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  for (const inv of openInvoices) {
    const daysOverdue = Math.floor((todayMs - Date.parse(`${inv.due_date}T00:00:00Z`)) / 86_400_000);
    if (daysOverdue <= 0) {
      agingBuckets.current.count += 1;
      agingBuckets.current.cents += inv.balance_due_cents;
    } else if (daysOverdue <= 30) {
      agingBuckets.days1to30.count += 1;
      agingBuckets.days1to30.cents += inv.balance_due_cents;
    } else if (daysOverdue <= 60) {
      agingBuckets.days31to60.count += 1;
      agingBuckets.days31to60.cents += inv.balance_due_cents;
    } else {
      agingBuckets.days61Plus.count += 1;
      agingBuckets.days61Plus.cents += inv.balance_due_cents;
    }
  }

  const providerCommissions = db.prepare(`
    SELECT
      p.name AS provider_name,
      COALESCE(SUM(CASE WHEN pc.status = 'pending' THEN pc.net_commission_cents ELSE 0 END), 0) AS pending_cents,
      COALESCE(SUM(CASE WHEN pc.status = 'settled' THEN pc.net_commission_cents ELSE 0 END), 0) AS settled_cents
    FROM providers p
    LEFT JOIN provider_commissions pc ON pc.provider_id = p.id
    GROUP BY p.id, p.name
    ORDER BY (pending_cents + settled_cents) DESC, p.name ASC
  `).all().map(r => ({
    providerName: r.provider_name,
    pending: toMajorUnits(r.pending_cents),
    settled: toMajorUnits(r.settled_cents),
  }));

  const momPerformance = getFinancialTrends(
    db,
    { startDate: addDays(today, -364), endDate: today, today },
    'month'
  ).series;

  return {
    revenueByProvider,
    revenueByService,
    paymentMethods,
    expenseCategories,
    invoiceAging: Object.values(agingBuckets).map(b => ({
      bucket: b.label,
      count: b.count,
      total: toMajorUnits(b.cents),
    })),
    providerCommissions,
    monthOverMonth: momPerformance,
  };
}

module.exports = {
  getFinancialOverview,
  getFinancialTrends,
  getFinancialAnalytics,
};
