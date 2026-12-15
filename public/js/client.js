(function () {
  'use strict';

  // Client Portal State
  let selectedProviderId = null;
  let selectedDate = null;
  let selectedTimeSlot = null;
  let selectedSlotButton = null;
  let searchDebounceTimer = null;

  // DOM Elements
  const providerSelector = document.getElementById('providerSelector');
  const datePicker = document.getElementById('datePicker');
  const slotGrid = document.getElementById('slotGrid');
  const emptySlots = document.getElementById('emptySlots');
  const slotCount = document.getElementById('slotCount');
  const bookingForm = document.getElementById('bookingForm');
  const selectSlotPrompt = document.getElementById('selectSlotPrompt');
  const serviceSelect = document.getElementById('serviceSelect');
  const clientNameInput = document.getElementById('clientName');
  const clientEmailInput = document.getElementById('clientEmail');
  const bookingAlert = document.getElementById('bookingAlert');
  const alertTitle = document.getElementById('alertTitle');
  const alertMessage = document.getElementById('alertMessage');
  const confirmModal = document.getElementById('confirmModal');
  const confirmModalBody = document.getElementById('confirmModalBody');
  const closeConfirmModal = document.getElementById('closeConfirmModal');
  const cancelConfirmModal = document.getElementById('cancelConfirmModal');
  const confirmBookingBtn = document.getElementById('confirmBookingBtn');
  const cancelBooking = document.getElementById('cancelBooking');
  const lookupEmail = document.getElementById('lookupEmail');
  const lookupBookings = document.getElementById('lookupBookings');
  const bookingsTableContainer = document.getElementById('bookingsTableContainer');
  const bookingsTableBody = document.getElementById('bookingsTableBody');
  const noBookings = document.getElementById('noBookings');

  // Filter Elements
  const providerSearchInput = document.getElementById('provider-search');
  const specialtyFilterSelect = document.getElementById('specialty-filter');
  const clearFiltersBtn = document.getElementById('clear-provider-filters');
  const providerCountBadge = document.getElementById('providerCount');

  // Initialize date picker
  const today = getTodayDateString();
  datePicker.min = today;
  datePicker.value = today;

  // ===========================
  // API Helpers
  // ===========================
  async function fetchProviders(search = '', specialty = '') {
    try {
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (specialty) params.append('specialty', specialty);
      const queryString = params.toString();
      const url = `/api/providers${queryString ? '?' + queryString : ''}`;
      const response = await window.SlotSyncAPI.get(url);
      return response.providers || [];
    } catch (err) {
      throw new Error(err.message || 'Failed to load providers');
    }
  }

  async function fetchServices() {
    try {
      const response = await window.SlotSyncAPI.get('/api/services');
      return response.services || [];
    } catch (err) {
      throw new Error(err.message || 'Failed to load services');
    }
  }

  async function fetchProviderSlots(providerId, date, serviceId = null) {
    try {
      const params = new URLSearchParams();
      params.append('providerId', providerId);
      params.append('date', date);
      if (serviceId) params.append('serviceId', serviceId);
      const response = await window.SlotSyncAPI.get(`/api/slots?${params.toString()}`);
      return response;
    } catch (err) {
      throw new Error(err.message || 'Failed to load available slots');
    }
  }

  async function bookAppointment(appointmentData) {
    try {
      const response = await window.SlotSyncAPI.post('/api/appointments', appointmentData);
      return response.appointment;
    } catch (err) {
      throw new Error(err.message || 'Failed to book appointment');
    }
  }

  async function fetchClientBookings(email) {
    try {
      const response = await window.SlotSyncAPI.get(`/api/appointments/client/${encodeURIComponent(email)}`);
      return response.appointments || [];
    } catch (err) {
      if (err.status === 404) return [];
      throw new Error(err.message || 'Failed to load bookings');
    }
  }

  async function cancelAppointment(appointmentId) {
    try {
      const response = await window.SlotSyncAPI.put(`/api/appointments/${appointmentId}/cancel`);
      return response.appointment;
    } catch (err) {
      throw new Error(err.message || 'Failed to cancel appointment');
    }
  }

  // ===========================
  // UI Rendering
  // ===========================
  function renderProviders(providers, updateFilters = false) {
    if (!providers || providers.length === 0) {
      window.SlotSyncUI.showEmpty('#providerSelector', {
        title: 'No providers found',
        message: 'Try adjusting your search or filter criteria.'
      });
      if (providerCountBadge) {
        providerCountBadge.textContent = 'Showing 0 providers';
      }
      return;
    }

    window.SlotSyncUI.clearState('#providerSelector');

    providerSelector.innerHTML = providers.map(provider => `
      <div class="provider-card" data-provider-id="${provider.id}" tabindex="0" role="button" aria-pressed="false">
        <div class="provider-card-name">${escapeHtml(provider.name)}</div>
        <div class="provider-card-specialty">${escapeHtml(provider.specialty)}</div>
        <div class="provider-card-hours">${provider.start_hour} - ${provider.end_hour} • ${provider.slot_duration}min slots</div>
      </div>
    `).join('');

    providerSelector.querySelectorAll('.provider-card').forEach(card => {
      card.addEventListener('click', () => selectProvider(parseInt(card.dataset.providerId, 10)));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectProvider(parseInt(card.dataset.providerId, 10));
        }
      });
    });

    if (providerCountBadge) {
      providerCountBadge.textContent = `Showing ${providers.length} provider${providers.length !== 1 ? 's' : ''}`;
    }

    if (updateFilters) {
      populateSpecialtyFilter(providers);
    }
  }

  function populateSpecialtyFilter(providers) {
    if (!specialtyFilterSelect) return;

    const specialties = [...new Set(providers.map(p => p.specialty).filter(Boolean))].sort();
    const currentValue = specialtyFilterSelect.value;

    specialtyFilterSelect.innerHTML = '<option value="">All Specialties</option>' +
      specialties.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');

    // Restore selection if it still exists
    if (specialties.includes(currentValue)) {
      specialtyFilterSelect.value = currentValue;
    }
  }

  function selectProvider(providerId) {
    selectedProviderId = providerId;
    providerSelector.querySelectorAll('.provider-card').forEach(card => {
      const isActive = parseInt(card.dataset.providerId, 10) === providerId;
      card.classList.toggle('active', isActive);
      card.setAttribute('aria-pressed', isActive);
    });
    loadSlotsForDate();
    updateServiceOptions();
  }

  function updateServiceOptions() {
    const services = window.__cachedServices || [];
    serviceSelect.innerHTML = '<option value="">Select a service</option>' +
      services.map(s => `<option value="${s.id}">${escapeHtml(s.name)} - $${s.price} (${s.duration_minutes}min)</option>`).join('');
  }

  function renderSlots(slotsData) {
    if (!selectedProviderId || !selectedDate) {
      slotGrid.innerHTML = '';
      emptySlots.style.display = 'block';
      emptySlots.querySelector('.empty-state-title').textContent = 'Select a provider and date';
      emptySlots.querySelector('p:last-child').textContent = 'Choose a provider and date to see available time slots';
      slotCount.textContent = '0 slots available';
      return;
    }

    // Handle blocked provider
    if (slotsData?.isBlocked) {
      slotGrid.innerHTML = '';
      emptySlots.style.display = 'block';
      emptySlots.querySelector('.empty-state-title').textContent = 'Provider Unavailable';
      emptySlots.querySelector('p:last-child').textContent = slotsData.blockReason || 'This provider is not available on the selected date';
      slotCount.textContent = '0 slots available';
      return;
    }

    const slots = slotsData?.slots || [];
    const availableCount = slotsData?.availableCount ?? slots.filter(s => s.available).length;
    const totalCount = slotsData?.totalCount ?? slots.length;

    slotCount.textContent = `${availableCount} of ${totalCount} slots available`;

    if (slots.length === 0) {
      slotGrid.innerHTML = '';
      emptySlots.style.display = 'block';
      emptySlots.querySelector('.empty-state-title').textContent = 'No slots available';
      emptySlots.querySelector('p:last-child').textContent = 'This provider has no working hours configured';
      return;
    }

    if (availableCount === 0) {
      slotGrid.innerHTML = '';
      emptySlots.style.display = 'block';
      emptySlots.querySelector('.empty-state-title').textContent = 'No open slots available';
      emptySlots.querySelector('p:last-child').textContent = 'All slots are booked for this date. Try a different date or join the waitlist.';
      return;
    }

    emptySlots.style.display = 'none';
    slotGrid.innerHTML = slots.map(slot => {
      const timeValue = slot.start; // Use start time as the time_slot value
      const timeLabel = formatTimeLabel(slot.start);
      const durationLabel = slot.duration ? ` (${slot.duration}min)` : '';
      return `
        <button class="slot-btn ${slot.available ? 'available' : 'booked'}"
                data-time="${escapeHtml(timeValue)}"
                data-available="${slot.available}"
                role="option"
                aria-selected="false"
                ${!slot.available ? 'disabled' : ''}
                tabindex="${slot.available ? '0' : '-1'}">
          <span class="slot-time">${escapeHtml(timeLabel)}${durationLabel}</span>
          <span class="slot-status">${slot.available ? 'Available' : 'Booked'}</span>
        </button>
      `;
    }).join('');

    slotGrid.querySelectorAll('.slot-btn.available').forEach(btn => {
      btn.addEventListener('click', () => selectTimeSlot(btn));
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectTimeSlot(btn);
        }
      });
    });
  }

  async function loadSlotsForDate() {
    if (!selectedProviderId || !selectedDate) return;

    const serviceId = serviceSelect.value ? parseInt(serviceSelect.value, 10) : null;
    window.SlotSyncUI.showLoading('#slotGrid');
    try {
      const data = await fetchProviderSlots(selectedProviderId, selectedDate, serviceId);
      renderSlots(data);
    } catch (err) {
      window.SlotSyncUI.showError('#slotGrid', err.message, () => loadSlotsForDate());
      window.SlotSyncToast.error('Failed to load slots: ' + err.message);
    }
  }

  function selectTimeSlot(button) {
    if (selectedSlotButton) {
      selectedSlotButton.classList.remove('is-selected');
      selectedSlotButton.setAttribute('aria-selected', 'false');
    }
    selectedSlotButton = button;
    selectedTimeSlot = button.dataset.time;
    button.classList.add('is-selected');
    button.setAttribute('aria-selected', 'true');
    showBookingForm();
  }

  function showBookingForm() {
    selectSlotPrompt.style.display = 'none';
    bookingForm.classList.remove('hidden');
    document.getElementById('bookingProviderId').value = selectedProviderId;
    document.getElementById('bookingDate').value = selectedDate;
    document.getElementById('bookingTimeSlot').value = selectedTimeSlot;
  }

  function hideBookingForm() {
    selectSlotPrompt.style.display = 'block';
    bookingForm.classList.add('hidden');
    if (selectedSlotButton) {
      selectedSlotButton.classList.remove('is-selected');
      selectedSlotButton.setAttribute('aria-selected', 'false');
      selectedSlotButton = null;
      selectedTimeSlot = null;
    }
  }

  function showAlert(type, title, message) {
    alertTitle.textContent = title;
    alertMessage.textContent = message;
    bookingAlert.className = `alert alert-${type}`;
    bookingAlert.style.display = 'flex';
    setTimeout(() => {
      bookingAlert.style.display = 'none';
    }, 5000);
  }

  function showConfirmModal() {
    const provider = (window.__cachedProviders || []).find(p => p.id === selectedProviderId);
    const service = (window.__cachedServices || []).find(s => s.id === parseInt(serviceSelect.value, 10));
    const timeSlotData = (window.__cachedSlots || []).find(s => s.time === selectedTimeSlot);

    confirmModalBody.innerHTML = `
      <dl style="display: grid; grid-template-columns: auto 1fr; gap: 0.5rem 1rem; font-size: 0.875rem;">
        <dt style="color: var(--text-muted);">Provider:</dt><dd style="font-weight: 500;">${escapeHtml(provider?.name || 'Unknown')}</dd>
        <dt style="color: var(--text-muted);">Specialty:</dt><dd>${escapeHtml(provider?.specialty || '')}</dd>
        <dt style="color: var(--text-muted);">Date:</dt><dd>${formatDisplayDate(selectedDate)}</dd>
        <dt style="color: var(--text-muted);">Time:</dt><dd>${escapeHtml(timeSlotData?.label || formatTimeLabel(selectedTimeSlot))}</dd>
        <dt style="color: var(--text-muted);">Service:</dt><dd>${escapeHtml(service?.name || 'Not selected')}</dd>
        <dt style="color: var(--text-muted);">Price:</dt><dd>${service ? '$' + service.price : 'N/A'}</dd>
        <dt style="color: var(--text-muted);">Name:</dt><dd>${escapeHtml(clientNameInput.value)}</dd>
        <dt style="color: var(--text-muted);">Email:</dt><dd>${escapeHtml(clientEmailInput.value)}</dd>
      </dl>
    `;
    confirmModal.classList.add('active');
  }

  function hideConfirmModal() {
    confirmModal.classList.remove('active');
  }

  function formatDisplayDate(dateStr) {
    const date = new Date(dateStr + 'T00:00:00');
    return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatTimeLabel(time24) {
    const [hours, mins] = time24.split(':').map(Number);
    const period = hours >= 12 ? 'PM' : 'AM';
    const hours12 = hours % 12 === 0 ? 12 : hours % 12;
    return `${hours12}:${String(mins).padStart(2, '0')} ${period}`;
  }

  function getStatusClass(status) {
    switch (status) {
      case 'Scheduled': return 'info';
      case 'Confirmed': return 'info';
      case 'Completed': return 'success';
      case 'Cancelled': return 'neutral';
      default: return 'neutral';
    }
  }

  function renderClientBookings(bookings) {
    if (bookings.length === 0) {
      bookingsTableContainer.style.display = 'none';
      noBookings.style.display = 'block';
      return;
    }
    noBookings.style.display = 'none';
    bookingsTableContainer.style.display = 'block';
    bookingsTableBody.innerHTML = bookings.map(booking => `
      <tr>
        <td>${escapeHtml(booking.provider_name || 'Unknown')}</td>
        <td>${escapeHtml(booking.specialty || '')}</td>
        <td>${formatDisplayDate(booking.date)}</td>
        <td>${formatTimeLabel(booking.time_slot)}</td>
        <td>${escapeHtml(booking.service_name || 'General Consultation')}</td>
        <td><span class="badge badge-${getStatusClass(booking.status)}">${escapeHtml(booking.status)}</span></td>
        <td>
          <button class="btn btn-ghost btn-sm" onclick="cancelBookingById(${booking.id})" ${booking.status === 'Cancelled' ? 'disabled' : ''}>
            ${booking.status === 'Cancelled' ? 'Cancelled' : 'Cancel'}
          </button>
        </td>
      </tr>
    `).join('');
  }

  // ===========================
  // Filter Functions
  // ===========================
  function debouncedFetchAndRenderProviders() {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(async () => {
      const search = providerSearchInput?.value?.trim() || '';
      const specialty = specialtyFilterSelect?.value || '';

      window.SlotSyncUI.showLoading('#providerSelector');
      try {
        const providers = await fetchProviders(search, specialty);
        window.__cachedProviders = providers;
        renderProviders(providers, false);
      } catch (err) {
        window.SlotSyncUI.showError('#providerSelector', err.message, () => debouncedFetchAndRenderProviders());
        window.SlotSyncToast.error('Failed to load providers: ' + err.message);
      }
    }, 250);
  }

  function clearAllFilters() {
    if (providerSearchInput) providerSearchInput.value = '';
    if (specialtyFilterSelect) specialtyFilterSelect.value = '';
    debouncedFetchAndRenderProviders();
  }

  // ===========================
  // Event Listeners
  // ===========================
  // Provider search with debounce
  if (providerSearchInput) {
    providerSearchInput.addEventListener('input', debouncedFetchAndRenderProviders);
  }

  // Specialty filter change
  if (specialtyFilterSelect) {
    specialtyFilterSelect.addEventListener('change', debouncedFetchAndRenderProviders);
  }

  // Clear filters button
  if (clearFiltersBtn) {
    clearFiltersBtn.addEventListener('click', clearAllFilters);
  }

  datePicker.addEventListener('change', () => {
    selectedDate = datePicker.value;
    loadSlotsForDate();
    hideBookingForm();
  });

  // Service select change - reload slots with new service duration
  if (serviceSelect) {
    serviceSelect.addEventListener('change', () => {
      loadSlotsForDate();
      hideBookingForm();
    });
  }

  bookingForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!serviceSelect.value) {
      showAlert('warning', 'Missing Service', 'Please select a service');
      serviceSelect.focus();
      return;
    }

    const appointmentData = {
      provider_id: selectedProviderId,
      service_id: parseInt(serviceSelect.value, 10),
      date: selectedDate,
      time_slot: selectedTimeSlot,
      client_name: clientNameInput.value.trim(),
      client_email: clientEmailInput.value.trim(),
      client_phone: document.getElementById('clientPhone')?.value?.trim() || null,
      notes: document.getElementById('bookingNotes')?.value?.trim() || null
    };

    window.SlotSyncUI.setButtonLoading(confirmBookingBtn, true);

    try {
      await bookAppointment(appointmentData);
      window.SlotSyncToast.success('Booking confirmed!');
      showAlert('success', 'Booking Confirmed!', `Your appointment has been booked for ${formatDisplayDate(selectedDate)} at ${formatTimeLabel(selectedTimeSlot)}`);
      hideConfirmModal();
      hideBookingForm();
      clientNameInput.value = '';
      clientEmailInput.value = '';
      const clientPhoneInput = document.getElementById('clientPhone');
      if (clientPhoneInput) clientPhoneInput.value = '';
      const bookingNotesInput = document.getElementById('bookingNotes');
      if (bookingNotesInput) bookingNotesInput.value = '';
      serviceSelect.value = '';
      await loadSlotsForDate(); // Refresh slots
    } catch (err) {
      window.SlotSyncToast.error('Booking failed: ' + err.message);
      showAlert('error', 'Booking Failed', err.message);
    } finally {
      window.SlotSyncUI.setButtonLoading(confirmBookingBtn, false);
    }
  });

  cancelBooking.addEventListener('click', hideBookingForm);

  closeConfirmModal.addEventListener('click', hideConfirmModal);
  cancelConfirmModal.addEventListener('click', hideConfirmModal);

  confirmBookingBtn.addEventListener('click', () => {
    bookingForm.dispatchEvent(new Event('submit'));
  });

  // My Bookings Lookup
  lookupBookings.addEventListener('click', async () => {
    const email = lookupEmail.value.trim().toLowerCase();
    if (!email) {
      showAlert('warning', 'Enter Email', 'Please enter your email address');
      return;
    }

    window.SlotSyncUI.setButtonLoading(lookupBookings, true);
    try {
      const bookings = await fetchClientBookings(email);
      renderClientBookings(bookings);
    } catch (err) {
      window.SlotSyncToast.error('Failed to load bookings: ' + err.message);
      showAlert('error', 'Error', err.message);
    } finally {
      window.SlotSyncUI.setButtonLoading(lookupBookings, false);
    }
  });

  // Expose cancel function globally
  window.cancelBookingById = async function(appointmentId) {
    if (!confirm('Are you sure you want to cancel this appointment?')) return;

    try {
      await cancelAppointment(appointmentId);
      window.SlotSyncToast.success('Appointment cancelled');
      // Refresh bookings
      lookupBookings.click();
    } catch (err) {
      window.SlotSyncToast.error('Failed to cancel: ' + err.message);
      showAlert('error', 'Error', err.message);
    }
  };

  // ===========================
  // Initialization
  // ===========================
  async function init() {
    // Load providers and services in parallel
    window.SlotSyncUI.showLoading('#providerSelector');
    window.SlotSyncUI.showLoading('#serviceSelect');

    try {
      const [providers, services] = await Promise.all([
        fetchProviders(),
        fetchServices()
      ]);

      window.__cachedProviders = providers;
      window.__cachedServices = services;

      renderProviders(providers, true); // Update filters on initial load
      updateServiceOptions();

      selectedDate = today;
      datePicker.value = today;
      await loadSlotsForDate();
    } catch (err) {
      window.SlotSyncUI.showError('#providerSelector', err.message, () => init());
      window.SlotSyncUI.showError('#serviceSelect', err.message, () => init());
      window.SlotSyncToast.error('Failed to load data: ' + err.message);
    }
  }

  // Utility functions
  function getTodayDateString() {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Start when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();