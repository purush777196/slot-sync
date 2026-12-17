(function () {
  'use strict';

  function initThemeBtn() {
    const btn = document.getElementById('authThemeBtn');
    btn?.addEventListener('click', () => {
      const cur = localStorage.getItem('slotsync-theme') || 'light';
      const next = cur === 'dark' ? 'light' : 'dark';
      localStorage.setItem('slotsync-theme', next);
      document.documentElement.setAttribute('data-theme', next);
    });
  }

  async function initLogin() {
    initThemeBtn();
    const existing = await window.SlotSyncAuth.getCurrentUser();
    const params = new URLSearchParams(window.location.search);
    const nextParam = params.get('next');

    if (existing) {
      const dest = nextParam
        ? window.SlotSyncAuth.sanitizeLocalRedirect(nextParam, existing.defaultDashboard)
        : existing.defaultDashboard;
      window.location.href = dest || '/index.html';
      return;
    }

    const form = document.getElementById('loginForm');
    const alertEl = document.getElementById('loginAlert');
    const submitBtn = document.getElementById('loginSubmitBtn');

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      alertEl.classList.add('hidden');
      submitBtn.disabled = true;

      try {
        const res = await window.SlotSyncAuth.requestAuth('/login', {
          method: 'POST',
          body: {
            email: document.getElementById('loginEmail').value.trim(),
            password: document.getElementById('loginPassword').value,
          },
        });
        const target = nextParam
          ? window.SlotSyncAuth.sanitizeLocalRedirect(nextParam, res.user.defaultDashboard)
          : (res.user.defaultDashboard || '/index.html');
        window.location.href = target;
      } catch (err) {
        alertEl.textContent = err.message || 'Sign in failed';
        alertEl.classList.remove('hidden');
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', initLogin);
})();
