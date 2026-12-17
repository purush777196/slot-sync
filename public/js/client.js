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
  const submitBtn = document.getElementById('confirm-booking-btn');
  const receipt = document.getElementById('booking-receipt-modal');
  const bookingCode = document.getElementById('booking-code');
  const doneBtn = document.getElementById('receipt-done');
  let slotRequest = 0;
  const cancelBooking = document.getElementById('cancelBooking');
  const lookupForm = document.getElementById('lookup-form');
  const lookupQuery = document.getElementById('lookup-query');
  const lookupBtn = document.getElementById('lookup-btn');
  const lookupResults = document.getElementById('lookup-results');
  let lookupRequest = 0;
  const cancelModal = document.getElementById('cancel-booking-modal');
  const reasonInput = document.getElementById('cancel-reason-input');
  const keepBtn = document.getElementById('keep-appointment-btn');
  const confirmBtn = document.getElementById('confirm-cancel-btn');

  let activeDialog = null;

  function openDialog(modal, initialFocus, dismiss) {
    activeDialog = { modal, dismiss };
    document.querySelectorAll('main, .navbar').forEach(element => { element.inert = true; });
    modal.classList.add('active');
    initialFocus.focus();
  }

  function hideDialog(modal) {
    activeDialog = null;
    modal.classList.remove('active');
    document.querySelectorAll('main, .navbar').forEach(element => { element.inert = false; });
  }

  document.addEventListener('click', event => {
    if (event.target === activeDialog?.modal) activeDialog.dismiss.click();
  });

  document.addEventListener('keydown', event => {
    if (!activeDialog) return;
    const { modal, dismiss } = activeDialog;
    if (event.key === 'Escape') {
      event.preventDefault();
      dismiss.click();
    } else if (event.key === 'Tab') {
      const controls = modal.querySelectorAll('button:enabled, input:enabled:not([type="hidden"]), textarea:enabled, select:enabled');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && event.target === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && event.target === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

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

  let selectedProvider = null;
  function selectProvider(providerId) {
    selectedProvider = window.__cachedProviders.find(p => p.id === providerId);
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

  const joinBtn = document.getElementById('join-waitlist-btn');
  const waitlistModal = document.getElementById('join-waitlist-modal');
  const waitlistForm = document.getElementById('waitlist-form');
  const waitlistSubmit = document.getElementById('confirm-waitlist-btn');
  const waitlistDismiss = document.getElementById('dismiss-waitlist-btn');

  joinBtn.addEventListener('click', () => {
    waitlistForm.reset();
    const fields = waitlistForm.elements;
    fields.provider_id.value = selectedProviderId;
    fields.requested_date.value = selectedDate;
    fields.client_name.value = clientNameInput.value;
    fields.client_email.value = clientEmailInput.value;
    document.getElementById('waitlist-provider').textContent = selectedProvider.name;
    document.getElementById('waitlist-date').textContent = formatDisplayDate(selectedDate);
    openDialog(waitlistModal, fields.client_name, waitlistDismiss);
  });

  function closeWaitlist() {
    hideDialog(waitlistModal);
    joinBtn.focus();
  }

  waitlistDismiss.addEventListener('click', closeWaitlist);

  waitlistForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (waitlistSubmit.disabled) return;
    const payload = Object.fromEntries(new FormData(waitlistForm));
    payload.provider_id = Number(payload.provider_id);
    window.SlotSyncUI.setButtonLoading(waitlistSubmit, true, 'Joining...');
    waitlistDismiss.disabled = true;
    try {
      await window.SlotSyncAPI.post('/api/client/waitlist', payload);
      closeWaitlist();
      window.SlotSyncToast.success('You have been added to the waitlist!');
    } catch (err) {
      window.SlotSyncToast.error(err.message);
    } finally {
      waitlistDismiss.disabled = false;
      window.SlotSyncUI.setButtonLoading(waitlistSubmit, false);
    }
  });

  function renderSlots(slotsData) {
    const slots = slotsData?.slots || [];
    const availableCount = slotsData?.availableCount ?? slots.filter(s => s.available).length;
    const totalCount = slotsData?.totalCount ?? slots.length;
    slotCount.textContent = `${availableCount} of ${totalCount} slots available`;

    if (!availableCount || slotsData?.isBlocked) {
      const canJoin = Boolean(selectedProviderId && selectedDate && slotsData);
      slotGrid.replaceChildren(emptySlots);
      emptySlots.style.display = 'block';
      joinBtn.classList.toggle('hidden', !canJoin);
      const title = emptySlots.querySelector('.empty-state-title');
      const message = emptySlots.querySelector('p:last-of-type');
      if (!canJoin) {
        title.textContent = 'Select a provider and date';
        message.textContent = 'Choose a provider and date to see available time slots';
      } else {
        title.textContent = slotsData.isBlocked ? 'Provider unavailable' : 'No open slots';
        message.textContent = slotsData.blockReason || 'Join the waitlist or choose another date.';
      }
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
                type="button"
                aria-label="${escapeHtml(timeLabel)}${durationLabel}, ${slot.available ? 'Available' : 'Booked'}"
                aria-pressed="false"
                ${!slot.available ? 'disabled' : ''}
                tabindex="${slot.available ? '0' : '-1'}">
          <span class="slot-time">${escapeHtml(timeLabel)}${durationLabel}</span>
          <span class="slot-status">${slot.available ? 'Available' : 'Booked'}</span>
        </button>
      `;
    }).join('');

    slotGrid.querySelectorAll('.slot-btn.available').forEach(btn => {
      btn.addEventListener('click', () => selectTimeSlot(btn));
    });
  }

  async function loadSlotsForDate(preferredTime = null) {
    const restoreServiceFocus = document.activeElement === serviceSelect;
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
        if (match) {
          selectTimeSlot(match);
          if (restoreServiceFocus && document.activeElement === document.body) serviceSelect.focus();
        } else {
          if (restoreServiceFocus) slotGrid.querySelector('.available, #join-waitlist-btn')?.focus();
          window.SlotSyncToast.warning('Please select another time for this service.');
        }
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
      selectedSlotButton.setAttribute('aria-pressed', 'false');
    }
    selectedSlotButton = button;
    selectedTimeSlot = button.dataset.time;
    button.classList.add('is-selected');
    button.setAttribute('aria-pressed', 'true');
    showBookingForm();
  }

  const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

  function updateBookingSummary() {
    const service = window.__cachedServices?.find(s => s.id === Number(serviceSelect.value));
    const pending = 'Not selected yet';
    document.getElementById('summary-provider').textContent = selectedProvider
      ? `${selectedProvider.name} · ${selectedProvider.specialty}` : pending;
    document.getElementById('summary-service').textContent = service?.name ?? pending;
    document.getElementById('summary-duration').textContent = service ? `${service.duration_minutes} mins` : pending;
    document.getElementById('summary-price').textContent = service ? currency.format(service.price) : pending;
    document.getElementById('summary-date').textContent = selectedDate ? formatDisplayDate(selectedDate) : pending;
    document.getElementById('summary-time').textContent = selectedTimeSlot ? formatTimeLabel(selectedTimeSlot) : pending;
  }

  function showBookingForm() {
    selectSlotPrompt.style.display = 'none';
    bookingForm.classList.remove('hidden');
    updateBookingSummary();
  }

  function hideBookingForm() {
    selectSlotPrompt.style.display = 'block';
    bookingForm.classList.add('hidden');
    if (selectedSlotButton) {
      selectedSlotButton.classList.remove('is-selected');
      selectedSlotButton.setAttribute('aria-pressed', 'false');
      selectedSlotButton = null;
      selectedTimeSlot = null;
    }
    updateBookingSummary();
  }

  function showReceipt(appointment) {
    const service = window.__cachedServices.find(s => s.id === appointment.service_id);
    const price = appointment.price ?? service?.price;
    document.getElementById('receipt-price').textContent = price == null ? 'Unavailable' : currency.format(price);
    document.getElementById('receipt-duration').textContent = `${appointment.duration_minutes} mins`;
    bookingCode.textContent = appointment.booking_code;
    document.getElementById('receipt-provider').textContent = appointment.provider_name;
    document.getElementById('receipt-service').textContent = appointment.service_name;
    document.getElementById('receipt-date').textContent = formatDisplayDate(appointment.date);
    document.getElementById('receipt-time').textContent = formatTimeLabel(appointment.time_slot);
    document.getElementById('receipt-email').textContent = appointment.client_email;
    openDialog(receipt, document.getElementById('copy-booking-code-btn'), doneBtn);
  }

  function closeReceipt() {
    hideDialog(receipt);
    (slotGrid.querySelector('.available') || datePicker).focus();
  }

  document.getElementById('print-receipt-btn').addEventListener('click', () => window.print());
  doneBtn.addEventListener('click', closeReceipt);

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
      case 'Cancelled': return 'danger';
      default: return 'neutral';
    }
  }

  function renderClientBookings(bookings, query) {
    if (!bookings.length) {
      window.SlotSyncUI.showEmpty('#lookup-results', 'No bookings found', 'Check your booking code or email and try again.');
      return;
    }

    lookupResults.innerHTML = bookings.map(booking => `
      <article class="lookup-card">
        <header>
          <code class="badge">${escapeHtml(booking.booking_code)}</code>
          <span class="badge badge-${getStatusClass(booking.status)}">${escapeHtml(booking.status)}</span>
          <span class="badge lookup-queue">Queue: ${escapeHtml(booking.queue_status)}</span>
        </header>
        <h3>${escapeHtml(booking.provider_name)} <span>· ${escapeHtml(booking.specialty)}</span></h3>
        <p>${escapeHtml(booking.service_name)} · ${escapeHtml(booking.duration_minutes)} min</p>
        <p class="lookup-time">${formatDisplayDate(booking.date)} · ${formatTimeLabel(booking.time_slot)}</p>
        <footer class="lookup-actions" data-appointment-id="${escapeHtml(booking.id)}">
          <button type="button" class="btn btn-secondary btn-sm receipt-action">Receipt</button>
          ${booking.status === 'Confirmed' ? `
            <button type="button" class="btn btn-secondary btn-sm reschedule-action">Reschedule</button>
            <button type="button" class="btn btn-sm cancel-action">Cancel</button>
          ` : ''}
          ${booking.status === 'Completed' ? `
            <button type="button" class="btn btn-primary btn-sm feedback-action">Leave Feedback</button>
          ` : ''}
        </footer>
      </article>
    `).join('');

    lookupResults.querySelectorAll('.lookup-card').forEach((card, index) => {
      const booking = bookings[index];
      card.querySelector('.receipt-action')?.addEventListener('click', () => showReceipt(booking));
      const feedbackBtn = card.querySelector('.feedback-action');
      feedbackBtn?.addEventListener('click', () => openFeedbackModal(booking, feedbackBtn));
      const reschedule = card.querySelector('.reschedule-action');
      reschedule?.addEventListener('click', () => openReschedule(booking, query, reschedule));
      const button = card.querySelector('.cancel-action');
      button?.addEventListener('click', () => {
        cancelModal.dataset.appointmentId = booking.id;
        document.getElementById('cancel-code').textContent = booking.booking_code;
        document.getElementById('cancel-provider').textContent = booking.provider_name;
        document.getElementById('cancel-time').textContent =
          `${formatDisplayDate(booking.date)} · ${formatTimeLabel(booking.time_slot)}`;
        reasonInput.value = '';
        openDialog(cancelModal, reasonInput, keepBtn);
        keepBtn.onclick = () => closeCancelModal(button);
        confirmBtn.onclick = () => cancelAppointment(query);
      });
    });
  }

  let currentClientUser = null;
  let activeFeedbackBooking = null;
  let activeFeedbackTrigger = null;
  const feedbackModal = document.getElementById('client-feedback-modal');
  const feedbackForm = document.getElementById('client-feedback-form');
  const dismissFeedbackBtn = document.getElementById('dismiss-feedback-btn');

  function openFeedbackModal(booking, trigger) {
    if (!feedbackModal || !feedbackForm) return;
    activeFeedbackBooking = booking;
    activeFeedbackTrigger = trigger;
    feedbackForm.reset();
    document.getElementById('clientFbProviderRating').value = '5';
    document.getElementById('clientFbServiceRating').value = '5';
    document.getElementById('clientFbOverallRating').value = '5';
    document.getElementById('feedback-booking-summary').textContent =
      `${booking.booking_code} · ${booking.provider_name} (${booking.service_name || 'Visit'}) on ${formatDisplayDate(booking.date)}`;
    openDialog(feedbackModal, document.getElementById('clientFbOverallRating'), dismissFeedbackBtn);
  }

  dismissFeedbackBtn?.addEventListener('click', () => {
    hideDialog(feedbackModal);
    activeFeedbackBooking = null;
    activeFeedbackTrigger?.focus();
  });

  feedbackForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeFeedbackBooking) return;
    const submitFbBtn = document.getElementById('submit-feedback-btn');
    window.SlotSyncUI.setButtonLoading(submitFbBtn, true, 'Submitting...');
    try {
      await window.SlotSyncAPI.post('/api/feedback', {
        appointmentId: activeFeedbackBooking.id,
        customerId: currentClientUser?.customerId || undefined,
        providerRating: Number(document.getElementById('clientFbProviderRating').value),
        serviceRating: Number(document.getElementById('clientFbServiceRating').value),
        overallRating: Number(document.getElementById('clientFbOverallRating').value),
        comment: document.getElementById('clientFbComment').value.trim(),
      });
      hideDialog(feedbackModal);
      window.SlotSyncToast.success('Thank you! Your feedback has been submitted.');
      activeFeedbackBooking = null;
    } catch (err) {
      window.SlotSyncToast.error(err.message || 'Could not submit feedback');
    } finally {
      window.SlotSyncUI.setButtonLoading(submitFbBtn, false);
    }
  });

  async function initClientProfile(user) {
    const panel = document.getElementById('clientProfilePanel');
    if (!panel || !user?.customerId) return;
    try {
      const [custData, prefData] = await Promise.all([
        window.SlotSyncAPI.get(`/api/customers/${user.customerId}`),
        window.SlotSyncAPI.get(`/api/customers/${user.customerId}/preferences`),
      ]);
      const c = custData.customer;
      const p = prefData.preferences || {};
      document.getElementById('profileFullName').value = c.fullName || user.fullName || '';
      document.getElementById('profilePhone').value = c.phone || '';
      document.getElementById('profileChannel').value = p.preferredChannel || 'email';
      document.getElementById('profileEmailOptIn').checked = Boolean(p.emailOptIn !== false);
      panel.style.display = 'block';

      document.getElementById('clientProfileForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('saveClientProfileBtn');
        window.SlotSyncUI.setButtonLoading(btn, true, 'Saving...');
        try {
          await Promise.all([
            window.SlotSyncAPI.patch(`/api/customers/${user.customerId}`, {
              fullName: document.getElementById('profileFullName').value.trim(),
              phone: document.getElementById('profilePhone').value.trim(),
            }),
            window.SlotSyncAPI.patch(`/api/customers/${user.customerId}/preferences`, {
              preferredChannel: document.getElementById('profileChannel').value,
              emailOptIn: document.getElementById('profileEmailOptIn').checked,
            }),
          ]);
          window.SlotSyncToast.success('Profile and preferences saved');
        } catch (err) {
          window.SlotSyncToast.error(err.message || 'Failed to save profile');
        } finally {
          window.SlotSyncUI.setButtonLoading(btn, false);
        }
      });
    } catch {
      // Non-fatal if customer record unavailable
    }
  }

  const moveModal = document.getElementById('reschedule-booking-modal');
  const moveDate = document.getElementById('reschedule-date');
  const moveGrid = document.getElementById('reschedule-slot-grid');
  const moveConfirm = document.getElementById('confirm-reschedule-btn');
  const moveDismiss = document.getElementById('dismiss-reschedule-btn');
  let activeMove = null;
  let moveRequest = 0;

  function openReschedule(booking, query, trigger) {
    activeMove = { booking, query, trigger };
    document.getElementById('reschedule-code').textContent = booking.booking_code;
    document.getElementById('reschedule-provider').textContent = booking.provider_name;
    document.getElementById('reschedule-time').textContent =
      `Currently scheduled for ${formatDisplayDate(booking.date)} at ${formatTimeLabel(booking.time_slot)}`;
    moveDate.min = getTodayDateString();
    moveDate.value = booking.date < moveDate.min ? moveDate.min : booking.date;
    openDialog(moveModal, moveDate, moveDismiss);
    loadRescheduleSlots();
  }

  function closeReschedule(target) {
    moveRequest++;
    activeMove = null;
    hideDialog(moveModal);
    target.focus();
  }

  moveDismiss.addEventListener('click', () => closeReschedule(activeMove.trigger));
  moveDate.addEventListener('change', loadRescheduleSlots);

  async function loadRescheduleSlots() {
    const request = ++moveRequest;
    const { booking } = activeMove;
    const date = moveDate.value;
    moveConfirm.disabled = true;
    if (!moveDate.validity.valid) {
      window.SlotSyncUI.showEmpty('#reschedule-slot-grid', 'Choose today or a future date');
      return;
    }
    window.SlotSyncUI.showLoading('#reschedule-slot-grid', 'Loading available times...');
    try {
      const data = await fetchProviderSlots(booking.provider_id, date, booking.service_id);
      if (request !== moveRequest) return;
      const slots = data.slots.filter(slot => slot.available &&
        !(booking.date === date && booking.time_slot === slot.start));
      if (data.isBlocked || !slots.length) {
        window.SlotSyncUI.showEmpty('#reschedule-slot-grid',
          data.isBlocked ? 'Provider unavailable' : 'No available times', 'Choose another date.');
        return;
      }
      moveGrid.replaceChildren();
      for (const slot of slots) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'slot-btn';
        button.value = slot.start;
        button.textContent = formatTimeLabel(slot.start);
        button.setAttribute('aria-label', `${button.textContent}, available`);
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => {
          const previous = moveGrid.querySelector('.is-selected');
          previous?.classList.remove('is-selected');
          previous?.setAttribute('aria-pressed', 'false');
          button.classList.add('is-selected');
          button.setAttribute('aria-pressed', 'true');
          moveConfirm.disabled = false;
        });
        moveGrid.append(button);
      }
    } catch (err) {
      if (request === moveRequest) window.SlotSyncUI.showError('#reschedule-slot-grid', err.message, loadRescheduleSlots);
    }
  }

  moveConfirm.addEventListener('click', async () => {
    const { booking, query } = activeMove;
    const date = moveDate.value;
    const time_slot = moveGrid.querySelector('.is-selected').value;
    window.SlotSyncUI.setButtonLoading(moveConfirm, true, 'Rescheduling...');
    moveDate.disabled = moveDismiss.disabled = moveGrid.inert = true;
    try {
      await window.SlotSyncAPI.patch(`/api/appointments/${booking.id}/reschedule`, { date, time_slot });
      closeReschedule(lookupQuery);
      window.SlotSyncToast.success('Appointment rescheduled!');
      lookupQuery.value = query;
      lookupForm.requestSubmit();
      loadSlotsForDate(selectedTimeSlot);
    } catch (err) {
      window.SlotSyncToast.error(err.message);
      loadRescheduleSlots();
    } finally {
      moveDate.disabled = moveDismiss.disabled = moveGrid.inert = false;
      window.SlotSyncUI.setButtonLoading(moveConfirm, false);
      moveConfirm.disabled = true;
    }
  });

  function closeCancelModal(focusTarget) {
    hideDialog(cancelModal);
    delete cancelModal.dataset.appointmentId;
    keepBtn.onclick = confirmBtn.onclick = null;
    focusTarget.focus();
  }


  async function cancelAppointment(query) {
    const id = cancelModal.dataset.appointmentId;
    const reason = reasonInput.value.trim();
    window.SlotSyncUI.setButtonLoading(confirmBtn, true, 'Cancelling...');
    keepBtn.disabled = true;
    try {
      const { appointment } = await window.SlotSyncAPI.patch(`/api/appointments/${id}/cancel`, { reason });
      closeCancelModal(lookupQuery);
      window.SlotSyncToast.success('Appointment cancelled');
      lookupQuery.value = query;
      lookupForm.requestSubmit();
      if (appointment.provider_id === selectedProviderId && appointment.date === selectedDate) {
        loadSlotsForDate(selectedTimeSlot);
      }
    } catch (err) {
      window.SlotSyncToast.error(err.message);
    } finally {
      keepBtn.disabled = false;
      window.SlotSyncUI.setButtonLoading(confirmBtn, false);
    }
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
  lookupForm.addEventListener('submit', async event => {
    event.preventDefault();
    const query = lookupQuery.value.trim();
    if (!query) {
      window.SlotSyncToast.warning('Enter a booking code or email address');
      return;
    }

    const request = ++lookupRequest;
    const key = query.includes('@') ? 'email' : 'code';
    window.SlotSyncUI.showLoading('#lookup-results', 'Searching for bookings...');
    window.SlotSyncUI.setButtonLoading(lookupBtn, true, 'Searching...');
    try {
      const { appointments } = await window.SlotSyncAPI.get(
        `/api/appointments/lookup?${key}=${encodeURIComponent(query)}`
      );
      if (request === lookupRequest) renderClientBookings(appointments, query);
    } catch (err) {
      if (request !== lookupRequest) return;
      window.SlotSyncUI.showError('#lookup-results', err.message, () => lookupForm.requestSubmit());
      window.SlotSyncToast.error(err.message);
    } finally {
      if (request === lookupRequest) window.SlotSyncUI.setButtonLoading(lookupBtn, false);
    }
  });

  document.getElementById('lookup-clear-btn').addEventListener('click', () => {
    lookupRequest++;
    lookupForm.reset();
    lookupResults.replaceChildren();
    window.SlotSyncUI.setButtonLoading(lookupBtn, false);
    lookupQuery.focus();
  });

  // ===========================
  // Initialization
  // ===========================
  async function init() {
    // Load providers and services in parallel
    window.SlotSyncUI.showLoading('#providerSelector');
    window.SlotSyncUI.showLoading('#serviceSelect');

    try {
      const [providers, services, user] = await Promise.all([
        fetchProviders(),
        fetchServices(),
        window.SlotSyncAuth ? window.SlotSyncAuth.getCurrentUser() : Promise.resolve(null),
      ]);

      currentClientUser = user;
      window.__cachedProviders = providers;
      window.__cachedServices = services;

      renderProviders(providers, true); // Update filters on initial load
      updateServiceOptions();

      if (user) {
        if (clientNameInput && !clientNameInput.value) clientNameInput.value = user.fullName || '';
        if (clientEmailInput && !clientEmailInput.value) clientEmailInput.value = user.email || '';
        if (lookupQuery && !lookupQuery.value && user.email) {
          lookupQuery.value = user.email;
          lookupForm.requestSubmit();
        }
        initClientProfile(user);
      }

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
