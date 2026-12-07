const providerSelect = document.getElementById('providerSelect');
const dateInput = document.getElementById('dateInput');
const providerInfo = document.getElementById('providerInfo');
const slotsContainer = document.getElementById('slotsContainer');
const slotsCount = document.getElementById('slotsCount');
const selectionSummary = document.getElementById('selectionSummary');
const bookingForm = document.getElementById('bookingForm');
const clientNameInput = document.getElementById('clientName');
const clientEmailInput = document.getElementById('clientEmail');
const bookBtn = document.getElementById('bookBtn');
const bookingFeedback = document.getElementById('bookingFeedback');

let providers = [];
let selectedSlot = null; // { time: '09:00', label: '9:00 AM' }

/**
 * Return today's local date formatted as YYYY-MM-DD.
 */
function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Format an integer hour (0-24) into 12-hour readable time (e.g. 9 -> 9:00 AM).
 */
function formatHour(hour) {
  const normalized = hour === 24 ? 0 : hour;
  const period = hour >= 12 && hour < 24 ? 'PM' : 'AM';
  const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${h12}:00 ${period}`;
}

function getSelectedProvider() {
  const id = Number(providerSelect.value);
  return providers.find((p) => p.id === id) || null;
}

function updateProviderInfo() {
  const provider = getSelectedProvider();
  if (!provider) {
    providerInfo.classList.add('hidden');
    return;
  }

  providerInfo.innerHTML = `
    <strong>${escapeHtml(provider.name)}</strong> &middot; ${escapeHtml(provider.specialty)}<br />
    Hours: <strong>${formatHour(provider.start_hour)} – ${formatHour(provider.end_hour)}</strong>
    &middot; Session length: <strong>${provider.slot_duration} mins</strong>
  `;
  providerInfo.classList.remove('hidden');
}

function updateSelectionSummary() {
  const provider = getSelectedProvider();
  const date = dateInput.value;

  if (!provider || !date || !selectedSlot) {
    selectionSummary.className = 'selection-summary empty';
    selectionSummary.textContent = 'No time slot selected yet. Pick a slot from the left to continue.';
    bookBtn.disabled = true;
    return;
  }

  selectionSummary.className = 'selection-summary';
  selectionSummary.innerHTML = `
    <strong>Selected Slot:</strong> ${escapeHtml(selectedSlot.label)} on <strong>${escapeHtml(date)}</strong><br />
    <strong>Provider:</strong> ${escapeHtml(provider.name)} (${escapeHtml(provider.specialty)})
  `;
  bookBtn.disabled = false;
}

function clearFeedback() {
  bookingFeedback.className = 'alert hidden';
  bookingFeedback.innerHTML = '';
}

function showFeedback(type, htmlContent) {
  bookingFeedback.className = `alert alert-${type}`;
  bookingFeedback.innerHTML = htmlContent;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML;
}

/**
 * Fetch and render all providers into the dropdown.
 */
async function loadProviders() {
  try {
    const res = await fetch('/api/providers');
    if (!res.ok) throw new Error('Failed to load providers.');
    providers = await res.json();

    providerSelect.innerHTML = '';
    providers.forEach((provider) => {
      const option = document.createElement('option');
      option.value = provider.id;
      option.textContent = `${provider.name} — ${provider.specialty}`;
      providerSelect.appendChild(option);
    });

    updateProviderInfo();
    await loadSlots();
  } catch (err) {
    providerSelect.innerHTML = '<option value="">Unable to load providers</option>';
    slotsContainer.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

/**
 * Fetch available/booked slots for the currently chosen provider and date.
 */
async function loadSlots() {
  const providerId = providerSelect.value;
  const date = dateInput.value;

  selectedSlot = null;
  updateSelectionSummary();

  if (!providerId || !date) {
    slotsCount.textContent = '';
    slotsContainer.innerHTML = '<div class="empty-state">Select a provider and date to view slots.</div>';
    return;
  }

  slotsContainer.innerHTML = '<div class="empty-state">Loading available slots...</div>';

  try {
    const res = await fetch(`/api/slots?providerId=${encodeURIComponent(providerId)}&date=${encodeURIComponent(date)}`);
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'Could not load slots.');
    }

    const availableCount = data.slots.filter((s) => s.available).length;
    slotsCount.textContent = `${availableCount} of ${data.slots.length} available`;

    if (data.slots.length === 0) {
      slotsContainer.innerHTML = '<div class="empty-state">No slots configured for this provider.</div>';
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'slots-grid';

    data.slots.forEach((slot) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'slot-btn';
      btn.textContent = slot.label;

      if (!slot.available) {
        btn.disabled = true;
        btn.title = 'Already booked';
      } else {
        btn.addEventListener('click', () => {
          clearFeedback();
          document.querySelectorAll('.slot-btn.selected').forEach((el) => el.classList.remove('selected'));
          btn.classList.add('selected');
          selectedSlot = { time: slot.time, label: slot.label };
          updateSelectionSummary();
        });
      }

      grid.appendChild(btn);
    });

    slotsContainer.innerHTML = '';
    slotsContainer.appendChild(grid);
  } catch (err) {
    slotsCount.textContent = '';
    slotsContainer.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

providerSelect.addEventListener('change', () => {
  clearFeedback();
  updateProviderInfo();
  loadSlots();
});

dateInput.addEventListener('change', () => {
  clearFeedback();
  loadSlots();
});

bookingForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFeedback();

  const providerId = Number(providerSelect.value);
  const date = dateInput.value;
  const clientName = clientNameInput.value.trim();
  const clientEmail = clientEmailInput.value.trim();

  if (!providerId || !date || !selectedSlot) {
    showFeedback('error', '<p>Please select a provider, date, and available time slot.</p>');
    return;
  }

  bookBtn.disabled = true;
  bookBtn.textContent = 'Booking...';

  try {
    const res = await fetch('/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider_id: providerId,
        client_name: clientName,
        client_email: clientEmail,
        date,
        time_slot: selectedSlot.time,
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      showFeedback('error', `<p>${escapeHtml(data.error || 'Booking failed.')}</p>`);
      await loadSlots();
      return;
    }

    const bookedLabel = selectedSlot.label;
    bookingForm.reset();
    await loadSlots();

    showFeedback(
      'success',
      `
        <h3>Appointment Confirmed!</h3>
        <p><strong>Reference:</strong> #${escapeHtml(data.id)}</p>
        <p><strong>Provider:</strong> ${escapeHtml(data.provider_name)} (${escapeHtml(data.provider_specialty)})</p>
        <p><strong>When:</strong> ${escapeHtml(data.date)} at ${escapeHtml(bookedLabel)}</p>
        <p><strong>Client:</strong> ${escapeHtml(data.client_name)} (${escapeHtml(data.client_email)})</p>
      `
    );
  } catch (err) {
    showFeedback('error', '<p>Network error while booking. Please try again.</p>');
  } finally {
    bookBtn.textContent = 'Confirm Appointment';
    updateSelectionSummary();
  }
});

// Initialize default date to today and load providers
const today = getTodayDateString();
dateInput.value = today;
dateInput.min = today;
loadProviders();
