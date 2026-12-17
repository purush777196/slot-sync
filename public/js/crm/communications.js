(function () {
  'use strict';

  const filterState = { search: '', type: 'all', channel: 'all', page: 1 };

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderCommunicationsTab(container) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading communication timeline...');

    try {
      const data = await window.SlotSyncCrmAPI.getCommunications({ ...filterState, limit: 25 });
      const comms = data.communications || [];

      container.innerHTML = `
        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Communication History</h2>
            <span class="badge badge-info">Unified CRM + Notifications Ledger (Unconfirmed External Delivery Marked 'logged')</span>
          </div>
          <div class="panel-body">
            <div class="toolbar-inline">
              <input type="search" id="commSearchInput" class="form-input" placeholder="Search customer, message..." value="${escapeHtml(filterState.search)}">
              <select id="commTypeFilter" class="form-select">
                <option value="all">All Types</option>
                <option value="confirmation" ${filterState.type === 'confirmation' ? 'selected' : ''}>Confirmation</option>
                <option value="cancellation" ${filterState.type === 'cancellation' ? 'selected' : ''}>Cancellation</option>
                <option value="reminder" ${filterState.type === 'reminder' ? 'selected' : ''}>Reminder</option>
                <option value="support" ${filterState.type === 'support' ? 'selected' : ''}>Support</option>
                <option value="followup" ${filterState.type === 'followup' ? 'selected' : ''}>Follow-up</option>
              </select>
              <select id="commChanFilter" class="form-select">
                <option value="all">All Channels</option>
                <option value="email" ${filterState.channel === 'email' ? 'selected' : ''}>Email</option>
                <option value="sms" ${filterState.channel === 'sms' ? 'selected' : ''}>SMS</option>
                <option value="phone" ${filterState.channel === 'phone' ? 'selected' : ''}>Phone</option>
              </select>
              <button type="button" id="commApplyBtn" class="btn btn-secondary btn-sm">Filter</button>
            </div>

            <div class="table-container">
              <table class="table">
                <thead><tr><th>Timestamp</th><th>Customer</th><th>Type / Channel</th><th>Message</th><th>Delivery Status</th></tr></thead>
                <tbody>
                  ${comms.length === 0
                    ? '<tr><td colspan="5" class="text-center">No communication records found.</td></tr>'
                    : comms.map(c => `
                      <tr>
                        <td>${escapeHtml(c.createdAt)}</td>
                        <td>${escapeHtml(c.customerName || '—')}</td>
                        <td><span class="badge badge-info">${escapeHtml(c.type)}</span> / ${escapeHtml(c.channel)}</td>
                        <td><strong>${escapeHtml(c.subject)}</strong><br>${escapeHtml(c.message)}</td>
                        <td><span class="badge badge-${c.deliveryConfirmed ? 'success' : 'warning'}">${escapeHtml(c.deliveryStatus)}</span></td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      document.getElementById('commApplyBtn')?.addEventListener('click', () => {
        filterState.search = document.getElementById('commSearchInput').value;
        filterState.type = document.getElementById('commTypeFilter').value;
        filterState.channel = document.getElementById('commChanFilter').value;
        renderCommunicationsTab(container);
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderCommunicationsTab(container));
    }
  }

  window.SlotSyncCrmCommunications = { renderCommunicationsTab };
})();
