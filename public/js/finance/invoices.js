(function () {
  'use strict';

  const filterState = { search: '', status: 'all', sortBy: 'id', sortOrder: 'desc', page: 1 };

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function openInvoiceDetailsModal(invoiceId, onRefresh) {
    try {
      const detail = await window.SlotSyncFinanceAPI.getInvoice(invoiceId);
      const inv = detail.invoice;
      const itemsHtml = detail.items.map(it => `
        <tr>
          <td>${escapeHtml(it.description)}</td>
          <td>$${Number(it.unitPrice).toFixed(2)}</td>
          <td>${it.quantity}</td>
          <td>$${Number(it.lineTotal).toFixed(2)}</td>
        </tr>
      `).join('');

      const footerButtons = [
        { label: 'Print Invoice', className: 'btn-secondary', onClick: () => window.print() },
      ];
      if (inv.status === 'draft') {
        footerButtons.push({
          label: 'Issue Invoice',
          className: 'btn-primary',
          onClick: async (close) => {
            await window.SlotSyncFinanceAPI.updateInvoice(inv.id, { status: 'issued' });
            window.SlotSyncToast?.success(`Invoice ${inv.invoiceNumber} issued.`);
            close();
            onRefresh();
          },
        });
      }
      if (inv.status !== 'void' && (inv.paid - inv.refunded) <= 0) {
        footerButtons.push({
          label: 'Void Invoice',
          className: 'btn-danger',
          onClick: () => {
            window.SlotSyncFinanceModals.confirmAction({
              title: `Void ${inv.invoiceNumber}`,
              message: 'Voiding an invoice cancels it permanently and logs an audit entry.',
              confirmLabel: 'Void Invoice',
              promptReason: true,
              onConfirm: async (reason, close) => {
                await window.SlotSyncFinanceAPI.voidInvoice(inv.id, reason);
                window.SlotSyncToast?.success(`Invoice ${inv.invoiceNumber} voided.`);
                close();
                onRefresh();
              },
            });
          },
        });
      }
      footerButtons.push({ label: 'Close', className: 'btn-secondary', onClick: (c) => c() });

      window.SlotSyncFinanceModals.openModal({
        title: `Invoice ${inv.invoiceNumber}`,
        bodyHtml: `
          <div class="summary-box">
            <div class="summary-row"><span>Customer</span><strong>${escapeHtml(inv.customerName)} (${escapeHtml(inv.customerEmail || 'N/A')})</strong></div>
            <div class="summary-row"><span>Provider</span><span>${escapeHtml(inv.providerName || 'N/A')}</span></div>
            <div class="summary-row"><span>Status</span><span class="badge badge-info">${escapeHtml(inv.status)}</span></div>
            <div class="summary-row"><span>Issue / Due</span><span>${escapeHtml(inv.issueDate)} / ${escapeHtml(inv.dueDate)}</span></div>
          </div>
          <div class="table-container mt-2">
            <table class="table">
              <thead><tr><th>Item</th><th>Unit Price</th><th>Qty</th><th>Line Total</th></tr></thead>
              <tbody>${itemsHtml}</tbody>
            </table>
          </div>
          <div class="summary-box">
            <div class="summary-row"><span>Subtotal</span><span>$${inv.subtotal.toFixed(2)}</span></div>
            <div class="summary-row"><span>Discount ${inv.couponCode ? `(${escapeHtml(inv.couponCode)})` : ''}</span><span>-$${inv.discount.toFixed(2)}</span></div>
            <div class="summary-row"><span>Tax (${inv.taxRatePct}%)</span><span>$${inv.tax.toFixed(2)}</span></div>
            <div class="summary-row total"><span>Grand Total</span><span>$${inv.total.toFixed(2)}</span></div>
            <div class="summary-row"><span>Paid (Net of $${inv.refunded.toFixed(2)} refunded)</span><span>$${(inv.paid - inv.refunded).toFixed(2)}</span></div>
            <div class="summary-row total"><span>Balance Due</span><span>$${inv.balanceDue.toFixed(2)}</span></div>
          </div>
        `,
        footerButtons,
      });
    } catch (err) {
      window.SlotSyncToast?.error(err.message);
    }
  }

  async function renderInvoicesTab(container, onGlobalRefresh) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading invoices...');

    try {
      const api = window.SlotSyncFinanceAPI;
      const catalog = window.SlotSyncFinanceFilters.getCatalog();
      const [invData, billableData] = await Promise.all([
        api.getInvoices({ ...filterState, limit: 10 }),
        api.getBillableAppointments().catch(() => ({ appointments: [] })),
      ]);

      const invoices = invData.invoices || [];
      const pg = invData.pagination || { page: 1, totalPages: 1, total: 0 };
      const billable = billableData.appointments || [];

      container.innerHTML = `
        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Create Invoice</h2></div>
          <div class="panel-body">
            <form id="createInvoiceForm">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="invAppointmentSelect">Link Appointment (optional)</label>
                  <select id="invAppointmentSelect" class="form-select">
                    <option value="">Custom Invoice (no appointment)</option>
                    ${billable.map(a => `<option value="${a.id}" data-client="${escapeHtml(a.client_name)}" data-email="${escapeHtml(a.client_email)}" data-provider="${a.provider_id}" data-service="${a.service_id || ''}" data-svcname="${escapeHtml(a.service_name || '')}" data-price="${a.service_price ?? 0}">${escapeHtml(a.booking_code)} - ${escapeHtml(a.client_name)} (${escapeHtml(a.date)})</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="invCustomerName">Customer Name *</label>
                  <input type="text" id="invCustomerName" class="form-input" required placeholder="Full name">
                </div>
                <div class="form-group">
                  <label class="form-label" for="invCustomerEmail">Customer Email</label>
                  <input type="email" id="invCustomerEmail" class="form-input" placeholder="client@example.com">
                </div>
                <div class="form-group">
                  <label class="form-label" for="invProviderSelect">Provider</label>
                  <select id="invProviderSelect" class="form-select">
                    <option value="">None</option>
                    ${catalog.providers.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')}
                  </select>
                </div>
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="invDueDate">Due Date *</label>
                  <input type="date" id="invDueDate" class="form-input" required>
                </div>
                <div class="form-group">
                  <label class="form-label" for="invTaxPct">Tax Rate (%)</label>
                  <input type="number" id="invTaxPct" class="form-input" min="0" max="100" step="0.01" value="0">
                </div>
                <div class="form-group">
                  <label class="form-label" for="invDiscount">Manual Discount ($)</label>
                  <input type="number" id="invDiscount" class="form-input" min="0" step="0.01" value="0">
                </div>
                <div class="form-group">
                  <label class="form-label" for="invCouponCode">Coupon Code</label>
                  <input type="text" id="invCouponCode" class="form-input" placeholder="Optional code">
                </div>
                <div class="form-group">
                  <label class="form-label" for="invInitialStatus">Initial Status</label>
                  <select id="invInitialStatus" class="form-select">
                    <option value="issued">Issued</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>
              </div>

              <label class="form-label">Line Items *</label>
              <div class="invoice-items-list" id="invItemsList"></div>
              <div class="flex gap-2 mb-2">
                <button type="button" class="btn btn-secondary btn-sm" id="invAddItemBtn">+ Add Line Item</button>
                <button type="submit" class="btn btn-primary btn-sm">Generate Invoice</button>
              </div>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Invoices (${pg.total})</h2></div>
          <div class="panel-body">
            <div class="toolbar-inline">
              <input type="search" id="invSearchInput" class="form-input" placeholder="Search #, customer..." value="${escapeHtml(filterState.search)}">
              <select id="invStatusFilter" class="form-select">
                <option value="all">All Statuses</option>
                <option value="draft" ${filterState.status === 'draft' ? 'selected' : ''}>Draft</option>
                <option value="issued" ${filterState.status === 'issued' ? 'selected' : ''}>Issued</option>
                <option value="partially_paid" ${filterState.status === 'partially_paid' ? 'selected' : ''}>Partially Paid</option>
                <option value="paid" ${filterState.status === 'paid' ? 'selected' : ''}>Paid</option>
                <option value="overdue" ${filterState.status === 'overdue' ? 'selected' : ''}>Overdue</option>
                <option value="void" ${filterState.status === 'void' ? 'selected' : ''}>Void</option>
              </select>
              <select id="invSortSelect" class="form-select">
                <option value="id" ${filterState.sortBy === 'id' ? 'selected' : ''}>Sort: Recent</option>
                <option value="due_date" ${filterState.sortBy === 'due_date' ? 'selected' : ''}>Sort: Due Date</option>
                <option value="total_cents" ${filterState.sortBy === 'total_cents' ? 'selected' : ''}>Sort: Total</option>
                <option value="balance_due_cents" ${filterState.sortBy === 'balance_due_cents' ? 'selected' : ''}>Sort: Balance Due</option>
              </select>
              <button type="button" id="invFilterApplyBtn" class="btn btn-secondary btn-sm">Filter</button>
            </div>

            <div class="table-container">
              <table class="table">
                <thead>
                  <tr>
                    <th>Invoice #</th>
                    <th>Customer</th>
                    <th>Issue / Due</th>
                    <th>Total</th>
                    <th>Paid</th>
                    <th>Balance Due</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${invoices.length === 0
                    ? '<tr><td colspan="8" class="text-center">No invoices found.</td></tr>'
                    : invoices.map(inv => `
                      <tr>
                        <td><strong>${escapeHtml(inv.invoiceNumber)}</strong></td>
                        <td>${escapeHtml(inv.customerName)}</td>
                        <td>${escapeHtml(inv.issueDate)} / ${escapeHtml(inv.dueDate)}</td>
                        <td>$${inv.total.toFixed(2)}</td>
                        <td>$${inv.paid.toFixed(2)}</td>
                        <td>$${inv.balanceDue.toFixed(2)}</td>
                        <td><span class="badge badge-${inv.status === 'paid' ? 'success' : (inv.status === 'overdue' || inv.status === 'void' ? 'danger' : 'info')}">${escapeHtml(inv.status)}</span></td>
                        <td><button type="button" class="btn btn-secondary btn-sm" data-view-invoice="${inv.id}">Details</button></td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>

            <div class="pagination-bar">
              <span>Page ${pg.page} of ${pg.totalPages} (${pg.total} total)</span>
              <div class="flex gap-1">
                <button type="button" class="btn btn-secondary btn-sm" id="invPrevPage" ${pg.page <= 1 ? 'disabled' : ''}>Previous</button>
                <button type="button" class="btn btn-secondary btn-sm" id="invNextPage" ${pg.page >= pg.totalPages ? 'disabled' : ''}>Next</button>
              </div>
            </div>
          </div>
        </div>
      `;

      const dueEl = document.getElementById('invDueDate');
      if (dueEl) {
        const d = new Date();
        d.setUTCDate(d.getUTCDate() + 14);
        dueEl.value = d.toISOString().slice(0, 10);
      }

      const itemsList = document.getElementById('invItemsList');
      function addItemRow(defaults = {}) {
        const row = document.createElement('div');
        row.className = 'invoice-item-row';
        row.innerHTML = `
          <select class="form-select inv-item-service">
            <option value="">Custom Item</option>
            ${catalog.services.map(s => `<option value="${s.id}" data-name="${escapeHtml(s.name)}" data-price="${s.price}" ${String(defaults.serviceId) === String(s.id) ? 'selected' : ''}>${escapeHtml(s.name)} ($${Number(s.price).toFixed(2)})</option>`).join('')}
          </select>
          <input type="text" class="form-input inv-item-desc" placeholder="Description *" value="${escapeHtml(defaults.description || '')}" required>
          <input type="number" class="form-input inv-item-price" min="0" step="0.01" placeholder="Price *" value="${defaults.price ?? ''}" required>
          <input type="number" class="form-input inv-item-qty" min="1" step="1" value="${defaults.quantity ?? 1}" required>
          <button type="button" class="btn btn-danger btn-sm inv-item-remove" aria-label="Remove item">&times;</button>
        `;
        row.querySelector('.inv-item-service').addEventListener('change', (e) => {
          const opt = e.target.selectedOptions[0];
          if (opt && opt.value) {
            row.querySelector('.inv-item-desc').value = opt.dataset.name || '';
            row.querySelector('.inv-item-price').value = opt.dataset.price || '0';
          }
        });
        row.querySelector('.inv-item-remove').addEventListener('click', () => {
          if (itemsList.children.length > 1) row.remove();
        });
        itemsList.appendChild(row);
      }

      addItemRow();
      document.getElementById('invAddItemBtn')?.addEventListener('click', () => addItemRow());

      document.getElementById('invAppointmentSelect')?.addEventListener('change', (e) => {
        const opt = e.target.selectedOptions[0];
        if (!opt || !opt.value) return;
        document.getElementById('invCustomerName').value = opt.dataset.client || '';
        document.getElementById('invCustomerEmail').value = opt.dataset.email || '';
        document.getElementById('invProviderSelect').value = opt.dataset.provider || '';
        itemsList.innerHTML = '';
        addItemRow({
          serviceId: opt.dataset.service || '',
          description: opt.dataset.svcname || 'Appointment Service',
          price: opt.dataset.price || 0,
          quantity: 1,
        });
      });

      document.getElementById('createInvoiceForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const items = [...itemsList.querySelectorAll('.invoice-item-row')].map(r => ({
          serviceId: r.querySelector('.inv-item-service').value || null,
          description: r.querySelector('.inv-item-desc').value.trim(),
          unitPrice: Number(r.querySelector('.inv-item-price').value),
          quantity: Number(r.querySelector('.inv-item-qty').value),
        }));
        try {
          const res = await api.createInvoice({
            appointmentId: document.getElementById('invAppointmentSelect').value || null,
            customerName: document.getElementById('invCustomerName').value.trim(),
            customerEmail: document.getElementById('invCustomerEmail').value.trim(),
            providerId: document.getElementById('invProviderSelect').value || null,
            dueDate: document.getElementById('invDueDate').value,
            taxRatePct: Number(document.getElementById('invTaxPct').value || 0),
            discount: Number(document.getElementById('invDiscount').value || 0),
            couponCode: document.getElementById('invCouponCode').value.trim() || null,
            status: document.getElementById('invInitialStatus').value,
            items,
          });
          window.SlotSyncToast?.success(`Created invoice ${res.invoice.invoiceNumber}`);
          await renderInvoicesTab(container, onGlobalRefresh);
          onGlobalRefresh?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('invFilterApplyBtn')?.addEventListener('click', () => {
        filterState.search = document.getElementById('invSearchInput').value;
        filterState.status = document.getElementById('invStatusFilter').value;
        filterState.sortBy = document.getElementById('invSortSelect').value;
        filterState.page = 1;
        renderInvoicesTab(container, onGlobalRefresh);
      });

      document.getElementById('invPrevPage')?.addEventListener('click', () => {
        filterState.page = Math.max(1, pg.page - 1);
        renderInvoicesTab(container, onGlobalRefresh);
      });
      document.getElementById('invNextPage')?.addEventListener('click', () => {
        filterState.page = pg.page + 1;
        renderInvoicesTab(container, onGlobalRefresh);
      });

      container.querySelectorAll('[data-view-invoice]').forEach(btn => {
        btn.addEventListener('click', () => openInvoiceDetailsModal(btn.dataset.viewInvoice, () => {
          renderInvoicesTab(container, onGlobalRefresh);
          onGlobalRefresh?.();
        }));
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderInvoicesTab(container, onGlobalRefresh));
    }
  }

  window.SlotSyncFinanceInvoices = { renderInvoicesTab };
})();
