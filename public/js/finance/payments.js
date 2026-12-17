(function () {
  'use strict';

  const filterState = { search: '', method: 'all', page: 1 };

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function openReceiptModal(paymentId) {
    try {
      const data = await window.SlotSyncFinanceAPI.getPayment(paymentId);
      const p = data.payment;
      const r = data.receipt;

      window.SlotSyncFinanceModals.openModal({
        title: `Payment Receipt ${r.receiptNumber}`,
        bodyHtml: `
          <div class="alert alert-info mb-2">
            <div class="alert-content"><div class="alert-message">${escapeHtml(r.sourceNotice)}</div></div>
          </div>
          <div class="summary-box">
            <div class="summary-row"><span>Payment Reference</span><strong>${escapeHtml(p.paymentReference)}</strong></div>
            <div class="summary-row"><span>Invoice #</span><span>${escapeHtml(r.invoiceNumber)}</span></div>
            <div class="summary-row"><span>Customer</span><span>${escapeHtml(r.customerName)}</span></div>
            <div class="summary-row"><span>Method</span><span>${escapeHtml(p.method.toUpperCase())}</span></div>
            <div class="summary-row"><span>Payment Date</span><span>${escapeHtml(p.paymentDate)}</span></div>
            <div class="summary-row total"><span>Amount Paid</span><span>$${p.amount.toFixed(2)}</span></div>
            <div class="summary-row"><span>Remaining Invoice Balance</span><span>$${r.remainingBalance.toFixed(2)}</span></div>
          </div>
        `,
        footerButtons: [
          { label: 'Print Receipt', className: 'btn-primary', onClick: () => window.print() },
          { label: 'Close', className: 'btn-secondary', onClick: (c) => c() },
        ],
      });
    } catch (err) {
      window.SlotSyncToast?.error(err.message);
    }
  }

  async function renderPaymentsTab(container, onGlobalRefresh) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading payments...');

    try {
      const api = window.SlotSyncFinanceAPI;
      const [payData, openInvoicesData] = await Promise.all([
        api.getPayments({ ...filterState, limit: 15 }),
        api.getInvoices({ limit: 50 }).catch(() => ({ invoices: [] })),
      ]);

      const payableInvoices = (openInvoicesData.invoices || []).filter(
        i => ['issued', 'partially_paid', 'overdue'].includes(i.status) && i.balanceDueCents > 0
      );
      const payments = payData.payments || [];
      const pg = payData.pagination || { page: 1, totalPages: 1, total: 0 };

      container.innerHTML = `
        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Record Manual Payment</h2>
            <span class="badge badge-warning">Manual Ledger Entry (No Card/CVV Storage)</span>
          </div>
          <div class="panel-body">
            <form id="recordPaymentForm">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="payInvoiceSelect">Invoice *</label>
                  <select id="payInvoiceSelect" class="form-select" required>
                    <option value="">Select open invoice...</option>
                    ${payableInvoices.map(i => `<option value="${i.id}" data-balance="${i.balanceDue}">${escapeHtml(i.invoiceNumber)} - ${escapeHtml(i.customerName)} (Due: $${i.balanceDue.toFixed(2)})</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="payAmount">Amount ($) *</label>
                  <input type="number" id="payAmount" class="form-input" min="0.01" step="0.01" required>
                </div>
                <div class="form-group">
                  <label class="form-label" for="payMethod">Method *</label>
                  <select id="payMethod" class="form-select" required>
                    <option value="cash">Cash</option>
                    <option value="card">Card (Manual Terminal Record)</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="payDate">Payment Date *</label>
                  <input type="date" id="payDate" class="form-input" required>
                </div>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="payNotes">Notes / External Ref (non-sensitive)</label>
                  <input type="text" id="payNotes" class="form-input" placeholder="Optional receipt note">
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Record Payment</button>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Payment Transactions (${pg.total})</h2></div>
          <div class="panel-body">
            <div class="toolbar-inline">
              <input type="search" id="paySearchInput" class="form-input" placeholder="Search ref, invoice..." value="${escapeHtml(filterState.search)}">
              <select id="payMethodFilter" class="form-select">
                <option value="all">All Methods</option>
                <option value="cash" ${filterState.method === 'cash' ? 'selected' : ''}>Cash</option>
                <option value="card" ${filterState.method === 'card' ? 'selected' : ''}>Card</option>
                <option value="upi" ${filterState.method === 'upi' ? 'selected' : ''}>UPI</option>
                <option value="bank_transfer" ${filterState.method === 'bank_transfer' ? 'selected' : ''}>Bank Transfer</option>
              </select>
              <button type="button" id="payFilterBtn" class="btn btn-secondary btn-sm">Filter</button>
            </div>

            <div class="table-container">
              <table class="table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Invoice</th>
                    <th>Customer</th>
                    <th>Date</th>
                    <th>Method</th>
                    <th>Source</th>
                    <th>Amount</th>
                    <th>Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  ${payments.length === 0
                    ? '<tr><td colspan="8" class="text-center">No payment records found.</td></tr>'
                    : payments.map(p => `
                      <tr>
                        <td><strong>${escapeHtml(p.paymentReference)}</strong></td>
                        <td>${escapeHtml(p.invoiceNumber)}</td>
                        <td>${escapeHtml(p.customerName)}</td>
                        <td>${escapeHtml(p.paymentDate)}</td>
                        <td>${escapeHtml(p.method)}</td>
                        <td><span class="badge ${p.gatewayVerified ? 'badge-success' : 'badge-warning'}">${p.gatewayVerified ? 'Gateway Verified' : 'Manual'}</span></td>
                        <td>$${p.amount.toFixed(2)}</td>
                        <td><button type="button" class="btn btn-secondary btn-sm" data-receipt-id="${p.id}">Receipt</button></td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      document.getElementById('payDate').value = new Date().toISOString().slice(0, 10);
      document.getElementById('payInvoiceSelect')?.addEventListener('change', (e) => {
        const opt = e.target.selectedOptions[0];
        if (opt && opt.dataset.balance) {
          document.getElementById('payAmount').value = opt.dataset.balance;
        }
      });

      document.getElementById('recordPaymentForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await api.recordPayment({
            invoiceId: Number(document.getElementById('payInvoiceSelect').value),
            amount: Number(document.getElementById('payAmount').value),
            method: document.getElementById('payMethod').value,
            paymentDate: document.getElementById('payDate').value,
            notes: document.getElementById('payNotes').value.trim(),
            idempotencyKey: `ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          });
          window.SlotSyncToast?.success(`Recorded payment ${res.payment.paymentReference}`);
          await renderPaymentsTab(container, onGlobalRefresh);
          onGlobalRefresh?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('payFilterBtn')?.addEventListener('click', () => {
        filterState.search = document.getElementById('paySearchInput').value;
        filterState.method = document.getElementById('payMethodFilter').value;
        filterState.page = 1;
        renderPaymentsTab(container, onGlobalRefresh);
      });

      container.querySelectorAll('[data-receipt-id]').forEach(btn => {
        btn.addEventListener('click', () => openReceiptModal(btn.dataset.receiptId));
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderPaymentsTab(container, onGlobalRefresh));
    }
  }

  window.SlotSyncFinancePayments = { renderPaymentsTab };
})();
