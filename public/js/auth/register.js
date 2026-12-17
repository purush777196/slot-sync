(function () {
  'use strict';

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('authThemeBtn')?.addEventListener('click', () => {
      const cur = localStorage.getItem('slotsync-theme') || 'light';
      const next = cur === 'dark' ? 'light' : 'dark';
      localStorage.setItem('slotsync-theme', next);
      document.documentElement.setAttribute('data-theme', next);
    });

    const form = document.getElementById('registerForm');
    const alertEl = document.getElementById('registerAlert');
    const btn = document.getElementById('registerSubmitBtn');

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      alertEl.classList.add('hidden');

      const pw = document.getElementById('regPassword').value;
      const confirm = document.getElementById('regConfirmPassword').value;
      if (pw !== confirm) {
        alertEl.textContent = 'Passwords do not match.';
        alertEl.classList.remove('hidden');
        return;
      }

      btn.disabled = true;
      try {
        const res = await window.SlotSyncAuth.requestAuth('/register', {
          method: 'POST',
          body: {
            fullName: document.getElementById('regFullName').value.trim(),
            email: document.getElementById('regEmail').value.trim(),
            password: pw,
          },
        });
        window.location.href = res.user?.defaultDashboard || '/index.html';
      } catch (err) {
        alertEl.textContent = err.message || 'Registration failed';
        alertEl.classList.remove('hidden');
      } finally {
        btn.disabled = false;
      }
    });
  });
})();
