const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const express = require('express');

const { notFoundHandler, errorHandler } = require('../middleware/errorHandler');
const { ensureCrmSchema } = require('../services/crm/schema');
const { createCrmRouter } = require('../routes/crm.routes');
const { createCustomerRouter } = require('../routes/customer.routes');
const { createSupportRouter } = require('../routes/support.routes');
const { createFeedbackRouter } = require('../routes/feedback.routes');

const {
  createCustomer,
  getCustomerById,
  updateCustomer,
  listCustomers,
  archiveCustomer,
  restoreCustomer,
} = require('../services/crm/customer.service');
const { getCustomerAppointments } = require('../services/crm/customerHistory.service');
const { listSegments, createSegment, getSegmentCustomers } = require('../services/crm/segmentation.service');
const { submitFeedback } = require('../services/crm/feedback.service');
const {
  createTicket,
  getTicketById,
  addTicketMessage,
  updateTicketStatus,
} = require('../services/crm/supportTicket.service');
const { createFollowup, listFollowups, completeFollowup } = require('../services/crm/followup.service');
const { getCustomerAnalytics } = require('../services/crm/customerAnalytics.service');
const { getCustomerRecommendations, dismissRecommendation } = require('../services/crm/recommendation.service');
const { previewCustomerImport, executeCustomerImport } = require('../services/crm/customerImport.service');
const { exportCrmCsv } = require('../services/crm/customerExport.service');

function createCrmTestDb() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      specialty TEXT NOT NULL,
      start_hour TEXT NOT NULL DEFAULT '09:00',
      end_hour TEXT NOT NULL DEFAULT '17:00',
      slot_duration INTEGER NOT NULL DEFAULT 30,
      buffer_minutes INTEGER NOT NULL DEFAULT 10,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      price REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT NOT NULL UNIQUE,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Confirmed' CHECK(status IN ('Confirmed', 'Completed', 'Cancelled', 'No-Show')),
      queue_status TEXT NOT NULL DEFAULT 'Expected' CHECK(queue_status IN ('Expected', 'Waiting', 'In-Session', 'Completed')),
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE blocked_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      reason TEXT DEFAULT 'Time Off',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(provider_id, date)
    );
    CREATE TABLE notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
      recipient TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('Confirmation', 'Reminder', 'Cancellation', 'Waitlist')),
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Sent' CHECK(status IN ('Queued', 'Sent', 'Failed')),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  db.prepare(`INSERT INTO providers (id, name, specialty) VALUES (1, 'Dr. Sarah Chen', 'Dermatology')`).run();
  db.prepare(`INSERT INTO services (id, name, duration_minutes, price) VALUES (1, 'Consultation', 30, 150.00), (2, 'Review', 60, 400.00)`).run();

  db.prepare(`
    INSERT INTO appointments (id, booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status)
    VALUES
      (1, 'SS-1001', 1, 1, 'Alice Smith', 'alice@example.com', '2026-10-01', '09:00', 'Completed'),
      (2, 'SS-1002', 1, 2, 'Alice Smith', 'alice@example.com', '2026-10-05', '10:00', 'Completed'),
      (3, 'SS-1003', 1, 1, 'Bob Jones', 'bob@example.com', '2026-12-10', '11:00', 'Confirmed'),
      (4, 'SS-1004', 1, 1, 'Bob Jones', 'bob@example.com', '2026-12-11', '12:00', 'Cancelled'),
      (5, 'SS-1005', 1, 1, 'Bob Jones', 'bob@example.com', '2026-12-12', '13:00', 'Cancelled')
  `).run();

  ensureCrmSchema(db);
  return db;
}

function startCrmServer(db, injectUser = null) {
  const app = express();
  app.use(express.json());
  if (injectUser) {
    app.use((req, _res, next) => {
      req.user = injectUser;
      next();
    });
  }
  app.use('/api/crm', createCrmRouter(db));
  app.use('/api/customers', createCustomerRouter(db));
  app.use('/api/support', createSupportRouter(db));
  app.use('/api/feedback', createFeedbackRouter(db));
  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('Customer creation, duplicate detection without name-only auto-merge, profile updates, and archival', () => {
  const db = createCrmTestDb();

  // Duplicate email rejected
  assert.throws(() => createCustomer(db, {
    fullName: 'Alice Clone',
    email: 'ALICE@example.com',
  }, 'staff'), /already exists/);

  // Same name with DIFFERENT email must create separate record with name_warning (never auto-merged)
  const sameName = createCustomer(db, {
    fullName: 'Alice Smith',
    email: 'alice.other@example.com',
    phone: '+15550001111',
  }, 'staff');
  assert.ok(sameName.customer.id > 0);
  assert.ok(sameName.duplicateWarnings.some(w => w.matchType === 'name_warning'));

  // Update profile & preferences
  const updated = updateCustomer(db, sameName.customer.id, {
    preferredProviderId: 1,
    preferredServiceId: 1,
    preferences: { preferredChannel: 'sms', smsOptIn: true },
  }, 'staff');
  assert.equal(updated.customer.profileCompletionPct, 100);
  assert.equal(updated.preferences.preferredChannel, 'sms');

  // Archive and restore
  const archived = archiveCustomer(db, sameName.customer.id, 'staff');
  assert.equal(archived.customer.status, 'archived');
  const restored = restoreCustomer(db, sameName.customer.id, 'staff');
  assert.equal(restored.customer.status, 'active');
});

test('Appointment history reuses appointments table and segmentation evaluates configurable rules', () => {
  const db = createCrmTestDb();
  const alice = db.prepare("SELECT id FROM customers WHERE LOWER(email) = 'alice@example.com'").get();
  const bob = db.prepare("SELECT id FROM customers WHERE LOWER(email) = 'bob@example.com'").get();

  const hist = getCustomerAppointments(db, alice.id);
  assert.equal(hist.summary.total, 2);
  assert.equal(hist.summary.completed, 2);

  const segments = listSegments(db).segments;
  const returningSeg = segments.find(s => s.slug === 'returning-customers');
  const highValSeg = segments.find(s => s.slug === 'high-value-customers');
  const repeatCancelSeg = segments.find(s => s.slug === 'repeated-cancellations');

  assert.ok(getSegmentCustomers(db, returningSeg.id).customers.some(c => c.id === alice.id));
  assert.ok(getSegmentCustomers(db, highValSeg.id).customers.some(c => c.id === alice.id)); // 150 + 400 = 550 >= 500
  assert.ok(getSegmentCustomers(db, repeatCancelSeg.id).customers.some(c => c.id === bob.id)); // 2 cancelled

  // Custom segment
  const custom = createSegment(db, {
    name: 'Custom 2+ Bookings',
    segmentType: 'automatic',
    rules: { minBookings: 2 },
  }, 'staff');
  assert.equal(custom.memberCount, 1);
});

test('Feedback enforces Completed appointment eligibility and prevents duplicate submissions', () => {
  const db = createCrmTestDb();

  // Appointment 3 is 'Confirmed', not 'Completed' -> rejected
  assert.throws(() => submitFeedback(db, {
    appointmentId: 3,
    providerRating: 5,
    serviceRating: 5,
    overallRating: 5,
  }), /Only.*Completed|Completed appointments/i);

  // Appointment 1 is 'Completed' -> accepted
  const fb = submitFeedback(db, {
    appointmentId: 1,
    providerRating: 5,
    serviceRating: 4,
    overallRating: 5,
    comment: 'Great visit!',
  });
  assert.equal(fb.overallRating, 5);

  // Duplicate submission for Appointment 1 rejected
  assert.throws(() => submitFeedback(db, {
    appointmentId: 1,
    providerRating: 4,
    serviceRating: 4,
    overallRating: 4,
  }), /already been submitted/);
});

test('Support ticket lifecycle, reopening, and strict internal note protection', () => {
  const db = createCrmTestDb();
  const alice = db.prepare("SELECT id FROM customers WHERE LOWER(email) = 'alice@example.com'").get();

  const created = createTicket(db, {
    customerId: alice.id,
    subject: 'Billing inquiry',
    description: 'Question about receipt',
    priority: 'high',
  }, 'Alice');

  // Add internal staff note + public reply
  addTicketMessage(db, created.ticket.id, {
    message: 'Internal investigation: verify ledger entry',
    isInternal: true,
  }, { actor: 'Staff1', isStaff: true });

  addTicketMessage(db, created.ticket.id, {
    message: 'We are reviewing your receipt now.',
    isInternal: false,
  }, { actor: 'Staff1', isStaff: true });

  // Staff sees internal note; customer view MUST strip internal notes
  const staffView = getTicketById(db, created.ticket.id, { includeInternal: true });
  const custView = getTicketById(db, created.ticket.id, { includeInternal: false });
  assert.equal(staffView.messages.some(m => m.isInternal), true);
  assert.equal(custView.messages.some(m => m.isInternal), false);
  assert.equal(JSON.stringify(custView).includes('Internal investigation'), false);

  // Customers cannot post internal notes
  assert.throws(() => addTicketMessage(db, created.ticket.id, {
    message: 'Hack internal note',
    isInternal: true,
  }, { actor: 'Alice', isStaff: false }), /cannot create internal/);

  // Resolve and reopen increments reopenedCount
  updateTicketStatus(db, created.ticket.id, { status: 'resolved' }, 'Staff1');
  const reopened = updateTicketStatus(db, created.ticket.id, { status: 'open' }, 'Staff1');
  assert.equal(reopened.ticket.reopenedCount, 1);
});

test('Follow-ups, customer analytics, and rule-based recommendations respect consent and history', () => {
  const db = createCrmTestDb();
  const alice = db.prepare("SELECT id FROM customers WHERE LOWER(email) = 'alice@example.com'").get();

  const fu = createFollowup(db, {
    customerId: alice.id,
    assignedTo: 'Nurse Pat',
    dueDate: '2026-10-10',
    priority: 'high',
    reason: 'Post-review check-in',
  }, 'Staff1');
  assert.equal(fu.status, 'pending');

  const overdueList = listFollowups(db, { status: 'overdue' });
  assert.equal(overdueList.followups.length, 1);

  const completed = completeFollowup(db, fu.id, { outcome: 'Patient confirmed doing well' }, 'Nurse Pat');
  assert.equal(completed.status, 'completed');

  const analytics = getCustomerAnalytics(db);
  assert.equal(analytics.summary.totalCustomers, 2);
  assert.equal(analytics.summary.estimatedBookingValueTotal, 700); // 150+400+150

  const recs = getCustomerRecommendations(db, { customerId: alice.id });
  assert.ok(recs.recommendations.length >= 1);
  const firstKey = recs.recommendations[0].recommendationKey;
  dismissRecommendation(db, { customerId: alice.id, recommendationKey: firstKey }, 'Staff1');
  const afterDismiss = getCustomerRecommendations(db, { customerId: alice.id });
  assert.equal(afterDismiss.recommendations.some(r => r.recommendationKey === firstKey), false);
});

test('CSV import validation, transactional rollback, and CSV export formula protection', () => {
  const db = createCrmTestDb();

  const csv = [
    'full_name,email,phone,email_opt_in,sms_opt_in',
    '"=EVIL()",newuser@example.com,+15552223333,true,false',
    'Duplicate Alice,alice@example.com,+15559990000,true,false',
    'Bad Email,not-an-email,+1555,true,false',
  ].join('\n');

  const preview = previewCustomerImport(db, { csvContent: csv });
  assert.equal(preview.validCount, 1);
  assert.equal(preview.duplicateCount, 1);
  assert.equal(preview.invalidCount, 1);

  const execRes = executeCustomerImport(db, { csvContent: csv, filename: 'batch.csv' }, 'Admin');
  assert.equal(execRes.importedCount, 1);

  // Formula injection neutralized on CSV export
  const exported = exportCrmCsv(db, { exportType: 'directory' });
  assert.ok(exported.csv.includes("'=EVIL()"));

  // Transactional rollback check: invalid CSV size/format throws and adds 0 rows
  const countBefore = db.prepare('SELECT COUNT(*) AS c FROM customers').get().c;
  assert.throws(() => executeCustomerImport(db, { csvContent: 'bad_header\nfoo', filename: 'bad.csv' }, 'Admin'));
  const countAfter = db.prepare('SELECT COUNT(*) AS c FROM customers').get().c;
  assert.equal(countAfter, countBefore);

  // Verify privacy omission when includeContactInfo = false
  const redacted = listCustomers(db, {}, { includeContactInfo: false });
  assert.equal(redacted.customers[0].email, undefined);
  assert.equal(redacted.customers[0].phone, undefined);
});

test('CRM, customer, support, and feedback endpoints enforce auth, ownership, and export permissions', async () => {
  const db = createCrmTestDb();
  const prevToken = process.env.CRM_API_TOKEN;
  delete process.env.CRM_API_TOKEN;

  // 1. Unauthenticated requests -> 401
  const unauthSrv = await startCrmServer(db, null);
  try {
    for (const ep of ['/api/crm/overview', '/api/crm/customers', '/api/customers/1', '/api/support/tickets', '/api/feedback']) {
      const r = await fetch(`${unauthSrv.baseUrl}${ep}`);
      assert.equal(r.status, 401, `Expected 401 for ${ep}`);
    }
  } finally {
    await new Promise(r => unauthSrv.server.close(r));
    if (prevToken !== undefined) process.env.CRM_API_TOKEN = prevToken;
  }

  // 2. Read-only crm_viewer cannot export CSV or mutate
  const viewerSrv = await startCrmServer(db, { id: 9, role: 'crm_viewer' });
  try {
    const okGet = await fetch(`${viewerSrv.baseUrl}/api/crm/overview`);
    assert.equal(okGet.status, 200);
    const forbiddenExport = await fetch(`${viewerSrv.baseUrl}/api/crm/export`);
    assert.equal(forbiddenExport.status, 403);
    const forbiddenPost = await fetch(`${viewerSrv.baseUrl}/api/crm/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Blocked', email: 'blocked@example.com' }),
    });
    assert.equal(forbiddenPost.status, 403);
  } finally {
    await new Promise(r => viewerSrv.server.close(r));
  }

  // 3. Customer ownership checks on /api/customers/:id and /api/support/tickets/:id
  const alice = db.prepare("SELECT id FROM customers WHERE LOWER(email) = 'alice@example.com'").get();
  const bob = db.prepare("SELECT id FROM customers WHERE LOWER(email) = 'bob@example.com'").get();
  const ticket = createTicket(db, {
    customerId: bob.id,
    subject: 'Bob private issue',
    description: 'Bob description',
  }, 'Bob');

  const aliceSrv = await startCrmServer(db, { id: alice.id, role: 'customer', customerId: alice.id, email: 'alice@example.com' });
  try {
    const ownProfile = await fetch(`${aliceSrv.baseUrl}/api/customers/${alice.id}`);
    assert.equal(ownProfile.status, 200);

    const otherProfile = await fetch(`${aliceSrv.baseUrl}/api/customers/${bob.id}`);
    assert.equal(otherProfile.status, 403);

    const otherTicket = await fetch(`${aliceSrv.baseUrl}/api/support/tickets/${ticket.ticket.id}`);
    assert.equal(otherTicket.status, 403);
  } finally {
    await new Promise(r => aliceSrv.server.close(r));
  }
});
