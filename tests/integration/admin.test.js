const test = require('node:test');
const assert = require('node:assert/strict');
const { createIsolatedTestDb } = require('../helpers/testDatabase');
const { createUserWithRole, apiJson } = require('../helpers/testAuth');
const { startTestServer } = require('../helpers/testServer');
const { futureDate, createAppointment } = require('../helpers/testFactories');

test('Admin endpoints manage providers, services, appointments, settings, users, roles & last-admin safeguard', async () => {
  const { db, cleanup } = createIsolatedTestDb();
  const srv = await startTestServer(db);
  try {
    const admin = createUserWithRole(db, 'ADMIN');
    const receptionist = createUserWithRole(db, 'RECEPTIONIST');
    const staffTarget = createUserWithRole(db, 'CUSTOMER');
    const date = futureDate(6);
    const appt = createAppointment(db, { provider_id: 1, service_id: 1, date, time_slot: '11:00' });

    // Non-admin blocked from /api/admin/*
    assert.equal((await apiJson(srv.baseUrl, '/api/admin/kpis', { user: receptionist })).status, 403);
    assert.equal((await apiJson(srv.baseUrl, '/api/admin/users', { user: receptionist })).status, 403);

    // 1. Provider create/update/toggle
    const pCreate = await apiJson(srv.baseUrl, '/api/admin/providers', {
      method: 'POST',
      user: admin,
      body: { name: 'Dr. Admin Created', specialty: 'Neurology', start_hour: '08:00', end_hour: '16:00', slot_duration: 30 },
    });
    assert.equal(pCreate.status, 201);
    const newProvId = pCreate.data.provider.id;
    assert.equal((await apiJson(srv.baseUrl, `/api/admin/providers/${newProvId}/toggle`, { method: 'PATCH', user: admin, body: {} })).data.provider.active, 0);

    // 2. Service create/delete
    const sCreate = await apiJson(srv.baseUrl, '/api/admin/services', {
      method: 'POST',
      user: admin,
      body: { name: 'Laser Consult', duration_minutes: 25, price: 199.5 },
    });
    assert.equal(sCreate.status, 201);
    assert.equal((await apiJson(srv.baseUrl, `/api/admin/services/${sCreate.data.service.id}`, { method: 'DELETE', user: admin })).status, 200);

    // 3. Appointment search & status override
    const aSearch = await apiJson(srv.baseUrl, `/api/admin/appointments?search=${appt.booking_code}`, { user: admin });
    assert.equal(aSearch.status, 200);
    assert.equal(aSearch.data.appointments.length, 1);

    const aStatus = await apiJson(srv.baseUrl, `/api/admin/appointments/${appt.id}/status`, {
      method: 'PATCH',
      user: admin,
      body: { status: 'No-Show' },
    });
    assert.equal(aStatus.status, 200);
    assert.equal(aStatus.data.appointment.status, 'No-Show');

    // 4. Clinic KPIs, settings, audit logs, backup
    assert.equal((await apiJson(srv.baseUrl, '/api/admin/kpis?range=all', { user: admin })).status, 200);
    assert.equal((await apiJson(srv.baseUrl, '/api/admin/settings', {
      method: 'PUT',
      user: admin,
      body: { business_name: 'SlotSync Pro Clinic', timezone: 'UTC', max_advance_days: 60 },
    })).status, 200);
    assert.ok((await apiJson(srv.baseUrl, '/api/admin/audit-logs?limit=10', { user: admin })).data.logs.length >= 3);
    assert.equal((await apiJson(srv.baseUrl, '/api/admin/backup', { user: admin })).status, 200);

    // 5. User role & status management + last-admin protection
    assert.equal((await apiJson(srv.baseUrl, `/api/admin/users/${admin.id}/role`, {
      method: 'PATCH',
      user: admin,
      body: { role: 'CUSTOMER' },
    })).status, 409);

    assert.equal((await apiJson(srv.baseUrl, `/api/admin/users/${admin.id}/status`, {
      method: 'PATCH',
      user: admin,
      body: { status: 'inactive' },
    })).status, 409);

    assert.equal((await apiJson(srv.baseUrl, `/api/admin/users/${staffTarget.id}/role`, {
      method: 'PATCH',
      user: admin,
      body: { role: 'FINANCE_MANAGER' },
    })).status, 200);

    assert.equal((await apiJson(srv.baseUrl, `/api/admin/users/${staffTarget.id}/status`, {
      method: 'PATCH',
      user: admin,
      body: { status: 'inactive' },
    })).status, 200);

    // Deactivated user's active session is invalidated
    assert.equal((await apiJson(srv.baseUrl, '/api/auth/me', { user: staffTarget })).status, 401);
  } finally {
    await srv.close();
    cleanup();
  }
});
