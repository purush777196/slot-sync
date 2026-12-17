(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderCustomerProfile(container, customerId, onBackToDirectory) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading customer profile...');

    try {
      const api = window.SlotSyncCrmAPI;
      const catalog = window.SlotSyncCrmFilters.getCatalog();
      const data = await api.getCustomer(customerId);
      const c = data.customer;
      const prefs = data.preferences || {};
      const segments = data.segments || [];
      const warnings = data.duplicateWarnings || [];

      container.innerHTML = `
        <div class="flex mb-2" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem;">
          <div>
            <button type="button" class="btn btn-secondary btn-sm" id="backToDirectoryBtn">&larr; Back to Directory</button>
            <strong style="margin-left:0.5rem;">${escapeHtml(c.fullName)} (${escapeHtml(c.customerCode)})</strong>
            <span class="badge badge-${c.status === 'active' ? 'success' : 'warning'}">${escapeHtml(c.status)}</span>
          </div>
          <div class="flex gap-1" style="align-items:center;">
            <span class="filter-meta-text">Profile Completion: ${c.profileCompletionPct ?? 0}%</span>
            <div class="progress-track"><div class="progress-fill" style="width:${c.profileCompletionPct ?? 0}%;"></div></div>
            ${c.status === 'archived'
              ? '<button type="button" class="btn btn-success btn-sm" id="profileRestoreBtn">Restore</button>'
              : '<button type="button" class="btn btn-danger btn-sm" id="profileArchiveBtn">Archive</button>'}
          </div>
        </div>

        ${warnings.length > 0 ? `
          <div class="alert alert-warning mb-2">
            <div class="alert-content">
              <div class="alert-title">Potential Duplicate Warning (Manual Review Required)</div>
              <div class="alert-message">${warnings.map(w => `${escapeHtml(w.matchType)}: ${escapeHtml(w.customer.full_name)} (${escapeHtml(w.customer.customer_code)})`).join(' | ')}</div>
            </div>
          </div>
        ` : ''}

        <div class="crm-grid-2">
          <div class="panel">
            <div class="panel-header"><h2 class="panel-title">Profile &amp; Preferences</h2></div>
            <div class="panel-body">
              <form id="editCustomerProfileForm">
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label" for="profName">Full Name *</label>
                    <input type="text" id="profName" class="form-input" value="${escapeHtml(c.fullName)}" required>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="profStatus">Account Status</label>
                    <select id="profStatus" class="form-select">
                      <option value="active" ${c.status === 'active' ? 'selected' : ''}>Active</option>
                      <option value="inactive" ${c.status === 'inactive' ? 'selected' : ''}>Inactive</option>
                    </select>
                  </div>
                </div>
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label" for="profEmail">Email</label>
                    <input type="email" id="profEmail" class="form-input" value="${escapeHtml(c.email || '')}">
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="profPhone">Phone</label>
                    <input type="text" id="profPhone" class="form-input" value="${escapeHtml(c.phone || '')}">
                  </div>
                </div>
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label" for="profProvider">Preferred Provider</label>
                    <select id="profProvider" class="form-select">
                      <option value="">None</option>
                      ${catalog.providers.map(p => `<option value="${p.id}" ${String(c.preferredProviderId) === String(p.id) ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="profService">Preferred Service</label>
                    <select id="profService" class="form-select">
                      <option value="">None</option>
                      ${catalog.services.map(s => `<option value="${s.id}" ${String(c.preferredServiceId) === String(s.id) ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
                    </select>
                  </div>
                </div>
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label" for="profChannel">Preferred Channel</label>
                    <select id="profChannel" class="form-select">
                      <option value="email" ${prefs.preferredChannel === 'email' ? 'selected' : ''}>Email</option>
                      <option value="sms" ${prefs.preferredChannel === 'sms' ? 'selected' : ''}>SMS</option>
                      <option value="phone" ${prefs.preferredChannel === 'phone' ? 'selected' : ''}>Phone</option>
                      <option value="none" ${prefs.preferredChannel === 'none' ? 'selected' : ''}>Opted Out</option>
                    </select>
                  </div>
                  <div class="form-group" style="display:flex;gap:0.75rem;align-items:center;flex-wrap:wrap;">
                    <label class="form-checkbox"><input type="checkbox" id="profEmailOpt" ${prefs.emailOptIn ? 'checked' : ''}> Email Opt-In</label>
                    <label class="form-checkbox"><input type="checkbox" id="profSmsOpt" ${prefs.smsOptIn ? 'checked' : ''}> SMS Opt-In</label>
                    <label class="form-checkbox"><input type="checkbox" id="profMktOpt" ${prefs.marketingOptIn ? 'checked' : ''}> Marketing</label>
                  </div>
                </div>
                <button type="submit" class="btn btn-primary btn-sm">Save Profile Changes</button>
              </form>
              <div class="mt-2">
                <span class="form-label">Active Segments:</span>
                ${segments.length === 0 ? '<span class="text-muted">None</span>' : segments.map(s => `<span class="badge badge-info" style="margin-right:0.25rem;">${escapeHtml(s.name)}</span>`).join('')}
              </div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-header"><h2 class="panel-title">Staff Notes &amp; Tags</h2></div>
            <div class="panel-body" id="profileNotesContainer"></div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Appointment History</h2></div>
          <div class="panel-body" id="profileAppointmentsContainer"></div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Unified Activity Timeline</h2></div>
          <div class="panel-body" id="profileTimelineContainer"></div>
        </div>
      `;

      document.getElementById('backToDirectoryBtn')?.addEventListener('click', () => onBackToDirectory?.());

      document.getElementById('editCustomerProfileForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api.updateCustomer(customerId, {
            fullName: document.getElementById('profName').value.trim(),
            status: document.getElementById('profStatus').value,
            email: document.getElementById('profEmail').value.trim(),
            phone: document.getElementById('profPhone').value.trim(),
            preferredProviderId: document.getElementById('profProvider').value || null,
            preferredServiceId: document.getElementById('profService').value || null,
            preferences: {
              preferredChannel: document.getElementById('profChannel').value,
              emailOptIn: document.getElementById('profEmailOpt').checked,
              smsOptIn: document.getElementById('profSmsOpt').checked,
              marketingOptIn: document.getElementById('profMktOpt').checked,
            },
          });
          window.SlotSyncToast?.success('Customer profile updated.');
          renderCustomerProfile(container, customerId, onBackToDirectory);
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('profileArchiveBtn')?.addEventListener('click', async () => {
        try {
          await api.archiveCustomer(customerId);
          window.SlotSyncToast?.success('Customer archived.');
          renderCustomerProfile(container, customerId, onBackToDirectory);
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('profileRestoreBtn')?.addEventListener('click', async () => {
        try {
          await api.restoreCustomer(customerId);
          window.SlotSyncToast?.success('Customer restored.');
          renderCustomerProfile(container, customerId, onBackToDirectory);
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      window.SlotSyncCrmNotes.renderNotesAndTags(
        document.getElementById('profileNotesContainer'),
        customerId,
        data.tags || [],
        () => renderCustomerProfile(container, customerId, onBackToDirectory)
      );
      window.SlotSyncCrmAppointmentHistory.renderAppointmentHistory(
        document.getElementById('profileAppointmentsContainer'),
        customerId
      );
      window.SlotSyncCrmActivityTimeline.renderActivityTimeline(
        document.getElementById('profileTimelineContainer'),
        customerId
      );
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderCustomerProfile(container, customerId, onBackToDirectory));
    }
  }

  window.SlotSyncCrmProfile = { renderCustomerProfile };
})();
