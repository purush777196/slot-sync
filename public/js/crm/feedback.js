(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderFeedbackTab(container, onRefreshOverview) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading customer feedback...');

    try {
      const api = window.SlotSyncCrmAPI;
      const data = await api.getFeedback({ limit: 25 });
      const items = data.feedback || [];
      const s = data.summary || {};

      container.innerHTML = `
        <div class="crm-kpi-grid">
          <article class="crm-kpi-card"><div class="crm-kpi-label">Overall Avg</div><div class="crm-kpi-value">${s.avgOverallRating ?? 'N/A'} / 5</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Provider Avg</div><div class="crm-kpi-value">${s.avgProviderRating ?? 'N/A'} / 5</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Service Avg</div><div class="crm-kpi-value">${s.avgServiceRating ?? 'N/A'} / 5</div></article>
          <article class="crm-kpi-card"><div class="crm-kpi-label">Negative Alerts (&le;2★)</div><div class="crm-kpi-value">${s.negativeAlerts ?? 0}</div></article>
        </div>

        <div class="crm-grid-2">
          <div class="panel">
            <div class="panel-header"><h2 class="panel-title">Submit Post-Appointment Feedback</h2></div>
            <div class="panel-body">
              <form id="submitFeedbackForm">
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label" for="fbApptId">Completed Appointment ID *</label>
                    <input type="number" id="fbApptId" class="form-input" min="1" required placeholder="e.g. 3">
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="fbProvRating">Provider (1-5)</label>
                    <input type="number" id="fbProvRating" class="form-input" min="1" max="5" value="5" required>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="fbSvcRating">Service (1-5)</label>
                    <input type="number" id="fbSvcRating" class="form-input" min="1" max="5" value="5" required>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="fbOverallRating">Overall (1-5)</label>
                    <input type="number" id="fbOverallRating" class="form-input" min="1" max="5" value="5" required>
                  </div>
                </div>
                <div class="form-group">
                  <label class="form-label" for="fbComment">Comment</label>
                  <textarea id="fbComment" class="form-textarea" rows="2" placeholder="Customer feedback..."></textarea>
                </div>
                <button type="submit" class="btn btn-primary btn-sm">Submit Feedback</button>
              </form>
            </div>
          </div>

          <div class="panel">
            <div class="panel-header"><h2 class="panel-title">Rating Distribution</h2></div>
            <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="crmChartRatings"></canvas></div></div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Feedback &amp; Moderation Queue</h2></div>
          <div class="panel-body">
            <div class="table-container">
              <table class="table">
                <thead><tr><th>Customer</th><th>Appt / Provider</th><th>Ratings (P/S/O)</th><th>Comment &amp; Response</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  ${items.length === 0
                    ? '<tr><td colspan="6" class="text-center">No feedback submitted yet.</td></tr>'
                    : items.map(f => `
                      <tr>
                        <td><strong>${escapeHtml(f.customerName)}</strong>${f.isNegativeAlert ? ' <span class="badge badge-danger">Alert</span>' : ''}</td>
                        <td>${escapeHtml(f.bookingCode)}<br><small>${escapeHtml(f.providerName || '')}</small></td>
                        <td>${f.providerRating} / ${f.serviceRating} / <strong>${f.overallRating}</strong></td>
                        <td>${escapeHtml(f.comment || '—')}${f.providerResponse ? `<br><small><strong>Reply:</strong> ${escapeHtml(f.providerResponse)}</small>` : ''}</td>
                        <td><span class="badge badge-${f.status === 'published' ? 'success' : (f.status === 'flagged' ? 'danger' : 'warning')}">${escapeHtml(f.status)}</span></td>
                        <td class="flex gap-1">
                          <button type="button" class="btn btn-secondary btn-sm" data-fb-respond="${f.id}">Respond</button>
                          <button type="button" class="btn btn-secondary btn-sm" data-fb-mod="${f.id}" data-status="${f.status === 'published' ? 'hidden' : 'published'}">${f.status === 'published' ? 'Hide' : 'Publish'}</button>
                        </td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      const dist = s.ratingDistribution || [];
      window.SlotSyncCrmCharts.renderChart('crmChartRatings', {
        type: 'bar',
        data: {
          labels: dist.map(d => `${d.rating} ★`),
          datasets: [{ label: 'Reviews', data: dist.map(d => d.count), backgroundColor: window.SlotSyncCrmCharts.getThemeColors().warning }],
        },
      });

      document.getElementById('submitFeedbackForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api.submitFeedback({
            appointmentId: Number(document.getElementById('fbApptId').value),
            providerRating: Number(document.getElementById('fbProvRating').value),
            serviceRating: Number(document.getElementById('fbSvcRating').value),
            overallRating: Number(document.getElementById('fbOverallRating').value),
            comment: document.getElementById('fbComment').value.trim(),
          });
          window.SlotSyncToast?.success('Feedback recorded.');
          await renderFeedbackTab(container, onRefreshOverview);
          onRefreshOverview?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      container.querySelectorAll('[data-fb-mod]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            await api.updateFeedbackStatus(btn.dataset.fbMod, btn.dataset.status);
            window.SlotSyncToast?.success('Feedback status updated.');
            renderFeedbackTab(container, onRefreshOverview);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });

      container.querySelectorAll('[data-fb-respond]').forEach(btn => {
        btn.addEventListener('click', () => {
          window.SlotSyncCrmModals.openModal({
            title: 'Provider Response',
            bodyHtml: `<textarea id="fbReplyText" class="form-textarea" rows="3" placeholder="Enter response..."></textarea>`,
            footerButtons: [
              { label: 'Cancel', className: 'btn-secondary', onClick: (c) => c() },
              {
                label: 'Send Response',
                className: 'btn-primary',
                onClick: async (close) => {
                  const text = document.getElementById('fbReplyText').value.trim();
                  if (!text) return;
                  await api.respondToFeedback(btn.dataset.fbRespond, text);
                  window.SlotSyncToast?.success('Response saved.');
                  close();
                  renderFeedbackTab(container, onRefreshOverview);
                },
              },
            ],
          });
        });
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderFeedbackTab(container, onRefreshOverview));
    }
  }

  window.SlotSyncCrmFeedback = { renderFeedbackTab };
})();
