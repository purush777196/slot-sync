(function () {
  'use strict';

  document.addEventListener('DOMContentLoaded', () => {
    const forgotForm = document.getElementById('forgotPasswordForm');
    if (forgotForm) {
      const alertEl = document.getElementById('forgotAlert');
      const statusEl = document.getElementById('forgotStatus');
      forgotForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        alertEl.classList.add('hidden');
        try {
          const res = await window.SlotSyncAuth.requestAuth('/forgot-password', {
            method: 'POST',
            body: { email: document.getElementById('forgotEmail').value.trim() },
          });
          statusEl.textContent = res.message;
        } catch (err) {
          alertEl.textContent = err.message || 'Unable to process password reset request';
          alertEl.classList.remove('hidden');
        }
      });
    }

    const resetForm = document.getElementById('resetPasswordForm');
    if (resetForm) {
      const params = new URLSearchParams(window.location.search);
      const tokenParam = params.get('token');
      if (tokenParam) document.getElementById('resetToken').value = tokenParam;

      const alertEl = document.getElementById('resetAlert');
      const okEl = document.getElementById('resetSuccess');
      resetForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        alertEl.classList.add('hidden');
        okEl.classList.add('hidden');
        try {
          await window.SlotSyncAuth.requestAuth('/reset-password', {
            method: 'POST',
            body: {
              token: document.getElementById('resetToken').value.trim(),
              newPassword: document.getElementById('resetNewPassword').value,
            },
          });
          okEl.textContent = 'Password reset complete. You may now sign in with your new password.';
          okEl.classList.remove('hidden');
        } catch (err) {
          alertEl.textContent = err.message || 'Password reset failed';
          alertEl.classList.remove('hidden');
        }
      });
    }
  });
})();
