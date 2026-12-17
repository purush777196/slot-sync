const test = require('node:test');
const assert = require('node:assert/strict');
const { createIsolatedTestDb } = require('../helpers/testDatabase');
const { createUserWithRole, apiJson, parseSetCookies } = require('../helpers/testAuth');
const { startTestServer } = require('../helpers/testServer');
const { futureDate } = require('../helpers/testFactories');

test('Cross-Dashboard Lifecycle Workflows 1 through 7 with DB & API verification', async () => {
  const { db, cleanup } = createIsolatedTestDb();
  const srv = await startTestServer(db);
  try {
    const admin = createUserWithRole(db, 'ADMIN');
    const receptionist = createUserWithRole(db, 'RECEPTIONIST');
    const provider1 = createUserWithRole(db, 'PROVIDER', { providerId: 1 });
    const d1 = futureDate(14);
    const d2 = futureDate(15);

    // Workflow 1: Customer registration -> Login -> Appointment booking -> Provider listing
    const reg = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { fullName: 'Workflow Client', email: 'wf.client@example.com', password: 'StrongPass1!' },
    });
    assert.equal(reg.status, 201);
    const custLogin = await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'wf.client@example.com', password: 'StrongPass1!' },
    });
    assert.equal(custLogin.status, 200);
    const custUser = { jar: custLogin.jar, ...custLogin.data.user };

    const bookRes = await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: custUser,
      body: {
        provider_id: 1,
        service_id: 1,
        date: d1,
        time_slot: '09:00',
        client_name: 'Workflow Client',
        client_email: 'wf.client@example.com',
      },
    });
    assert.equal(bookRes.status, 201);
    const apptId = bookRes.data.appointment.id;

    const provRoster = await apiJson(srv.baseUrl, `/api/provider/appointments?providerId=1&date=${d1}`, { user: provider1 });
    assert.equal(provRoster.data.appointments.some(a => a.id === apptId), true);

    // Workflow 2: Reception check-in -> Queue management -> Appointment completion
    for (const q of ['Waiting', 'In-Session', 'Completed']) {
      const qr = await apiJson(srv.baseUrl, `/api/reception/appointments/${apptId}/queue`, {
        method: 'PATCH',
        user: receptionist,
        body: { queueStatus: q },
      });
      assert.equal(qr.status, 200);
    }
    assert.equal(db.prepare('SELECT status, queue_status FROM appointments WHERE id = ?').get(apptId).status, 'Completed');

    // Workflow 3: Completed appointment -> Invoice -> Payment -> Financial P&L report update
    const inv = await apiJson(srv.baseUrl, '/api/finance/invoices', {
      method: 'POST',
      user: admin,
      body: { appointmentId: apptId, dueDate: d1, status: 'issued' },
    });
    assert.equal(inv.status, 201);
    const invoiceId = inv.data.invoice.id;
    assert.equal(inv.data.invoice.totalCents, 12000);

    const pay = await apiJson(srv.baseUrl, '/api/finance/payments', {
      method: 'POST',
      user: admin,
      body: { invoiceId, amountCents: 12000, method: 'card', paymentDate: d1 },
    });
    assert.equal(pay.status, 201);
    assert.equal(db.prepare('SELECT status FROM invoices WHERE id = ?').pluck().get(invoiceId), 'paid');

    const pnl = await apiJson(srv.baseUrl, `/api/finance/reports/profit-loss?startDate=${d1}&endDate=${d1}`, { user: admin });
    assert.equal(pnl.data.profitAndLoss.grossCollectedRevenue, 120);

    // Workflow 4: Completed appointment -> Feedback -> CRM history & timeline -> Analytics update
    const fb = await apiJson(srv.baseUrl, '/api/feedback', {
      method: 'POST',
      user: custUser,
      body: { appointmentId: apptId, customerId: custUser.customerId, providerRating: 5, serviceRating: 5, overallRating: 5, comment: 'Smooth visit' },
    });
    assert.equal(fb.status, 201);

    const crmHist = await apiJson(srv.baseUrl, `/api/crm/customers/${custUser.customerId}/appointments`, { user: admin });
    assert.equal(crmHist.data.summary.completed, 1);

    const analytics = await apiJson(srv.baseUrl, `/api/analytics/overview?startDate=${d1}&endDate=${d1}&providerId=1`, { user: admin });
    assert.equal(analytics.data.kpis.completedAppointments, 1);

    // Workflow 5: Provider availability update -> Slot generation -> Customer booking validation
    const hrs = await apiJson(srv.baseUrl, '/api/provider/1/schedule', {
      method: 'PATCH',
      user: provider1,
      body: { start_hour: '12:00', end_hour: '15:00', slot_duration: 60, buffer_minutes: 0 },
    });
    assert.equal(hrs.status, 200);
    const avail = await apiJson(srv.baseUrl, `/api/slots?providerId=1&date=${d2}`);
    assert.deepEqual(avail.data.slots.map(s => s.start), ['12:00', '13:00', '14:00']);

    // Workflow 7: Cancellation -> Slot release -> Waitlist promotion
    const secondBooking = await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: custUser,
      body: { provider_id: 1, service_id: 1, date: d2, time_slot: '12:00', client_name: 'Workflow Client', client_email: 'wf.client@example.com' },
    });
    assert.equal(secondBooking.status, 201);

    const wl = await apiJson(srv.baseUrl, '/api/client/waitlist', {
      method: 'POST',
      user: custUser,
      body: { provider_id: 1, client_name: 'Waitlisted Person', client_email: 'waitlisted.p@example.com', requested_date: d2, priority: 'High' },
    });
    assert.equal(wl.status, 201);

    assert.equal((await apiJson(srv.baseUrl, `/api/appointments/${secondBooking.data.appointment.id}/cancel`, {
      method: 'PATCH',
      user: custUser,
      body: { reason: 'Freeing 12:00' },
    })).status, 200);

    const promoted = await apiJson(srv.baseUrl, `/api/notifications/waitlist/${wl.data.entry.id}/promote`, {
      method: 'POST',
      user: receptionist,
      body: { time_slot: '12:00', service_id: 1 },
    });
    assert.equal(promoted.status, 201);
    assert.equal(promoted.data.appointment.time_slot, '12:00');

    // Workflow 6: Admin deactivation -> Session invalidation -> Protected API rejection
    const deact = await apiJson(srv.baseUrl, `/api/admin/users/${custUser.id}/status`, {
      method: 'PATCH',
      user: admin,
      body: { status: 'inactive' },
    });
    assert.equal(deact.status, 200);
    assert.equal((await apiJson(srv.baseUrl, '/api/auth/me', { user: custUser })).status, 401);
  } finally {
    await srv.close();
    cleanup();
  }
});
