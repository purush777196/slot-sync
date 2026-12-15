(function () {
  'use strict';

  let allAppointments = [];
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
      const data = await window.SlotSyncAPI.patch(`/api/appointments/${encodeURIComponent(id)}/queue`, {
        queueStatus: targetStatus,
      });

      if (data && data.appointment && data.appointment.queue_status === targetStatus) {
        const idx = allAppointments.findIndex((a) => String(a.id) === String(id));
        if (idx !== -1) {
          allAppointments[idx] = { ...allAppointments[idx], ...data.appointment };
        }
        renderQueueColumns();
        renderScheduleTable();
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
    } catch (err) {
      allAppointments = [];
      renderScheduleTable();
      renderQueueColumns();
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

      const serviceSelect = document.getElementById('walkInModalService');
      if (serviceSelect && Array.isArray(servicesData?.services)) {
        serviceSelect.innerHTML = '<option value="">Select service</option>';
        servicesData.services.forEach((svc) => {
          const opt = document.createElement('option');
          opt.value = svc.id;
          opt.textContent = `${svc.name} (${svc.duration_minutes} min)`;
          serviceSelect.appendChild(opt);
        });
      }

      const providerSelect = document.getElementById('walkInModalProvider');
      if (providerSelect && Array.isArray(providersData?.providers)) {
        providerSelect.innerHTML = '<option value="">Auto-assign next available</option>';
        providersData.providers.forEach((prov) => {
          const opt = document.createElement('option');
          opt.value = prov.id;
          opt.textContent = `${prov.name} (${prov.specialty})`;
          providerSelect.appendChild(opt);
        });
      }
    } catch (err) {
      showWalkInError(err.message || 'Failed to load services and providers.');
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

    document.getElementById('receptionDate')?.addEventListener('change', loadSchedule);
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
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeWalkInModal();
    });

    document.getElementById('scheduleSortBtn')?.addEventListener('click', (e) => {
      sortAsc = !sortAsc;
      e.currentTarget.textContent = sortAsc ? 'Time ↑' : 'Time ↓';
      renderScheduleTable();
    });

    loadSchedule();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
