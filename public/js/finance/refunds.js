(function () {
  'use strict';

  const filterState = { status: 'all', page: 1 };

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderRefundsTab(container, onGlobalRefresh) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading refunds...');

    try {
      const api = window.SlotSyncFinanceAPI;
      const [refundData, payData] = await Promise.all([
        api.getRefunds({ ...filterState, limit: 20 }),
        api.getPayments({ limit: 50 }).catch(() => ({ payments: [] })),
      ]);

      const refunds = refundData.refunds || [];
      const payments = payData.payments || [];

      container.innerHTML = `
        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Create Refund Request</h2>
            <span class="badge badge-warning">Manual Ledger Tracking (No Auto Gateway Claim)</span>
          </div>
          <div class="panel-body">
            <form id="createRefundForm">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="refPaymentSelect">Payment *</label>
                  <select id="refPaymentSelect" class="form-select" required>
                    <option value="">Select payment...</option>
                    ${payments.map(p => `<option value="${p.id}" data-amt="${p.amount}">${escapeHtml(p.paymentReference)} - ${escapeHtml(p.invoiceNumber)} ($${p.amount.toFixed(2)})</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="refType">Refund Type</label>
                  <select id="refType" class="form-select">
                    <option value="partial">Partial Refund</option>
                    <option value="full">Full Remaining Amount</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="refAmount">Amount ($) *</label>
                  <input type="number" id="refAmount" class="form-input" min="0.01" step="0.01" required>
                </div>
                <div class="form-group">
                  <label class="form-label" for="refReason">Reason *</label>
                  <select id="refReason" class="form-select" required>
                    <option value="Appointment cancelled">Appointment cancelled</option>
                    <option value="Service adjustment">Service adjustment</option>
                    <option value="Duplicate billing">Duplicate billing</option>
                    <option value="Customer dissatisfaction">Customer dissatisfaction</option>
                  </select>
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Submit Refund Request</button>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Refund Queue &amp; History</h2>
            <select id="refStatusFilter" class="form-select" style="width:auto;">
              <option value="all">All Statuses</option>
              <option value="pending" ${filterState.status === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="approved" ${filterState.status === 'approved' ? 'selected' : ''}>Approved</option>
              <option value="processed" ${filterState.status === 'processed' ? 'selected' : ''}>Processed</option>
              <option value="rejected" ${filterState.status === 'rejected' ? 'selected' : ''}>Rejected</option>
            </select>
          </div>
          <div class="panel-body">
            <div class="table-container">
              <table class="table">
                <thead>
                  <tr>
                    <th>Refund Ref</th>
                    <th>Payment / Invoice</th>
                    <th>Amount</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Gateway Confirmation</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${refunds.length === 0
                    ? '<tr><td colspan="7" class="text-center">No refund requests found.</td></tr>'
                    : refunds.map(r => `
                      <tr>
                        <td><strong>${escapeHtml(r.refundReference)}</strong></td>
                        <td>${escapeHtml(r.paymentReference)} / ${escapeHtml(r.invoiceNumber)}</td>
                        <td>$${r.amount.toFixed(2)}</td>
                        <td>${escapeHtml(r.reason)}</td>
                        <td><span class="badge badge-${r.status === 'processed' ? 'success' : (r.status === 'rejected' ? 'danger' : 'warning')}">${escapeHtml(r.status)}</span></td>
                        <td>${r.isGatewayConfirmed ? 'Gateway Confirmed' : 'Manual Ledger Only'}</td>
                        <td>
                          ${r.status === 'pending' ? `
                            <button type="button" class="btn btn-primary btn-sm" data-ref-action="approved" data-ref-id="${r.id}">Approve</button>
                            <button type="button" class="btn btn-danger btn-sm" data-ref-action="rejected" data-ref-id="${r.id}">Reject</button>
                          ` : ''}
                          ${r.status === 'approved' ? `
                            <button type="button" class="btn btn-success btn-sm" data-ref-action="processed" data-ref-id="${r.id}">Mark Processed</button>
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

      document.getElementById('refType')?.addEventListener('change', (e) => {
        const isFull = e.target.value === 'full';
        const amtInput = document.getElementById('refAmount');
        if (amtInput) {
          amtInput.disabled = isFull;
          if (isFull) {
            const opt = document.getElementById('refPaymentSelect')?.selectedOptions[0];
            amtInput.value = opt?.dataset?.amt || '';
          }
        }
      });

      document.getElementById('createRefundForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const refundType = document.getElementById('refType').value;
          const res = await api.createRefund({
            paymentId: Number(document.getElementById('refPaymentSelect').value),
            refundType,
            amount: refundType === 'full' ? undefined : Number(document.getElementById('refAmount').value),
            reason: document.getElementById('refReason').value,
          });
          window.SlotSyncToast?.success(`Refund request ${res.refund.refundReference} created.`);
          await renderRefundsTab(container, onGlobalRefresh);
          onGlobalRefresh?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('refStatusFilter')?.addEventListener('change', (e) => {
        filterState.status = e.target.value;
        renderRefundsTab(container, onGlobalRefresh);
      });

      container.querySelectorAll('[data-ref-action]').forEach(btn => {
        btn.addEventListener('click', () => {
          const status = btn.dataset.refAction;
          const id = btn.dataset.refId;
          window.SlotSyncFinanceModals.confirmAction({
            title: `Update Refund to ${status}`,
            message: status === 'processed'
              ? 'Processing updates the invoice balance and adjusts provider commissions. No external gateway refund is claimed unless confirmed externally.'
              : `Confirm transitioning this refund request to ${status}?`,
            confirmLabel: `Set ${status}`,
            confirmClass: status === 'rejected' ? 'btn-danger' : 'btn-primary',
            onConfirm: async (_r, close) => {
              await api.updateRefundStatus(id, { status });
              window.SlotSyncToast?.success(`Refund marked ${status}.`);
              close();
              await renderRefundsTab(container, onGlobalRefresh);
              onGlobalRefresh?.();
            },
          });
        });
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderRefundsTab(container, onGlobalRefresh));
    }
  }

  window.SlotSyncFinanceRefunds = { renderRefundsTab };
})();
