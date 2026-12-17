(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderSegmentationTab(container, onOpenProfile) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Calculating customer segments...');

    try {
      const api = window.SlotSyncCrmAPI;
      const data = await api.getSegments();
      const segments = data.segments || [];

      container.innerHTML = `
        <div class="crm-grid-2">
          <div class="panel">
            <div class="panel-header"><h2 class="panel-title">Create Custom Segment</h2></div>
            <div class="panel-body">
              <form id="createSegmentForm">
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label" for="segName">Segment Name *</label>
                    <input type="text" id="segName" class="form-input" required placeholder="e.g. VIP Regulars">
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="segType">Type</label>
                    <select id="segType" class="form-select">
                      <option value="automatic">Automatic (Rule-based)</option>
                      <option value="manual">Manual Membership</option>
                    </select>
                  </div>
                </div>
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label" for="segMinBookings">Min Bookings (auto)</label>
                    <input type="number" id="segMinBookings" class="form-input" min="0" value="3">
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="segMinValue">Min Est. Value $ (auto)</label>
                    <input type="number" id="segMinValue" class="form-input" min="0" value="0">
                  </div>
                </div>
                <div class="form-group">
                  <label class="form-label" for="segDesc">Description</label>
                  <input type="text" id="segDesc" class="form-input" placeholder="Segment criteria notes">
                </div>
                <button type="submit" class="btn btn-primary btn-sm">Create Segment</button>
              </form>
            </div>
          </div>

          <div class="panel">
            <div class="panel-header"><h2 class="panel-title">Segment Distribution</h2></div>
            <div class="panel-body"><div class="chart-canvas-wrap"><canvas id="crmChartSegments"></canvas></div></div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Customer Segments (${segments.length})</h2></div>
          <div class="panel-body">
            <div class="table-container">
              <table class="table">
                <thead><tr><th>Segment</th><th>Type</th><th>Members</th><th>Rules / Thresholds</th><th>Actions</th></tr></thead>
                <tbody>
                  ${segments.map(s => `
                    <tr>
                      <td><strong>${escapeHtml(s.name)}</strong><br><small>${escapeHtml(s.description)}</small></td>
                      <td><span class="badge badge-${s.segmentType === 'automatic' ? 'info' : 'warning'}">${escapeHtml(s.segmentType)}</span></td>
                      <td>${s.memberCount}</td>
                      <td><code>${escapeHtml(JSON.stringify(s.rules))}</code></td>
                      <td class="flex gap-1">
                        <button type="button" class="btn btn-secondary btn-sm" data-view-seg="${s.id}">View Members</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-export-seg="${s.id}">Export CSV</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      const charts = window.SlotSyncCrmCharts;
      charts.renderChart('crmChartSegments', {
        type: 'bar',
        data: {
          labels: segments.map(s => s.name),
          datasets: [{ label: 'Customers', data: segments.map(s => s.memberCount), backgroundColor: charts.getThemeColors().primary }],
        },
      });

      document.getElementById('createSegmentForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const type = document.getElementById('segType').value;
        const minBookings = Number(document.getElementById('segMinBookings').value || 0);
        const minEstimatedValue = Number(document.getElementById('segMinValue').value || 0);
        try {
          await api.createSegment({
            name: document.getElementById('segName').value.trim(),
            segmentType: type,
            description: document.getElementById('segDesc').value.trim(),
            rules: type === 'automatic' ? { minBookings, minEstimatedValue } : {},
          });
          window.SlotSyncToast?.success('Segment created.');
          renderSegmentationTab(container, onOpenProfile);
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      container.querySelectorAll('[data-export-seg]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            const fname = await api.exportCsv({ exportType: 'segment', segmentId: btn.dataset.exportSeg });
            window.SlotSyncToast?.success(`Downloaded ${fname}`);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });

      container.querySelectorAll('[data-view-seg]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            const res = await api.getSegmentCustomers(btn.dataset.viewSeg, { limit: 50 });
            const listHtml = res.customers.length === 0
              ? '<p class="text-muted">No customers currently match this segment.</p>'
              : `<div class="table-container"><table class="table"><thead><tr><th>Code</th><th>Name</th><th>Status</th><th>Source</th></tr></thead><tbody>
                  ${res.customers.map(c => `<tr><td>${escapeHtml(c.customerCode)}</td><td>${escapeHtml(c.fullName)}</td><td>${escapeHtml(c.status)}</td><td>${escapeHtml(c.membershipSource)}</td></tr>`).join('')}
                </tbody></table></div>`;
            window.SlotSyncCrmModals.openModal({
              title: `${res.segment.name} Members (${res.pagination.total})`,
              bodyHtml: listHtml,
              footerButtons: [{ label: 'Close', className: 'btn-secondary', onClick: (c) => c() }],
            });
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderSegmentationTab(container, onOpenProfile));
    }
  }

  window.SlotSyncCrmSegmentation = { renderSegmentationTab };
})();
