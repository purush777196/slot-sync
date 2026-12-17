(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderCommissionsTab(container, onGlobalRefresh) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading provider commissions...');

    try {
      const api = window.SlotSyncFinanceAPI;
      const catalog = window.SlotSyncFinanceFilters.getCatalog();
      const data = await api.getCommissions();
      const earnings = data.providerEarnings || [];
      const rules = data.rules || [];
      const settlements = data.settlements || [];

      container.innerHTML = `
        <div class="finance-grid-2">
          <div class="panel">
            <div class="panel-header"><h2 class="panel-title">Configure Commission Rule</h2></div>
            <div class="panel-body">
              <form id="commissionRuleForm">
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label" for="commProvider">Provider *</label>
                    <select id="commProvider" class="form-select" required>
                      ${catalog.providers.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="commType">Type *</label>
                    <select id="commType" class="form-select">
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed">Fixed Amount ($)</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="commValue">Rate (%) or Fixed ($) *</label>
                    <input type="number" id="commValue" class="form-input" min="0" step="0.01" required value="20">
                  </div>
                </div>
                <button type="submit" class="btn btn-primary btn-sm">Save Commission Rule</button>
              </form>
            </div>
          </div>

          <div class="panel">
            <div class="panel-header"><h2 class="panel-title">Settle Pending Commissions</h2></div>
            <div class="panel-body">
              <form id="settlementForm">
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label" for="settleProvider">Provider *</label>
                    <select id="settleProvider" class="form-select" required>
                      ${earnings.map(e => `<option value="${e.providerId}">${escapeHtml(e.providerName)} (Pending: $${e.pending.toFixed(2)})</option>`).join('')}
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="settleEnd">Through Date *</label>
                    <input type="date" id="settleEnd" class="form-input" required>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="settleNotes">Notes</label>
                    <input type="text" id="settleNotes" class="form-input" placeholder="Payout batch note">
                  </div>
                </div>
                <button type="submit" class="btn btn-success btn-sm">Settle Pending Payout</button>
              </form>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Provider Commission Overview &amp; Active Rules</h2></div>
          <div class="panel-body">
            <div class="table-container">
              <table class="table">
                <thead>
                  <tr><th>Provider</th><th>Specialty</th><th>Active Rule</th><th>Pending Liability</th><th>Settled</th><th>Total Earned</th></tr>
                </thead>
                <tbody>
                  ${earnings.map(e => {
                    const rule = rules.find(r => r.providerId === e.providerId);
                    const ruleText = rule
                      ? (rule.commissionType === 'percentage' ? `${rule.ratePct}%` : `$${rule.fixedAmount.toFixed(2)} fixed`)
                      : 'Not configured';
                    return `
                      <tr>
                        <td><strong>${escapeHtml(e.providerName)}</strong></td>
                        <td>${escapeHtml(e.specialty)}</td>
                        <td>${escapeHtml(ruleText)}</td>
                        <td>$${e.pending.toFixed(2)}</td>
                        <td>$${e.settled.toFixed(2)}</td>
                        <td>$${e.total.toFixed(2)}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Recent Settlements</h2></div>
          <div class="panel-body">
            <div class="table-container">
              <table class="table">
                <thead><tr><th>Settlement Ref</th><th>Provider</th><th>Period</th><th>Net Payout</th><th>Settled By</th></tr></thead>
                <tbody>
                  ${settlements.length === 0
                    ? '<tr><td colspan="5" class="text-center">No commission settlements yet.</td></tr>'
                    : settlements.map(s => `
                      <tr>
                        <td><strong>${escapeHtml(s.settlementReference)}</strong></td>
                        <td>${escapeHtml(s.providerName)}</td>
                        <td>${escapeHtml(s.periodStart)} to ${escapeHtml(s.periodEnd)}</td>
                        <td>$${s.netPayout.toFixed(2)}</td>
                        <td>${escapeHtml(s.settledBy)}</td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      document.getElementById('settleEnd').value = new Date().toISOString().slice(0, 10);

      document.getElementById('commissionRuleForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const type = document.getElementById('commType').value;
        const val = Number(document.getElementById('commValue').value);
        try {
          await api.setCommissionRule({
            providerId: Number(document.getElementById('commProvider').value),
            commissionType: type,
            ratePct: type === 'percentage' ? val : undefined,
            fixedAmount: type === 'fixed' ? val : undefined,
          });
          window.SlotSyncToast?.success('Commission rule saved.');
          await renderCommissionsTab(container, onGlobalRefresh);
          onGlobalRefresh?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('settlementForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await api.createSettlement({
            providerId: Number(document.getElementById('settleProvider').value),
            periodStart: '1970-01-01',
            periodEnd: document.getElementById('settleEnd').value,
            notes: document.getElementById('settleNotes').value.trim(),
          });
          window.SlotSyncToast?.success(`Settled ${res.settlement.settlementReference} ($${res.settlement.netPayout.toFixed(2)})`);
          await renderCommissionsTab(container, onGlobalRefresh);
          onGlobalRefresh?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderCommissionsTab(container, onGlobalRefresh));
    }
  }

  window.SlotSyncFinanceCommissions = { renderCommissionsTab };
})();
