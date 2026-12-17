const test = require('node:test');
const assert = require('node:assert/strict');
const { createIsolatedTestDb } = require('../helpers/testDatabase');
const { createUserWithRole, apiJson } = require('../helpers/testAuth');
const { startTestServer } = require('../helpers/testServer');
const { futureDate, pastDate, createService } = require('../helpers/testFactories');

test('Appointment booking validation, conflicts, blocked slots, cancellation, reschedule & concurrency', async () => {
  const { db, cleanup } = createIsolatedTestDb();
  const srv = await startTestServer(db);
  try {
    const customer = createUserWithRole(db, 'CUSTOMER');
    const otherCust = createUserWithRole(db, 'CUSTOMER');
    const longService = createService(db, { name: 'Deep Session', duration_minutes: 60, price: 250 });
    const targetDate = futureDate(10);
    const secondDate = futureDate(11);
    const blockedDate = futureDate(12);

    // 1. Public provider/service browse & slot preview work without login
    const provList = await apiJson(srv.baseUrl, '/api/providers');
    assert.equal(provList.status, 200);
    const providerId = provList.data.providers[0].id;
    const svcList = await apiJson(srv.baseUrl, '/api/services');
    assert.equal(svcList.status, 200);
    const serviceId = svcList.data.services[0].id;

    // 2. Reject unauthenticated booking, invalid payloads, past dates, bad provider/service/time
    assert.equal((await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      body: { provider_id: providerId, service_id: serviceId, date: targetDate, time_slot: '09:00', client_name: 'A', client_email: customer.email },
    })).status, 401);

    assert.equal((await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: customer,
      body: { provider_id: 99999, service_id: serviceId, date: targetDate, time_slot: '09:00', client_name: 'A', client_email: customer.email },
    })).status, 404);

    assert.equal((await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: customer,
      body: { provider_id: providerId, service_id: 99999, date: targetDate, time_slot: '09:00', client_name: 'A', client_email: customer.email },
    })).status, 404);

    assert.equal((await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: customer,
      body: { provider_id: providerId, service_id: serviceId, date: pastDate(2), time_slot: '09:00', client_name: 'A', client_email: customer.email },
    })).status, 400);

    assert.equal((await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: customer,
      body: { provider_id: providerId, service_id: serviceId, date: targetDate, time_slot: '25:99', client_name: 'A', client_email: customer.email },
    })).status, 400);

    // 3. Blocked date rejection
    db.prepare('INSERT INTO blocked_slots (provider_id, date, reason) VALUES (?, ?, ?)').run(providerId, blockedDate, 'Closed');
    const blockedBook = await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: customer,
      body: { provider_id: providerId, service_id: serviceId, date: blockedDate, time_slot: '09:00', client_name: customer.fullName, client_email: customer.email },
    });
    assert.equal(blockedBook.status, 409);

    // 4. Successful booking + DB state check + notification verification
    const created = await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: customer,
      body: {
        provider_id: providerId,
        service_id: longService.id,
        date: targetDate,
        time_slot: '09:00',
        client_name: customer.fullName,
        client_email: customer.email,
      },
    });
    assert.equal(created.status, 201);
    const appt = created.data.appointment;
    assert.match(appt.booking_code, /^SS-[A-Z0-9]{4}$/);
    const dbRow = db.prepare('SELECT * FROM appointments WHERE id = ?').get(appt.id);
    assert.equal(dbRow.status, 'Confirmed');
    assert.ok(db.prepare("SELECT 1 FROM notifications WHERE appointment_id = ? AND type = 'Confirmation'").get(appt.id));

    // 5. Duplicate & overlapping slot rejection (09:00 and 09:30 overlap 60m booking 09:00-10:00)
    const dup = await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: otherCust,
      body: { provider_id: providerId, service_id: serviceId, date: targetDate, time_slot: '09:00', client_name: otherCust.fullName, client_email: otherCust.email },
    });
    assert.equal(dup.status, 409);

    const overlap = await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: otherCust,
      body: { provider_id: providerId, service_id: serviceId, date: targetDate, time_slot: '09:30', client_name: otherCust.fullName, client_email: otherCust.email },
    });
    assert.equal(overlap.status, 409);

    // 6. Lookup appointment history & enforce ownership
    const hist = await apiJson(srv.baseUrl, `/api/appointments/lookup?email=${encodeURIComponent(customer.email)}`, { user: customer });
    assert.equal(hist.status, 200);
    assert.equal(hist.data.count, 1);
    const stolenHist = await apiJson(srv.baseUrl, `/api/appointments/lookup?email=${encodeURIComponent(customer.email)}`, { user: otherCust });
    assert.equal(stolenHist.status, 403);

    // 7. Concurrent booking race condition -> exactly one succeeds (201) and one gets 409
    const [raceA, raceB] = await Promise.all([
      apiJson(srv.baseUrl, '/api/appointments', {
        method: 'POST',
        user: customer,
        body: { provider_id: providerId, service_id: serviceId, date: secondDate, time_slot: '11:00', client_name: customer.fullName, client_email: customer.email },
      }),
      apiJson(srv.baseUrl, '/api/appointments', {
        method: 'POST',
        user: otherCust,
        body: { provider_id: providerId, service_id: serviceId, date: secondDate, time_slot: '11:00', client_name: otherCust.fullName, client_email: otherCust.email },
      }),
    ]);
    assert.deepEqual([raceA.status, raceB.status].sort(), [201, 409]);

    // 8. Reschedule & Cancel (releasing slot for re-booking)
    const resched = await apiJson(srv.baseUrl, `/api/appointments/${appt.id}/reschedule`, {
      method: 'PATCH',
      user: customer,
      body: { date: secondDate, time_slot: '14:00' },
    });
    assert.equal(resched.status, 200);
    assert.equal(resched.data.appointment.date, secondDate);

    const cancel = await apiJson(srv.baseUrl, `/api/appointments/${appt.id}/cancel`, {
      method: 'PATCH',
      user: customer,
      body: { reason: 'Conflict came up' },
    });
    assert.equal(cancel.status, 200);
    assert.equal(db.prepare('SELECT status FROM appointments WHERE id = ?').pluck().get(appt.id), 'Cancelled');

    // Released slot 14:00 on secondDate is now bookable again
    const rebook = await apiJson(srv.baseUrl, '/api/appointments', {
      method: 'POST',
      user: otherCust,
      body: { provider_id: providerId, service_id: serviceId, date: secondDate, time_slot: '14:00', client_name: otherCust.fullName, client_email: otherCust.email },
    });
    assert.equal(rebook.status, 201);
  } finally {
    await srv.close();
    cleanup();
  }
});
