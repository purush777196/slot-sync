(function () {
  'use strict';

  function getEls() {
    return {
      overlay: document.getElementById('financeModalOverlay'),
      title: document.getElementById('financeModalTitle'),
      body: document.getElementById('financeModalBody'),
      footer: document.getElementById('financeModalFooter'),
      closeBtn: document.getElementById('financeModalCloseBtn'),
    };
  }

  function closeModal() {
    const { overlay, body, footer } = getEls();
    if (!overlay) return;
    overlay.hidden = true;
    if (body) body.innerHTML = '';
    if (footer) footer.innerHTML = '';
  }

  function openModal({ title, bodyHtml, footerButtons = [] }) {
    const { overlay, title: titleEl, body, footer } = getEls();
    if (!overlay) return;
    if (titleEl) titleEl.textContent = title || 'Details';
    if (body) body.innerHTML = bodyHtml || '';
    if (footer) {
      footer.innerHTML = '';
      footerButtons.forEach(btnSpec => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `btn ${btnSpec.className || 'btn-secondary'} btn-sm`;
        btn.textContent = btnSpec.label;
        btn.addEventListener('click', () => btnSpec.onClick?.(closeModal));
        footer.appendChild(btn);
      });
    }
    overlay.hidden = false;
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  function confirmAction({ title, message, confirmLabel = 'Confirm', confirmClass = 'btn-danger', promptReason = false, onConfirm }) {
    const reasonHtml = promptReason
      ? `<div class="form-group mt-2"><label class="form-label" for="modalReasonInput">Reason *</label><input type="text" id="modalReasonInput" class="form-input" placeholder="Enter reason..." required></div>`
      : '';

    openModal({
      title,
      bodyHtml: `<p>${escapeHtml(message)}</p>${reasonHtml}`,
      footerButtons: [
        { label: 'Cancel', className: 'btn-secondary', onClick: closeModal },
        {
          label: confirmLabel,
          className: confirmClass,
          onClick: async () => {
            const reasonInput = document.getElementById('modalReasonInput');
            const reason = reasonInput ? reasonInput.value.trim() : '';
            if (promptReason && !reason) {
              window.SlotSyncToast?.error('Reason is required.');
              return;
            }
            await onConfirm(reason, closeModal);
          },
        },
      ],
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const { overlay, closeBtn } = getEls();
    closeBtn?.addEventListener('click', closeModal);
    overlay?.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });
  });

  window.SlotSyncFinanceModals = {
    openModal,
    closeModal,
    confirmAction,
  };
})();
