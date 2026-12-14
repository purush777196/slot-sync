(function () {
  'use strict';

  function shiftDate(dateValue, dayOffset) {
    const [year, month, day] = dateValue.split('-').map(Number);
    const date = new Date(year, month - 1, day + dayOffset);
    const monthValue = String(date.getMonth() + 1).padStart(2, '0');
    const dayValue = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${monthValue}-${dayValue}`;
  }

  const ProviderDashboardAPI = {
    initializeDateNavigation({ dateInput, previousButton, todayButton, nextButton, today, onDateChange }) {
      const setDate = (date) => {
        dateInput.value = date;
        onDateChange(date);
      };

      previousButton.addEventListener('click', () => {
        setDate(shiftDate(dateInput.value || today, -1));
      });
      todayButton.addEventListener('click', () => setDate(today));
      nextButton.addEventListener('click', () => {
        setDate(shiftDate(dateInput.value || today, 1));
      });
      dateInput.addEventListener('change', () => setDate(dateInput.value || today));
    },

    async getProviders() {
      const data = await window.SlotSyncAPI.get('/api/providers');
      if (!data || !Array.isArray(data.providers)) {
        throw new Error('Invalid providers response');
      }
      return data.providers;
    },

    async getServices() {
      const data = await window.SlotSyncAPI.get('/api/services');
      if (!data || !Array.isArray(data.services)) {
        throw new Error('Invalid services response');
      }
      return data.services;
    },

    async getSchedule(providerId, date) {
      const query = new URLSearchParams({ date });
      const data = await window.SlotSyncAPI.get(
        `/api/provider/${providerId}/schedule?${query.toString()}`
      );
      if (!data || !Array.isArray(data.appointments)) {
        throw new Error('Invalid provider schedule response');
      }
      return data.appointments;
    },
  };

  window.ProviderDashboardAPI = ProviderDashboardAPI;
})();
