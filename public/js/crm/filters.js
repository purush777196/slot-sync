(function () {
  'use strict';

  const catalog = { providers: [], services: [], segments: [], tags: [] };

  function setCatalog(data) {
    if (data.providers) catalog.providers = data.providers;
    if (data.services) catalog.services = data.services;
    if (data.segments) catalog.segments = data.segments;
    if (data.tags) catalog.tags = data.tags;
  }

  function getCatalog() {
    return catalog;
  }

  window.SlotSyncCrmFilters = {
    setCatalog,
    getCatalog,
  };
})();
