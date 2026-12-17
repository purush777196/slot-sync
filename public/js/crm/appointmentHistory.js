(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderAppointmentHistory(container, customerId) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading appointment history...');
    try {
      const data = await window.SlotSyncCrmAPI.getCustomerAppointments(customerId, { limit: 25 });
      const s = data.summary || {};
      const appts = data.appointments || [];

      container.innerHTML = `
        <div class="summary-box mb-2">
          <div class="summary-row"><span>Total Bookings</span><strong>${s.total || 0} (Upcoming: ${s.upcoming || 0}, Completed: ${s.completed || 0}, Cancelled: ${s.cancelled || 0}, Missed: ${s.missed || 0}, Rescheduled: ${s.rescheduled || 0})</strong></div>
          <div class="summary-row"><span>Last Appointment</span><span>${s.lastAppointment ? `${escapeHtml(s.lastAppointment.date)} ${escapeHtml(s.lastAppointment.time_slot)} with ${escapeHtml(s.lastAppointment.provider_name)} (${escapeHtml(s.lastAppointment.status)})` : 'None yet'}</span></div>
        </div>
        <div class="flex justify-end mb-2">
          <button type="button" class="btn btn-secondary btn-sm" id="exportCustApptsBtn">Export Appointment History CSV</button>
        </div>
        <div class="table-container">
          <table class="table">
            <thead><tr><th>Code</th><th>Date / Time</th><th>Provider</th><th>Service</th><th>Status</th><th>Queue</th></tr></thead>
            <tbody>
              ${appts.length === 0
                ? '<tr><td colspan="6" class="text-center">No appointments found for this customer.</td></tr>'
                : appts.map(a => `
                  <tr>
                    <td><strong>${escapeHtml(a.bookingCode)}</strong>${a.wasRescheduled ? ' <span class="badge badge-info">Rescheduled</span>' : ''}</td>
                    <td>${escapeHtml(a.date)} ${escapeHtml(a.timeSlot)}</td>
                    <td>${escapeHtml(a.providerName)}</td>
                    <td>${escapeHtml(a.serviceName || 'N/A')}</td>
                    <td>${escapeHtml(a.status)}</td>
                    <td>${escapeHtml(a.queueStatus)}</td>
                  </tr>
                `).join('')}
            </tbody>
          </table>
        </div>
      `;

      document.getElementById('exportCustApptsBtn')?.addEventListener('click', async () => {
        try {
          const fname = await window.SlotSyncCrmAPI.exportCsv({ exportType: 'appointments', customerId });
          window.SlotSyncToast?.success(`Downloaded ${fname}`);
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message);
    }
  }

  window.SlotSyncCrmAppointmentHistory = { renderAppointmentHistory };
})();
