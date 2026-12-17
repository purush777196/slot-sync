(function () {
  'use strict';

  const filterState = { search: '', status: 'all', segmentId: 'all', preferredProviderId: 'all', sortBy: 'id', sortOrder: 'desc', page: 1 };

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderDirectory(container, { onOpenProfile, onRefreshOverview }) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading customer directory...');

    try {
      const api = window.SlotSyncCrmAPI;
      const catalog = window.SlotSyncCrmFilters.getCatalog();
      const [dirData, segData] = await Promise.all([
        api.getCustomers({ ...filterState, limit: 15 }),
        api.getSegments().catch(() => ({ segments: [] })),
      ]);

      const customers = dirData.customers || [];
      const segments = segData.segments || [];
      const pg = dirData.pagination || { page: 1, totalPages: 1, total: 0 };

      container.innerHTML = `
        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Register New Customer</h2></div>
          <div class="panel-body">
            <form id="createCustomerForm">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="newCustName">Full Name *</label>
                  <input type="text" id="newCustName" class="form-input" required placeholder="Full name">
                </div>
                <div class="form-group">
                  <label class="form-label" for="newCustEmail">Email</label>
                  <input type="email" id="newCustEmail" class="form-input" placeholder="customer@example.com">
                </div>
                <div class="form-group">
                  <label class="form-label" for="newCustPhone">Phone</label>
                  <input type="text" id="newCustPhone" class="form-input" placeholder="+15551234567">
                </div>
                <div class="form-group">
                  <label class="form-label" for="newCustProvider">Preferred Provider</label>
                  <select id="newCustProvider" class="form-select">
                    <option value="">None</option>
                    ${catalog.providers.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')}
                  </select>
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Create Customer Profile</button>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Customer Directory (${pg.total})</h2>
            <button type="button" class="btn btn-secondary btn-sm" id="exportDirectoryBtn">Export Directory CSV</button>
          </div>
          <div class="panel-body">
            <div class="toolbar-inline">
              <input type="search" id="dirSearchInput" class="form-input" placeholder="Search name, email, phone..." value="${escapeHtml(filterState.search)}">
              <select id="dirStatusFilter" class="form-select">
                <option value="all" ${filterState.status === 'all' ? 'selected' : ''}>Active &amp; Inactive</option>
                <option value="active" ${filterState.status === 'active' ? 'selected' : ''}>Active</option>
                <option value="inactive" ${filterState.status === 'inactive' ? 'selected' : ''}>Inactive</option>
                <option value="archived" ${filterState.status === 'archived' ? 'selected' : ''}>Archived</option>
              </select>
              <select id="dirSegmentFilter" class="form-select">
                <option value="all">All Segments</option>
                ${segments.map(s => `<option value="${s.id}" ${String(filterState.segmentId) === String(s.id) ? 'selected' : ''}>${escapeHtml(s.name)} (${s.memberCount})</option>`).join('')}
              </select>
              <select id="dirProviderFilter" class="form-select">
                <option value="all">All Providers</option>
                ${catalog.providers.map(p => `<option value="${p.id}" ${String(filterState.preferredProviderId) === String(p.id) ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
              </select>
              <select id="dirSortSelect" class="form-select">
                <option value="id" ${filterState.sortBy === 'id' ? 'selected' : ''}>Sort: Recent</option>
                <option value="full_name" ${filterState.sortBy === 'full_name' ? 'selected' : ''}>Sort: Name</option>
                <option value="total_bookings" ${filterState.sortBy === 'total_bookings' ? 'selected' : ''}>Sort: Bookings</option>
                <option value="last_appointment_date" ${filterState.sortBy === 'last_appointment_date' ? 'selected' : ''}>Sort: Last Visit</option>
              </select>
              <button type="button" id="dirApplyBtn" class="btn btn-secondary btn-sm">Apply</button>
            </div>

            <div class="table-container">
              <table class="table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Customer</th>
                    <th>Contact</th>
                    <th>Preferred Provider</th>
                    <th>Bookings</th>
                    <th>Last Visit</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${customers.length === 0
                    ? '<tr><td colspan="8" class="text-center">No customers match these filters.</td></tr>'
                    : customers.map(c => `
                      <tr>
                        <td><strong>${escapeHtml(c.customerCode)}</strong></td>
                        <td>${escapeHtml(c.fullName)}</td>
                        <td>${escapeHtml(c.email || '—')}<br><small>${escapeHtml(c.phone || '')}</small></td>
                        <td>${escapeHtml(c.preferredProviderName || '—')}</td>
                        <td>${c.totalBookings} ($${Number(c.estimatedValue).toFixed(2)} est.)</td>
                        <td>${escapeHtml(c.lastAppointmentDate || 'Never')}</td>
                        <td><span class="badge badge-${c.status === 'active' ? 'success' : (c.status === 'archived' ? 'danger' : 'warning')}">${escapeHtml(c.status)}</span></td>
                        <td class="flex gap-1">
                          <button type="button" class="btn btn-secondary btn-sm" data-quick-cust="${c.id}">Quick View</button>
                          <button type="button" class="btn btn-primary btn-sm" data-open-profile="${c.id}">Profile</button>
                        </td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>

            <div class="pagination-bar">
              <span>Page ${pg.page} of ${pg.totalPages} (${pg.total} total)</span>
              <div class="flex gap-1">
                <button type="button" class="btn btn-secondary btn-sm" id="dirPrevBtn" ${pg.page <= 1 ? 'disabled' : ''}>Previous</button>
                <button type="button" class="btn btn-secondary btn-sm" id="dirNextBtn" ${pg.page >= pg.totalPages ? 'disabled' : ''}>Next</button>
              </div>
            </div>
          </div>
        </div>
      `;

      document.getElementById('createCustomerForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await api.createCustomer({
            fullName: document.getElementById('newCustName').value.trim(),
            email: document.getElementById('newCustEmail').value.trim(),
            phone: document.getElementById('newCustPhone').value.trim(),
            preferredProviderId: document.getElementById('newCustProvider').value || null,
          });
          window.SlotSyncToast?.success(`Registered ${res.customer.fullName} (${res.customer.customerCode})`);
          if (res.duplicateWarnings?.length) {
            window.SlotSyncToast?.warning('Potential duplicate phone/name detected — review profile.');
          }
          await renderDirectory(container, { onOpenProfile, onRefreshOverview });
          onRefreshOverview?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('exportDirectoryBtn')?.addEventListener('click', async () => {
        try {
          const fname = await api.exportCsv({ exportType: 'directory', ...filterState });
          window.SlotSyncToast?.success(`Downloaded ${fname}`);
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('dirApplyBtn')?.addEventListener('click', () => {
        filterState.search = document.getElementById('dirSearchInput').value;
        filterState.status = document.getElementById('dirStatusFilter').value;
        filterState.segmentId = document.getElementById('dirSegmentFilter').value;
        filterState.preferredProviderId = document.getElementById('dirProviderFilter').value;
        filterState.sortBy = document.getElementById('dirSortSelect').value;
        filterState.page = 1;
        renderDirectory(container, { onOpenProfile, onRefreshOverview });
      });

      document.getElementById('dirPrevBtn')?.addEventListener('click', () => {
        filterState.page = Math.max(1, pg.page - 1);
        renderDirectory(container, { onOpenProfile, onRefreshOverview });
      });
      document.getElementById('dirNextBtn')?.addEventListener('click', () => {
        filterState.page = pg.page + 1;
        renderDirectory(container, { onOpenProfile, onRefreshOverview });
      });

      container.querySelectorAll('[data-open-profile]').forEach(btn => {
        btn.addEventListener('click', () => onOpenProfile?.(Number(btn.dataset.openProfile)));
      });

      container.querySelectorAll('[data-quick-cust]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            const detail = await api.getCustomer(btn.dataset.quickCust);
            const c = detail.customer;
            window.SlotSyncCrmModals.openModal({
              title: `${c.fullName} (${c.customerCode})`,
              bodyHtml: `
                <div class="summary-box">
                  <div class="summary-row"><span>Email</span><span>${escapeHtml(c.email || 'Restricted / None')}</span></div>
                  <div class="summary-row"><span>Phone</span><span>${escapeHtml(c.phone || 'Restricted / None')}</span></div>
                  <div class="summary-row"><span>Registered</span><span>${escapeHtml(c.registeredAt)}</span></div>
                  <div class="summary-row"><span>Total Bookings</span><span>${c.totalBookings}</span></div>
                  <div class="summary-row"><span>Profile Completion</span><span>${c.profileCompletionPct}%</span></div>
                </div>
              `,
              footerButtons: [
                {
                  label: 'Open Full Profile',
                  className: 'btn-primary',
                  onClick: (close) => {
                    close();
                    onOpenProfile?.(c.id);
                  },
                },
                { label: 'Close', className: 'btn-secondary', onClick: (close) => close() },
              ],
            });
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderDirectory(container, { onOpenProfile, onRefreshOverview }));
    }
  }

  window.SlotSyncCrmDirectory = { renderDirectory };
})();
