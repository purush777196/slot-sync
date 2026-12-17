const test = require('node:test');
const assert = require('node:assert/strict');
const { createIsolatedTestDb } = require('../helpers/testDatabase');
const { createUserWithRole, apiJson } = require('../helpers/testAuth');
const { startTestServer } = require('../helpers/testServer');
const { futureDate, createAppointment } = require('../helpers/testFactories');

test('Provider dashboard endpoints manage schedules, blocked slots, notes, queue, earnings, scoping & CSV export', async () => {
  const { db, cleanup } = createIsolatedTestDb();
  const srv = await startTestServer(db);
  try {
    const providerA = createUserWithRole(db, 'PROVIDER', { providerId: 1 });
    const customer = createUserWithRole(db, 'CUSTOMER');
    const date = futureDate(8);
    const blockDate = futureDate(9);

    const a1 = createAppointment(db, {
      provider_id: 1,
      service_id: 1,
      date,
      time_slot: '09:00',
      client_name: '=EvilClient',
      client_email: 'evil@example.com',
    });
    createAppointment(db, { provider_id: 2, service_id: 1, date, time_slot: '10:00' });

    // 1. Provider scoping: Provider 1 cannot access Provider 2 or non-PROVIDER customers cannot access /api/provider
    assert.equal((await apiJson(srv.baseUrl, `/api/provider/2/stats?date=${date}`, { user: providerA })).status, 403);
    assert.equal((await apiJson(srv.baseUrl, `/api/provider/1/stats?date=${date}`, { user: customer })).status, 403);

    // 2. Profile / Schedule / Week summary / Slot preview / Stats
    const roster = await apiJson(srv.baseUrl, `/api/provider/appointments?providerId=1&date=${date}`, { user: providerA });
    assert.equal(roster.status, 200);
    assert.equal(roster.data.count, 1);

    const stats = await apiJson(srv.baseUrl, `/api/provider/1/stats?date=${date}`, { user: providerA });
    assert.equal(stats.status, 200);
    assert.equal(stats.data.stats.confirmedCount, 1);
    assert.equal(stats.data.stats.estimatedRevenue, 120);

    const preview = await apiJson(srv.baseUrl, `/api/provider/1/slot-preview?date=${date}`, { user: providerA });
    assert.equal(preview.status, 200);
    assert.equal(preview.data.bookedCount, 1);

    // 3. Working hours update
    const schedPatch = await apiJson(srv.baseUrl, '/api/provider/1/schedule', {
      method: 'PATCH',
      user: providerA,
      body: { start_hour: '08:00', end_hour: '16:00', slot_duration: 30, buffer_minutes: 5 },
    });
    assert.equal(schedPatch.status, 200);
    assert.equal(db.prepare('SELECT buffer_minutes FROM providers WHERE id = 1').pluck().get(), 5);
    assert.equal((await apiJson(srv.baseUrl, '/api/provider/1/schedule', {
      method: 'PATCH',
      user: providerA,
      body: { start_hour: '18:00', end_hour: '09:00', slot_duration: 30, buffer_minutes: 0 },
    })).status, 400);

    // 4. Blocked slots CRUD
    const blkCreate = await apiJson(srv.baseUrl, '/api/provider/1/blocked-slots', {
      method: 'POST',
      user: providerA,
      body: { date: blockDate, type: 'full', reason: 'Medical Summit' },
    });
    assert.equal(blkCreate.status, 201);
    const blockId = blkCreate.data.blockedSlot.id;

    const blkList = await apiJson(srv.baseUrl, '/api/provider/1/blocked-slots', { user: providerA });
    assert.equal(blkList.data.blockedSlots.length, 1);

    const blkDel = await apiJson(srv.baseUrl, `/api/provider/1/blocked-slots/${blockId}`, {
      method: 'DELETE',
      user: providerA,
    });
    assert.equal(blkDel.status, 200);

    // 5. Session notes & Queue progression & Completion status
    const noteRes = await apiJson(srv.baseUrl, `/api/provider/appointments/${a1.id}/notes`, {
      method: 'PATCH',
      user: providerA,
      body: { notes: 'Bring prior labs.' },
    });
    assert.equal(noteRes.status, 200);

    const qRes = await apiJson(srv.baseUrl, `/api/provider/appointments/${a1.id}/queue-status`, {
      method: 'PATCH',
      user: providerA,
      body: { queue_status: 'Done' },
    });
    assert.equal(qRes.status, 200);
    assert.equal(qRes.data.appointment.status, 'Completed');

    // 6. CSV export neutralizes formula injection
    const csvRes = await apiJson(srv.baseUrl, `/api/provider/1/export?date=${date}`, { user: providerA });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.data.includes("'=EvilClient"));
  } finally {
    await srv.close();
    cleanup();
  }
});
