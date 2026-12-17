(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderActivityTimeline(container, customerId) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading customer timeline...');
    try {
      const data = await window.SlotSyncCrmAPI.getCustomerTimeline(customerId, { limit: 30 });
      const events = data.events || [];
      container.innerHTML = events.length === 0
        ? '<p class="text-muted">No chronological activity recorded yet.</p>'
        : `<div class="timeline-list">
            ${events.map(ev => `
              <div class="timeline-item">
                <div class="flex" style="justify-content:space-between;gap:0.5rem;">
                  <strong>${escapeHtml(ev.type)} <span class="badge badge-info">${escapeHtml(ev.category)}</span></strong>
                  <span class="timeline-meta">${escapeHtml(ev.timestamp)} • ${escapeHtml(ev.actor)}</span>
                </div>
                <p>${escapeHtml(ev.summary)}</p>
              </div>
            `).join('')}
          </div>`;
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message);
    }
  }

  window.SlotSyncCrmActivityTimeline = { renderActivityTimeline };
})();
