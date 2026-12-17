(function () {
  'use strict';

  let selectedDate = new Date().toISOString().slice(0, 10);

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderReconciliationTab(container) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Computing reconciliation...');

    try {
      const api = window.SlotSyncFinanceAPI;
      const data = await api.getReconciliation({ date: selectedDate });
      const cur = data.current;
      const history = data.history || [];

      container.innerHTML = `
        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Daily Financial Reconciliation (${escapeHtml(cur.date)})</h2>
            <div class="flex gap-1">
              <input type="date" id="recDateInput" class="form-input" value="${escapeHtml(selectedDate)}" style="width:auto;">
              <button type="button" id="recLoadDateBtn" class="btn btn-secondary btn-sm">Load Date</button>
            </div>
          </div>
          <div class="panel-body">
            <div class="finance-kpi-grid">
              <article class="finance-kpi-card"><div class="finance-kpi-label">Expected (Issued)</div><div class="finance-kpi-value">$${cur.expectedTotal.toFixed(2)}</div></article>
              <article class="finance-kpi-card"><div class="finance-kpi-label">Recorded Payments</div><div class="finance-kpi-value">$${cur.recordedTotal.toFixed(2)}</div><div class="finance-kpi-meta">${cur.paymentCount} payment(s)</div></article>
              <article class="finance-kpi-card"><div class="finance-kpi-label">Cash / Card / UPI / Bank</div><div class="finance-kpi-value" style="font-size:1rem;">$${cur.byMethod.cash.toFixed(2)} / $${cur.byMethod.card.toFixed(2)} / $${cur.byMethod.upi.toFixed(2)} / $${cur.byMethod.bankTransfer.toFixed(2)}</div></article>
              <article class="finance-kpi-card"><div class="finance-kpi-label">Discrepancy</div><div class="finance-kpi-value">$${cur.discrepancy.toFixed(2)}</div><div class="finance-kpi-meta">Suggested: ${escapeHtml(cur.suggestedStatus)}</div></article>
              <article class="finance-kpi-card"><div class="finance-kpi-label">Outstanding Balances</div><div class="finance-kpi-value">$${cur.outstandingBalance.toFixed(2)}</div></article>
              <article class="finance-kpi-card"><div class="finance-kpi-label">Refunds / Commission Liab.</div><div class="finance-kpi-value" style="font-size:1.1rem;">$${cur.refundTotal.toFixed(2)} / $${cur.commissionLiability.toFixed(2)}</div></article>
            </div>

            <form id="saveReconciliationForm">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="recStatus">Closing Status</label>
                  <select id="recStatus" class="form-select">
                    <option value="matched" ${(cur.savedRecord?.status || cur.suggestedStatus) === 'matched' ? 'selected' : ''}>Matched</option>
                    <option value="discrepancy" ${(cur.savedRecord?.status || cur.suggestedStatus) === 'discrepancy' ? 'selected' : ''}>Discrepancy</option>
                    <option value="resolved" ${cur.savedRecord?.status === 'resolved' ? 'selected' : ''}>Resolved</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="recNotes">Reconciliation Notes</label>
                  <input type="text" id="recNotes" class="form-input" value="${escapeHtml(cur.savedRecord?.notes || '')}" placeholder="Closing notes (historical payments remain unchanged)">
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Save Daily Closing Snapshot</button>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Reconciliation History</h2></div>
          <div class="panel-body">
            <div class="table-container">
              <table class="table">
                <thead><tr><th>Date</th><th>Expected</th><th>Recorded</th><th>Discrepancy</th><th>Status</th><th>Notes</th></tr></thead>
                <tbody>
                  ${history.length === 0
                    ? '<tr><td colspan="6" class="text-center">No daily reconciliations saved yet.</td></tr>'
                    : history.map(h => `
                      <tr>
                        <td><strong>${escapeHtml(h.reconciliationDate)}</strong></td>
                        <td>$${h.expectedTotal.toFixed(2)}</td>
                        <td>$${h.recordedTotal.toFixed(2)}</td>
                        <td>$${h.discrepancy.toFixed(2)}</td>
                        <td><span class="badge badge-${h.status === 'matched' || h.status === 'resolved' ? 'success' : 'warning'}">${escapeHtml(h.status)}</span></td>
                        <td>${escapeHtml(h.notes || '')}</td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      document.getElementById('recLoadDateBtn')?.addEventListener('click', () => {
        selectedDate = document.getElementById('recDateInput').value || selectedDate;
        renderReconciliationTab(container);
      });

      document.getElementById('saveReconciliationForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api.saveReconciliation({
            date: selectedDate,
            status: document.getElementById('recStatus').value,
            notes: document.getElementById('recNotes').value.trim(),
          });
          window.SlotSyncToast?.success(`Saved reconciliation for ${selectedDate}.`);
          renderReconciliationTab(container);
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderReconciliationTab(container));
    }
  }

  window.SlotSyncFinanceReconciliation = { renderReconciliationTab };
})();
