(function () {
  'use strict';

  const ProviderDashboardAPI = {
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
