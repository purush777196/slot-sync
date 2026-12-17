const { AppError } = require('../../middleware/errorHandler');
const { isNonEmptyString } = require('../../utils/validators');
const { NOTE_CATEGORIES, parsePositiveInt } = require('../../utils/crm/customerValidation');
const { logCustomerActivity } = require('./activityTimeline.service');

function serializeNote(row) {
  return {
    id: row.id,
    customerId: row.customer_id,
    category: row.category,
    content: row.content,
    isImportant: Boolean(row.is_important),
    isPrivate: Boolean(row.is_private),
    author: row.author,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listCustomerNotes(db, customerIdParam, { includePrivate = true } = {}) {
  const customerId = parsePositiveInt(customerIdParam, 'customer id');
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(customerId)) {
    throw new AppError('Customer not found', 404);
  }
  const filter = includePrivate ? '' : 'AND is_private = 0';
  const rows = db.prepare(`
    SELECT * FROM customer_notes
    WHERE customer_id = ? ${filter}
    ORDER BY is_important DESC, id DESC
  `).all(customerId);

  return { notes: rows.map(serializeNote) };
}

function createCustomerNote(db, customerIdParam, body = {}, actor = 'System') {
  const customerId = parsePositiveInt(customerIdParam, 'customer id');
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(customerId)) {
    throw new AppError('Customer not found', 404);
  }
  if (!isNonEmptyString(body.content)) {
    throw new AppError('Note content is required', 400);
  }
  const category = body.category || 'general';
  if (!NOTE_CATEGORIES.includes(category)) {
    throw new AppError(`Invalid note category. Allowed: ${NOTE_CATEGORIES.join(', ')}`, 400);
  }
  const isImportant = body.isImportant === true || body.isImportant === 1 ? 1 : 0;
  const isPrivate = body.isPrivate === false ? 0 : 1;

  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO customer_notes (customer_id, category, content, is_important, is_private, author)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(customerId, category, body.content.trim(), isImportant, isPrivate, actor);

    logCustomerActivity(db, {
      customerId,
      actor,
      activityType: 'NOTE_ADDED',
      entityType: 'note',
      entityId: info.lastInsertRowid,
      summary: `Added ${isImportant ? 'important ' : ''}${category} staff note`,
    });

    return serializeNote(db.prepare('SELECT * FROM customer_notes WHERE id = ?').get(info.lastInsertRowid));
  });

  return tx();
}

function updateCustomerNote(db, customerIdParam, noteIdParam, body = {}, actor = 'System') {
  const customerId = parsePositiveInt(customerIdParam, 'customer id');
  const noteId = parsePositiveInt(noteIdParam, 'note id');
  const existing = db.prepare('SELECT * FROM customer_notes WHERE id = ? AND customer_id = ?').get(noteId, customerId);
  if (!existing) throw new AppError('Note not found', 404);

  const content = body.content !== undefined ? (isNonEmptyString(body.content) ? body.content.trim() : null) : existing.content;
  if (!content) throw new AppError('Note content cannot be empty', 400);

  const category = body.category !== undefined ? body.category : existing.category;
  if (!NOTE_CATEGORIES.includes(category)) {
    throw new AppError('Invalid note category', 400);
  }
  const isImportant = body.isImportant !== undefined ? (body.isImportant ? 1 : 0) : existing.is_important;

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE customer_notes
      SET category = ?, content = ?, is_important = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(category, content, isImportant, noteId);

    logCustomerActivity(db, {
      customerId,
      actor,
      activityType: 'NOTE_UPDATED',
      entityType: 'note',
      entityId: noteId,
      summary: `Updated ${category} note`,
    });

    return serializeNote(db.prepare('SELECT * FROM customer_notes WHERE id = ?').get(noteId));
  });

  return tx();
}

function listTags(db) {
  const tags = db.prepare(`
    SELECT t.*, COUNT(a.id) AS customer_count
    FROM customer_tags t
    LEFT JOIN customer_tag_assignments a ON a.tag_id = t.id
    GROUP BY t.id
    ORDER BY t.name ASC
  `).all().map(t => ({
    id: t.id,
    name: t.name,
    color: t.color,
    description: t.description || '',
    customerCount: t.customer_count || 0,
    createdAt: t.created_at,
  }));
  return { tags };
}

function createTag(db, body = {}, actor = 'System') {
  if (!isNonEmptyString(body.name)) throw new AppError('Tag name is required', 400);
  const name = body.name.trim();
  const color = typeof body.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.color.trim())
    ? body.color.trim()
    : '#2563eb';
  const description = typeof body.description === 'string' ? body.description.trim() : '';

  if (db.prepare('SELECT 1 FROM customer_tags WHERE LOWER(name) = LOWER(?)').get(name)) {
    throw new AppError(`Tag '${name}' already exists`, 409);
  }

  const info = db.prepare(`
    INSERT INTO customer_tags (name, color, description) VALUES (?, ?, ?)
  `).run(name, color, description);

  const row = db.prepare('SELECT * FROM customer_tags WHERE id = ?').get(info.lastInsertRowid);
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    description: row.description,
    customerCount: 0,
    createdAt: row.created_at,
  };
}

function assignTagToCustomer(db, customerIdParam, tagIdParam, actor = 'System') {
  const customerId = parsePositiveInt(customerIdParam, 'customer id');
  const tagId = parsePositiveInt(tagIdParam, 'tag id');
  if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(customerId)) {
    throw new AppError('Customer not found', 404);
  }
  const tag = db.prepare('SELECT * FROM customer_tags WHERE id = ?').get(tagId);
  if (!tag) throw new AppError('Tag not found', 404);

  db.prepare(`
    INSERT OR IGNORE INTO customer_tag_assignments (customer_id, tag_id, assigned_by)
    VALUES (?, ?, ?)
  `).run(customerId, tagId, actor);

  logCustomerActivity(db, {
    customerId,
    actor,
    activityType: 'TAG_ASSIGNED',
    entityType: 'tag',
    entityId: tagId,
    summary: `Assigned tag '${tag.name}'`,
  });

  return { assigned: true, customerId, tagId };
}

function removeTagFromCustomer(db, customerIdParam, tagIdParam, actor = 'System') {
  const customerId = parsePositiveInt(customerIdParam, 'customer id');
  const tagId = parsePositiveInt(tagIdParam, 'tag id');
  const tag = db.prepare('SELECT name FROM customer_tags WHERE id = ?').get(tagId);

  const res = db.prepare('DELETE FROM customer_tag_assignments WHERE customer_id = ? AND tag_id = ?').run(customerId, tagId);
  if (res.changes > 0 && tag) {
    logCustomerActivity(db, {
      customerId,
      actor,
      activityType: 'TAG_REMOVED',
      entityType: 'tag',
      entityId: tagId,
      summary: `Removed tag '${tag.name}'`,
    });
  }
  return { removed: res.changes > 0, customerId, tagId };
}

module.exports = {
  listCustomerNotes,
  createCustomerNote,
  updateCustomerNote,
  listTags,
  createTag,
  assignTagToCustomer,
  removeTagFromCustomer,
};
