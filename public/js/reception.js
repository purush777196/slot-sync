(function () {
  'use strict';

  let allAppointments = [];
  let cachedProviders = [];
  let cachedServices = [];
  let sortAsc = true;

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getStatusBadgeClass(status) {
    switch (status) {
      case 'Confirmed':
        return 'badge-info';
      case 'Completed':
        return 'badge-success';
      case 'Cancelled':
        return 'badge-danger';
      case 'No-Show':
        return 'badge-warning';
      default:
        return 'badge-secondary';
    }
  }

  function formatTime(timeSlot) {
    if (!timeSlot) return '-';
    const [hStr, mStr] = timeSlot.split(':');
    const h = parseInt(hStr, 10);
    if (Number.isNaN(h)) return escapeHtml(timeSlot);
    const period = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 || 12;
    return `${hour12}:${mStr || '00'} ${period}`;
  }

  function getSelectedDate() {
    const dateInput = document.getElementById('receptionDate');
    if (dateInput && dateInput.value) {
      return dateInput.value;
    }
    return new Date().toISOString().slice(0, 10);
  }

  function setLoading(isLoading) {
    const loadingEl = document.getElementById('scheduleLoading');
    const containerEl = document.getElementById('masterScheduleContainer');
    const queueLoadingEl = document.getElementById('queueLoading');
    if (loadingEl) loadingEl.style.display = isLoading ? 'block' : 'none';
    if (queueLoadingEl) queueLoadingEl.style.display = isLoading ? 'block' : 'none';
    if (containerEl && isLoading) containerEl.style.display = 'none';
  }

  function showError(message) {
    const errorEl = document.getElementById('scheduleError');
    const msgEl = document.getElementById('scheduleErrorMessage');
    if (msgEl) msgEl.textContent = message || 'Unable to load schedule.';
    if (errorEl) errorEl.style.display = 'flex';

    const queueErrorEl = document.getElementById('queueError');
    const queueMsgEl = document.getElementById('queueErrorMessage');
    if (queueMsgEl) queueMsgEl.textContent = message || 'Unable to load queue.';
    if (queueErrorEl) queueErrorEl.style.display = 'flex';
  }

  function hideError() {
    const errorEl = document.getElementById('scheduleError');
    if (errorEl) errorEl.style.display = 'none';
    const queueErrorEl = document.getElementById('queueError');
    if (queueErrorEl) queueErrorEl.style.display = 'none';
  }

  function populateProviderFilter(appointments) {
    const select = document.getElementById('scheduleProviderFilter');
    if (!select) return;
    const current = select.value;

    const providersMap = new Map();
    appointments.forEach((appt) => {
      if (appt.provider_id && appt.provider_name) {
        providersMap.set(String(appt.provider_id), appt.provider_name);
      }
    });

    select.innerHTML = '<option value="">All Providers</option>';
    Array.from(providersMap.entries())
      .sort((a, b) => a[1].localeCompare(b[1]))
      .forEach(([id, name]) => {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = name;
        select.appendChild(opt);
      });

    if (current && providersMap.has(current)) {
      select.value = current;
    }
  }

  function getFilteredAndSortedAppointments() {
    const providerId = (document.getElementById('scheduleProviderFilter')?.value || '').trim();
    const status = (document.getElementById('scheduleStatusFilter')?.value || '').trim();
    const search = (document.getElementById('scheduleSearchInput')?.value || '').trim().toLowerCase();

    const filtered = allAppointments.filter((appt) => {
      if (providerId && String(appt.provider_id) !== providerId) return false;
      if (status && appt.status !== status) return false;
      if (search) {
        const clientMatch = (appt.client_name || '').toLowerCase().includes(search);
        const codeMatch = (appt.booking_code || '').toLowerCase().includes(search);
        if (!clientMatch && !codeMatch) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      const timeA = a.time_slot || '';
      const timeB = b.time_slot || '';
      return sortAsc ? timeA.localeCompare(timeB) : timeB.localeCompare(timeA);
    });

    return filtered;
  }

  function renderScheduleTable() {
    const tbody = document.getElementById('masterScheduleBody');
    const emptyEl = document.getElementById('scheduleEmpty');
    const containerEl = document.getElementById('masterScheduleContainer');
    if (!tbody) return;

    const rows = getFilteredAndSortedAppointments();
    tbody.innerHTML = '';

    if (rows.length === 0) {
      if (emptyEl) emptyEl.style.display = 'block';
      if (containerEl) containerEl.style.display = 'none';
      return;
    }

    if (emptyEl) emptyEl.style.display = 'none';
    if (containerEl) containerEl.style.display = 'block';

    rows.forEach((appt) => {
      const tr = document.createElement('tr');
      const badgeClass = getStatusBadgeClass(appt.status);
      tr.innerHTML = `
        <td><code>${escapeHtml(appt.booking_code || '-')}</code></td>
        <td>${escapeHtml(appt.client_name || '-')}</td>
        <td>${escapeHtml(appt.client_email || '-')}</td>
        <td>
          <div>${escapeHtml(appt.provider_name || '-')}</div>
          <small style="color: var(--text-muted, #64748b);">${escapeHtml(appt.provider_specialty || '')}</small>
        </td>
        <td>${escapeHtml(appt.service_name || '-')}</td>
        <td>${escapeHtml(formatTime(appt.time_slot))}</td>
        <td><span class="badge ${badgeClass}">${escapeHtml(appt.status || 'Unknown')}</span></td>
        <td>
          <button type="button" class="btn btn-secondary btn-sm" data-booking-code="${escapeHtml(appt.booking_code || '')}">
            Details
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });

    tbody.querySelectorAll('[data-booking-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const appt = rows.find((r) => String(r.booking_code) === String(btn.dataset.bookingCode));
        if (appt) openDetailsModal(appt);
      });
    });
  }

  function renderMultiProviderGrid() {
    const table = document.getElementById('multiProviderTable');
    const tbody = document.getElementById('multiProviderBody');
    if (!table || !tbody) return;

    const providers = cachedProviders.length
      ? cachedProviders
      : Array.from(
          allAppointments.reduce((map, a) => {
            if (!map.has(a.provider_id)) {
              map.set(a.provider_id, { id: a.provider_id, name: a.provider_name, specialty: a.provider_specialty || '' });
            }
            return map;
          }, new Map()).values()
        );

    const thead = table.querySelector('thead');
    if (thead && providers.length) {
      thead.innerHTML = `<tr><th>Time</th>${providers.map((p) => `<th>${escapeHtml(p.name)}<br><small>${escapeHtml(p.specialty || '')}</small></th>`).join('')}</tr>`;
    }

    const active = allAppointments.filter((a) => a.status !== 'Cancelled');
    const times = Array.from(new Set(active.map((a) => a.time_slot).filter(Boolean))).sort();
    if (!times.length || !providers.length) {
      tbody.innerHTML = `<tr><td colspan="${Math.max(2, providers.length + 1)}" style="text-align:center;color:var(--text-muted);">No scheduled slots for ${escapeHtml(getSelectedDate())}</td></tr>`;
      return;
    }

    tbody.innerHTML = times.map((timeSlot) => {
      const cells = providers.map((p) => {
        const appt = active.find((a) => Number(a.provider_id) === Number(p.id) && a.time_slot === timeSlot);
        if (!appt) {
          return '<td><span style="color: var(--text-muted, #94a3b8); font-size: 0.75rem;">Open</span></td>';
        }
        return `
          <td>
            <div class="provider-cell">
              <div class="provider-cell-name">${escapeHtml(appt.client_name)}</div>
              <div class="provider-cell-service">${escapeHtml(appt.service_name || 'Appointment')}</div>
              <span class="badge ${getQueueBadgeClass(appt.queue_status)}" style="margin-top:4px;">${escapeHtml(appt.queue_status)}</span>
            </div>
          </td>
        `;
      }).join('');
      return `<tr><td><strong>${escapeHtml(formatTime(timeSlot))}</strong></td>${cells}</tr>`;
    }).join('');
  }

  function openDetailsModal(appt) {
    const modal = document.getElementById('queueActionModal');
    const body = document.getElementById('queueActionModalBody');
    const title = document.getElementById('queueActionModalTitle');
    const confirmBtn = document.getElementById('confirmQueueActionBtn');
    if (!modal || !body || !confirmBtn) return;

    if (title) title.textContent = `Appointment ${appt.booking_code}`;
    body.innerHTML = `
      <dl style="display:grid;grid-template-columns:auto 1fr;gap:0.5rem 1rem;font-size:0.875rem;">
        <dt style="color:var(--text-muted);">Client:</dt><dd><strong>${escapeHtml(appt.client_name)}</strong> (${escapeHtml(appt.client_email || 'No email')})</dd>
        <dt style="color:var(--text-muted);">Provider:</dt><dd>${escapeHtml(appt.provider_name)}</dd>
        <dt style="color:var(--text-muted);">Service:</dt><dd>${escapeHtml(appt.service_name || '-')}</dd>
        <dt style="color:var(--text-muted);">Date &amp; Time:</dt><dd>${escapeHtml(appt.date)} at ${escapeHtml(formatTime(appt.time_slot))}</dd>
        <dt style="color:var(--text-muted);">Status:</dt><dd><span class="badge ${getStatusBadgeClass(appt.status)}">${escapeHtml(appt.status)}</span></dd>
        <dt style="color:var(--text-muted);">Queue:</dt><dd><span class="badge ${getQueueBadgeClass(appt.queue_status)}">${escapeHtml(appt.queue_status)}</span></dd>
        <dt style="color:var(--text-muted);">Notes:</dt><dd>${escapeHtml(appt.notes || 'None')}</dd>
      </dl>
    `;

    const nextMap = { Expected: 'Waiting', Waiting: 'In-Session', 'In-Session': 'Completed' };
    const nextQueue = appt.status !== 'Cancelled' ? nextMap[appt.queue_status] : null;
    if (nextQueue) {
      confirmBtn.style.display = 'inline-flex';
      confirmBtn.textContent = `Advance to ${nextQueue}`;
      confirmBtn.onclick = async () => {
        confirmBtn.disabled = true;
        try {
          await window.SlotSyncAPI.patch(`/api/reception/appointments/${encodeURIComponent(appt.id)}/queue`, { queueStatus: nextQueue });
          modal.classList.remove('active');
          notify('success', `Moved ${appt.booking_code} to ${nextQueue}`);
          await loadSchedule();
        } catch (err) {
          notify('error', err.message);
        } finally {
          confirmBtn.disabled = false;
        }
      };
    } else {
      confirmBtn.style.display = 'none';
      confirmBtn.onclick = null;
    }

    modal.classList.add('active');
  }

  function getQueueBadgeClass(queueStatus) {
    switch (queueStatus) {
      case 'Expected':
        return 'badge-secondary';
      case 'Waiting':
        return 'badge-warning';
      case 'In-Session':
        return 'badge-info';
      case 'Completed':
        return 'badge-success';
      default:
        return 'badge-secondary';
    }
  }

  function renderQueueColumns() {
    const search = (document.getElementById('queueSearchInput')?.value || '').trim().toLowerCase();
    const columns = [
      { status: 'Expected', listId: 'expectedQueue', countId: 'expectedCount' },
      { status: 'Waiting', listId: 'waitingQueue', countId: 'waitingCount' },
      { status: 'In-Session', listId: 'inSessionQueue', countId: 'inSessionCount' },
      { status: 'Completed', listId: 'completedQueue', countId: 'completedCount' },
    ];

    const activeAppointments = allAppointments.filter((appt) => {
      if (appt.status === 'Cancelled') return false;
      if (search && !(appt.client_name || '').toLowerCase().includes(search)) return false;
      return true;
    });

    columns.forEach(({ status, listId, countId }) => {
      const listEl = document.getElementById(listId);
      const countEl = document.getElementById(countId);
      if (!listEl) return;

      const items = activeAppointments
        .filter((appt) => (appt.queue_status || 'Expected') === status)
        .sort((a, b) => (a.time_slot || '').localeCompare(b.time_slot || ''));

      if (countEl) countEl.textContent = String(items.length);
      listEl.innerHTML = '';

      if (items.length === 0) {
        listEl.innerHTML = `<div class="queue-empty" style="padding: 16px; text-align: center; color: var(--text-muted, #64748b); font-size: 0.875rem;">No ${escapeHtml(status.toLowerCase())} clients</div>`;
        return;
      }

      items.forEach((appt) => {
        const isUrgent = /urgent/i.test(appt.notes || '');
        const card = document.createElement('article');
        card.className = 'queue-card';
        if (isUrgent) {
          card.style.borderLeft = '3px solid var(--danger, #ef4444)';
        }
        const nextAction =
          status === 'Expected'
            ? { label: 'Check-In', target: 'Waiting', btnClass: 'btn-primary' }
            : status === 'Waiting'
              ? { label: 'Start Session', target: 'In-Session', btnClass: 'btn-primary' }
              : status === 'In-Session'
                ? { label: 'Finish', target: 'Completed', btnClass: 'btn-success', confirm: true }
                : null;

        card.innerHTML = `
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 6px;">
            <strong style="font-size: 0.95rem;">${escapeHtml(appt.client_name || '-')}</strong>
            <span class="badge ${getQueueBadgeClass(status)}">${escapeHtml(status)}</span>
          </div>
          <div style="font-size: 0.8rem; color: var(--text-muted, #64748b); margin-bottom: 4px;">
            <code>${escapeHtml(appt.booking_code || '-')}</code> · ${escapeHtml(formatTime(appt.time_slot))}
            ${isUrgent ? ' · <span class="badge badge-danger">Urgent</span>' : ''}
          </div>
          <div style="font-size: 0.85rem;">${escapeHtml(appt.provider_name || '-')}</div>
          <div style="font-size: 0.8rem; color: var(--text-muted, #64748b);">${escapeHtml(appt.service_name || '-')}</div>
          ${
            nextAction
              ? `<div style="margin-top: 10px;">
                  <button type="button" class="btn ${nextAction.btnClass} btn-sm queue-action-btn"
                    data-id="${escapeHtml(appt.id)}"
                    data-target="${escapeHtml(nextAction.target)}"
                    data-confirm="${nextAction.confirm ? 'true' : 'false'}"
                    aria-label="${escapeHtml(nextAction.label)} for ${escapeHtml(appt.client_name || 'client')}">
                    ${escapeHtml(nextAction.label)}
                  </button>
                </div>`
              : ''
          }
        `;
        const actionBtn = card.querySelector('.queue-action-btn');
        if (actionBtn) {
          actionBtn.addEventListener('click', () => handleQueueTransition(actionBtn));
        }
        listEl.appendChild(card);
      });
    });
  }

  function notify(type, message) {
    if (typeof window.showToast === 'function') {
      window.showToast(message, type);
    } else if (type === 'error') {
      showError(message);
    }
  }

  async function handleQueueTransition(button) {
    if (button.disabled) return;

    const id = button.dataset.id;
    const targetStatus = button.dataset.target;
    const needsConfirm = button.dataset.confirm === 'true';

    if (needsConfirm && !window.confirm('Mark this session as Completed?')) {
      return;
    }

    const originalText = button.textContent.trim();
    button.disabled = true;
    button.textContent = 'Updating...';

    try {
      const data = await window.SlotSyncAPI.patch(`/api/reception/appointments/${encodeURIComponent(id)}/queue`, {
        queueStatus: targetStatus,
      });

      if (data && data.appointment && data.appointment.queue_status === targetStatus) {
        const idx = allAppointments.findIndex((a) => String(a.id) === String(id));
        if (idx !== -1) {
          allAppointments[idx] = { ...allAppointments[idx], ...data.appointment };
        }
        renderQueueColumns();
        renderScheduleTable();
        renderMultiProviderGrid();
        notify('success', `Moved to ${targetStatus}`);
      } else {
        await loadSchedule();
      }
    } catch (err) {
      button.disabled = false;
      button.textContent = originalText;
      notify('error', err.message || 'Failed to update queue status.');
    }
  }

  async function loadSchedule() {
    const date = getSelectedDate();
    hideError();
    setLoading(true);

    try {
      const data = await window.SlotSyncAPI.get(`/api/reception/schedule?date=${encodeURIComponent(date)}`);
      allAppointments = Array.isArray(data?.appointments) ? data.appointments : [];
      populateProviderFilter(allAppointments);
      renderScheduleTable();
      renderQueueColumns();
      renderMultiProviderGrid();
    } catch (err) {
      allAppointments = [];
      renderScheduleTable();
      renderQueueColumns();
      renderMultiProviderGrid();
      if (err.status === 401 || err.status === 403) {
        showError('Your session has expired or you are not authorized. Please sign in again.');
      } else {
        showError(err.message || 'Failed to fetch reception schedule.');
      }
    } finally {
      setLoading(false);
    }
  }

  let isSubmittingWalkIn = false;

  function showWalkInError(message) {
    const errEl = document.getElementById('walkInModalError');
    const msgEl = document.getElementById('walkInModalErrorMsg');
    if (msgEl) msgEl.textContent = message;
    if (errEl) errEl.style.display = 'block';
  }

  function hideWalkInError() {
    const errEl = document.getElementById('walkInModalError');
    if (errEl) errEl.style.display = 'none';
  }

  async function loadWalkInOptions() {
    try {
      const [servicesData, providersData] = await Promise.all([
        window.SlotSyncAPI.get('/api/services'),
        window.SlotSyncAPI.get('/api/providers'),
      ]);
      cachedServices = Array.isArray(servicesData?.services) ? servicesData.services : [];
      cachedProviders = Array.isArray(providersData?.providers) ? providersData.providers : [];

      ['walkInModalService', 'walkInService'].forEach((elId) => {
        const selectEl = document.getElementById(elId);
        if (selectEl) {
          selectEl.innerHTML = '<option value="">Select service</option>';
          cachedServices.forEach((svc) => {
            const opt = document.createElement('option');
            opt.value = svc.id;
            opt.textContent = `${svc.name} (${svc.duration_minutes} min - $${svc.price})`;
            selectEl.appendChild(opt);
          });
        }
      });

      const modalProviderSelect = document.getElementById('walkInModalProvider');
      if (modalProviderSelect) {
        modalProviderSelect.innerHTML = '<option value="">Auto-assign next available</option>';
        cachedProviders.forEach((prov) => {
          const opt = document.createElement('option');
          opt.value = prov.id;
          opt.textContent = `${prov.name} (${prov.specialty})`;
          modalProviderSelect.appendChild(opt);
        });
      }

      const inlineProviderSelect = document.getElementById('walkInProvider');
      if (inlineProviderSelect) {
        inlineProviderSelect.innerHTML = '<option value="">Select provider</option>';
        cachedProviders.forEach((prov) => {
          const opt = document.createElement('option');
          opt.value = prov.id;
          opt.textContent = `${prov.name} (${prov.specialty})`;
          inlineProviderSelect.appendChild(opt);
        });
      }
      renderMultiProviderGrid();
    } catch (err) {
      showWalkInError(err.message || 'Failed to load services and providers.');
    }
  }

  async function loadInlineWalkInSlots() {
    const providerId = document.getElementById('walkInProvider')?.value || '';
    const serviceId = document.getElementById('walkInService')?.value || '';
    const timeSelect = document.getElementById('walkInTime');
    if (!timeSelect) return;
    if (!providerId) {
      timeSelect.innerHTML = '<option value="">Select time</option>';
      return;
    }
    try {
      const params = new URLSearchParams({ providerId, date: getSelectedDate() });
      if (serviceId) params.set('serviceId', serviceId);
      const data = await window.SlotSyncAPI.get(`/api/slots?${params.toString()}`);
      const open = (data.slots || []).filter((s) => s.available);
      timeSelect.innerHTML = open.length
        ? '<option value="">Select time</option>' + open.map((s) => `<option value="${escapeHtml(s.start)}">${escapeHtml(formatTime(s.start))}</option>`).join('')
        : '<option value="">No slots available</option>';
    } catch {
      timeSelect.innerHTML = '<option value="">Unable to load slots</option>';
    }
  }

  async function handleInlineWalkInSubmit(e) {
    e.preventDefault();
    const providerId = document.getElementById('walkInProvider')?.value;
    const serviceId = document.getElementById('walkInService')?.value;
    const clientName = (document.getElementById('walkInName')?.value || '').trim();
    const clientEmail = (document.getElementById('walkInEmail')?.value || '').trim();
    const timeSlot = document.getElementById('walkInTime')?.value;
    const walkInStatus = document.getElementById('walkInStatus')?.value || 'Waiting';
    const queueStatus = ['Expected', 'Waiting', 'In-Session'].includes(walkInStatus) ? walkInStatus : 'Waiting';

    if (!providerId || !serviceId || !clientName || !clientEmail || !timeSlot) {
      notify('error', 'Please complete all required walk-in fields.');
      return;
    }
    try {
      const data = await window.SlotSyncAPI.post('/api/reception/walk-in', {
        provider_id: Number(providerId),
        service_id: Number(serviceId),
        client_name: clientName,
        client_email: clientEmail,
        date: getSelectedDate(),
        time_slot: timeSlot,
        queue_status: queueStatus,
      });
      document.getElementById('walkInForm')?.reset();
      notify('success', `Walk-in booked (${data.appointment?.booking_code}) at ${formatTime(data.appointment?.time_slot)}`);
      await loadSchedule();
      await loadInlineWalkInSlots();
    } catch (err) {
      notify('error', err.message || 'Failed to book walk-in.');
    }
  }

  function openWalkInModal() {
    const modal = document.getElementById('walkInModal');
    const dateInput = document.getElementById('walkInModalDate');
    hideWalkInError();
    if (dateInput) {
      const today = new Date().toISOString().slice(0, 10);
      dateInput.min = today;
      if (!dateInput.value) {
        dateInput.value = getSelectedDate() >= today ? getSelectedDate() : today;
      }
    }
    if (modal) modal.style.display = 'flex';
    loadWalkInOptions();
  }

  function closeWalkInModal() {
    if (isSubmittingWalkIn) return;
    const modal = document.getElementById('walkInModal');
    if (modal) modal.style.display = 'none';
  }

  async function handleWalkInSubmit(e) {
    e.preventDefault();
    if (isSubmittingWalkIn) return;
    hideWalkInError();

    const name = (document.getElementById('walkInModalName')?.value || '').trim();
    const phone = (document.getElementById('walkInModalPhone')?.value || '').trim();
    const email = (document.getElementById('walkInModalEmail')?.value || '').trim();
    const serviceId = document.getElementById('walkInModalService')?.value || '';
    const providerId = document.getElementById('walkInModalProvider')?.value || '';
    const date = document.getElementById('walkInModalDate')?.value || '';
    const timeSlot = document.getElementById('walkInModalTime')?.value || '';

    if (!name || !phone || !serviceId || !date) {
      showWalkInError('Please fill in all required fields (Name, Phone, Service, Date).');
      return;
    }

    if (!/^\+?[0-9\s\-()]{7,20}$/.test(phone)) {
      showWalkInError('Please enter a valid phone number.');
      return;
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showWalkInError('Please enter a valid email address.');
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    if (date < today) {
      showWalkInError('Cannot book walk-in appointments for past dates.');
      return;
    }

    const submitBtn = document.getElementById('walkInModalSubmitBtn');
    const originalText = submitBtn ? submitBtn.textContent : 'Book Walk-In';
    isSubmittingWalkIn = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Booking...';
    }

    try {
      const payload = {
        client_name: name,
        client_phone: phone,
        service_id: Number(serviceId),
        date,
      };
      if (email) payload.client_email = email;
      if (providerId) payload.provider_id = Number(providerId);
      if (timeSlot) payload.time_slot = timeSlot;

      const data = await window.SlotSyncAPI.post('/api/reception/walk-in', payload);
      const appt = data?.appointment;
      const prov = data?.provider;

      document.getElementById('walkInModalForm')?.reset();
      isSubmittingWalkIn = false;
      closeWalkInModal();

      notify(
        'success',
        `Walk-in booked (${appt?.booking_code || 'Confirmed'}) with ${prov?.name || 'Provider'} at ${formatTime(appt?.time_slot)}`
      );
      await loadSchedule();
    } catch (err) {
      showWalkInError(err.message || 'Failed to book walk-in appointment.');
    } finally {
      isSubmittingWalkIn = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalText;
      }
    }
  }

  function init() {
    const dateInput = document.getElementById('receptionDate');
    if (dateInput && !dateInput.value) {
      dateInput.value = new Date().toISOString().slice(0, 10);
    }

    document.getElementById('receptionDate')?.addEventListener('change', () => {
      loadSchedule();
      loadInlineWalkInSlots();
    });
    document.getElementById('scheduleProviderFilter')?.addEventListener('change', renderScheduleTable);
    document.getElementById('scheduleStatusFilter')?.addEventListener('change', renderScheduleTable);
    document.getElementById('scheduleSearchInput')?.addEventListener('input', renderScheduleTable);
    document.getElementById('scheduleRefreshBtn')?.addEventListener('click', loadSchedule);
    document.getElementById('scheduleRetryBtn')?.addEventListener('click', loadSchedule);
    document.getElementById('queueSearchInput')?.addEventListener('input', renderQueueColumns);
    document.getElementById('queueRefreshBtn')?.addEventListener('click', loadSchedule);
    document.getElementById('queueRetryBtn')?.addEventListener('click', loadSchedule);

    document.getElementById('openWalkInModalBtn')?.addEventListener('click', openWalkInModal);
    document.getElementById('closeWalkInModalBtn')?.addEventListener('click', closeWalkInModal);
    document.getElementById('cancelWalkInModalBtn')?.addEventListener('click', closeWalkInModal);
    document.getElementById('walkInModalForm')?.addEventListener('submit', handleWalkInSubmit);

    document.getElementById('walkInProvider')?.addEventListener('change', loadInlineWalkInSlots);
    document.getElementById('walkInService')?.addEventListener('change', loadInlineWalkInSlots);
    document.getElementById('walkInForm')?.addEventListener('submit', handleInlineWalkInSubmit);

    const closeDetailsModal = () => document.getElementById('queueActionModal')?.classList.remove('active');
    document.getElementById('closeQueueActionModal')?.addEventListener('click', closeDetailsModal);
    document.getElementById('cancelQueueActionModal')?.addEventListener('click', closeDetailsModal);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeWalkInModal();
        closeDetailsModal();
      }
    });

    document.getElementById('scheduleSortBtn')?.addEventListener('click', (e) => {
      sortAsc = !sortAsc;
      e.currentTarget.textContent = sortAsc ? 'Time ↑' : 'Time ↓';
      renderScheduleTable();
    });

    loadWalkInOptions();
    loadSchedule();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
