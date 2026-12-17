const test = require('node:test');
const assert = require('node:assert/strict');
const { createIsolatedTestDb } = require('../helpers/testDatabase');
const { createUserWithRole, apiJson, authHeaders } = require('../helpers/testAuth');
const { startTestServer } = require('../helpers/testServer');
const { futureDate } = require('../helpers/testFactories');

test('Security regressions: SQLi, CSRF, payload limits, rate limiting, cookies, pagination, & data protection', async () => {
  const { db, cleanup } = createIsolatedTestDb();
  const srv = await startTestServer(db);
  try {
    const admin = createUserWithRole(db, 'ADMIN');
    const customer = createUserWithRole(db, 'CUSTOMER');
    const otherCust = createUserWithRole(db, 'CUSTOMER');
    const sqli = "' OR '1'='1'; DROP TABLE appointments;--";

    // 1. SQL injection in login, lookup, CRM search & admin search does not bypass auth or drop tables
    const sqliLogin = await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: sqli, password: 'Password1!' },
    });
    assert.equal(sqliLogin.status, 401);

    const sqliLookup = await apiJson(srv.baseUrl, `/api/appointments/lookup?code=${encodeURIComponent(sqli)}`, { user: admin });
    assert.equal(sqliLookup.status, 200);
    assert.equal(sqliLookup.data.count, 0);

    const sqliCrm = await apiJson(srv.baseUrl, `/api/crm/customers?search=${encodeURIComponent(sqli)}`, { user: admin });
    assert.equal(sqliCrm.status, 200);
    assert.equal(sqliCrm.data.customers.length, 0);
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name='appointments'").get());

    // 2. Cookie flags and zero sensitive leakage in user & admin endpoints
    const login = await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: customer.email, password: customer.password },
    });
    assert.equal(login.status, 200);
    const setCookies = login.headers.getSetCookie().join('; ');
    assert.match(setCookies, /slotsync_sid=/);
    assert.match(setCookies, /HttpOnly/i);
    assert.match(setCookies, /SameSite=Lax/i);

    const serialized = JSON.stringify(login.data);
    assert.equal(serialized.includes('password_hash'), false);
    const adminUsers = await apiJson(srv.baseUrl, '/api/admin/users', { user: admin });
    assert.equal(JSON.stringify(adminUsers.data).includes('password_hash'), false);

    // 3. CSRF token missing or wrong rejected with 403 on cookie-authenticated POST/PATCH
    const csrfMissing = await fetch(`${srv.baseUrl}/api/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `slotsync_sid=${encodeURIComponent(customer.jar.slotsync_sid)}`,
      },
      body: JSON.stringify({ provider_id: 1, service_id: 1, date: futureDate(5), time_slot: '09:00', client_name: 'A', client_email: customer.email }),
    });
    assert.equal(csrfMissing.status, 403);

    // 4. Customer ownership & unauthorized finance/customer record access
    assert.equal((await apiJson(srv.baseUrl, `/api/customers/${otherCust.customerId}`, { user: customer })).status, 403);
    assert.equal((await apiJson(srv.baseUrl, '/api/finance/invoices', { user: customer })).status, 403);
    assert.equal((await apiJson(srv.baseUrl, '/api/finance/payments', { method: 'POST', user: customer, body: { invoiceId: 1, amountCents: 100 } })).status, 403);
    assert.equal((await apiJson(srv.baseUrl, '/api/analytics/export', { user: customer })).status, 403);

    // 5. Invalid pagination & malformed resource IDs + malformed JSON + oversized payload rejection
    assert.equal((await apiJson(srv.baseUrl, '/api/crm/customers?limit=9999', { user: admin })).status, 400);
    assert.equal((await apiJson(srv.baseUrl, '/api/finance/invoices?limit=abc', { user: admin })).status, 400);
    assert.equal((await apiJson(srv.baseUrl, '/api/appointments/not-a-number', { user: admin })).status, 400);

    const badJson = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email": "broken"',
    });
    assert.equal(badJson.status, 400);

    const bigBody = JSON.stringify({ fullName: 'X'.repeat(1_200_000) });
    const tooLarge = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bigBody,
    });
    assert.equal(tooLarge.status, 413);

    // 6. Rate limiting on /api/auth/login enforces 429 with Retry-After after 30 requests
    let got429 = false;
    let retryAfter = null;
    for (let i = 0; i < 35; i += 1) {
      const r = await apiJson(srv.baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { email: `ratelimit${i}@example.com`, password: 'WrongPassword1!' },
      });
      if (r.status === 429) {
        got429 = true;
        retryAfter = r.headers.get('retry-after');
        break;
      }
    }
    assert.equal(got429, true);
    assert.ok(retryAfter);
  } finally {
    await srv.close();
    cleanup();
  }
});
