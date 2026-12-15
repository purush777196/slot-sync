(function () {
  'use strict';

  const notificationLog = document.getElementById('notificationLog');
  const emptyNotifications = document.getElementById('emptyNotifications');
  const notificationTypeFilter = document.getElementById('notificationTypeFilter');
  const sendRemindersBtn = document.getElementById('sendRemindersBtn');
  const waitlistTable = document.getElementById('waitlistTable');
  const waitlistTableBody = document.getElementById('waitlistTableBody');
  const emptyWaitlist = document.getElementById('emptyWaitlist');
  const waitlistPrioritySort = document.getElementById('waitlistPrioritySort');

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text ?? '';
    return div.innerHTML;
  }

  function formatDateTime(dateTimeStr) {
    if (!dateTimeStr) return '—';
    const normalized = dateTimeStr.includes('T')
      ? dateTimeStr
      : `${dateTimeStr.replace(' ', 'T')}Z`;
    const date = new Date(normalized);
    if (Number.isNaN(date.getTime())) return dateTimeStr;
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  function getTypeMeta(type) {
    switch (type) {
      case 'Confirmation':
        return { iconClass: 'email', badgeClass: 'success' };
      case 'Reminder':
        return { iconClass: 'push', badgeClass: 'info' };
      case 'Cancellation':
        return { iconClass: 'sms', badgeClass: 'danger' };
      case 'Waitlist':
        return { iconClass: 'push', badgeClass: 'warning' };
      default:
        return { iconClass: 'email', badgeClass: 'neutral' };
    }
  }

  function getStatusClass(status) {
    if (status === 'Sent') return 'success';
    if (status === 'Failed') return 'danger';
    return 'warning';
  }

  async function renderNotifications(filters = {}) {
    if (!notificationLog) return;
    if (window.SlotSyncUI) {
      SlotSyncUI.showLoading(notificationLog, 'Loading notifications...');
    }
    if (emptyNotifications) {
      emptyNotifications.style.display = 'none';
    }

    try {
      const params = new URLSearchParams();
      if (filters.type && filters.type !== 'all') params.set('type', filters.type);
      if (filters.status && filters.status !== 'all') params.set('status', filters.status);
      if (filters.date) params.set('date', filters.date);

      const qs = params.toString();
      const data = await SlotSyncAPI.get(`/api/notifications${qs ? `?${qs}` : ''}`);
      const notifications = data.notifications || [];

      if (notifications.length === 0) {
        notificationLog.style.display = 'none';
        if (emptyNotifications) {
          emptyNotifications.style.display = 'block';
        }
        return;
      }

      notificationLog.style.display = 'flex';
      if (emptyNotifications) {
        emptyNotifications.style.display = 'none';
      }

      notificationLog.innerHTML = notifications.map(n => {
        const meta = getTypeMeta(n.type);
        const statusClass = getStatusClass(n.status);
        const iconSvg = n.type === 'Confirmation'
          ? '<svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" /></svg>'
          : '<svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75v.75a8.967 8.967 0 01-1.109 7.322 23.847 23.847 0 005.454 1.31M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>';

        const titleParts = [n.type, n.booking_code ? `(${n.booking_code})` : '', `• ${n.recipient}`].filter(Boolean);

        return `
          <div class="notification-item">
            <div class="notification-icon ${meta.iconClass}">
              ${iconSvg}
            </div>
            <div class="notification-content">
              <div class="notification-header">
                <span class="notification-title">
                  <span class="badge badge-${meta.badgeClass}" style="margin-right: 0.4rem;">${escapeHtml(n.type)}</span>
                  ${escapeHtml(titleParts.slice(1).join(' '))}
                </span>
                <span class="notification-time">${escapeHtml(formatDateTime(n.created_at))}</span>
              </div>
              <div class="notification-message">${escapeHtml(n.message)}</div>
            </div>
            <span class="notification-status badge badge-${statusClass}">${escapeHtml(n.status)}</span>
          </div>
        `;
      }).join('');
    } catch (err) {
      if (window.SlotSyncUI) {
        SlotSyncUI.showError(notificationLog, err.message || 'Failed to load notifications', () => renderNotifications(filters));
      }
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to load notifications');
      }
    }
  }

  function getCurrentFilters() {
    return {
      type: notificationTypeFilter ? notificationTypeFilter.value : 'all',
    };
  }

  async function handleSendReminders() {
    if (!sendRemindersBtn) return;
    if (window.SlotSyncUI) {
      SlotSyncUI.setButtonLoading(sendRemindersBtn, true, 'Sending...');
    }

    try {
      const result = await SlotSyncAPI.post('/api/notifications/send-reminders', {});
      const sent = result.sentCount || 0;
      const skipped = result.skippedExisting || 0;

      if (window.SlotSyncToast) {
        if (sent > 0) {
          SlotSyncToast.success(`Sent ${sent} 24h reminder${sent === 1 ? '' : 's'}${skipped ? ` (${skipped} already sent)` : ''}`);
        } else {
          SlotSyncToast.info(skipped > 0 ? 'All upcoming 24h appointments were already reminded' : 'No upcoming confirmed appointments in the next 24h');
        }
      }

      await renderNotifications(getCurrentFilters());
    } catch (err) {
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to send 24h reminders');
      }
    } finally {
      if (window.SlotSyncUI) {
        SlotSyncUI.setButtonLoading(sendRemindersBtn, false);
      }
    }
  }

  async function renderPriorityWaitlist() {
    if (!waitlistTableBody) return;

    const rawControl = waitlistPrioritySort ? waitlistPrioritySort.value : 'priority:all';
    const [sort, priority] = rawControl.split(':');

    try {
      const params = new URLSearchParams({
        sort: sort || 'priority',
        priority: priority || 'all',
      });
      const data = await SlotSyncAPI.get(`/api/notifications/waitlist-priority?${params.toString()}`);
      const entries = data.entries || [];

      if (entries.length === 0) {
        if (waitlistTable) waitlistTable.style.display = 'none';
        if (emptyWaitlist) emptyWaitlist.style.display = 'block';
        return;
      }

      if (waitlistTable) waitlistTable.style.display = 'table';
      if (emptyWaitlist) emptyWaitlist.style.display = 'none';

      waitlistTableBody.innerHTML = entries.map((entry, index) => {
        const isHigh = entry.priority === 'High';
        const priorityClass = isHigh ? 'danger' : 'neutral';
        const statusClass = entry.status === 'Waiting' ? 'warning' : entry.status === 'Promoted' ? 'success' : 'neutral';
        const dateLabel = entry.requested_date
          ? new Date(`${entry.requested_date}T00:00:00`).toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          : '—';

        return `
          <tr>
            <td class="waitlist-position">${index + 1}</td>
            <td>${escapeHtml(entry.client_name)}</td>
            <td>${escapeHtml(entry.client_email)}</td>
            <td>${escapeHtml(entry.provider_name)}</td>
            <td>${escapeHtml(dateLabel)}</td>
            <td>—</td>
            <td>—</td>
            <td>
              <button type="button" class="badge badge-${priorityClass}" data-toggle-priority="${entry.id}" title="Click to toggle Normal/High priority" style="border: none; cursor: pointer;">
                ${escapeHtml(entry.priority)}
              </button>
            </td>
            <td><span class="badge badge-${statusClass}">${escapeHtml(entry.status)}</span></td>
            <td>—</td>
            <td>
              <button type="button" class="btn btn-ghost btn-sm" data-toggle-priority="${entry.id}">
                ${isHigh ? 'Set Normal' : 'Mark High'}
              </button>
            </td>
          </tr>
        `;
      }).join('');
    } catch (err) {
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to load waitlist priority queue');
      }
    }
  }

  async function toggleWaitlistPriority(waitlistId) {
    try {
      const data = await SlotSyncAPI.patch(`/api/notifications/waitlist-priority/${waitlistId}`, {});
      const entry = data.entry;
      if (window.SlotSyncToast) {
        SlotSyncToast.success(`${entry.client_name} set to ${entry.priority} priority`);
      }
      await renderPriorityWaitlist();
    } catch (err) {
      if (window.SlotSyncToast) {
        SlotSyncToast.error(err.message || 'Failed to update priority');
      }
    }
  }

  if (notificationTypeFilter) {
    notificationTypeFilter.addEventListener('change', () => {
      renderNotifications(getCurrentFilters());
    });
  }

  if (sendRemindersBtn) {
    sendRemindersBtn.addEventListener('click', handleSendReminders);
  }

  if (waitlistPrioritySort) {
    waitlistPrioritySort.addEventListener('change', renderPriorityWaitlist);
  }

  if (waitlistTableBody) {
    waitlistTableBody.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-toggle-priority]');
      if (!btn) return;
      toggleWaitlistPriority(Number(btn.dataset.togglePriority));
    });
  }

  window.SlotSyncNotifications = {
    refresh: (filters) => renderNotifications(filters || getCurrentFilters()),
    refreshWaitlistPriority: renderPriorityWaitlist,
  };

  renderNotifications(getCurrentFilters());
  renderPriorityWaitlist();
})();
