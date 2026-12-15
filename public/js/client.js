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
  const submitBtn = document.getElementById('confirm-booking-btn');
  const receipt = document.getElementById('booking-receipt-modal');
  const bookingCode = document.getElementById('booking-code');
  const doneBtn = document.getElementById('receipt-done');
  let slotRequest = 0;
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
  }

  function updateServiceOptions() {
    const services = window.__cachedServices || [];
    serviceSelect.innerHTML = '<option value="">Select a service</option>' +
      services.map(s => `<option value="${s.id}">${escapeHtml(s.name)} - $${s.price} (${s.duration_minutes}min)</option>`).join('');
  }

  function renderSlots(slotsData) {
    if (!selectedProviderId || !selectedDate) {
      slotGrid.replaceChildren(emptySlots);
      emptySlots.style.display = 'block';
      emptySlots.querySelector('.empty-state-title').textContent = 'Select a provider and date';
      emptySlots.querySelector('p:last-child').textContent = 'Choose a provider and date to see available time slots';
      slotCount.textContent = '0 slots available';
      return;
    }

    // Handle blocked provider
    if (slotsData?.isBlocked) {
      slotGrid.replaceChildren(emptySlots);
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
      slotGrid.replaceChildren(emptySlots);
      emptySlots.style.display = 'block';
      emptySlots.querySelector('.empty-state-title').textContent = 'No slots available';
      emptySlots.querySelector('p:last-child').textContent = 'This provider has no working hours configured';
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

  async function loadSlotsForDate(preferredTime = null) {
    const request = ++slotRequest;
    hideBookingForm();
    if (!selectedProviderId || !selectedDate) {
      renderSlots(null);
      return;
    }

    const serviceId = serviceSelect.value ? parseInt(serviceSelect.value, 10) : null;
    window.SlotSyncUI.showLoading('#slotGrid');
    try {
      const data = await fetchProviderSlots(selectedProviderId, selectedDate, serviceId);
      if (request !== slotRequest) return;
      renderSlots(data);
      if (preferredTime) {
        const match = Array.from(slotGrid.querySelectorAll('.available')).find(btn => btn.dataset.time === preferredTime);
        if (match) selectTimeSlot(match);
        else window.SlotSyncToast.warning('Please select another time for this service.');
      }
    } catch (err) {
      if (request !== slotRequest) return;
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
    const provider = window.__cachedProviders.find(p => p.id === selectedProviderId);
    document.getElementById('booking-summary').textContent =
      [provider?.name, formatDisplayDate(selectedDate), formatTimeLabel(selectedTimeSlot)].join(' · ');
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

  function showReceipt(appointment) {
    bookingCode.textContent = appointment.booking_code;
    document.getElementById('receipt-provider').textContent = appointment.provider_name;
    document.getElementById('receipt-service').textContent = appointment.service_name;
    document.getElementById('receipt-date').textContent = formatDisplayDate(appointment.date);
    document.getElementById('receipt-time').textContent = formatTimeLabel(appointment.time_slot);
    document.getElementById('receipt-email').textContent = appointment.client_email;
    receipt.classList.add('active');
    document.querySelector('main').inert = true;
    doneBtn.focus();
  }

  function closeReceipt() {
    receipt.classList.remove('active');
    document.querySelector('main').inert = false;
    (slotGrid.querySelector('.available') || datePicker).focus();
  }

  doneBtn.addEventListener('click', closeReceipt);
  receipt.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeReceipt();
  });

  document.getElementById('copy-booking-code-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(bookingCode.textContent);
      window.SlotSyncToast.success('Booking code copied!');
    } catch {
      window.SlotSyncToast.error('Could not copy the code. Please copy it manually.');
    }
  });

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
  });

  serviceSelect.addEventListener('change', () => loadSlotsForDate(selectedTimeSlot));
  serviceSelect.addEventListener('invalid', () => window.SlotSyncToast.warning('Please select a service.'));

  bookingForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitBtn.disabled) return;
    if (!selectedProviderId || !serviceSelect.value || !selectedDate || !selectedTimeSlot ||
        !slotGrid.contains(selectedSlotButton) || selectedSlotButton.disabled ||
        selectedSlotButton.dataset.available !== 'true') {
      window.SlotSyncToast.warning('Select a provider, service, date and available time slot.');
      return;
    }

    const payload = {
      provider_id: selectedProviderId,
      service_id: parseInt(serviceSelect.value, 10),
      date: selectedDate,
      time_slot: selectedTimeSlot,
      client_name: clientNameInput.value.trim(),
      client_email: clientEmailInput.value.trim(),
      notes: document.getElementById('bookingNotes')?.value?.trim() || null
    };

    window.SlotSyncUI.setButtonLoading(submitBtn, true, 'Booking...');
    try {
      const { appointment } = await window.SlotSyncAPI.post('/api/appointments', payload);
      window.SlotSyncToast.success('Appointment confirmed!');
      showReceipt(appointment);
      bookingForm.reset();
      await loadSlotsForDate();
    } catch (err) {
      window.SlotSyncToast.error(err.message);
      if (err.status === 409) await loadSlotsForDate();
    } finally {
      window.SlotSyncUI.setButtonLoading(submitBtn, false);
    }
  });

  cancelBooking.addEventListener('click', hideBookingForm);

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
