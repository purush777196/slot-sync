const test = require('node:test');
const assert = require('node:assert/strict');
const { createIsolatedTestDb } = require('../helpers/testDatabase');
const { createUserWithRole, apiJson } = require('../helpers/testAuth');
const { startTestServer } = require('../helpers/testServer');
const { futureDate, createAppointment } = require('../helpers/testFactories');

test('Reception and Waitlist workflows handle schedule, walk-ins, queue transitions, and priority promotion', async () => {
  const { db, cleanup } = createIsolatedTestDb();
  const srv = await startTestServer(db);
  try {
    const receptionist = createUserWithRole(db, 'RECEPTIONIST');
    const date = futureDate(5);
    const existing = createAppointment(db, {
      provider_id: 1,
      service_id: 1,
      date,
      time_slot: '09:00',
      client_name: 'Scheduled Patient',
      client_email: 'sched@example.com',
    });

    // 1. Daily schedule retrieval
    const sched = await apiJson(srv.baseUrl, `/api/reception/schedule?date=${date}`, { user: receptionist });
    assert.equal(sched.status, 200);
    assert.equal(sched.data.total, 1);

    // 2. Walk-in avoids booked 09:00 slot on provider 1 and books 09:30
    const walkIn = await apiJson(srv.baseUrl, '/api/reception/walk-in', {
      method: 'POST',
      user: receptionist,
      body: {
        provider_id: 1,
        service_id: 1,
        date,
        client_name: 'Walk-In Guest',
        client_email: 'walkin.guest@example.com',
        client_phone: '+1 555-312-9000',
      },
    });
    assert.equal(walkIn.status, 201);
    assert.equal(walkIn.data.appointment.time_slot, '09:30');
    assert.equal(walkIn.data.appointment.queue_status, 'Waiting');

    // 3. Invalid queue skip rejected; sequential progression Expected->Waiting->In-Session->Completed syncs status
    const badSkip = await apiJson(srv.baseUrl, `/api/reception/appointments/${existing.id}/queue`, {
      method: 'PATCH',
      user: receptionist,
      body: { queueStatus: 'Completed' },
    });
    assert.equal(badSkip.status, 400);

    for (const q of ['Waiting', 'In-Session', 'Completed']) {
      const ok = await apiJson(srv.baseUrl, `/api/reception/appointments/${existing.id}/queue`, {
        method: 'PATCH',
        user: receptionist,
        body: { queueStatus: q },
      });
      assert.equal(ok.status, 200);
    }
    assert.equal(db.prepare('SELECT status FROM appointments WHERE id = ?').pluck().get(existing.id), 'Completed');

    // 4. Waitlist creation, duplicate rejection, priority toggle & promotion
    const wl1 = await apiJson(srv.baseUrl, '/api/notifications/waitlist', {
      method: 'POST',
      user: receptionist,
      body: {
        provider_id: 1,
        client_name: 'Wait Patient',
        client_email: 'waitpatient@example.com',
        requested_date: date,
        priority: 'Normal',
      },
    });
    assert.equal(wl1.status, 201);

    const dupWl = await apiJson(srv.baseUrl, '/api/notifications/waitlist', {
      method: 'POST',
      user: receptionist,
      body: {
        provider_id: 1,
        client_name: 'Wait Patient',
        client_email: 'waitpatient@example.com',
        requested_date: date,
      },
    });
    assert.equal(dupWl.status, 409);

    const togglePri = await apiJson(srv.baseUrl, `/api/notifications/waitlist-priority/${wl1.data.entry.id}`, {
      method: 'PATCH',
      user: receptionist,
      body: {},
    });
    assert.equal(togglePri.status, 200);
    assert.equal(togglePri.data.entry.priority, 'High');

    const promoted = await apiJson(srv.baseUrl, `/api/notifications/waitlist/${wl1.data.entry.id}/promote`, {
      method: 'POST',
      user: receptionist,
      body: { service_id: 1 },
    });
    assert.equal(promoted.status, 201);
    assert.equal(promoted.data.entry.status, 'Promoted');
    assert.equal(promoted.data.appointment.time_slot, '10:00');
  } finally {
    await srv.close();
    cleanup();
  }
});
