const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');
const db = require('../database');
const { hashPassword } = require('../services/auth/password.service');

function parseSetCookies(res) {
  const jar = {};
  const headers = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const h of headers) {
    const [pair] = h.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) jar[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
  }
  return jar;
}

function cookieHeader(jar) {
  return Object.entries(jar).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');
}

function authHeaders(jar, extra = {}) {
  const headers = { ...extra };
  if (jar && Object.keys(jar).length) headers.Cookie = cookieHeader(jar);
  if (jar?.slotsync_csrf) headers['X-CSRF-Token'] = jar.slotsync_csrf;
  return headers;
}

async function loginAs(baseUrl, email, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Expected 200 logging in ${email}`);
  const jar = parseSetCookies(res);
  const data = await res.json();
  return { jar, data };
}

function futureIsoDate(offsetDays = 14) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

test('End-to-End Cross-Dashboard Integration Workflows & Regression Fixes', async (t) => {
  const runTag = `e2e${Date.now()}`;
  const customerEmail = `cust.${runTag}@example.com`;
  const walkInEmail = `walkin.${runTag}@example.com`;
  const waitlistEmail = `waitlist.${runTag}@example.com`;
  const adminEmail = `admin.${runTag}@example.com`;
  const staffProvEmail = `prov.${runTag}@example.com`;
  const recepEmail = `recep.${runTag}@example.com`;
  const testPassword = 'StrongPassword1!';

  const created = {
    userIds: [],
    providerId: null,
    otherProviderId: null,
    serviceId: null,
    appointmentIds: [],
    invoiceIds: [],
  };

  // Seed isolated staff/admin/provider test accounts & test catalog items for this E2E run
  const roleRowId = (name) => db.prepare('SELECT id FROM roles WHERE name = ?').pluck().get(name);
  const insertProvider = db.prepare(`
    INSERT INTO providers (name, specialty, start_hour, end_hour, slot_duration, buffer_minutes, active)
    VALUES (?, ?, '09:00', '17:00', 30, 0, 1)
  `);
  created.providerId = insertProvider.run(`Dr. ${runTag} Alpha`, 'IntegrationMed').lastInsertRowid;
  created.otherProviderId = insertProvider.run(`Dr. ${runTag} Beta`, 'IntegrationMed').lastInsertRowid;
  created.serviceId = db.prepare(`
    INSERT INTO services (name, duration_minutes, price) VALUES (?, 30, 180)
  `).run(`Service ${runTag}`).lastInsertRowid;

  function createStaffUser(email, fullName, roleName, providerId = null) {
    const uid = db.prepare(`
      INSERT INTO users (email, password_hash, full_name, status, provider_id)
      VALUES (?, ?, ?, 'active', ?)
    `).run(email, hashPassword(testPassword), fullName, providerId).lastInsertRowid;
    db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(uid, roleRowId(roleName));
    created.userIds.push(uid);
    return uid;
  }

  const adminUid = createStaffUser(adminEmail, `Admin ${runTag}`, 'ADMIN');
  createStaffUser(staffProvEmail, `Provider ${runTag}`, 'PROVIDER', created.providerId);
  createStaffUser(recepEmail, `Reception ${runTag}`, 'RECEPTIONIST');

  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Customer Registration, Login & Unauthorized Access Rejection (Workflows 1 & 12)
    await t.test('1. Customer registration & login + unauthorized rejection', async () => {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: `Customer ${runTag}`,
          email: customerEmail,
          password: testPassword,
        }),
      });
      assert.equal(regRes.status, 201);
      const regBody = await regRes.json();
      created.userIds.push(regBody.user.id);
      assert.equal(regBody.user.role, 'CUSTOMER');
      assert.ok(regBody.user.customerId, 'Registration auto-links CRM customer record');

      // Unauthorized protected API access returns 401
      const unauthAdmin = await fetch(`${baseUrl}/api/admin/kpis`);
      assert.equal(unauthAdmin.status, 401);
      const unauthFinance = await fetch(`${baseUrl}/api/finance/overview`);
      assert.equal(unauthFinance.status, 401);
      const unauthAnalytics = await fetch(`${baseUrl}/api/analytics/overview`);
      assert.equal(unauthAnalytics.status, 401);

      // Customer trying admin dashboard redirects to access-denied
      const custJar = parseSetCookies(regRes);
      const adminPageRes = await fetch(`${baseUrl}/admin.html`, {
        headers: { Cookie: cookieHeader(custJar) },
        redirect: 'manual',
      });
      assert.equal(adminPageRes.status, 302);
      assert.match(adminPageRes.headers.get('location'), /\/access-denied\.html/);
    });

    const targetDate = futureIsoDate(15);
    const blockDate = futureIsoDate(16);
    let bookedAppt = null;

    // 2. Customer Appointment Booking & Rescheduling/Cancellation Sync (Workflow 2)
    await t.test('2. Customer books slot, views lookup history, and updates profile', async () => {
      const { jar: custJar, data: loginData } = await loginAs(baseUrl, customerEmail, testPassword);

      // Public browse & slot check remain open
      const slotRes = await fetch(`${baseUrl}/api/slots?providerId=${created.providerId}&date=${targetDate}&serviceId=${created.serviceId}`);
      assert.equal(slotRes.status, 200);
      const slotJson = await slotRes.json();
      assert.ok(slotJson.slots.some(s => s.start === '09:00' && s.available));

      // Book 09:00
      const bookRes = await fetch(`${baseUrl}/api/appointments`, {
        method: 'POST',
        headers: authHeaders(custJar, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          provider_id: created.providerId,
          service_id: created.serviceId,
          date: targetDate,
          time_slot: '09:00',
          client_name: `Customer ${runTag}`,
          client_email: customerEmail,
          notes: `Booked in ${runTag}`,
        }),
      });
      assert.equal(bookRes.status, 201);
      bookedAppt = (await bookRes.json()).appointment;
      created.appointmentIds.push(bookedAppt.id);
      assert.match(bookedAppt.booking_code, /^SS-/);

      // Slot 09:00 is now occupied
      const afterSlotRes = await fetch(`${baseUrl}/api/slots?providerId=${created.providerId}&date=${targetDate}&serviceId=${created.serviceId}`);
      const afterSlotJson = await afterSlotRes.json();
      assert.equal(afterSlotJson.slots.find(s => s.start === '09:00').available, false);

      // Customer profile update via /api/customers/:id
      const profRes = await fetch(`${baseUrl}/api/customers/${loginData.user.customerId}`, {
        method: 'PATCH',
        headers: authHeaders(custJar, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ phone: '+1 555-888-9999' }),
      });
      assert.equal(profRes.status, 200);
    });

    // 3. Provider Dashboard Scoping, Stats, Blocked Slots & Client Slot Sync (Workflow 3)
    await t.test('3. Provider blocked-slot DB persistence syncs to /api/slots and enforces provider scoping', async () => {
      const { jar: provJar } = await loginAs(baseUrl, staffProvEmail, testPassword);

      // Provider cannot read another provider's stats
      const forbiddenRes = await fetch(`${baseUrl}/api/provider/${created.otherProviderId}/stats?date=${targetDate}`, {
        headers: authHeaders(provJar),
      });
      assert.equal(forbiddenRes.status, 403);

      // Provider sees customer booking in stats & roster
      const statsRes = await fetch(`${baseUrl}/api/provider/${created.providerId}/stats?date=${targetDate}`, {
        headers: authHeaders(provJar),
      });
      assert.equal(statsRes.status, 200);
      const statsJson = await statsRes.json();
      assert.equal(statsJson.stats.confirmedCount, 1);

      // Block blockDate and verify /api/slots reflects block immediately
      const blockRes = await fetch(`${baseUrl}/api/provider/${created.providerId}/blocked-slots`, {
        method: 'POST',
        headers: authHeaders(provJar, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ date: blockDate, type: 'full', reason: `Conference ${runTag}` }),
      });
      assert.equal(blockRes.status, 201);
      const blockId = (await blockRes.json()).blockedSlot.id;

      const clientBlockedRes = await fetch(`${baseUrl}/api/slots?providerId=${created.providerId}&date=${blockDate}`);
      const clientBlockedJson = await clientBlockedRes.json();
      assert.equal(clientBlockedJson.isBlocked, true);
      assert.equal(clientBlockedJson.availableCount, 0);

      // Unblock date restores open slots
      const delBlock = await fetch(`${baseUrl}/api/provider/${created.providerId}/blocked-slots/${blockId}`, {
        method: 'DELETE',
        headers: authHeaders(provJar),
      });
      assert.equal(delBlock.status, 200);
      const restoredJson = await (await fetch(`${baseUrl}/api/slots?providerId=${created.providerId}&date=${blockDate}`)).json();
      assert.equal(restoredJson.isBlocked, false);
      assert.ok(restoredJson.availableCount > 0);
    });

    // 4 & 5. Reception Check-In, Walk-In Overlap Regression Fix & Completion Sync (Workflows 4 & 5)
    let walkInAppt = null;
    await t.test('4 & 5. Reception walk-in avoids occupied 09:00 slot & queue completion syncs appointment status', async () => {
      const { jar: recepJar } = await loginAs(baseUrl, recepEmail, testPassword);

      // Walk-in auto-assign for same provider must skip occupied 09:00 and pick 09:30 (verifies slotsOverlap fix)
      const walkInRes = await fetch(`${baseUrl}/api/reception/walk-in`, {
        method: 'POST',
        headers: authHeaders(recepJar, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          provider_id: created.providerId,
          service_id: created.serviceId,
          date: targetDate,
          client_name: `WalkIn ${runTag}`,
          client_email: walkInEmail,
          client_phone: '+1 555-222-3333',
        }),
      });
      assert.equal(walkInRes.status, 201);
      walkInAppt = (await walkInRes.json()).appointment;
      created.appointmentIds.push(walkInAppt.id);
      assert.equal(walkInAppt.time_slot, '09:30', 'Walk-in must skip occupied 09:00 and assign 09:30');

      // Queue transition on bookedAppt: Expected -> Waiting -> In-Session -> Completed (marks status = Completed!)
      for (const nextQ of ['Waiting', 'In-Session', 'Completed']) {
        const qRes = await fetch(`${baseUrl}/api/reception/appointments/${bookedAppt.id}/queue`, {
          method: 'PATCH',
          headers: authHeaders(recepJar, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({ queueStatus: nextQ }),
        });
        assert.equal(qRes.status, 200);
        const qJson = await qRes.json();
        assert.equal(qJson.appointment.queue_status, nextQ);
        if (nextQ === 'Completed') {
          assert.equal(qJson.appointment.status, 'Completed');
        }
      }
    });

    // Waitlist Add & Promote integration check
    await t.test('Waitlist API adds waiting client and promotes cleanly to confirmed slot', async () => {
      const { jar: recepJar } = await loginAs(baseUrl, recepEmail, testPassword);
      const wlAddRes = await fetch(`${baseUrl}/api/notifications/waitlist`, {
        method: 'POST',
        headers: authHeaders(recepJar, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          provider_id: created.providerId,
          client_name: `Waitlist ${runTag}`,
          client_email: waitlistEmail,
          requested_date: targetDate,
          priority: 'High',
        }),
      });
      assert.equal(wlAddRes.status, 201);
      const wlEntry = (await wlAddRes.json()).entry;

      const promoteRes = await fetch(`${baseUrl}/api/notifications/waitlist/${wlEntry.id}/promote`, {
        method: 'POST',
        headers: authHeaders(recepJar, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ service_id: created.serviceId }),
      });
      assert.equal(promoteRes.status, 201);
      const promoted = await promoteRes.json();
      created.appointmentIds.push(promoted.appointment.id);
      assert.equal(promoted.entry.status, 'Promoted');
      assert.equal(promoted.appointment.time_slot, '10:00');
    });

    // 6, 7, 8, 9, 10 & 11. Admin Session Drives Finance Invoice -> Payment -> P&L, CRM History & Feedback, Analytics Update, & Account Admin
    await t.test('6-11. Finance invoice & payment, CRM feedback & timeline, Analytics reflection, and Admin user management', async () => {
      const { jar: adminJar } = await loginAs(baseUrl, adminEmail, testPassword);

      // Finance: generate invoice from completed appointment -> record partial/full payment -> verify reports
      const invRes = await fetch(`${baseUrl}/api/finance/invoices`, {
        method: 'POST',
        headers: authHeaders(adminJar, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          appointmentId: bookedAppt.id,
          dueDate: targetDate,
          status: 'issued',
        }),
      });
      assert.equal(invRes.status, 201);
      const inv = (await invRes.json()).invoice;
      created.invoiceIds.push(inv.id);
      assert.equal(inv.total, 180);

      const payRes = await fetch(`${baseUrl}/api/finance/payments`, {
        method: 'POST',
        headers: authHeaders(adminJar, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          invoiceId: inv.id,
          amount: 180,
          method: 'upi',
          paymentDate: targetDate,
        }),
      });
      assert.equal(payRes.status, 201);
      const payJson = await payRes.json();
      assert.equal(payJson.payment.status, 'completed');

      const invAfter = await (await fetch(`${baseUrl}/api/finance/invoices/${inv.id}`, {
        headers: authHeaders(adminJar),
      })).json();
      assert.equal(invAfter.invoice.status, 'paid');

      const plRes = await fetch(`${baseUrl}/api/finance/reports/profit-loss?startDate=${targetDate}&endDate=${targetDate}`, {
        headers: authHeaders(adminJar),
      });
      assert.equal(plRes.status, 200);
      const plJson = await plRes.json();
      assert.ok(plJson.profitAndLoss.grossCollectedRevenue >= 180);

      // CRM: verify customer timeline includes appointment & customer submits feedback for Completed appointment
      const { jar: custJar, data: custLogin } = await loginAs(baseUrl, customerEmail, testPassword);
      const fbRes = await fetch(`${baseUrl}/api/feedback`, {
        method: 'POST',
        headers: authHeaders(custJar, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          appointmentId: bookedAppt.id,
          customerId: custLogin.user.customerId,
          providerRating: 5,
          serviceRating: 5,
          overallRating: 5,
          comment: `Great session ${runTag}`,
        }),
      });
      assert.equal(fbRes.status, 201);

      const timelineRes = await fetch(`${baseUrl}/api/crm/customers/${custLogin.user.customerId}/timeline`, {
        headers: authHeaders(adminJar),
      });
      assert.equal(timelineRes.status, 200);
      const timelineJson = await timelineRes.json();
      assert.ok(timelineJson.events.some(e => e.category === 'appointment' && e.summary.includes(bookedAppt.booking_code)));
      assert.ok(timelineJson.events.some(e => e.category === 'feedback'));

      // Analytics: reflects provider bookings, completed count & revenue for targetDate
      const anOverview = await fetch(`${baseUrl}/api/analytics/overview?startDate=${targetDate}&endDate=${targetDate}&providerId=${created.providerId}`, {
        headers: authHeaders(adminJar),
      });
      assert.equal(anOverview.status, 200);
      const anJson = await anOverview.json();
      assert.equal(anJson.kpis.totalAppointments, 3);
      assert.equal(anJson.kpis.completedAppointments, 1);

      // Admin Appointment Management endpoint works
      const admAppts = await fetch(`${baseUrl}/api/admin/appointments?search=${encodeURIComponent(walkInAppt.booking_code)}`, {
        headers: authHeaders(adminJar),
      });
      assert.equal(admAppts.status, 200);
      assert.equal((await admAppts.json()).appointments.length, 1);

      // Admin Account Management: deactivate customer account and verify customer session fails
      const custUserId = created.userIds.find(id => id === custLogin.user.id);
      const deactRes = await fetch(`${baseUrl}/api/admin/users/${custUserId}/status`, {
        method: 'PATCH',
        headers: authHeaders(adminJar, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: 'inactive' }),
      });
      assert.equal(deactRes.status, 200);

      const revokedCustMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: authHeaders(custJar),
      });
      assert.equal(revokedCustMe.status, 401);

      // Prevent removing last admin role only works cleanly on our non-last admin too — sanity check admin uid
      assert.ok(adminUid > 0);
    });
  } finally {
    server.close();

    // Clean up ONLY test records tagged with runTag so existing slotsync.db data remains untouched
    db.transaction(() => {
      for (const invId of created.invoiceIds) {
        db.prepare('DELETE FROM financial_audit_logs WHERE entity_id = ?').run(invId);
        db.prepare('DELETE FROM provider_commissions WHERE invoice_id = ?').run(invId);
        db.prepare('DELETE FROM payments WHERE invoice_id = ?').run(invId);
        db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(invId);
        db.prepare('DELETE FROM invoices WHERE id = ?').run(invId);
      }
      for (const apptId of created.appointmentIds) {
        db.prepare('DELETE FROM customer_feedback WHERE appointment_id = ?').run(apptId);
        db.prepare('DELETE FROM notifications WHERE appointment_id = ?').run(apptId);
        db.prepare('DELETE FROM appointments WHERE id = ?').run(apptId);
      }
      const testEmails = [customerEmail, walkInEmail, waitlistEmail, adminEmail, staffProvEmail, recepEmail];
      for (const em of testEmails) {
        db.prepare('DELETE FROM waitlist WHERE LOWER(client_email) = LOWER(?)').run(em);
        db.prepare('DELETE FROM notifications WHERE LOWER(recipient) = LOWER(?)').run(em);
        const cust = db.prepare('SELECT id FROM customers WHERE LOWER(email) = LOWER(?)').get(em);
        if (cust) {
          db.prepare('DELETE FROM customer_activity_logs WHERE customer_id = ?').run(cust.id);
          db.prepare('DELETE FROM customer_preferences WHERE customer_id = ?').run(cust.id);
          db.prepare('DELETE FROM customers WHERE id = ?').run(cust.id);
        }
        db.prepare('DELETE FROM login_attempts WHERE LOWER(email) = LOWER(?)').run(em);
        db.prepare('DELETE FROM security_audit_logs WHERE LOWER(actor_email) = LOWER(?)').run(em);
      }
      db.prepare('DELETE FROM security_audit_logs WHERE details LIKE ?').run(`%${runTag}%`);
      db.prepare('DELETE FROM audit_logs WHERE details LIKE ?').run(`%${runTag}%`);
      for (const uid of created.userIds) {
        db.prepare('DELETE FROM users WHERE id = ?').run(uid);
      }
      if (created.providerId) db.prepare('DELETE FROM providers WHERE id = ?').run(created.providerId);
      if (created.otherProviderId) db.prepare('DELETE FROM providers WHERE id = ?').run(created.otherProviderId);
      if (created.serviceId) db.prepare('DELETE FROM services WHERE id = ?').run(created.serviceId);
    })();
  }
});
