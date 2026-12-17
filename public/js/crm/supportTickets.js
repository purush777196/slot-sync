(function () {
  'use strict';

  const filterState = { search: '', status: 'all', priority: 'all', page: 1 };

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function openTicketModal(ticketId, onRefresh) {
    try {
      const api = window.SlotSyncCrmAPI;
      const detail = await api.getTicket(ticketId);
      const t = detail.ticket;
      const msgs = detail.messages || [];

      window.SlotSyncCrmModals.openModal({
        title: `${t.ticketReference}: ${t.subject}`,
        bodyHtml: `
          <div class="summary-box mb-2">
            <div class="summary-row"><span>Customer</span><strong>${escapeHtml(t.customerName)}</strong></div>
            <div class="summary-row"><span>Status / Priority</span><span>${escapeHtml(t.status)} / ${escapeHtml(t.priority)}</span></div>
            <div class="summary-row"><span>Assigned To</span><span>${escapeHtml(t.assignedTo || 'Unassigned')}</span></div>
          </div>
          <div class="toolbar-inline">
            <select id="tktModalStatus" class="form-select">
              <option value="open" ${t.status === 'open' ? 'selected' : ''}>Open</option>
              <option value="assigned" ${t.status === 'assigned' ? 'selected' : ''}>Assigned</option>
              <option value="in_progress" ${t.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
              <option value="resolved" ${t.status === 'resolved' ? 'selected' : ''}>Resolved</option>
              <option value="closed" ${t.status === 'closed' ? 'selected' : ''}>Closed</option>
            </select>
            <button type="button" id="tktUpdateStatusBtn" class="btn btn-primary btn-sm">Update Status</button>
            <input type="text" id="tktAssignInput" class="form-input" placeholder="Assignee name" value="${escapeHtml(t.assignedTo || '')}">
            <button type="button" id="tktAssignBtn" class="btn btn-secondary btn-sm">Assign</button>
          </div>
          <div class="timeline-list mb-2">
            ${msgs.map(m => `
              <div class="timeline-item" style="border-left-color:${m.isInternal ? 'var(--warning)' : 'var(--primary)'};">
                <div class="flex" style="justify-content:space-between;">
                  <strong>${escapeHtml(m.senderName)} ${m.isInternal ? '<span class="badge badge-warning">Internal Staff Note</span>' : ''}</strong>
                  <span class="timeline-meta">${escapeHtml(m.createdAt)}</span>
                </div>
                <p>${escapeHtml(m.message)}</p>
              </div>
            `).join('')}
          </div>
          <textarea id="tktReplyInput" class="form-textarea" rows="2" placeholder="Reply or internal note..."></textarea>
          <label class="form-checkbox mt-1"><input type="checkbox" id="tktInternalCheck"> Internal Staff Note (hidden from customer)</label>
        `,
        footerButtons: [
          {
            label: 'Send Message',
            className: 'btn-primary',
            onClick: async (close) => {
              const msg = document.getElementById('tktReplyInput').value.trim();
              if (!msg) return;
              await api.addTicketMessage(t.id, {
                message: msg,
                isInternal: document.getElementById('tktInternalCheck').checked,
              });
              window.SlotSyncToast?.success('Message posted.');
              close();
              openTicketModal(t.id, onRefresh);
              onRefresh?.();
            },
          },
          { label: 'Close', className: 'btn-secondary', onClick: (c) => c() },
        ],
      });

      document.getElementById('tktUpdateStatusBtn')?.addEventListener('click', async () => {
        await api.updateTicketStatus(t.id, { status: document.getElementById('tktModalStatus').value });
        window.SlotSyncToast?.success('Status updated.');
        window.SlotSyncCrmModals.closeModal();
        onRefresh?.();
      });

      document.getElementById('tktAssignBtn')?.addEventListener('click', async () => {
        const assignee = document.getElementById('tktAssignInput').value.trim();
        if (!assignee) return;
        await api.assignTicket(t.id, assignee);
        window.SlotSyncToast?.success(`Assigned to ${assignee}.`);
        window.SlotSyncCrmModals.closeModal();
        onRefresh?.();
      });
    } catch (err) {
      window.SlotSyncToast?.error(err.message);
    }
  }

  async function renderSupportTab(container, onRefreshOverview) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading support tickets...');

    try {
      const api = window.SlotSyncCrmAPI;
      const [tktData, custData] = await Promise.all([
        api.getTickets({ ...filterState, limit: 15 }),
        api.getCustomers({ limit: 50 }).catch(() => ({ customers: [] })),
      ]);

      const tickets = tktData.tickets || [];
      const customers = custData.customers || [];
      const a = tktData.analytics || {};

      container.innerHTML = `
        <div class="crm-kpi-grid">
          <article class="crm-kpi-card"><div class="crm-kpi-label">Total Tickets</div><div class="crm-kpi-value">${a.total || 0}</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Active Queue</div><div class="crm-kpi-value">${a.activeCount || 0}</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Resolved / Closed</div><div class="crm-kpi-value">${a.resolvedCount || 0}</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Urgent Open</div><div class="crm-kpi-value">${a.urgentOpen || 0}</div></article>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Create Support Ticket</h2></div>
          <div class="panel-body">
            <form id="createTicketForm">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="tktCustomer">Customer *</label>
                  <select id="tktCustomer" class="form-select" required>
                    <option value="">Select customer...</option>
                    ${customers.map(c => `<option value="${c.id}">${escapeHtml(c.fullName)} (${escapeHtml(c.customerCode)})</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="tktCategory">Category</label>
                  <select id="tktCategory" class="form-select">
                    <option value="booking">Booking</option>
                    <option value="billing">Billing</option>
                    <option value="service">Service</option>
                    <option value="technical">Technical</option>
                    <option value="feedback">Feedback</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="tktPriority">Priority</label>
                  <select id="tktPriority" class="form-select">
                    <option value="low">Low</option>
                    <option value="medium" selected>Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="tktSubject">Subject *</label>
                  <input type="text" id="tktSubject" class="form-input" required placeholder="Brief issue summary">
                </div>
              </div>
              <div class="form-group">
                <label class="form-label" for="tktDesc">Description *</label>
                <textarea id="tktDesc" class="form-textarea" rows="2" required placeholder="Issue details..."></textarea>
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Create Support Ticket</button>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Support Tickets</h2></div>
          <div class="panel-body">
            <div class="toolbar-inline">
              <input type="search" id="tktSearchInput" class="form-input" placeholder="Search ref, subject..." value="${escapeHtml(filterState.search)}">
              <select id="tktStatusFilter" class="form-select">
                <option value="all">All Statuses</option>
                <option value="open" ${filterState.status === 'open' ? 'selected' : ''}>Open</option>
                <option value="assigned" ${filterState.status === 'assigned' ? 'selected' : ''}>Assigned</option>
                <option value="in_progress" ${filterState.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
                <option value="resolved" ${filterState.status === 'resolved' ? 'selected' : ''}>Resolved</option>
                <option value="closed" ${filterState.status === 'closed' ? 'selected' : ''}>Closed</option>
              </select>
              <button type="button" id="tktFilterBtn" class="btn btn-secondary btn-sm">Filter</button>
            </div>
            <div class="table-container">
              <table class="table">
                <thead><tr><th>Ref</th><th>Customer</th><th>Subject</th><th>Priority</th><th>Status</th><th>Assigned</th><th>Action</th></tr></thead>
                <tbody>
                  ${tickets.length === 0
                    ? '<tr><td colspan="7" class="text-center">No support tickets found.</td></tr>'
                    : tickets.map(t => `
                      <tr>
                        <td><strong>${escapeHtml(t.ticketReference)}</strong></td>
                        <td>${escapeHtml(t.customerName)}</td>
                        <td>${escapeHtml(t.subject)}</td>
                        <td><span class="badge badge-${t.priority === 'urgent' || t.priority === 'high' ? 'danger' : 'info'}">${escapeHtml(t.priority)}</span></td>
                        <td>${escapeHtml(t.status)}</td>
                        <td>${escapeHtml(t.assignedTo || 'Unassigned')}</td>
                        <td><button type="button" class="btn btn-secondary btn-sm" data-open-ticket="${t.id}">Manage</button></td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      document.getElementById('createTicketForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await api.createTicket({
            customerId: Number(document.getElementById('tktCustomer').value),
            category: document.getElementById('tktCategory').value,
            priority: document.getElementById('tktPriority').value,
            subject: document.getElementById('tktSubject').value.trim(),
            description: document.getElementById('tktDesc').value.trim(),
          });
          window.SlotSyncToast?.success(`Created ticket ${res.ticket.ticketReference}`);
          await renderSupportTab(container, onRefreshOverview);
          onRefreshOverview?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('tktFilterBtn')?.addEventListener('click', () => {
        filterState.search = document.getElementById('tktSearchInput').value;
        filterState.status = document.getElementById('tktStatusFilter').value;
        renderSupportTab(container, onRefreshOverview);
      });

      container.querySelectorAll('[data-open-ticket]').forEach(btn => {
        btn.addEventListener('click', () => openTicketModal(btn.dataset.openTicket, () => {
          renderSupportTab(container, onRefreshOverview);
          onRefreshOverview?.();
        }));
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderSupportTab(container, onRefreshOverview));
    }
  }

  window.SlotSyncCrmSupport = { renderSupportTab };
})();
