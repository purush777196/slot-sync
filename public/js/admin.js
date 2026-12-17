(function () {
  'use strict';

  const adminAlert = document.getElementById('adminAlert');
  const adminAlertTitle = document.getElementById('adminAlertTitle');
  const adminAlertMessage = document.getElementById('adminAlertMessage');
  const kpiGrid = document.getElementById('kpiGrid');
  const kpiRangeGroup = document.getElementById('kpiRangeGroup');
  const providerUtilizationChart = document.getElementById('providerUtilizationChart');
  const hourlyAnalyticsChart = document.getElementById('hourlyAnalyticsChart');
  const providersTableBody = document.getElementById('providersTableBody');
  const servicesTableBody = document.getElementById('servicesTableBody');
  const addProviderBtn = document.getElementById('addProviderBtn');
  const providerModal = document.getElementById('providerModal');
  const providerForm = document.getElementById('providerForm');
  const closeProviderModal = document.getElementById('closeProviderModal');
  const cancelProviderModal = document.getElementById('cancelProviderModal');
  const saveProviderBtn = document.getElementById('saveProviderBtn');
  const serviceForm = document.getElementById('serviceForm');
  const saveServiceBtn = document.getElementById('saveServiceBtn');
  const exportAppointmentsBtn = document.getElementById('exportAppointmentsBtn');
  const exportProvidersBtn = document.getElementById('exportProvidersBtn');
  const exportServicesBtn = document.getElementById('exportServicesBtn');
  const exportBackupBtn = document.getElementById('exportBackupBtn');
  const exportFromDate = document.getElementById('exportFromDate');
  const exportToDate = document.getElementById('exportToDate');
  const exportProviderFilter = document.getElementById('exportProviderFilter');
  const exportStatusFilter = document.getElementById('exportStatusFilter');
  const auditLogsTableBody = document.getElementById('auditLogsTableBody');
  const auditEntityFilter = document.getElementById('auditEntityFilter');
  const clinicSettingsForm = document.getElementById('clinicSettingsForm');
  const saveSettingsBtn = document.getElementById('saveSettingsBtn');

  let providersCache = [];
  let servicesCache = [];
  let editingProviderId = null;
  let currentRange = 'all';

  function refreshAnalytics() {
    return Promise.all([
      renderKPIs(currentRange),
      renderProviderUtilization(currentRange),
      renderHourlyAnalytics(currentRange),
      renderAuditLogs(),
    ]);
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text ?? '';
    return div.innerHTML;
  }

  function getAuditBadgeClass(action) {
    if (!action) return 'neutral';
    if (action.includes('CREATED')) return 'success';
    if (action.includes('DELETED')) return 'danger';
    if (action.includes('UPDATED') || action.includes('TOGGLED')) return 'info';
    return 'neutral';
  }

  async function loadClinicSettings() {
    if (!clinicSettingsForm) return;
    try {
      const data = await SlotSyncAPI.get('/api/admin/settings');
      const s = data.settings;
      if (!s) return;
      document.getElementById('settingBusinessName').value = s.business_name;
      document.getElementById('settingTimezone').value = s.timezone;
      document.getElementById('settingMaxAdvanceDays').value = s.max_advance_days;
    } catch (err) {
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to load clinic settings');
      }
    }
  }

  async function saveClinicSettings(event) {
    event.preventDefault();
    const businessName = document.getElementById('settingBusinessName').value.trim();
    const timezone = document.getElementById('settingTimezone').value.trim();
    const maxAdvanceDays = parseInt(document.getElementById('settingMaxAdvanceDays').value, 10);

    if (!businessName || !timezone || isNaN(maxAdvanceDays) || maxAdvanceDays < 1 || maxAdvanceDays > 365) {
      showAdminAlert('warning', 'Invalid Settings', 'Provide business name, timezone, and max advance days (1-365)');
      return;
    }

    if (window.SlotSyncUI) {
      SlotSyncUI.setButtonLoading(saveSettingsBtn, true, 'Saving...');
    }

    try {
      await SlotSyncAPI.put('/api/admin/settings', {
        business_name: businessName,
        timezone,
        max_advance_days: maxAdvanceDays,
      });
      if (window.SlotSyncToast) {
        SlotSyncToast.success('Clinic settings saved');
      }
      await renderAuditLogs();
    } catch (err) {
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to save clinic settings');
      }
    } finally {
      if (window.SlotSyncUI) {
        SlotSyncUI.setButtonLoading(saveSettingsBtn, false);
      }
    }
  }

  async function renderAuditLogs() {
    if (!auditLogsTableBody) return;
    try {
      const entityType = auditEntityFilter ? auditEntityFilter.value : '';
      const params = new URLSearchParams({ limit: '25' });
      if (entityType) params.set('entityType', entityType);

      const data = await SlotSyncAPI.get(`/api/admin/audit-logs?${params.toString()}`);
      const logs = data.logs || [];
      if (logs.length === 0) {
        auditLogsTableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No audit activity recorded yet</td></tr>';
        return;
      }

      auditLogsTableBody.innerHTML = logs.map(log => {
        const timestamp = log.created_at ? new Date(log.created_at.replace(' ', 'T') + 'Z').toLocaleString() : '—';
        const entityLabel = log.entity_id ? `${log.entity_type} #${log.entity_id}` : log.entity_type;
        return `
          <tr>
            <td style="white-space:nowrap;">${escapeHtml(timestamp)}</td>
            <td>${escapeHtml(log.actor)}</td>
            <td><span class="badge badge-${getAuditBadgeClass(log.action)}">${escapeHtml(log.action)}</span></td>
            <td>${escapeHtml(entityLabel)}</td>
            <td>${escapeHtml(log.details)}</td>
          </tr>
        `;
      }).join('');
    } catch (err) {
      auditLogsTableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--danger);">Failed to load audit logs</td></tr>';
    }
  }

  function showAdminAlert(type, title, message) {
    adminAlertTitle.textContent = title;
    adminAlertMessage.textContent = message;
    adminAlert.className = `alert alert-${type}`;
    adminAlert.style.display = 'flex';
    setTimeout(() => {
      adminAlert.style.display = 'none';
    }, 5000);
  }

  function formatHourLabel(time24) {
    if (!time24) return '—';
    const [hours, mins] = time24.split(':').map(Number);
    const period = hours >= 12 ? 'PM' : 'AM';
    const hours12 = hours % 12 === 0 ? 12 : hours % 12;
    return `${hours12}:${String(mins || 0).padStart(2, '0')} ${period}`;
  }

  function formatTime(hour) {
    return String(hour).padStart(2, '0');
  }

  async function renderKPIs(range = 'all') {
    if (window.SlotSyncUI) {
      SlotSyncUI.showLoading(kpiGrid, 'Loading KPIs...');
    }

    try {
      const data = await SlotSyncAPI.get(`/api/admin/kpis?range=${encodeURIComponent(range)}`);
      const kpis = data.kpis;
      const peakLabel = kpis.peakHour ? formatHourLabel(kpis.peakHour.hour) : '—';
      const peakSub = kpis.peakHour
        ? `${kpis.peakHour.count} booking${kpis.peakHour.count === 1 ? '' : 's'} • Active Providers: ${kpis.providers.active}`
        : `Active Providers: ${kpis.providers.active}`;

      kpiGrid.innerHTML = `
        <div class="kpi-card">
          <div class="kpi-icon primary">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" /></svg>
          </div>
          <div class="kpi-content">
            <div class="kpi-label">Total Appointments</div>
            <div class="kpi-value">${kpis.totalAppointments}</div>
            <div class="kpi-trend positive">Confirmed: ${kpis.confirmed} • Today: ${kpis.today.total}</div>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-icon success">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" /></svg>
          </div>
          <div class="kpi-content">
            <div class="kpi-label">Completion Rate</div>
            <div class="kpi-value">${kpis.completionRate}%</div>
            <div class="kpi-trend positive">Completed: ${kpis.completed} • Revenue: $${kpis.completedRevenue.toFixed(2)}</div>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-icon danger">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" /></svg>
          </div>
          <div class="kpi-content">
            <div class="kpi-label">Cancellation Rate</div>
            <div class="kpi-value">${kpis.cancellationRate}%</div>
            <div class="kpi-trend ${kpis.cancellationRate > 20 ? 'negative' : 'positive'}">Cancelled: ${kpis.cancelled} • No-Show: ${kpis.noShow}</div>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-icon warning">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          </div>
          <div class="kpi-content">
            <div class="kpi-label">Peak Booking Hour</div>
            <div class="kpi-value">${peakLabel}</div>
            <div class="kpi-trend positive">${peakSub}</div>
          </div>
        </div>
      `;
    } catch (err) {
      if (window.SlotSyncUI) {
        SlotSyncUI.showError(kpiGrid, err.message || 'Failed to load KPIs', () => renderKPIs(range));
      }
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to load KPI metrics');
      }
    }
  }

  async function renderProviderUtilization(range = 'all') {
    if (!providerUtilizationChart) return;
    if (window.SlotSyncUI) {
      SlotSyncUI.showLoading(providerUtilizationChart, 'Loading provider utilization...');
    }

    try {
      const data = await SlotSyncAPI.get(`/api/admin/analytics/providers?range=${encodeURIComponent(range)}`);
      const providers = data.providers || [];
      if (providers.length === 0) {
        if (window.SlotSyncUI) {
          SlotSyncUI.showEmpty(providerUtilizationChart, 'No provider analytics yet', 'Bookings will appear here once scheduled');
        }
        return;
      }

      providerUtilizationChart.innerHTML = providers.map(p => {
        const pct = Math.max(0, Math.min(100, p.utilizationPct || 0));
        return `
          <div class="bar-row">
            <div class="bar-label" title="${p.name} (${p.specialty})">${p.name}</div>
            <div class="bar-track" role="img" aria-label="${p.name}: ${p.activeBookings} bookings (${pct}%)">
              <svg class="bar-fill-svg" viewBox="0 0 100 22" preserveAspectRatio="none">
                <rect x="0" y="0" width="${pct}" height="22" rx="4" fill="var(--primary, #2563eb)"></rect>
              </svg>
            </div>
            <div class="bar-value">${p.activeBookings} bkgs • $${Number(p.revenue || 0).toFixed(0)}</div>
          </div>
        `;
      }).join('');
    } catch (err) {
      if (window.SlotSyncUI) {
        SlotSyncUI.showError(providerUtilizationChart, err.message || 'Failed to load provider analytics', () => renderProviderUtilization(range));
      }
    }
  }

  async function renderHourlyAnalytics(range = 'all') {
    if (!hourlyAnalyticsChart) return;
    if (window.SlotSyncUI) {
      SlotSyncUI.showLoading(hourlyAnalyticsChart, 'Loading hourly distribution...');
    }

    try {
      const data = await SlotSyncAPI.get(`/api/admin/analytics/hourly?range=${encodeURIComponent(range)}`);
      const hours = data.hours || [];
      if (hours.length === 0) {
        if (window.SlotSyncUI) {
          SlotSyncUI.showEmpty(hourlyAnalyticsChart, 'No hourly booking data', 'Bookings will populate peak hours');
        }
        return;
      }

      const maxCount = Math.max(...hours.map(h => h.count));
      hourlyAnalyticsChart.innerHTML = hours.map(h => {
        const pct = Math.max(0, Math.min(100, h.pct || 0));
        const isPeak = h.count === maxCount && maxCount > 0;
        const fill = isPeak ? 'var(--warning, #d97706)' : 'var(--primary, #2563eb)';
        return `
          <div class="bar-row">
            <div class="bar-label">${formatHourLabel(h.hour)}${isPeak ? ' ★' : ''}</div>
            <div class="bar-track" role="img" aria-label="${formatHourLabel(h.hour)}: ${h.count} bookings">
              <svg class="bar-fill-svg" viewBox="0 0 100 22" preserveAspectRatio="none">
                <rect x="0" y="0" width="${pct}" height="22" rx="4" fill="${fill}"></rect>
              </svg>
            </div>
            <div class="bar-value">${h.count} bkg${h.count === 1 ? '' : 's'}</div>
          </div>
        `;
      }).join('');
    } catch (err) {
      if (window.SlotSyncUI) {
        SlotSyncUI.showError(hourlyAnalyticsChart, err.message || 'Failed to load hourly analytics', () => renderHourlyAnalytics(range));
      }
    }
  }

  function populateExportProviderFilter() {
    if (!exportProviderFilter) return;
    const prev = exportProviderFilter.value || 'all';
    exportProviderFilter.innerHTML = '<option value="all">All Providers</option>' +
      providersCache.map(p => `<option value="${p.id}">${p.name} (${p.specialty})</option>`).join('');
    if (Array.from(exportProviderFilter.options).some(o => o.value === prev)) {
      exportProviderFilter.value = prev;
    }
  }

  async function renderProvidersTable() {
    try {
      const data = await SlotSyncAPI.get('/api/admin/providers');
      providersCache = data.providers || [];
      populateExportProviderFilter();
      if (providersCache.length === 0) {
        providersTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No providers found</td></tr>';
        return;
      }

      providersTableBody.innerHTML = providersCache.map(provider => `
        <tr style="${provider.active ? '' : 'opacity: 0.65;'}">
          <td>
            ${provider.name}
            <span class="badge badge-${provider.active ? 'success' : 'neutral'}" style="margin-left: 0.35rem;">
              ${provider.active ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td>${provider.specialty}</td>
          <td>${provider.start_hour} - ${provider.end_hour}</td>
          <td>${provider.slot_duration} min</td>
          <td>${provider.appointments_today ?? 0}</td>
          <td style="white-space: nowrap;">
            <button type="button" class="btn btn-ghost btn-sm" data-edit-provider="${provider.id}" aria-label="Edit ${escapeHtml(provider.name)}">
              <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125" /></svg>
            </button>
            <button type="button" class="btn btn-ghost btn-sm" data-toggle-provider="${provider.id}" aria-label="${provider.active ? 'Deactivate' : 'Activate'} ${escapeHtml(provider.name)}">
              ${provider.active ? 'Disable' : 'Enable'}
            </button>
          </td>
        </tr>
      `).join('');
    } catch (err) {
      providersTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--danger);">Failed to load providers</td></tr>';
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to load providers');
      }
    }
  }

  async function renderServicesTable() {
    try {
      const data = await SlotSyncAPI.get('/api/admin/services');
      const services = data.services || [];
      servicesCache = services;
      if (services.length === 0) {
        servicesTableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No services found</td></tr>';
        return;
      }

      servicesTableBody.innerHTML = services.map(service => `
        <tr>
          <td>${service.name}</td>
          <td>${service.duration_minutes} min</td>
          <td>$${Number(service.price).toFixed(2)}</td>
          <td>${service.appointments_count ?? 0}</td>
          <td>
            <button class="btn btn-ghost btn-sm" style="color:var(--danger);" data-delete-service="${service.id}" data-service-name="${String(service.name).replace(/"/g, '&quot;')}" aria-label="Delete service">
              Delete
            </button>
          </td>
        </tr>
      `).join('');
    } catch (err) {
      servicesTableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--danger);">Failed to load services</td></tr>';
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to load services');
      }
    }
  }

  async function saveService(event) {
    event.preventDefault();
    const name = document.getElementById('serviceName').value.trim();
    const durationMinutes = parseInt(document.getElementById('serviceDuration').value, 10);
    const price = parseFloat(document.getElementById('servicePrice').value);

    if (!name || isNaN(durationMinutes) || isNaN(price) || price < 0) {
      showAdminAlert('warning', 'Invalid Service', 'Enter a valid name, duration, and non-negative price');
      return;
    }

    if (window.SlotSyncUI) {
      SlotSyncUI.setButtonLoading(saveServiceBtn, true, 'Adding...');
    }

    try {
      await SlotSyncAPI.post('/api/admin/services', {
        name,
        duration_minutes: durationMinutes,
        price,
      });

      serviceForm.reset();
      document.getElementById('serviceDuration').value = '30';

      if (window.SlotSyncToast) {
        SlotSyncToast.success(`${name} added to catalog`);
      }

      await Promise.all([renderServicesTable(), refreshAnalytics()]);
    } catch (err) {
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to add service');
      }
      showAdminAlert('warning', 'Error', err.message || 'Failed to add service');
    } finally {
      if (window.SlotSyncUI) {
        SlotSyncUI.setButtonLoading(saveServiceBtn, false);
      }
    }
  }

  function populateProviderFormSelects() {
    const startHour = document.getElementById('providerStartHour');
    const endHour = document.getElementById('providerEndHour');
    for (let h = 0; h <= 23; h++) {
      const label = `${String(h).padStart(2, '0')}:00`;
      startHour.innerHTML += `<option value="${label}">${label}</option>`;
      endHour.innerHTML += `<option value="${label}">${label}</option>`;
    }
  }

  function ensureHourOption(selectEl, value) {
    if (!value) return;
    const exists = Array.from(selectEl.options).some(opt => opt.value === value);
    if (!exists) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = value;
      selectEl.appendChild(opt);
    }
  }

  function openProviderModal() {
    editingProviderId = null;
    providerForm.reset();
    document.getElementById('providerModalTitle').textContent = 'Add Provider';
    saveProviderBtn.textContent = 'Add Provider';
    providerModal.classList.add('active');
  }

  function closeProviderModalFn() {
    editingProviderId = null;
    providerModal.classList.remove('active');
  }

  async function saveProvider() {
    const name = document.getElementById('providerName').value.trim();
    const specialty = document.getElementById('providerSpecialty').value.trim();
    const startHour = document.getElementById('providerStartHour').value;
    const endHour = document.getElementById('providerEndHour').value;
    const slotDuration = parseInt(document.getElementById('providerSlotDuration').value, 10);

    if (!name || !specialty || !startHour || !endHour || isNaN(slotDuration)) {
      showAdminAlert('warning', 'Missing Fields', 'Please fill in all required fields');
      return;
    }

    if (endHour <= startHour) {
      showAdminAlert('warning', 'Invalid Hours', 'End hour must be after start hour');
      return;
    }

    const isEdit = editingProviderId !== null;
    if (window.SlotSyncUI) {
      SlotSyncUI.setButtonLoading(saveProviderBtn, true, isEdit ? 'Updating...' : 'Saving...');
    }

    try {
      const payload = {
        name,
        specialty,
        start_hour: startHour,
        end_hour: endHour,
        slot_duration: slotDuration,
      };

      if (isEdit) {
        await SlotSyncAPI.put(`/api/admin/providers/${editingProviderId}`, payload);
      } else {
        await SlotSyncAPI.post('/api/admin/providers', payload);
      }

      if (window.SlotSyncToast) {
        SlotSyncToast.success(isEdit ? `${name} updated` : `${name} has been added`);
      } else {
        showAdminAlert('success', isEdit ? 'Provider Updated' : 'Provider Added', `${name} saved successfully`);
      }

      closeProviderModalFn();
      await Promise.all([renderProvidersTable(), refreshAnalytics()]);
    } catch (err) {
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to save provider');
      }
      showAdminAlert('warning', 'Error', err.message || 'Failed to save provider');
    } finally {
      if (window.SlotSyncUI) {
        SlotSyncUI.setButtonLoading(saveProviderBtn, false);
      }
    }
  }

  function exportToCSV(data, filename) {
    if (data.length === 0) {
      showAdminAlert('warning', 'No Data', 'No data to export');
      return;
    }

    const headers = Object.keys(data[0]);
    const safeCell = (val) => {
      if (val === null || val === undefined) return '';
      let str = String(val);
      if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
      if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
      return str;
    };
    const csvContent = [
      headers.map(safeCell).join(','),
      ...data.map(row => headers.map(h => safeCell(row[h])).join(',')),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
    showAdminAlert('success', 'Export Complete', `${filename} downloaded`);
  }

  addProviderBtn.addEventListener('click', openProviderModal);
  closeProviderModal.addEventListener('click', closeProviderModalFn);
  cancelProviderModal.addEventListener('click', closeProviderModalFn);
  saveProviderBtn.addEventListener('click', saveProvider);
  serviceForm.addEventListener('submit', saveService);
  if (auditEntityFilter) {
    auditEntityFilter.addEventListener('change', renderAuditLogs);
  }
  if (clinicSettingsForm) {
    clinicSettingsForm.addEventListener('submit', saveClinicSettings);
  }
  if (kpiRangeGroup) {
    kpiRangeGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-range]');
      if (!btn) return;
      const nextRange = btn.dataset.range;
      if (nextRange === currentRange) return;
      currentRange = nextRange;
      kpiRangeGroup.querySelectorAll('[data-range]').forEach(el => {
        const active = el.dataset.range === currentRange;
        el.classList.toggle('btn-primary', active);
        el.classList.toggle('btn-secondary', !active);
      });
      refreshAnalytics();
    });
  }
  servicesTableBody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-delete-service]');
    if (!btn) return;
    window.deleteService(Number(btn.dataset.deleteService), btn.dataset.serviceName || 'this service');
  });

  providersTableBody.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit-provider]');
    if (editBtn) {
      window.editProvider(Number(editBtn.dataset.editProvider));
      return;
    }
    const toggleBtn = e.target.closest('[data-toggle-provider]');
    if (toggleBtn) {
      window.toggleProvider(Number(toggleBtn.dataset.toggleProvider));
    }
  });

  async function renderAdminAppointments() {
    const tbody = document.getElementById('adminAppointmentsTableBody');
    if (!tbody) return;
    const search = document.getElementById('adminApptSearch')?.value?.trim() || '';
    const status = document.getElementById('adminApptStatusFilter')?.value || 'all';
    const qs = new URLSearchParams({ status, limit: '25' });
    if (search) qs.set('search', search);
    try {
      const data = await SlotSyncAPI.get(`/api/admin/appointments?${qs.toString()}`);
      const list = data.appointments || [];
      tbody.innerHTML = list.length === 0
        ? '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No matching appointments</td></tr>'
        : list.map(a => `
          <tr>
            <td><code>${escapeHtml(a.booking_code)}</code></td>
            <td><strong>${escapeHtml(a.client_name)}</strong><br><small>${escapeHtml(a.client_email)}</small></td>
            <td>${escapeHtml(a.provider_name)}<br><small>${escapeHtml(a.service_name || 'Standard')}</small></td>
            <td>${escapeHtml(a.date)} ${escapeHtml(a.time_slot)}</td>
            <td><span class="badge badge-${a.status === 'Completed' ? 'success' : (a.status === 'Cancelled' ? 'danger' : (a.status === 'No-Show' ? 'warning' : 'info'))}">${escapeHtml(a.status)}</span></td>
            <td>
              <select class="form-select" data-admin-appt-status="${a.id}" style="width:auto;">
                ${['Confirmed', 'Completed', 'Cancelled', 'No-Show'].map(st => `<option value="${st}" ${a.status === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
            </td>
          </tr>
        `).join('');

      tbody.querySelectorAll('[data-admin-appt-status]').forEach(sel => {
        sel.addEventListener('change', async () => {
          try {
            await SlotSyncAPI.patch(`/api/admin/appointments/${sel.dataset.adminApptStatus}/status`, { status: sel.value });
            window.SlotSyncToast?.success('Appointment status updated');
            await Promise.all([renderAdminAppointments(), refreshAnalytics()]);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
            renderAdminAppointments();
          }
        });
      });
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--danger);">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  let apptSearchTimer;
  document.getElementById('adminApptSearch')?.addEventListener('input', () => {
    clearTimeout(apptSearchTimer);
    apptSearchTimer = setTimeout(renderAdminAppointments, 250);
  });
  document.getElementById('adminApptStatusFilter')?.addEventListener('change', renderAdminAppointments);
  document.getElementById('refreshAdminApptsBtn')?.addEventListener('click', renderAdminAppointments);

  function downloadTextFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  exportAppointmentsBtn.addEventListener('click', async () => {
    const from = exportFromDate?.value || '';
    const to = exportToDate?.value || '';
    const providerId = exportProviderFilter?.value || 'all';
    const status = exportStatusFilter?.value || 'all';

    if (from && to && to < from) {
      if (window.SlotSyncToast) {
        SlotSyncToast.warning('To date must be on or after From date');
      }
      return;
    }

    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (!from && !to) params.set('range', currentRange);
    if (providerId && providerId !== 'all') params.set('providerId', providerId);
    if (status && status !== 'all') params.set('status', status);

    if (window.SlotSyncUI) {
      SlotSyncUI.setButtonLoading(exportAppointmentsBtn, true, 'Exporting...');
    }

    try {
      const csvText = await SlotSyncAPI.get(`/api/admin/export/csv?${params.toString()}`);
      const filename = from || to ? `appointments-${from || 'start'}-to-${to || 'end'}.csv` : `appointments-${currentRange}.csv`;
      downloadTextFile(csvText, filename, 'text/csv;charset=utf-8;');
      if (window.SlotSyncToast) {
        SlotSyncToast.success(`${filename} downloaded`);
      }
    } catch (err) {
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to export appointments CSV');
      }
    } finally {
      if (window.SlotSyncUI) {
        SlotSyncUI.setButtonLoading(exportAppointmentsBtn, false);
      }
    }
  });

  exportProvidersBtn.addEventListener('click', () => {
    const exportData = providersCache.map(p => ({
      ID: p.id,
      Name: p.name,
      Specialty: p.specialty,
      Start_Hour: p.start_hour,
      End_Hour: p.end_hour,
      Slot_Duration: p.slot_duration,
      Active: p.active ? 'Yes' : 'No',
    }));
    exportToCSV(exportData, 'providers.csv');
  });

  exportServicesBtn.addEventListener('click', () => {
    const exportData = servicesCache.map(s => ({
      ID: s.id,
      Name: s.name,
      Duration_Minutes: s.duration_minutes,
      Price: s.price,
      Appointments: s.appointments_count ?? 0,
    }));
    exportToCSV(exportData, 'services.csv');
  });

  if (exportBackupBtn) {
    exportBackupBtn.addEventListener('click', async () => {
      if (window.SlotSyncUI) {
        SlotSyncUI.setButtonLoading(exportBackupBtn, true, 'Backing up...');
      }
      try {
        const snapshot = await SlotSyncAPI.get('/api/admin/backup');
        const datePart = new Date().toISOString().split('T')[0];
        const filename = `slotsync-backup-${datePart}.json`;
        downloadTextFile(JSON.stringify(snapshot, null, 2), filename, 'application/json;charset=utf-8;');
        if (window.SlotSyncToast) {
          SlotSyncToast.success(`${filename} downloaded`);
        }
        await renderAuditLogs();
      } catch (err) {
        if (window.SlotSyncToast) {
          SlotSyncToast.error(err.message || 'Failed to download backup');
        }
      } finally {
        if (window.SlotSyncUI) {
          SlotSyncUI.setButtonLoading(exportBackupBtn, false);
        }
      }
    });
  }

  window.editProvider = function (providerId) {
    const provider = providersCache.find(p => p.id === providerId);
    if (!provider) return;

    editingProviderId = provider.id;
    document.getElementById('providerModalTitle').textContent = 'Edit Provider';
    saveProviderBtn.textContent = 'Save Changes';

    document.getElementById('providerName').value = provider.name;
    document.getElementById('providerSpecialty').value = provider.specialty;

    const startSelect = document.getElementById('providerStartHour');
    const endSelect = document.getElementById('providerEndHour');
    ensureHourOption(startSelect, provider.start_hour);
    ensureHourOption(endSelect, provider.end_hour);
    startSelect.value = provider.start_hour;
    endSelect.value = provider.end_hour;

    const slotSelect = document.getElementById('providerSlotDuration');
    ensureHourOption(slotSelect, String(provider.slot_duration));
    slotSelect.value = String(provider.slot_duration);

    providerModal.classList.add('active');
  };

  window.toggleProvider = async function (providerId) {
    try {
      const data = await SlotSyncAPI.patch(`/api/admin/providers/${providerId}/toggle`, {});
      const p = data.provider;
      if (window.SlotSyncToast) {
        SlotSyncToast.success(`${p.name} marked ${p.active ? 'Active' : 'Inactive'}`);
      }
      await Promise.all([renderProvidersTable(), refreshAnalytics()]);
    } catch (err) {
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to update provider status');
      }
    }
  };

  window.deleteService = async function (serviceId, serviceName) {
    if (!window.confirm(`Delete service "${serviceName}"?`)) {
      return;
    }

    try {
      await SlotSyncAPI.del(`/api/admin/services/${serviceId}`);
      if (window.SlotSyncToast) {
        SlotSyncToast.success(`Deleted "${serviceName}"`);
      }
      await Promise.all([renderServicesTable(), refreshAnalytics()]);
    } catch (err) {
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to delete service');
      }
    }
  };

  populateProviderFormSelects();
  refreshAnalytics();
  renderProvidersTable();
  renderServicesTable();
  renderAdminAppointments();
  loadClinicSettings();
})();
