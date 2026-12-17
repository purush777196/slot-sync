(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderRecommendationsTab(container) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Generating rule-based customer recommendations...');

    try {
      const api = window.SlotSyncCrmAPI;
      const data = await api.getRecommendations();
      const recs = data.recommendations || [];

      container.innerHTML = `
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Rule-Based Customer Recommendations</h2>
              <p class="filter-meta-text">Derived from booking history, open slots, and communication consent preferences (Dismissed history: ${data.historyCount || 0})</p>
            </div>
          </div>
          <div class="panel-body">
            ${recs.length === 0
              ? '<p class="text-muted">No active recommendations right now.</p>'
              : `<div class="timeline-list">
                  ${recs.map(r => `
                    <div class="timeline-item">
                      <div class="flex" style="justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                        <div>
                          <strong>${escapeHtml(r.title)}</strong>
                          <span class="badge badge-info">${escapeHtml(r.type)}</span>
                          <span class="badge ${r.respectsConsent ? 'badge-success' : 'badge-warning'}">${r.respectsConsent ? `Consent OK (${escapeHtml(r.preferredChannel)})` : 'Contact Restricted'}</span>
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm" data-dismiss-cust="${r.customerId}" data-dismiss-key="${escapeHtml(r.recommendationKey)}">Dismiss</button>
                      </div>
                      <p class="mt-1">${escapeHtml(r.explanation)}</p>
                    </div>
                  `).join('')}
                </div>`}
          </div>
        </div>
      `;

      container.querySelectorAll('[data-dismiss-key]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            await api.dismissRecommendation({
              customerId: Number(btn.dataset.dismissCust),
              recommendationKey: btn.dataset.dismissKey,
            });
            window.SlotSyncToast?.success('Recommendation dismissed.');
            renderRecommendationsTab(container);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderRecommendationsTab(container));
    }
  }

  window.SlotSyncCrmRecommendations = { renderRecommendationsTab };
})();
