(function () {
  'use strict';

  function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = String(t ?? '');
    return d.innerHTML;
  }

  async function renderNotesAndTags(container, customerId, assignedTags = [], onRefresh) {
    if (!container) return;
    window.SlotSyncUI.showLoading(container, 'Loading notes & tags...');

    try {
      const api = window.SlotSyncCrmAPI;
      const [notesData, tagsData] = await Promise.all([
        api.getCustomerNotes(customerId),
        api.getTags(),
      ]);

      const notes = notesData.notes || [];
      const allTags = tagsData.tags || [];
      const assignedIds = new Set(assignedTags.map(t => t.id));

      container.innerHTML = `
        <div class="mb-2">
          <div class="form-label">Customer Tags</div>
          <div class="flex gap-1 mb-1" style="flex-wrap:wrap;">
            ${assignedTags.length === 0
              ? '<span class="text-muted">No tags assigned.</span>'
              : assignedTags.map(t => `
                <span class="tag-chip" style="background:${escapeHtml(t.color)};">
                  ${escapeHtml(t.name)}
                  <button type="button" data-remove-tag="${t.id}" style="background:none;border:none;color:#fff;cursor:pointer;font-weight:700;" aria-label="Remove tag">&times;</button>
                </span>
              `).join('')}
          </div>
          <div class="toolbar-inline">
            <select id="assignTagSelect" class="form-select">
              <option value="">Assign existing tag...</option>
              ${allTags.filter(t => !assignedIds.has(t.id)).map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('')}
            </select>
            <button type="button" id="assignTagBtn" class="btn btn-secondary btn-sm">Assign Tag</button>
            <input type="text" id="newTagNameInput" class="form-input" placeholder="New tag name...">
            <button type="button" id="createTagBtn" class="btn btn-primary btn-sm">Create &amp; Assign</button>
          </div>
        </div>

        <form id="addNoteForm" class="mb-2">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="noteCategorySelect">Category</label>
              <select id="noteCategorySelect" class="form-select">
                <option value="general">General</option>
                <option value="clinical_admin">Clinical Admin</option>
                <option value="billing">Billing</option>
                <option value="preference">Preference</option>
                <option value="alert">Alert</option>
              </select>
            </div>
            <div class="form-group" style="display:flex;align-items:flex-end;">
              <label class="form-checkbox">
                <input type="checkbox" id="noteImportantCheck"> Mark as Important
              </label>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="noteContentInput">Private Staff Note *</label>
            <textarea id="noteContentInput" class="form-textarea" rows="2" required placeholder="Add internal staff note..."></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-sm">Add Staff Note</button>
        </form>

        <div class="timeline-list">
          ${notes.length === 0
            ? '<p class="text-muted">No staff notes yet.</p>'
            : notes.map(n => `
              <div class="timeline-item" style="border-left-color:${n.isImportant ? 'var(--danger)' : 'var(--primary)'};">
                <div class="flex" style="justify-content:space-between;">
                  <strong>${escapeHtml(n.category)} ${n.isImportant ? '<span class="badge badge-danger">Important</span>' : ''}</strong>
                  <span class="timeline-meta">${escapeHtml(n.author)} • ${escapeHtml(n.createdAt)}</span>
                </div>
                <p>${escapeHtml(n.content)}</p>
              </div>
            `).join('')}
        </div>
      `;

      document.getElementById('assignTagBtn')?.addEventListener('click', async () => {
        const tagId = document.getElementById('assignTagSelect').value;
        if (!tagId) return;
        try {
          await api.assignCustomerTag(customerId, Number(tagId));
          window.SlotSyncToast?.success('Tag assigned.');
          onRefresh?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      document.getElementById('createTagBtn')?.addEventListener('click', async () => {
        const name = document.getElementById('newTagNameInput').value.trim();
        if (!name) return;
        try {
          const res = await api.createTag({ name });
          await api.assignCustomerTag(customerId, res.tag.id);
          window.SlotSyncToast?.success(`Created & assigned '${name}'.`);
          onRefresh?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });

      container.querySelectorAll('[data-remove-tag]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            await api.removeCustomerTag(customerId, btn.dataset.removeTag);
            window.SlotSyncToast?.success('Tag removed.');
            onRefresh?.();
          } catch (err) {
            window.SlotSyncToast?.error(err.message);
          }
        });
      });

      document.getElementById('addNoteForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api.createCustomerNote(customerId, {
            category: document.getElementById('noteCategorySelect').value,
            isImportant: document.getElementById('noteImportantCheck').checked,
            content: document.getElementById('noteContentInput').value.trim(),
            isPrivate: true,
          });
          window.SlotSyncToast?.success('Staff note saved.');
          onRefresh?.();
        } catch (err) {
          window.SlotSyncToast?.error(err.message);
        }
      });
    } catch (err) {
      window.SlotSyncUI.showError(container, err.message);
    }
  }

  window.SlotSyncCrmNotes = { renderNotesAndTags };
})();
