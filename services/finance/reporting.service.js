const { AppError } = require('../../middleware/errorHandler');
const { toMajorUnits } = require('../../utils/finance/currency');
const { buildCsv } = require('../../utils/analytics/csvExport');
const { getFinancialOverview, getFinancialTrends, getFinancialAnalytics } = require('./finance.service');
const { listInvoices, syncOverdueInvoices } = require('./invoice.service');
const { listRefunds } = require('./refund.service');
const { listCommissions } = require('./commission.service');
const { listExpenses } = require('./expense.service');

const ALLOWED_REPORT_TYPES = new Set([
  'daily',
  'weekly',
  'monthly',
  'profit-loss',
  'outstanding',
  'aging',
  'refunds',
  'provider-earnings',
  'expenses',
  'tax',
  'custom',
]);

function getProfitAndLossReport(db, filters) {
  const { startDate, endDate } = filters;
  const overview = getFinancialOverview(db, filters);

  const expenseCategories = db.prepare(`
    SELECT ec.name AS category, COALESCE(SUM(e.amount_cents), 0) AS total_cents
    FROM expenses e
    JOIN expense_categories ec ON e.category_id = ec.id
    WHERE e.approval_status = 'approved' AND e.expense_date >= ? AND e.expense_date <= ?
    GROUP BY ec.id, ec.name
    ORDER BY total_cents DESC
  `).all(startDate, endDate).map(r => ({
    category: r.category,
    totalCents: r.total_cents,
    total: toMajorUnits(r.total_cents),
  }));

  const commissionIncurredCents = db.prepare(`
    SELECT COALESCE(SUM(pc.net_commission_cents), 0) AS total_cents
    FROM provider_commissions pc
    JOIN payments pay ON pc.payment_id = pay.id
    WHERE pc.status != 'void' AND pay.payment_date >= ? AND pay.payment_date <= ?
  `).get(startDate, endDate).total_cents || 0;

  const grossCollected = overview.kpis.grossCollectedPaymentsCents;
  const refunds = overview.kpis.totalRefundsCents;
  const netCollected = overview.kpis.totalCollectedRevenueCents;
  const operatingExpenses = overview.kpis.totalExpensesCents;
  const netIncomeAfterExpenses = netCollected - operatingExpenses;
  const netIncomeAfterCommissions = netIncomeAfterExpenses - commissionIncurredCents;

  return {
    generatedAt: new Date().toISOString(),
    filters: { startDate, endDate },
    profitAndLoss: {
      grossCollectedRevenue: toMajorUnits(grossCollected),
      lessRefunds: toMajorUnits(refunds),
      netCollectedRevenue: toMajorUnits(netCollected),
      invoicedAmountReference: overview.kpis.invoicedAmount,
      estimatedAppointmentRevenueReference: overview.kpis.estimatedAppointmentRevenue,
      operatingExpensesByCategory: expenseCategories,
      totalOperatingExpenses: toMajorUnits(operatingExpenses),
      providerCommissionsIncurred: toMajorUnits(commissionIncurredCents),
      netOperatingIncome: toMajorUnits(netIncomeAfterExpenses),
      netIncomeAfterCommissions: toMajorUnits(netIncomeAfterCommissions),
    },
  };
}

function getFinancialReport(db, filters, reportType = 'custom') {
  const normalized = ALLOWED_REPORT_TYPES.has(reportType) ? reportType : 'custom';
  if (!ALLOWED_REPORT_TYPES.has(normalized)) {
    throw new AppError('Invalid reportType', 400);
  }

  syncOverdueInvoices(db, filters.today);
  const generatedAt = new Date().toISOString();
  const baseMeta = {
    reportType: normalized,
    generatedAt,
    filters: { startDate: filters.startDate, endDate: filters.endDate },
  };

  if (normalized === 'profit-loss') {
    return { ...baseMeta, ...getProfitAndLossReport(db, filters) };
  }

  if (normalized === 'daily' || normalized === 'weekly' || normalized === 'monthly') {
    const groupBy = normalized === 'daily' ? 'day' : (normalized === 'weekly' ? 'week' : 'month');
    const overview = getFinancialOverview(db, filters);
    const trends = getFinancialTrends(db, filters, groupBy);
    return { ...baseMeta, overview: overview.kpis, trends };
  }

  if (normalized === 'outstanding') {
    const outstanding = listInvoices(db, { status: 'issued', limit: 100 });
    const partial = listInvoices(db, { status: 'partially_paid', limit: 100 });
    const overdue = listInvoices(db, { status: 'overdue', limit: 100 });
    return {
      ...baseMeta,
      invoices: [...overdue.invoices, ...partial.invoices, ...outstanding.invoices],
    };
  }

  if (normalized === 'aging') {
    const analytics = getFinancialAnalytics(db, filters);
    return { ...baseMeta, invoiceAging: analytics.invoiceAging };
  }

  if (normalized === 'refunds') {
    const refunds = listRefunds(db, { startDate: filters.startDate, endDate: filters.endDate, limit: 100 });
    return { ...baseMeta, refunds: refunds.refunds };
  }

  if (normalized === 'provider-earnings') {
    const comm = listCommissions(db, { startDate: filters.startDate, endDate: filters.endDate });
    return { ...baseMeta, providerEarnings: comm.providerEarnings };
  }

  if (normalized === 'expenses') {
    const exp = listExpenses(db, { startDate: filters.startDate, endDate: filters.endDate, limit: 100 });
    return { ...baseMeta, expenses: exp.expenses, categoryBreakdown: exp.categoryBreakdown };
  }

  if (normalized === 'tax') {
    const taxRows = db.prepare(`
      SELECT
        invoice_number,
        issue_date,
        customer_name,
        subtotal_cents,
        discount_cents,
        tax_rate_bps,
        tax_cents,
        total_cents,
        status
      FROM invoices
      WHERE status != 'void' AND issue_date >= ? AND issue_date <= ?
      ORDER BY issue_date DESC, id DESC
    `).all(filters.startDate, filters.endDate);

    const totalTaxCents = taxRows.reduce((s, r) => s + r.tax_cents, 0);
    const totalTaxableCents = taxRows.reduce((s, r) => s + Math.max(0, r.subtotal_cents - r.discount_cents), 0);
    return {
      ...baseMeta,
      summary: {
        invoiceCount: taxRows.length,
        totalTaxableAmount: toMajorUnits(totalTaxableCents),
        totalTaxCollectedOrBilled: toMajorUnits(totalTaxCents),
      },
      invoices: taxRows.map(r => ({
        invoiceNumber: r.invoice_number,
        issueDate: r.issue_date,
        customerName: r.customer_name,
        taxableAmount: toMajorUnits(Math.max(0, r.subtotal_cents - r.discount_cents)),
        taxRatePct: Number((r.tax_rate_bps / 100).toFixed(2)),
        taxAmount: toMajorUnits(r.tax_cents),
        totalAmount: toMajorUnits(r.total_cents),
        status: r.status,
      })),
    };
  }

  // 'custom' comprehensive summary
  return {
    ...baseMeta,
    overview: getFinancialOverview(db, filters).kpis,
    profitAndLoss: getProfitAndLossReport(db, filters).profitAndLoss,
    analytics: getFinancialAnalytics(db, filters),
  };
}

function exportFinancialReportCsv(db, filters, reportType = 'profit-loss') {
  const report = getFinancialReport(db, filters, reportType);
  const generatedAt = report.generatedAt;

  if (report.reportType === 'expenses') {
    const headers = ['Expense Ref', 'Date', 'Category', 'Vendor', 'Description', 'Amount ($)', 'Status'];
    const rows = report.expenses.map(e => [
      e.expenseReference, e.expenseDate, e.categoryName, e.vendorName, e.description, e.amount.toFixed(2), e.approvalStatus,
    ]);
    return {
      filename: `slotsync-finance-expenses-${filters.startDate}-to-${filters.endDate}.csv`,
      csv: buildCsv(headers, rows),
    };
  }

  if (report.reportType === 'provider-earnings') {
    const headers = ['Provider', 'Specialty', 'Pending ($)', 'Settled ($)', 'Total Earned ($)'];
    const rows = report.providerEarnings.map(p => [
      p.providerName, p.specialty, p.pending.toFixed(2), p.settled.toFixed(2), p.total.toFixed(2),
    ]);
    return {
      filename: `slotsync-finance-commissions-${filters.startDate}-to-${filters.endDate}.csv`,
      csv: buildCsv(headers, rows),
    };
  }

  if (report.reportType === 'tax') {
    const headers = ['Invoice #', 'Issue Date', 'Customer', 'Taxable ($)', 'Tax Rate (%)', 'Tax ($)', 'Total ($)', 'Status'];
    const rows = report.invoices.map(i => [
      i.invoiceNumber, i.issueDate, i.customerName, i.taxableAmount.toFixed(2), i.taxRatePct, i.taxAmount.toFixed(2), i.totalAmount.toFixed(2), i.status,
    ]);
    return {
      filename: `slotsync-finance-tax-${filters.startDate}-to-${filters.endDate}.csv`,
      csv: buildCsv(headers, rows),
    };
  }

  if (report.reportType === 'outstanding') {
    const headers = ['Invoice #', 'Customer', 'Issue Date', 'Due Date', 'Total ($)', 'Paid ($)', 'Balance Due ($)', 'Status'];
    const rows = report.invoices.map(i => [
      i.invoiceNumber, i.customerName, i.issueDate, i.dueDate, i.total.toFixed(2), i.paid.toFixed(2), i.balanceDue.toFixed(2), i.status,
    ]);
    return {
      filename: `slotsync-finance-outstanding-${filters.startDate}-to-${filters.endDate}.csv`,
      csv: buildCsv(headers, rows),
    };
  }

  if (report.reportType === 'refunds') {
    const headers = ['Refund Ref', 'Payment Ref', 'Invoice #', 'Amount ($)', 'Reason', 'Status', 'Gateway Confirmed'];
    const rows = report.refunds.map(r => [
      r.refundReference, r.paymentReference, r.invoiceNumber, r.amount.toFixed(2), r.reason, r.status, r.isGatewayConfirmed ? 'Yes' : 'No',
    ]);
    return {
      filename: `slotsync-finance-refunds-${filters.startDate}-to-${filters.endDate}.csv`,
      csv: buildCsv(headers, rows),
    };
  }

  // Default P&L / Executive Summary CSV
  const pnl = report.profitAndLoss || getProfitAndLossReport(db, filters).profitAndLoss;
  const headers = ['Line Item', 'Amount ($)', 'Notes'];
  const rows = [
    ['Report Generated At', generatedAt, `${filters.startDate} to ${filters.endDate}`],
    ['Gross Collected Payments', pnl.grossCollectedRevenue.toFixed(2), 'Completed payments'],
    ['Less Processed Refunds', pnl.lessRefunds.toFixed(2), ''],
    ['Net Collected Revenue', pnl.netCollectedRevenue.toFixed(2), ''],
    ['Invoiced Amount (Reference)', pnl.invoicedAmountReference.toFixed(2), 'Non-void invoices issued in range'],
    ['Estimated Appointment Revenue (Reference)', pnl.estimatedAppointmentRevenueReference.toFixed(2), 'Catalog estimate, not collected cash'],
    ['Total Operating Expenses', pnl.totalOperatingExpenses.toFixed(2), 'Approved expenses'],
    ['Provider Commissions Incurred', pnl.providerCommissionsIncurred.toFixed(2), 'Earned from collected payments'],
    ['Net Operating Income', pnl.netOperatingIncome.toFixed(2), 'Net collected revenue minus operating expenses'],
    ['Net Income After Commissions', pnl.netIncomeAfterCommissions.toFixed(2), ''],
  ];

  return {
    filename: `slotsync-finance-${report.reportType}-${filters.startDate}-to-${filters.endDate}.csv`,
    csv: buildCsv(headers, rows),
  };
}

module.exports = {
  ALLOWED_REPORT_TYPES,
  getProfitAndLossReport,
  getFinancialReport,
  exportFinancialReportCsv,
};
