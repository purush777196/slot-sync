(function () {
  'use strict';

  const DEFAULT_DURATION = 3500;
  const TOAST_TYPES = ['success', 'error', 'warning', 'info'];

  function createContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.setAttribute('role', 'region');
      container.setAttribute('aria-label', 'Notifications');
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }
    return container;
  }

  function createToastElement(message, type, duration, onClose) {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', 'alert');
    toast.setAttribute('aria-live', 'assertive');

    const icons = {
      success: '<svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z" /></svg>',
      error: '<svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" /></svg>',
      warning: '<svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>',
      info: '<svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M11.25 11.25l.041-.02a9.065 9.065 0 0114.823 0 .073.073 0 01-.023.112l-3.086 2.16a1 1 0 01-.742.11v4.08a3.189 3.189 0 01-3.191 3.191H7.48a3.189 3.189 0 01-3.191-3.191V13.45a1 1 0 01.113-.888l3.087-2.16a.073.073 0 01.115-.023 9.04 9.04 0 003.809-1.733zM15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>',
    };

    toast.innerHTML = `
      <div class="toast-icon">${icons[type] || icons.info}</div>
      <div class="toast-message">${escapeHtml(message)}</div>
      <button class="toast-close" aria-label="Dismiss notification">&times;</button>
      <div class="toast-progress" style="--duration: ${duration}ms"></div>
    `;

    const closeBtn = toast.querySelector('.toast-close');
    const progressBar = toast.querySelector('.toast-progress');

    let dismissTimer;
    let progressTimer;

    function dismiss() {
      clearTimeout(dismissTimer);
      clearTimeout(progressTimer);
      toast.classList.add('toast-hiding');
      toast.addEventListener('transitionend', () => {
        toast.remove();
        onClose?.();
      }, { once: true });
    }

    closeBtn.addEventListener('click', dismiss);

    dismissTimer = setTimeout(dismiss, duration);
    progressTimer = setTimeout(() => {
      progressBar.style.transitionDuration = '0ms';
    }, duration);

    return toast;
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  const SlotSyncToast = {
    show(message, type = 'info', duration = DEFAULT_DURATION) {
      if (!TOAST_TYPES.includes(type)) {
        type = 'info';
      }
      const container = createContainer();
      const toast = createToastElement(message, type, duration, () => {
        if (container.children.length === 0) {
          container.remove();
        }
      });
      container.appendChild(toast);

      requestAnimationFrame(() => {
        toast.classList.add('toast-visible');
      });

      return toast;
    },

    success(message, duration) {
      return this.show(message, 'success', duration);
    },

    error(message, duration) {
      return this.show(message, 'error', duration);
    },

    warning(message, duration) {
      return this.show(message, 'warning', duration);
    },

    info(message, duration) {
      return this.show(message, 'info', duration);
    },

    clear() {
      const container = document.getElementById('toast-container');
      if (container) {
        container.querySelectorAll('.toast').forEach(toast => {
          toast.classList.add('toast-hiding');
        });
        container.addEventListener('transitionend', () => {
          container.remove();
        }, { once: true });
      }
    },
  };

  window.SlotSyncToast = SlotSyncToast;
})();