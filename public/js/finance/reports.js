(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderReportsTab(container) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading financial reports & audit logs...');

    try {
      const api = window.SlotSyncFinanceAPI;
      const filters = window.SlotSyncFinanceFilters.getFilters();
      const [pnlData, auditData] = await Promise.all([
        api.getProfitLoss(filters),
        api.getAuditLogs({ limit: 25 }),
      ]);

      const pnl = pnlData.profitAndLoss;
      const logs = auditData.logs || [];

      const exportButtons = [
        { type: 'profit-loss', label: 'Profit & Loss (CSV)' },
        { type: 'outstanding', label: 'Outstanding Invoices (CSV)' },
        { type: 'refunds', label: 'Refund Summary (CSV)' },
        { type: 'provider-earnings', label: 'Provider Earnings (CSV)' },
        { type: 'expenses', label: 'Expense Summary (CSV)' },
        { type: 'tax', label: 'Tax Summary (CSV)' },
      ];

      container.innerHTML = `
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Profit &amp; Loss Statement</h2>
              <p class="filter-meta-text">Generated: ${escapeHtml(pnlData.generatedAt)} | Window: ${escapeHtml(filters.startDate)} to ${escapeHtml(filters.endDate)}</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="pnlPrintBtn">Print Financial Statement</button>
          </div>
          <div class="panel-body">
            <div class="summary-box">
              <div class="summary-row"><span>Gross Collected Payments</span><span>$${pnl.grossCollectedRevenue.toFixed(2)}</span></div>
              <div class="summary-row"><span>Less Processed Refunds</span><span>-$${pnl.lessRefunds.toFixed(2)}</span></div>
              <div class="summary-row total"><span>Net Collected Revenue</span><span>$${pnl.netCollectedRevenue.toFixed(2)}</span></div>
              <div class="summary-row"><span>Total Operating Expenses</span><span>-$${pnl.totalOperatingExpenses.toFixed(2)}</span></div>
              <div class="summary-row"><span>Provider Commissions Incurred</span><span>-$${pnl.providerCommissionsIncurred.toFixed(2)}</span></div>
              <div class="summary-row total"><span>Net Operating Income (Before Commissions)</span><span>$${pnl.netOperatingIncome.toFixed(2)}</span></div>
              <div class="summary-row total"><span>Net Income After Commissions</span><span>$${pnl.netIncomeAfterCommissions.toFixed(2)}</span></div>
            </div>

            <div class="flex gap-1 mt-2" style="flex-wrap:wrap;">
              ${exportButtons.map(b => `<button type="button" class="btn btn-primary btn-sm" data-fin-export="${b.type}">${escapeHtml(b.label)}</button>`).join('')}
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Financial Audit Trail</h2></div>
          <div class="panel-body">
            <div class="table-container">
              <table class="table">
                <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
                <tbody>
                  ${logs.length === 0
                    ? '<tr><td colspan="5" class="text-center">No financial audit entries yet.</td></tr>'
                    : logs.map(l => `
                      <tr>
                        <td>${escapeHtml(l.createdAt)}</td>
                        <td>${escapeHtml(l.actor)}</td>
                        <td><span class="badge badge-info">${escapeHtml(l.action)}</span></td>
                        <td>${escapeHtml(l.entityType)} #${l.entityId ?? '-'}</td>
                        <td>${escapeHtml(l.details)}</td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      document.getElementById('pnlPrintBtn')?.addEventListener('click', () => window.print());
      container.querySelectorAll('[data-fin-export]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            const fname = await api.exportReportCsv({ ...filters, reportType: btn.dataset.finExport });
            window.SlotSyncToast?.success(`Downloaded ${fname}`);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderReportsTab(container));
    }
  }

  window.SlotSyncFinanceReports = { renderReportsTab };
})();
