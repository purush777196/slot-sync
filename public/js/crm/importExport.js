(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderImportExportTab(container, onRefreshOverview) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading import & export tools...');

    try {
      const api = window.SlotSyncCrmAPI;
      const histData = await api.getImportHistory();
      const history = histData.history || [];

      container.innerHTML = `
        <div class="crm-grid-2">
          <div class="panel">
            <div class="panel-header">
              <h2 class="panel-title">Bulk Customer CSV Import</h2>
              <button type="button" class="btn btn-secondary btn-sm" id="crmDownloadTplBtn">Download CSV Template</button>
            </div>
            <div class="panel-body">
              <div class="form-group">
                <label class="form-label" for="crmImportFileInput">Upload CSV File (max 512 KB, 1000 rows)</label>
                <input type="file" id="crmImportFileInput" class="form-input" accept=".csv,text/csv">
              </div>
              <div class="form-group">
                <label class="form-label" for="crmImportTextarea">Or Paste CSV Content</label>
                <textarea id="crmImportTextarea" class="form-textarea" rows="5" placeholder="full_name,email,phone,email_opt_in,sms_opt_in&#10;Jane Doe,jane@example.com,+15551234567,true,false"></textarea>
              </div>
              <div class="flex gap-1">
                <button type="button" class="btn btn-secondary btn-sm" id="crmPreviewImportBtn">Preview &amp; Validate</button>
                <button type="button" class="btn btn-primary btn-sm" id="crmExecuteImportBtn" disabled>Confirm &amp; Import</button>
              </div>
              <div id="crmImportPreviewBox" class="mt-2"></div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-header"><h2 class="panel-title">Authorized CSV Exports (Formula-Safe)</h2></div>
            <div class="panel-body">
              <p class="filter-meta-text mb-2">Exports enforce staff permissions and neutralize spreadsheet formula prefixes.</p>
              <div class="flex gap-1" style="flex-wrap:wrap;">
                <button type="button" class="btn btn-primary btn-sm" data-crm-export="directory">Customer Directory CSV</button>
                <button type="button" class="btn btn-secondary btn-sm" data-crm-export="activity">Customer Activity Report CSV</button>
              </div>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Import History</h2></div>
          <div class="panel-body">
            <div class="table-container">
              <table class="table">
                <thead><tr><th>Batch Ref</th><th>Filename</th><th>Total</th><th>Imported</th><th>Duplicates</th><th>Invalid</th><th>Imported By</th></tr></thead>
                <tbody>
                  ${history.length === 0
                    ? '<tr><td colspan="7" class="text-center">No CSV imports executed yet.</td></tr>'
                    : history.map(h => `
                      <tr>
                        <td><strong>${escapeHtml(h.batchReference)}</strong></td>
                        <td>${escapeHtml(h.filename)}</td>
                        <td>${h.totalRows}</td>
                        <td>${h.importedCount}</td>
                        <td>${h.skippedDuplicateCount}</td>
                        <td>${h.invalidCount}</td>
                        <td>${escapeHtml(h.importedBy)}</td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      let selectedFilename = 'pasted-import.csv';

      document.getElementById('crmDownloadTplBtn')?.addEventListener('click', async () => {
        try {
          await api.downloadImportTemplate();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('crmImportFileInput')?.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        selectedFilename = file.name;
        const reader = new FileReader();
        reader.onload = () => {
          document.getElementById('crmImportTextarea').value = String(reader.result || '');
        };
        reader.readAsText(file);
      });

      document.getElementById('crmPreviewImportBtn')?.addEventListener('click', async () => {
        const csvContent = document.getElementById('crmImportTextarea').value;
        try {
          const prev = await api.previewImport({ csvContent });
          document.getElementById('crmImportPreviewBox').innerHTML = `
            <div class="summary-box">
              <div class="summary-row"><span>Total Rows</span><strong>${prev.totalRows}</strong></div>
              <div class="summary-row"><span>Valid (Ready to Import)</span><strong style="color:var(--success);">${prev.validCount}</strong></div>
              <div class="summary-row"><span>Duplicates Skipped</span><span>${prev.duplicateCount}</span></div>
              <div class="summary-row"><span>Invalid Rows</span><span style="color:var(--danger);">${prev.invalidCount}</span></div>
            </div>
          `;
          document.getElementById('crmExecuteImportBtn').disabled = prev.validCount === 0;
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('crmExecuteImportBtn')?.addEventListener('click', async () => {
        const csvContent = document.getElementById('crmImportTextarea').value;
        try {
          const res = await api.executeImport({ csvContent, filename: selectedFilename });
          window.SlotSyncToast?.success(`Imported ${res.importedCount} customer(s) (${res.batchReference}).`);
          await renderImportExportTab(container, onRefreshOverview);
          onRefreshOverview?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      container.querySelectorAll('[data-crm-export]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            const fname = await api.exportCsv({ exportType: btn.dataset.crmExport });
            window.SlotSyncToast?.success(`Downloaded ${fname}`);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderImportExportTab(container, onRefreshOverview));
    }
  }

  window.SlotSyncCrmImportExport = { renderImportExportTab };
})();
