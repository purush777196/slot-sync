(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderCouponsTab(container, onGlobalRefresh) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading coupons...');

    try {
      const api = window.SlotSyncFinanceAPI;
      const catalog = window.SlotSyncFinanceFilters.getCatalog();
      const data = await api.getCoupons();
      const coupons = data.coupons || [];
      const summary = data.summary || {};

      container.innerHTML = `
        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Create Discount Coupon</h2>
            <span class="badge badge-info">Redemptions: ${summary.totalRedemptions || 0} | Discount Granted: $${Number(summary.totalDiscountGranted || 0).toFixed(2)}</span>
          </div>
          <div class="panel-body">
            <form id="createCouponForm">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="cpnCode">Coupon Code *</label>
                  <input type="text" id="cpnCode" class="form-input" required placeholder="WELCOME15">
                </div>
                <div class="form-group">
                  <label class="form-label" for="cpnType">Type *</label>
                  <select id="cpnType" class="form-select">
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed Amount ($)</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="cpnValue">Value *</label>
                  <input type="number" id="cpnValue" class="form-input" min="0.01" step="0.01" required>
                </div>
                <div class="form-group">
                  <label class="form-label" for="cpnMax">Max Discount ($)</label>
                  <input type="number" id="cpnMax" class="form-input" min="0" step="0.01" placeholder="Optional cap">
                </div>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="cpnMinInv">Min Invoice ($)</label>
                  <input type="number" id="cpnMinInv" class="form-input" min="0" step="0.01" value="0">
                </div>
                <div class="form-group">
                  <label class="form-label" for="cpnLimit">Usage Limit</label>
                  <input type="number" id="cpnLimit" class="form-input" min="1" step="1" placeholder="Unlimited">
                </div>
                <div class="form-group">
                  <label class="form-label" for="cpnService">Service Scope</label>
                  <select id="cpnService" class="form-select">
                    <option value="">All Services</option>
                    ${catalog.services.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="cpnStart">Start Date *</label>
                  <input type="date" id="cpnStart" class="form-input" required>
                </div>
                <div class="form-group">
                  <label class="form-label" for="cpnExpiry">Expiry Date *</label>
                  <input type="date" id="cpnExpiry" class="form-input" required>
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Create Coupon</button>
            </form>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Coupons &amp; Performance</h2></div>
          <div class="panel-body">
            <div class="table-container">
              <table class="table">
                <thead>
                  <tr><th>Code</th><th>Discount</th><th>Min Inv</th><th>Validity</th><th>Usage</th><th>Total Granted</th><th>Status</th><th>Action</th></tr>
                </thead>
                <tbody>
                  ${coupons.length === 0
                    ? '<tr><td colspan="8" class="text-center">No coupons configured.</td></tr>'
                    : coupons.map(c => `
                      <tr>
                        <td><strong>${escapeHtml(c.code)}</strong> ${c.serviceName ? `<br><small>${escapeHtml(c.serviceName)}</small>` : ''}</td>
                        <td>${escapeHtml(c.discountDisplay)}${c.maxDiscount !== null ? ` (max $${c.maxDiscount.toFixed(2)})` : ''}</td>
                        <td>$${c.minInvoice.toFixed(2)}</td>
                        <td>${escapeHtml(c.startDate)} to ${escapeHtml(c.expiryDate)}</td>
                        <td>${c.usedCount}${c.usageLimit ? ` / ${c.usageLimit}` : ''}</td>
                        <td>$${c.totalDiscountGranted.toFixed(2)}</td>
                        <td><span class="badge ${c.active ? 'badge-success' : 'badge-warning'}">${c.active ? 'Active' : 'Inactive'}</span></td>
                        <td>
                          <button type="button" class="btn btn-secondary btn-sm" data-toggle-coupon="${c.id}" data-active="${c.active ? '1' : '0'}">${c.active ? 'Deactivate' : 'Activate'}</button>
                        </td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      const today = new Date();
      document.getElementById('cpnStart').value = today.toISOString().slice(0, 10);
      today.setUTCDate(today.getUTCDate() + 30);
      document.getElementById('cpnExpiry').value = today.toISOString().slice(0, 10);

      document.getElementById('createCouponForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api.createCoupon({
            code: document.getElementById('cpnCode').value.trim(),
            discountType: document.getElementById('cpnType').value,
            discountValue: Number(document.getElementById('cpnValue').value),
            maxDiscount: document.getElementById('cpnMax').value || null,
            minInvoice: Number(document.getElementById('cpnMinInv').value || 0),
            usageLimit: document.getElementById('cpnLimit').value || null,
            serviceId: document.getElementById('cpnService').value || null,
            startDate: document.getElementById('cpnStart').value,
            expiryDate: document.getElementById('cpnExpiry').value,
          });
          window.SlotSyncToast?.success('Coupon created.');
          await renderCouponsTab(container, onGlobalRefresh);
          onGlobalRefresh?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      container.querySelectorAll('[data-toggle-coupon]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.toggleCoupon;
          const active = btn.dataset.active !== '1';
          try {
            await api.updateCoupon(id, { active });
            window.SlotSyncToast?.success(`Coupon ${active ? 'activated' : 'deactivated'}.`);
            await renderCouponsTab(container, onGlobalRefresh);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message, () => renderCouponsTab(container, onGlobalRefresh));
    }
  }

  window.SlotSyncFinanceCoupons = { renderCouponsTab };
})();
