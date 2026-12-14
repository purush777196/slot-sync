(function () {
  'use strict';

  const SPINNER_SVG = `
    <svg class="ss-spinner" viewBox="0 0 24 24" fill="none" width="24" height="24" aria-hidden="true">
      <circle class="ss-spinner-track" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" stroke-opacity="0.25"/>
      <circle class="ss-spinner-head" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="31.4 31.4"/>
    </svg>
  `;

  const BTN_SPINNER_SVG = `
    <svg class="ss-btn-spinner" viewBox="0 0 20 20" fill="none" width="16" height="16" aria-hidden="true">
      <circle class="ss-spinner-track" cx="10" cy="10" r="8" stroke="currentColor" stroke-width="2.5" stroke-opacity="0.3"/>
      <circle class="ss-spinner-head" cx="10" cy="10" r="8" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="25 25"/>
    </svg>
  `;

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function clearContainer(container) {
    if (typeof container === 'string') {
      container = document.querySelector(container);
    }
    if (container) {
      container.innerHTML = '';
    }
  }

  const SlotSyncUI = {
    showLoading(container, message = 'Loading...') {
      clearContainer(container);
      const el = typeof container === 'string' ? document.querySelector(container) : container;
      if (!el) return null;

      el.innerHTML = `
        <div class="ss-state-box ss-state-loading" role="status" aria-live="polite">
          <div class="ss-state-spinner" style="color: var(--primary);">${SPINNER_SVG}</div>
          <div class="ss-state-message">${escapeHtml(message)}</div>
        </div>
      `;
      return el.firstElementChild;
    },

    showEmpty(container, title = 'No data found', subtitle = '') {
      clearContainer(container);
      const el = typeof container === 'string' ? document.querySelector(container) : container;
      if (!el) return null;

      el.innerHTML = `
        <div class="ss-state-box ss-state-empty" role="status">
          <svg class="ss-state-icon" viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div class="ss-state-title">${escapeHtml(title)}</div>
          ${subtitle ? `<div class="ss-state-subtitle">${escapeHtml(subtitle)}</div>` : ''}
        </div>
      `;
      return el.firstElementChild;
    },

    showError(container, message = 'Something went wrong', retryFn = null) {
      clearContainer(container);
      const el = typeof container === 'string' ? document.querySelector(container) : container;
      if (!el) return null;

      const retryBtn = retryFn
        ? `<button type="button" class="btn btn-primary ss-state-retry" data-retry>Retry</button>`
        : '';

      el.innerHTML = `
        <div class="ss-state-box ss-state-error" role="alert">
          <svg class="ss-state-icon" viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
          </svg>
          <div class="ss-state-title">Error</div>
          <div class="ss-state-message">${escapeHtml(message)}</div>
          <div class="ss-state-actions">${retryBtn}</div>
        </div>
      `;

      if (retryFn) {
        const btn = el.querySelector('[data-retry]');
        btn.addEventListener('click', () => {
          btn.disabled = true;
          btn.innerHTML = BTN_SPINNER_SVG + ' Retrying...';
          Promise.resolve(retryFn()).finally(() => {
            btn.disabled = false;
            btn.innerHTML = 'Retry';
          });
        });
      }
      return el.firstElementChild;
    },

    setButtonLoading(button, isLoading, loadingText = 'Saving...') {
      const btn = typeof button === 'string' ? document.querySelector(button) : button;
      if (!btn) return;

      if (isLoading) {
        if (!btn.dataset.originalText) {
          btn.dataset.originalText = btn.innerHTML;
        }
        btn.disabled = true;
        btn.innerHTML = BTN_SPINNER_SVG + ` ${escapeHtml(loadingText)}`;
        btn.classList.add('ss-btn-loading');
      } else {
        btn.disabled = false;
        if (btn.dataset.originalText) {
          btn.innerHTML = btn.dataset.originalText;
          delete btn.dataset.originalText;
        }
        btn.classList.remove('ss-btn-loading');
      }
    },
  };

  window.SlotSyncUI = SlotSyncUI;
})();