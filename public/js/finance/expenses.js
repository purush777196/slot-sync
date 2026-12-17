(function () {
  'use strict';

  const filterState = { search: '', categoryId: 'all', approvalStatus: 'all', page: 1 };

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderExpensesTab(container, onGlobalRefresh) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading expenses...');

    try {
      const api = window.SlotSyncFinanceAPI;
      const dateFilters = window.SlotSyncFinanceFilters.getFilters();
      const [expData, catData] = await Promise.all([
        api.getExpenses({ ...filterState, startDate: dateFilters.startDate, endDate: dateFilters.endDate, limit: 15 }),
        api.getExpenseCategories(),
      ]);

      const expenses = expData.expenses || [];
      const categories = catData.categories || [];
      const pg = expData.pagination || { page: 1, totalPages: 1, total: 0 };

      container.innerHTML = `
        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Record Business Expense</h2>
            <button type="button" class="btn btn-secondary btn-sm" id="expExportCsvBtn">Export Expenses CSV</button>
          </div>
          <div class="panel-body">
            <form id="createExpenseForm">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="expCategory">Category *</label>
                  <select id="expCategory" class="form-select" required>
                    ${categories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="expVendor">Vendor *</label>
                  <input type="text" id="expVendor" class="form-input" required placeholder="Vendor name">
                </div>
                <div class="form-group">
                  <label class="form-label" for="expAmount">Amount ($) *</label>
                  <input type="number" id="expAmount" class="form-input" min="0.01" step="0.01" required>
                </div>
                <div class="form-group">
                  <label class="form-label" for="expDate">Date *</label>
                  <input type="date" id="expDate" class="form-input" required>
                </div>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="expDesc">Description *</label>
                  <input type="text" id="expDesc" class="form-input" required placeholder="Expense description">
                </div>
                <div class="form-group">
                  <label class="form-label" for="expInterval">Recurrence</label>
                  <select id="expInterval" class="form-select">
                    <option value="none">One-time</option>
                    <option value="weekly">Recurring Weekly</option>
                    <option value="monthly">Recurring Monthly</option>
                    <option value="quarterly">Recurring Quarterly</option>
                    <option value="yearly">Recurring Yearly</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="expStatus">Approval Status</label>
                  <select id="expStatus" class="form-select">
                    <option value="approved">Approved</option>
                    <option value="pending">Pending Approval</option>
                  </select>
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Add Expense</button>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Expenses (${pg.total})</h2></div>
          <div class="panel-body">
            <div class="toolbar-inline">
              <input type="search" id="expSearchInput" class="form-input" placeholder="Search vendor, ref..." value="${escapeHtml(filterState.search)}">
              <select id="expCategoryFilter" class="form-select">
                <option value="all">All Categories</option>
                ${categories.map(c => `<option value="${c.id}" ${String(filterState.categoryId) === String(c.id) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
              </select>
              <select id="expStatusFilter" class="form-select">
                <option value="all">All Statuses</option>
                <option value="approved" ${filterState.approvalStatus === 'approved' ? 'selected' : ''}>Approved</option>
                <option value="pending" ${filterState.approvalStatus === 'pending' ? 'selected' : ''}>Pending</option>
                <option value="rejected" ${filterState.approvalStatus === 'rejected' ? 'selected' : ''}>Rejected</option>
                <option value="void" ${filterState.approvalStatus === 'void' ? 'selected' : ''}>Void</option>
              </select>
              <button type="button" id="expFilterApplyBtn" class="btn btn-secondary btn-sm">Filter</button>
            </div>

            <div class="table-container">
              <table class="table">
                <thead>
                  <tr>
                    <th>Ref</th>
                    <th>Date</th>
                    <th>Category</th>
                    <th>Vendor</th>
                    <th>Description</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${expenses.length === 0
                    ? '<tr><td colspan="8" class="text-center">No expenses found in this window.</td></tr>'
                    : expenses.map(ex => `
                      <tr>
                        <td><strong>${escapeHtml(ex.expenseReference)}</strong></td>
                        <td>${escapeHtml(ex.expenseDate)}</td>
                        <td>${escapeHtml(ex.categoryName)}</td>
                        <td>${escapeHtml(ex.vendorName)}</td>
                        <td>${escapeHtml(ex.description)} ${ex.isRecurring ? `<span class="badge badge-info">${escapeHtml(ex.recurrenceInterval)}</span>` : ''}</td>
                        <td>$${ex.amount.toFixed(2)}</td>
                        <td><span class="badge badge-${ex.approvalStatus === 'approved' ? 'success' : (ex.approvalStatus === 'void' || ex.approvalStatus === 'rejected' ? 'danger' : 'warning')}">${escapeHtml(ex.approvalStatus)}</span></td>
                        <td>
                          ${ex.approvalStatus !== 'void' ? `
                            ${ex.approvalStatus === 'pending' ? `<button type="button" class="btn btn-primary btn-sm" data-exp-approve="${ex.id}">Approve</button>` : ''}
                            <button type="button" class="btn btn-danger btn-sm" data-exp-void="${ex.id}">Void</button>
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

      document.getElementById('expDate').value = new Date().toISOString().slice(0, 10);

      document.getElementById('createExpenseForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const interval = document.getElementById('expInterval').value;
        try {
          const res = await api.createExpense({
            categoryId: Number(document.getElementById('expCategory').value),
            vendorName: document.getElementById('expVendor').value.trim(),
            amount: Number(document.getElementById('expAmount').value),
            expenseDate: document.getElementById('expDate').value,
            description: document.getElementById('expDesc').value.trim(),
            isRecurring: interval !== 'none',
            recurrenceInterval: interval,
            approvalStatus: document.getElementById('expStatus').value,
          });
          window.SlotSyncToast?.success(`Recorded expense ${res.expense.expenseReference}`);
          await renderExpensesTab(container, onGlobalRefresh);
          onGlobalRefresh?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('expExportCsvBtn')?.addEventListener('click', async () => {
        try {
          const fname = await api.exportExpensesCsv({ ...filterState, startDate: dateFilters.startDate, endDate: dateFilters.endDate });
          window.SlotSyncToast?.success(`Downloaded ${fname}`);
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('expFilterApplyBtn')?.addEventListener('click', () => {
        filterState.search = document.getElementById('expSearchInput').value;
        filterState.categoryId = document.getElementById('expCategoryFilter').value;
        filterState.approvalStatus = document.getElementById('expStatusFilter').value;
        filterState.page = 1;
        renderExpensesTab(container, onGlobalRefresh);
      });

      container.querySelectorAll('[data-exp-approve]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            await api.updateExpense(btn.dataset.expApprove, { approvalStatus: 'approved' });
            window.SlotSyncToast?.success('Expense approved.');
            await renderExpensesTab(container, onGlobalRefresh);
            onGlobalRefresh?.();
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });

      container.querySelectorAll('[data-exp-void]').forEach(btn => {
        btn.addEventListener('click', () => {
          window.SlotSyncFinanceModals.confirmAction({
            title: 'Void Expense Record',
            message: 'Voiding preserves the record for audit history and excludes it from approved totals.',
            confirmLabel: 'Void Expense',
            promptReason: true,
            onConfirm: async (reason, close) => {
              await api.voidExpense(btn.dataset.expVoid, reason);
              window.SlotSyncToast?.success('Expense voided.');
              close();
              await renderExpensesTab(container, onGlobalRefresh);
              onGlobalRefresh?.();
            },
          });
        });
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderExpensesTab(container, onGlobalRefresh));
    }
  }

  window.SlotSyncFinanceExpenses = { renderExpensesTab };
})();
