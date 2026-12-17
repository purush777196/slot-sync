(function () {
  'use strict';

  const filterState = { status: 'all', page: 1 };

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderFollowupsTab(container, onRefreshOverview) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading follow-ups...');

    try {
      const api = window.SlotSyncCrmAPI;
      const [fuData, custData] = await Promise.all([
        api.getFollowups({ ...filterState, limit: 20 }),
        api.getCustomers({ limit: 50 }).catch(() => ({ customers: [] })),
      ]);

      const followups = fuData.followups || [];
      const customers = custData.customers || [];
      const a = fuData.analytics || {};

      container.innerHTML = `
        <div class="crm-kpi-grid">
          <article class="crm-kpi-card"><div class="crm-kpi-label">Pending Follow-Ups</div><div class="crm-kpi-value">${a.pendingCount || 0}</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Overdue Alerts</div><div class="crm-kpi-value">${a.overdueCount || 0}</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Completed</div><div class="crm-kpi-value">${a.completedCount || 0}</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Completion Rate</div><div class="crm-kpi-value">${a.completionRatePct || 0}%</div></article>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Create Follow-Up Task</h2></div>
          <div class="panel-body">
            <form id="createFollowupForm">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="fuCustomer">Customer *</label>
                  <select id="fuCustomer" class="form-select" required>
                    <option value="">Select customer...</option>
                    ${customers.map(c => `<option value="${c.id}">${escapeHtml(c.fullName)} (${escapeHtml(c.customerCode)})</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="fuAssignedTo">Assigned Staff *</label>
                  <input type="text" id="fuAssignedTo" class="form-input" required placeholder="Staff name">
                </div>
                <div class="form-group">
                  <label class="form-label" for="fuDueDate">Due Date *</label>
                  <input type="date" id="fuDueDate" class="form-input" required>
                </div>
                <div class="form-group">
                  <label class="form-label" for="fuPriority">Priority</label>
                  <select id="fuPriority" class="form-select">
                    <option value="low">Low</option>
                    <option value="medium" selected>Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>
              <div class="form-group">
                <label class="form-label" for="fuReason">Reason *</label>
                <input type="text" id="fuReason" class="form-input" required placeholder="Post-visit check-in, re-booking outreach...">
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Schedule Follow-Up</button>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Follow-Up Queue &amp; Calendar</h2>
            <select id="fuStatusFilter" class="form-select" style="width:auto;">
              <option value="all">All Statuses</option>
              <option value="pending" ${filterState.status === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="overdue" ${filterState.status === 'overdue' ? 'selected' : ''}>Overdue</option>
              <option value="completed" ${filterState.status === 'completed' ? 'selected' : ''}>Completed</option>
            </select>
          </div>
          <div class="panel-body">
            <div class="table-container">
              <table class="table">
                <thead><tr><th>Customer</th><th>Due Date</th><th>Assigned To</th><th>Reason</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  ${followups.length === 0
                    ? '<tr><td colspan="6" class="text-center">No follow-up tasks found.</td></tr>'
                    : followups.map(f => `
                      <tr>
                        <td><strong>${escapeHtml(f.customerName)}</strong></td>
                        <td>${escapeHtml(f.dueDate)} ${f.isOverdue ? '<span class="badge badge-danger">Overdue</span>' : ''}</td>
                        <td>${escapeHtml(f.assignedTo)}</td>
                        <td>${escapeHtml(f.reason)}${f.outcome ? `<br><small><strong>Outcome:</strong> ${escapeHtml(f.outcome)}</small>` : ''}</td>
                        <td><span class="badge badge-${f.status === 'completed' ? 'success' : (f.isOverdue ? 'danger' : 'warning')}">${escapeHtml(f.status)}</span></td>
                        <td class="flex gap-1">
                          ${f.status === 'pending' ? `
                            <button type="button" class="btn btn-success btn-sm" data-fu-complete="${f.id}">Complete</button>
                            ${!f.reminderSent ? `<button type="button" class="btn btn-secondary btn-sm" data-fu-remind="${f.id}">Remind</button>` : ''}
                          ` : ''}
                        </td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      const d = new Date();
      d.setUTCDate(d.getUTCDate() + 2);
      document.getElementById('fuDueDate').value = d.toISOString().slice(0, 10);

      document.getElementById('createFollowupForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api.createFollowup({
            customerId: Number(document.getElementById('fuCustomer').value),
            assignedTo: document.getElementById('fuAssignedTo').value.trim(),
            dueDate: document.getElementById('fuDueDate').value,
            priority: document.getElementById('fuPriority').value,
            reason: document.getElementById('fuReason').value.trim(),
          });
          window.SlotSyncToast?.success('Follow-up task scheduled.');
          await renderFollowupsTab(container, onRefreshOverview);
          onRefreshOverview?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('fuStatusFilter')?.addEventListener('change', (e) => {
        filterState.status = e.target.value;
        renderFollowupsTab(container, onRefreshOverview);
      });

      container.querySelectorAll('[data-fu-remind]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            await api.updateFollowup(btn.dataset.fuRemind, { sendReminder: true });
            window.SlotSyncToast?.success('Follow-up reminder logged.');
            renderFollowupsTab(container, onRefreshOverview);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });

      container.querySelectorAll('[data-fu-complete]').forEach(btn => {
        btn.addEventListener('click', () => {
          window.SlotSyncCrmModals.openModal({
            title: 'Complete Follow-Up',
            bodyHtml: `<label class="form-label" for="fuOutcomeInput">Outcome *</label><input type="text" id="fuOutcomeInput" class="form-input" placeholder="e.g. Customer rebooked for next week">`,
            footerButtons: [
              { label: 'Cancel', className: 'btn-secondary', onClick: (c) => c() },
              {
                label: 'Mark Completed',
                className: 'btn-success',
                onClick: async (close) => {
                  const outcome = document.getElementById('fuOutcomeInput').value.trim() || 'Completed';
                  await api.completeFollowup(btn.dataset.fuComplete, outcome);
                  window.SlotSyncToast?.success('Follow-up completed.');
                  close();
                  await renderFollowupsTab(container, onRefreshOverview);
                  onRefreshOverview?.();
                },
              },
            ],
          });
        });
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderFollowupsTab(container, onRefreshOverview));
    }
  }

  window.SlotSyncCrmFollowups = { renderFollowupsTab };
})();
