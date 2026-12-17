(function () {
  'use strict';

  function localDate(date) {
    const monthValue = String(date.getMonth() + 1).padStart(2, '0');
    const dayValue = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${monthValue}-${dayValue}`;
  }

  function shiftDate(dateValue, dayOffset) {
    const [year, month, day] = dateValue.split('-').map(Number);
    return localDate(new Date(year, month - 1, day + dayOffset));
  }

  const selector = document.getElementById('provider-select');
  const dateFilter = document.getElementById('provider-date-filter');
  const statusFilter = document.getElementById('provider-status-filter');
  const clientSearch = document.getElementById('provider-client-search');
  const queueFilter = document.getElementById('provider-queue-filter');
  const scheduleCount = document.getElementById('provider-schedule-count');
  const exportBtn = document.getElementById('export-provider-csv-btn');
  const printBtn = document.getElementById('print-provider-roster-btn');
  let searchTimer;
  const banner = document.getElementById('provider-profile-banner');
  const schedule = document.getElementById('provider-appointments-container');
  const today = localDate(new Date());
  dateFilter.value = today;
  let providers = [];
  let selectedProviderId = null;
  let requestId = 0;
  let statsRequestId = 0;
  const kpiGrid = document.getElementById('provider-kpi-grid');
  const kpiState = document.getElementById('provider-kpi-state');
  const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

  async function loadStats() {
    if (!selectedProviderId) return;
    const request = ++statsRequestId;
    const date = dateFilter.value || localDate(new Date());
    kpiState.replaceChildren();
    kpiGrid.hidden = false;
    kpiGrid.setAttribute('aria-busy', 'true');
    kpiGrid.querySelectorAll('.kpi-value').forEach(value => { value.textContent = '—'; });
    document.getElementById('bookings-label').textContent = date === localDate(new Date())
      ? "Today's Bookings" : `Bookings · ${formatDisplayDate(date)}`;
    try {
      const { stats, isBlocked } = await window.SlotSyncAPI.get(
        `/api/provider/${selectedProviderId}/stats?date=${date}`
      );
      if (request !== statsRequestId) return;
      document.getElementById('active-count').textContent = stats.totalActive;
      document.getElementById('booking-breakdown').textContent =
        `${stats.confirmedCount} Confirmed • ${stats.completedCount} Completed`;
      document.getElementById('slot-utilization').textContent = `${stats.utilizationPercent}%`;
      document.getElementById('capacity-breakdown').textContent = isBlocked
        ? 'Date Blocked' : `${stats.totalActive} of ${stats.totalCapacitySlots} slots filled`;
      document.getElementById('estimated-revenue').textContent = dollars.format(stats.estimatedRevenue);
      document.getElementById('pipeline-count').textContent = stats.upcomingWeekCount;
      document.getElementById('cancelled-breakdown').textContent =
        `${stats.cancelledCount} cancelled on selected date`;
    } catch (err) {
      if (request !== statsRequestId) return;
      kpiGrid.hidden = true;
      window.SlotSyncUI.showError(kpiState, `Daily statistics unavailable. ${err.message}`, loadStats);
    } finally {
      if (request === statsRequestId) kpiGrid.removeAttribute('aria-busy');
    }
  }

  const weekStrip = document.getElementById('provider-week-strip');
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
  let weekRequest = 0;
  let weekStart = today;

  function highlightDay() {
    for (const button of weekStrip.querySelectorAll('.agenda-day')) {
      const active = button.value === dateFilter.value;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
      if (active && weekStrip.scrollWidth > weekStrip.clientWidth) {
        weekStrip.scrollLeft = button.offsetLeft - (weekStrip.clientWidth - button.offsetWidth) / 2;
      }
    }
  }

  function renderWeek(days) {
    const focusedDate = weekStrip.contains(document.activeElement) ? document.activeElement.value : null;
    weekStrip.replaceChildren(...days.map(day => {
      const date = new Date(day.date + 'T00:00:00');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'agenda-day';
      button.value = day.date;
      button.textContent = `${weekday.format(date)} ${date.getDate()}`;
      const badge = document.createElement('span');
      badge.textContent = day.bookingCount ? `${day.bookingCount} booked` : 'Open';
      if (day.isBlocked) {
        button.classList.add('is-blocked');
        button.title = day.blockReason || 'Provider unavailable';
        badge.textContent = day.bookingCount ? `Blocked · ${day.bookingCount} booked` : 'Blocked';
      }
      button.setAttribute('aria-label', [formatDisplayDate(day.date), badge.textContent, button.title].filter(Boolean).join(', '));
      button.append(badge);
      button.addEventListener('click', () => setDate(day.date));
      return button;
    }));
    highlightDay();
    if (focusedDate) weekStrip.querySelector(`button[value="${focusedDate}"]`)?.focus();
  }

  async function loadWeek() {
    if (!selectedProviderId) return;
    const request = ++weekRequest;
    weekStrip.setAttribute('aria-busy', 'true');
    try {
      const { days } = await window.SlotSyncAPI.get(
        `/api/provider/${selectedProviderId}/week-summary?startDate=${weekStart}`
      );
      if (request === weekRequest) renderWeek(days);
    } catch (err) {
      if (request === weekRequest) window.SlotSyncUI.showError(weekStrip, err.message, loadWeek);
    } finally {
      if (request === weekRequest) weekStrip.removeAttribute('aria-busy');
    }
  }

  const previewService = document.getElementById('preview-service-select');
  const previewGrid = document.getElementById('provider-slot-preview-grid');
  const previewSummary = document.getElementById('preview-slot-summary');
  const previewDate = document.getElementById('preview-date');
  let previewRequest = 0;

  async function loadPreviewServices() {
    try {
      const { services } = await window.SlotSyncAPI.get('/api/services');
      for (const service of services) {
        previewService.add(new Option(`${service.name} · ${service.duration_minutes} min`, service.id));
      }
    } catch (err) {
      window.SlotSyncToast.error(err.message);
    }
  }

  async function loadPreview() {
    if (!selectedProviderId) return;
    const request = ++previewRequest;
    const date = dateFilter.value || localDate(new Date());
    const query = new URLSearchParams({ date, serviceId: previewService.value });
    previewDate.dateTime = date;
    previewDate.textContent = formatDisplayDate(date);
    previewSummary.textContent = 'Loading…';
    window.SlotSyncUI.showLoading(previewGrid, 'Loading client slots...');
    try {
      const data = await window.SlotSyncAPI.get(`/api/provider/${selectedProviderId}/slot-preview?${query}`);
      if (request !== previewRequest) return;
      previewSummary.textContent = data.isBlocked ? 'Date Blocked' : `${data.openCount} Open • ${data.bookedCount} Booked`;
      if (data.isBlocked || !data.slots.length) {
        window.SlotSyncUI.showEmpty(previewGrid,
          data.isBlocked ? 'Date blocked' : 'No slots fit this schedule',
          data.blockReason || 'Try another date or service.');
        return;
      }
      previewGrid.innerHTML = data.slots.map(slot => {
        const booking = slot.bookingSummary;
        const label = slot.available ? 'Open' : `Booked • ${booking.client_name} (${booking.booking_code})`;
        return `
          <div class="preview-slot ${slot.available ? 'is-open' : 'is-booked'}">
            <strong>${escapeHtml(slot.start)}–${escapeHtml(slot.end)}</strong>
            <span>${escapeHtml(label)}</span>
          </div>
        `;
      }).join('');
    } catch (err) {
      if (request !== previewRequest) return;
      previewSummary.textContent = 'Unavailable';
      window.SlotSyncUI.showError(previewGrid, err.message, loadPreview);
    }
  }

  previewService.addEventListener('change', loadPreview);
  document.getElementById('refresh-preview').addEventListener('click', loadPreview);
  window.addEventListener('focus', loadPreview);

  function refreshDashboard() {
    loadPreview();
    loadWeek();
    loadStats();
    return loadSchedule();
  }

  function showProfile(provider) {
    banner.hidden = false;
    banner.innerHTML = `
      <strong>${escapeHtml(provider.specialty)}</strong>
      <span>Hours ${escapeHtml(provider.start_hour)}–${escapeHtml(provider.end_hour)}</span>
      <span>${escapeHtml(provider.slot_duration)} min slots</span>
      <span>${escapeHtml(provider.buffer_minutes)} min buffer</span>
    `;
  }

  const queueSteps = {
    Expected: { label: 'Expected', action: 'Check In', next: 'Checked In' },
    Waiting: { label: 'Checked In', action: 'Start Session', next: 'In Session' },
    'In-Session': { label: 'In Session', action: 'Finish Session', next: 'Done' },
    Completed: { label: 'Done' }
  };

  function progressButton(appointment) {
    const step = queueSteps[appointment.queue_status];
    if (appointment.status !== 'Confirmed' || !step?.next) return '';
    return `<button type="button" class="btn btn-sm btn-primary queue-progress"
                    data-next-queue="${step.next}">${step.action}</button>`;
  }

  function renderSchedule(appointments) {
    scheduleCount.textContent = `Showing ${appointments.length} appointment${appointments.length === 1 ? '' : 's'}`;
    if (!appointments.length) {
      const filtered = clientSearch.value.trim() || statusFilter.value !== 'all' || queueFilter.value !== 'all';
      if (filtered) {
        window.SlotSyncUI.showEmpty(schedule, 'No matching appointments', 'Try another search or reset the status and queue filters.');
      } else {
        window.SlotSyncUI.showEmpty(schedule, 'No appointments', 'Try another date or provider.');
      }
      return;
    }
    const colors = { Confirmed: 'info', Completed: 'success', Cancelled: 'danger' };
    schedule.innerHTML = appointments.map(a => `
      <article class="schedule-card${a.queue_status === 'In-Session' ? ' is-in-session' : ''}" data-appointment-id="${a.id}">
        <div>
          <strong>${escapeHtml(a.time_slot)}</strong>
          <p>${formatDisplayDate(a.date)}</p>
          <code>${escapeHtml(a.booking_code)}</code>
        </div>
        <div>
          <strong>${escapeHtml(a.client_name)}</strong>
          <p>${escapeHtml(a.client_email)}</p>
        </div>
        <div>
          <strong>${escapeHtml(a.service_name || 'Service unavailable')}</strong>
          <p>${a.duration_minutes == null ? '' : escapeHtml(a.duration_minutes) + ' min'}</p>
        </div>
        <div class="schedule-status">
          <span class="badge badge-${colors[a.status] || 'neutral'}">${escapeHtml(a.status)}</span>
          <span class="badge schedule-queue">Queue: ${escapeHtml(queueSteps[a.queue_status]?.label ?? a.queue_status)}</span>
        </div>
        <div class="schedule-actions">
          ${progressButton(a)}
          <button type="button" class="btn btn-sm btn-secondary notes-action">Notes</button>
          ${a.status === 'Confirmed' ? `
            <button type="button" class="btn btn-sm btn-success" data-status="Completed">Mark Completed</button>
            <button type="button" class="btn btn-sm btn-danger" data-status="Cancelled">Cancel</button>
          ` : ''}
        </div>
        ${a.notes?.trim() ? `<p class="schedule-notes"><strong>Notes</strong> ${escapeHtml(a.notes)}</p>` : ''}
      </article>
    `).join('');
    schedule.querySelectorAll('.notes-action').forEach((button, index) => {
      button.addEventListener('click', () => openNotes(appointments[index]));
    });
  }

  const notesModal = document.getElementById('provider-notes-modal');
  const notesInput = document.getElementById('provider-notes-textarea');
  const notesCount = document.getElementById('provider-notes-char-count');
  const notesError = document.getElementById('provider-notes-error');
  const cancelNotes = document.getElementById('cancel-provider-notes');
  const saveNotes = document.getElementById('save-provider-notes-btn');

  function updateNotesCount() {
    notesCount.textContent = `${notesInput.value.length} / ${notesInput.maxLength}`;
  }

  function openNotes(appointment) {
    notesModal.dataset.appointmentId = appointment.id;
    document.getElementById('provider-notes-client').textContent =
      `${appointment.booking_code} · ${appointment.client_name}`;
    document.getElementById('provider-notes-details').textContent =
      [appointment.service_name, formatDisplayDate(appointment.date), appointment.time_slot].filter(Boolean).join(' · ');
    notesInput.value = appointment.notes ?? '';
    notesError.textContent = '';
    updateNotesCount();
    notesModal.showModal();
  }

  notesInput.addEventListener('input', updateNotesCount);
  cancelNotes.addEventListener('click', () => notesModal.close());
  notesModal.addEventListener('cancel', event => {
    if (saveNotes.disabled) event.preventDefault();
  });
  document.getElementById('provider-notes-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (saveNotes.disabled) return;
    const id = notesModal.dataset.appointmentId;
    const notes = notesInput.value;
    window.SlotSyncUI.setButtonLoading(saveNotes, true, 'Saving...');
    cancelNotes.disabled = notesInput.readOnly = true;
    try {
      await window.SlotSyncAPI.patch(`/api/provider/appointments/${id}/notes`, { notes });
      notesModal.close();
      window.SlotSyncToast.success('Session notes saved');
      await loadSchedule();
      if (document.activeElement === document.body) {
        schedule.querySelector(`[data-appointment-id="${id}"] .notes-action`)?.focus();
      }
    } catch (err) {
      notesError.textContent = err.message;
      window.SlotSyncToast.error(err.message);
    } finally {
      cancelNotes.disabled = notesInput.readOnly = false;
      window.SlotSyncUI.setButtonLoading(saveNotes, false);
    }
  });

  schedule.addEventListener('click', async event => {
    const btn = event.target.closest('.schedule-actions button:is([data-status], [data-next-queue])');
    if (!btn || btn.disabled) return;
    const id = btn.closest('[data-appointment-id]').dataset.appointmentId;
    const status = btn.dataset.status;
    const nextQueue = btn.dataset.nextQueue;
    const cancelling = status === 'Cancelled';
    if (cancelling && !window.confirm('Cancel this appointment and notify the client?')) return;

    const actions = btn.closest('.schedule-actions');
    actions.querySelectorAll('button').forEach(button => { button.disabled = true; });
    window.SlotSyncUI.setButtonLoading(btn, true, nextQueue ? 'Updating...' : 'Saving...');
    try {
      if (nextQueue) {
        const { message } = await window.SlotSyncAPI.patch(
          `/api/provider/appointments/${id}/queue-status`, { queue_status: nextQueue }
        );
        window.SlotSyncToast.success(message);
      } else {
        const payload = cancelling ? { status, reason: 'Cancelled by provider' } : { status };
        await window.SlotSyncAPI.patch(`/api/provider/appointments/${id}/status`, payload);
        window.SlotSyncToast.success(cancelling ? 'Appointment cancelled' : 'Appointment marked as completed');
      }
      await refreshDashboard();
    } catch (err) {
      window.SlotSyncToast.error(err.message);
    } finally {
      window.SlotSyncUI.setButtonLoading(btn, false);
      actions.querySelectorAll('button').forEach(button => { button.disabled = false; });
    }
  });

  function showFailure(err, retry) {
    scheduleCount.textContent = '';
    window.SlotSyncUI.showError(schedule, err.message, retry);
    window.SlotSyncToast.error(err.message);
  }

  function rosterFilters() {
    const query = new URLSearchParams();
    if (dateFilter.value) query.set('date', dateFilter.value);
    query.set('status', statusFilter.value);
    return query;
  }

  exportBtn.addEventListener('click', () => {
    window.SlotSyncToast.info('Downloading schedule CSV...');
    window.location.href = `/api/provider/${selectedProviderId}/export?${rosterFilters()}`;
  });
  printBtn.addEventListener('click', () => window.print());

  async function loadSchedule() {
    clearTimeout(searchTimer);
    if (!selectedProviderId) return;
    const request = ++requestId;
    printBtn.disabled = true;
    const query = rosterFilters();
    query.set('providerId', selectedProviderId);
    query.set('queueStatus', queueFilter.value);
    const search = clientSearch.value.trim();
    if (search) query.set('search', search);
    scheduleCount.textContent = 'Loading…';
    window.SlotSyncUI.showLoading('#provider-appointments-container', 'Loading appointments...');
    try {
      const data = await window.SlotSyncAPI.get(`/api/provider/appointments?${query}`);
      if (request !== requestId) return;
      renderSchedule(data.appointments);
      const dateLabel = dateFilter.value ? formatDisplayDate(dateFilter.value) : 'All dates';
      document.getElementById('roster-print-title').textContent =
        `SlotSync · ${data.provider.name} · ${dateLabel}`;
      printBtn.disabled = false;
    } catch (err) {
      if (request === requestId) showFailure(err, loadSchedule);
    }
  }

  const waitlistScope = document.getElementById('provider-waitlist-scope');
  const waitlistCount = document.getElementById('provider-waitlist-count');
  const waitlistList = document.getElementById('provider-waitlist-list');
  let waitlistRequest = 0;

  async function loadWaitlist() {
    if (!selectedProviderId) return;
    const request = ++waitlistRequest;
    const upcoming = waitlistScope.value === 'upcoming';
    const currentDate = localDate(new Date());
    const query = upcoming ? '' : `?date=${dateFilter.value || currentDate}`;
    waitlistCount.textContent = 'Loading…';
    window.SlotSyncUI.showLoading('#provider-waitlist-list', 'Loading waitlist...');
    try {
      const { waitlist } = await window.SlotSyncAPI.get(`/api/provider/${selectedProviderId}/waitlist${query}`);
      if (request !== waitlistRequest) return;
      const entries = upcoming ? waitlist.filter(entry => entry.requested_date >= currentDate) : waitlist;
      waitlistCount.textContent = `${entries.length} Waiting`;
      if (!entries.length) {
        window.SlotSyncUI.showEmpty('#provider-waitlist-list', 'No clients on waitlist',
          'No waitlist requests match the selected date filter.');
        return;
      }
      waitlistList.innerHTML = entries.map(entry => `
        <article class="provider-waitlist-row">
          <div>
            <strong>${escapeHtml(entry.client_name)}</strong>
            <p>${escapeHtml(entry.client_email)}</p>
          </div>
          <time datetime="${entry.requested_date}">${formatDisplayDate(entry.requested_date)}</time>
          <span class="badge badge-priority-${entry.priority === 'High' ? 'high' : 'normal'}">${escapeHtml(entry.priority)}</span>
          <span class="badge waitlist-status">${escapeHtml(entry.status)}</span>
        </article>
      `).join('');
    } catch (err) {
      if (request !== waitlistRequest) return;
      waitlistCount.textContent = 'Unavailable';
      window.SlotSyncUI.showError('#provider-waitlist-list', err.message, loadWaitlist);
    }
  }

  waitlistScope.addEventListener('change', loadWaitlist);
  window.addEventListener('focus', loadWaitlist);

  function selectProvider() {
    weekStrip.replaceChildren();
    selectedProviderId = Number(selector.value);
    loadWaitlist();
    exportBtn.disabled = false;
    const provider = providers.find(p => p.id === selectedProviderId);
    showProfile(provider);
    populateSettings(provider);
    saveBtn.disabled = false;
    loadBlockedSlots();
    return refreshDashboard();
  }

  async function initialize() {
    window.SlotSyncUI.showLoading(schedule, 'Loading providers...');
    try {
      const [data, currentUser] = await Promise.all([
        window.SlotSyncAPI.get('/api/providers'),
        window.SlotSyncAuth ? window.SlotSyncAuth.getCurrentUser() : Promise.resolve(null),
      ]);
      providers = data.providers || [];
      if (!providers.length) {
        window.SlotSyncUI.showEmpty(schedule, 'No active providers', 'No schedules are available.');
        return;
      }

      const roles = Array.isArray(currentUser?.roles) ? currentUser.roles : [currentUser?.role].filter(Boolean);
      const isScopedProvider = Boolean(
        currentUser && !roles.includes('ADMIN') && roles.includes('PROVIDER') && currentUser.providerId
      );

      const visibleProviders = isScopedProvider
        ? providers.filter(p => Number(p.id) === Number(currentUser.providerId))
        : providers;
      const choices = visibleProviders.length ? visibleProviders : providers;

      selector.replaceChildren(...choices.map(p => new Option(`${p.name} · #${p.id}`, p.id)));
      selector.disabled = isScopedProvider;
      await selectProvider();
    } catch (err) {
      showFailure(err, initialize);
    }
  }

  function setDate(date) {
    dateFilter.value = date;
    loadWaitlist();
    const target = date || today;
    if (!date || target < weekStart || target > shiftDate(weekStart, 6)) {
      weekStart = target;
      weekStrip.replaceChildren();
      loadWeek();
    }
    highlightDay();
    loadPreview();
    loadStats();
    loadSchedule();
  }

  window.addEventListener('focus', loadWeek);
  selector.addEventListener('change', selectProvider);
  dateFilter.addEventListener('change', () => setDate(dateFilter.value));
  statusFilter.addEventListener('change', loadSchedule);
  queueFilter.addEventListener('change', loadSchedule);
  clientSearch.addEventListener('input', () => {
    printBtn.disabled = true;
    clearTimeout(searchTimer);
    requestId++;
    searchTimer = setTimeout(loadSchedule, 250);
  });
  document.getElementById('provider-reset-filters-btn').addEventListener('click', () => {
    clientSearch.value = '';
    statusFilter.value = 'all';
    queueFilter.value = 'all';
    loadSchedule();
  });
  document.getElementById('provider-all-dates-btn').addEventListener('click', () => setDate(''));
  document.getElementById('todayAgendaDay').addEventListener('click', () => setDate(today));
  document.getElementById('previousAgendaDay').addEventListener('click', () => setDate(shiftDate(dateFilter.value || today, -1)));
  document.getElementById('nextAgendaDay').addEventListener('click', () => setDate(shiftDate(dateFilter.value || today, 1)));

  const hoursForm = document.getElementById('provider-schedule-settings-form');
  const startHour = document.getElementById('schedule-start-hour');
  const endHour = document.getElementById('schedule-end-hour');
  const slotDuration = document.getElementById('schedule-slot-duration');
  const bufferMinutes = document.getElementById('schedule-buffer-minutes');
  const saveBtn = document.getElementById('save-schedule-settings-btn');

  function populateSettings(provider) {
    startHour.value = provider.start_hour;
    endHour.value = provider.end_hour;
    slotDuration.value = provider.slot_duration;
    bufferMinutes.value = provider.buffer_minutes;
  }

  hoursForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (saveBtn.disabled) return;
    if (startHour.value >= endHour.value) {
      window.SlotSyncToast.warning('Start hour must be earlier than end hour');
      endHour.focus();
      return;
    }

    const providerId = selectedProviderId;
    const payload = {
      start_hour: startHour.value,
      end_hour: endHour.value,
      slot_duration: slotDuration.valueAsNumber,
      buffer_minutes: bufferMinutes.valueAsNumber
    };
    window.SlotSyncUI.setButtonLoading(saveBtn, true, 'Saving...');
    selector.disabled = true;
    try {
      const { provider } = await window.SlotSyncAPI.patch(`/api/provider/${providerId}/schedule`, payload);
      Object.assign(providers.find(p => p.id === providerId), provider);
      showProfile(provider);
      loadPreview();
      loadStats();
      window.SlotSyncToast.success('Schedule settings updated');
    } catch (err) {
      window.SlotSyncToast.error(err.message);
    } finally {
      selector.disabled = false;
      window.SlotSyncUI.setButtonLoading(saveBtn, false);
    }
  });

  // Database-persisted blocked slots management
  const timeOffForm = document.getElementById('timeOffForm');
  const timeOffType = document.getElementById('timeOffType');
  const customRangeFields = document.getElementById('customRangeFields');
  const timeOffList = document.getElementById('timeOffList');
  const providerAlert = document.getElementById('providerAlert');
  const providerAlertTitle = document.getElementById('providerAlertTitle');
  const providerAlertMessage = document.getElementById('providerAlertMessage');

  timeOffForm.querySelector('#timeOffDate').min = today;
  timeOffForm.querySelector('#timeOffDate').value = today;

  function showProviderAlert(type, title, message) {
    providerAlertTitle.textContent = title;
    providerAlertMessage.textContent = message;
    providerAlert.className = `alert alert-${type}`;
    providerAlert.style.display = 'flex';
    setTimeout(() => providerAlert.style.display = 'none', 5000);
  }

  function escapeHtml(value) {
    const element = document.createElement('span');
    element.textContent = String(value ?? '');
    return element.innerHTML;
  }

  async function loadBlockedSlots() {
    if (!selectedProviderId) {
      timeOffList.innerHTML = '<p style="color: var(--text-muted); font-size: 0.875rem;">Select a provider to view time-off</p>';
      return;
    }
    try {
      const { blockedSlots } = await window.SlotSyncAPI.get(`/api/provider/${selectedProviderId}/blocked-slots`);
      if (!blockedSlots || blockedSlots.length === 0) {
        timeOffList.innerHTML = '<p style="color: var(--text-muted); font-size: 0.875rem;">No blocked dates scheduled</p>';
        return;
      }
      timeOffList.innerHTML = blockedSlots.map(b => `
        <div class="notification-item">
          <div class="notification-icon warning">
            <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          </div>
          <div class="notification-content">
            <div class="notification-header">
              <span class="notification-title">${formatDisplayDate(b.date)}</span>
              <button type="button" class="btn btn-secondary btn-sm" data-unblock-id="${b.id}">Remove</button>
            </div>
            <div class="notification-message">${escapeHtml(b.reason || 'Time Off')}</div>
          </div>
        </div>
      `).join('');

      timeOffList.querySelectorAll('[data-unblock-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            await window.SlotSyncAPI.del(`/api/provider/${selectedProviderId}/blocked-slots/${btn.dataset.unblockId}`);
            window.SlotSyncToast?.success('Blocked date removed');
            await Promise.all([loadBlockedSlots(), loadPreview(), loadWeek(), loadStats()]);
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });
    } catch (err) {
      timeOffList.innerHTML = `<p style="color:var(--danger);font-size:0.875rem;">${escapeHtml(err.message)}</p>`;
    }
  }

  function formatDisplayDate(dateStr) {
    const date = new Date(dateStr + 'T00:00:00');
    return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  timeOffType.addEventListener('change', () => {
    customRangeFields.style.display = timeOffType.value === 'custom' ? 'grid' : 'none';
  });

  timeOffForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedProviderId) {
      showProviderAlert('warning', 'Select Provider', 'Please select a provider first');
      return;
    }

    const date = timeOffForm.querySelector('#timeOffDate').value;
    const type = timeOffType.value;
    const reason = timeOffForm.querySelector('#timeOffReason').value.trim() || 'Time Off';

    try {
      await window.SlotSyncAPI.post(`/api/provider/${selectedProviderId}/blocked-slots`, {
        date,
        type,
        reason,
      });
      window.SlotSyncToast?.success(`Blocked ${formatDisplayDate(date)}`);
      timeOffForm.reset();
      timeOffForm.querySelector('#timeOffDate').value = today;
      customRangeFields.style.display = 'none';
      await Promise.all([loadBlockedSlots(), loadPreview(), loadWeek(), loadStats()]);
    } catch (err) {
      window.SlotSyncToast?.error(err.message || 'Failed to block date');
    }
  });

  loadPreviewServices();
  initialize();
})();
