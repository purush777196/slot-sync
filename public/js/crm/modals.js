(function () {
  'use strict';

  function getEls() {
    return {
      overlay: document.getElementById('crmModalOverlay'),
      title: document.getElementById('crmModalTitle'),
      body: document.getElementById('crmModalBody'),
      footer: document.getElementById('crmModalFooter'),
      closeBtn: document.getElementById('crmModalCloseBtn'),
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
      footerButtons.forEach(spec => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `btn ${spec.className || 'btn-secondary'} btn-sm`;
        btn.textContent = spec.label;
        btn.addEventListener('click', () => spec.onClick?.(closeModal));
        footer.appendChild(btn);
      });
    }
    overlay.hidden = false;
  }

  document.addEventListener('DOMContentLoaded', () => {
    const { overlay, closeBtn } = getEls();
    closeBtn?.addEventListener('click', closeModal);
    overlay?.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });
  });

  window.SlotSyncCrmModals = {
    openModal,
    closeModal,
  };
})();
