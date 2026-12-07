const settingsProviderSelect = document.getElementById('settingsProviderSelect');
const startHourSelect = document.getElementById('startHourSelect');
const endHourSelect = document.getElementById('endHourSelect');
const slotDurationSelect = document.getElementById('slotDurationSelect');
const scheduleForm = document.getElementById('scheduleForm');
const saveScheduleBtn = document.getElementById('saveScheduleBtn');
const scheduleFeedback = document.getElementById('scheduleFeedback');

const filterProviderSelect = document.getElementById('filterProviderSelect');
const includePastCheckbox = document.getElementById('includePastCheckbox');
const appointmentsTableBody = document.getElementById('appointmentsTableBody');
const appointmentsFeedback = document.getElementById('appointmentsFeedback');

let providers = [];

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML;
}

function formatHour(hour) {
  const normalized = hour === 24 ? 0 : hour;
  const period = hour >= 12 && hour < 24 ? 'PM' : 'AM';
  const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${h12}:00 ${period}`;
}

function formatTimeSlot(timeStr) {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${period}`;
}

function showAlert(el, type, message) {
  el.className = `alert alert-${type}`;
  el.textContent = message;
}

function clearAlert(el) {
  el.className = 'alert hidden';
  el.textContent = '';
}

function populateHourSelects() {
  startHourSelect.innerHTML = '';
  for (let h = 0; h <= 23; h++) {
    const opt = document.createElement('option');
    opt.value = h;
    opt.textContent = formatHour(h);
    startHourSelect.appendChild(opt);
  }

  endHourSelect.innerHTML = '';
  for (let h = 1; h <= 24; h++) {
    const opt = document.createElement('option');
    opt.value = h;
    opt.textContent = h === 24 ? '12:00 AM (Midnight)' : formatHour(h);
    endHourSelect.appendChild(opt);
  }
}

function syncScheduleFormToSelectedProvider() {
  const selectedId = Number(settingsProviderSelect.value);
  const provider = providers.find((p) => p.id === selectedId);
  if (!provider) return;

  startHourSelect.value = String(provider.start_hour);
  endHourSelect.value = String(provider.end_hour);

  // Ensure custom durations still appear if modified outside standard options
  const durationStr = String(provider.slot_duration);
  if (![...slotDurationSelect.options].some((o) => o.value === durationStr)) {
    const customOpt = document.createElement('option');
    customOpt.value = durationStr;
    customOpt.textContent = `${durationStr} minutes`;
    slotDurationSelect.appendChild(customOpt);
  }
  slotDurationSelect.value = durationStr;
}

async function loadProviders() {
  try {
    const res = await fetch('/api/providers');
    if (!res.ok) throw new Error('Failed to load providers.');
    providers = await res.json();

    const prevSettingsId = settingsProviderSelect.value;
    const prevFilterId = filterProviderSelect.value;

    settingsProviderSelect.innerHTML = '';
    filterProviderSelect.innerHTML = '<option value="">All Providers</option>';

    providers.forEach((provider) => {
      const settingsOpt = document.createElement('option');
      settingsOpt.value = provider.id;
      settingsOpt.textContent = `${provider.name} (${provider.specialty})`;
      settingsProviderSelect.appendChild(settingsOpt);

      const filterOpt = document.createElement('option');
      filterOpt.value = provider.id;
      filterOpt.textContent = provider.name;
      filterProviderSelect.appendChild(filterOpt);
    });

    if (prevSettingsId && providers.some((p) => String(p.id) === prevSettingsId)) {
      settingsProviderSelect.value = prevSettingsId;
    }
    if (prevFilterId && providers.some((p) => String(p.id) === prevFilterId)) {
      filterProviderSelect.value = prevFilterId;
    }

    syncScheduleFormToSelectedProvider();
  } catch (err) {
    showAlert(scheduleFeedback, 'error', err.message);
  }
}

async function loadAppointments() {
  const params = new URLSearchParams();
  if (!includePastCheckbox.checked) {
    params.set('upcoming', 'true');
  }
  if (filterProviderSelect.value) {
    params.set('providerId', filterProviderSelect.value);
  }

  try {
    const res = await fetch(`/api/appointments?${params.toString()}`);
    if (!res.ok) throw new Error('Failed to load appointments.');
    const appointments = await res.json();

    if (appointments.length === 0) {
      appointmentsTableBody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; color: var(--text-muted); padding: 1.5rem;">
            No appointments found for the selected filter.
          </td>
        </tr>
      `;
      return;
    }

    appointmentsTableBody.innerHTML = '';

    appointments.forEach((appt) => {
      const tr = document.createElement('tr');

      const badgeClass =
        appt.status === 'Completed'
          ? 'badge-completed'
          : appt.status === 'Cancelled'
          ? 'badge-cancelled'
          : 'badge-confirmed';

      const isConfirmed = appt.status === 'Confirmed';

      tr.innerHTML = `
        <td><strong>${escapeHtml(appt.date)}</strong></td>
        <td>${escapeHtml(formatTimeSlot(appt.time_slot))}</td>
        <td>
          <strong>${escapeHtml(appt.provider_name)}</strong>
          <span class="subtext">${escapeHtml(appt.provider_specialty)}</span>
        </td>
        <td>
          <strong>${escapeHtml(appt.client_name)}</strong>
          <span class="subtext">${escapeHtml(appt.client_email)}</span>
        </td>
        <td><span class="badge ${badgeClass}">${escapeHtml(appt.status)}</span></td>
        <td>
          <div class="actions-cell">
            <button
              type="button"
              class="btn btn-sm btn-success-outline"
              data-action="Completed"
              data-id="${appt.id}"
              ${isConfirmed ? '' : 'disabled'}
            >
              Completed
            </button>
            <button
              type="button"
              class="btn btn-sm btn-danger-outline"
              data-action="Cancelled"
              data-id="${appt.id}"
              ${isConfirmed ? '' : 'disabled'}
            >
              Cancelled
            </button>
          </div>
        </td>
      `;

      appointmentsTableBody.appendChild(tr);
    });
  } catch (err) {
    appointmentsTableBody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; color: var(--danger); padding: 1.25rem;">
          ${escapeHtml(err.message)}
        </td>
      </tr>
    `;
  }
}

async function updateAppointmentStatus(appointmentId, newStatus) {
  clearAlert(appointmentsFeedback);

  try {
    const res = await fetch(`/api/appointments/${appointmentId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus }),
    });
    const data = await res.json();

    if (!res.ok) {
      showAlert(appointmentsFeedback, 'error', data.error || 'Could not update status.');
      return;
    }

    const extraMsg = newStatus === 'Cancelled' ? ' The time slot is now available again.' : '';
    showAlert(
      appointmentsFeedback,
      'success',
      `Appointment #${appointmentId} marked as ${newStatus}.${extraMsg}`
    );
    await loadAppointments();
  } catch (err) {
    showAlert(appointmentsFeedback, 'error', 'Network error while updating appointment.');
  }
}

appointmentsTableBody.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-action]');
  if (!btn || btn.disabled) return;

  const appointmentId = Number(btn.dataset.id);
  const status = btn.dataset.action;
  updateAppointmentStatus(appointmentId, status);
});

settingsProviderSelect.addEventListener('change', () => {
  clearAlert(scheduleFeedback);
  syncScheduleFormToSelectedProvider();
});

scheduleForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearAlert(scheduleFeedback);

  const providerId = Number(settingsProviderSelect.value);
  const startHour = Number(startHourSelect.value);
  const endHour = Number(endHourSelect.value);
  const slotDuration = Number(slotDurationSelect.value);

  if (endHour <= startHour) {
    showAlert(scheduleFeedback, 'error', 'End hour must be later than start hour.');
    return;
  }

  saveScheduleBtn.disabled = true;
  saveScheduleBtn.textContent = 'Saving...';

  try {
    const res = await fetch(`/api/providers/${providerId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        start_hour: startHour,
        end_hour: endHour,
        slot_duration: slotDuration,
      }),
    });
    const data = await res.json();

    if (!res.ok) {
      showAlert(scheduleFeedback, 'error', data.error || 'Failed to update schedule.');
      return;
    }

    await loadProviders();
    showAlert(
      scheduleFeedback,
      'success',
      `Updated ${data.name}'s schedule to ${formatHour(data.start_hour)} – ${formatHour(data.end_hour)} (${data.slot_duration} min slots).`
    );
  } catch (err) {
    showAlert(scheduleFeedback, 'error', 'Network error while saving schedule.');
  } finally {
    saveScheduleBtn.disabled = false;
    saveScheduleBtn.textContent = 'Save Schedule';
  }
});

filterProviderSelect.addEventListener('change', loadAppointments);
includePastCheckbox.addEventListener('change', loadAppointments);

// Initialize dashboard
populateHourSelects();
loadProviders();
loadAppointments();
