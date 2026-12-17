const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createFrontendSandbox({ cookie = '', pathname = '/index.html', fetchImpl } = {}) {
  const windowObj = {
    location: { pathname, href: pathname, search: '' },
    dispatchEvent: () => {},
    addEventListener: () => {},
  };
  const documentObj = {
    cookie,
    readyState: 'complete',
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: () => ({
      className: '',
      id: '',
      style: {},
      textContent: '',
      innerHTML: '',
      dataset: {},
      appendChild: () => {},
      remove: () => {},
      querySelector: () => null,
      addEventListener: () => {},
    }),
  };

  const sandbox = {
    window: windowObj,
    document: documentObj,
    CustomEvent: function CustomEvent(name, init) { return { type: name, detail: init?.detail }; },
    Headers: globalThis.Headers,
    FormData: globalThis.FormData,
    URL,
    URLSearchParams,
    AbortController: globalThis.AbortController,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl || (async () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({}) })),
    console,
  };
  windowObj.window = windowObj;
  windowObj.document = documentObj;
  vm.createContext(sandbox);
  return sandbox;
}

function loadFrontendScript(sandbox, relPath) {
  const code = fs.readFileSync(path.join(__dirname, '..', '..', relPath), 'utf8');
  vm.runInContext(code, sandbox, { filename: relPath });
}

test('Frontend SlotSyncPermissions validates role dashboard access and permission checks', () => {
  const sb = createFrontendSandbox();
  loadFrontendScript(sb, 'public/js/auth/permissions.js');
  const { canAccessDashboard, hasPermission } = sb.window.SlotSyncPermissions;

  assert.equal(canAccessDashboard({ role: 'CUSTOMER', roles: ['CUSTOMER'] }, 'client'), true);
  assert.equal(canAccessDashboard({ role: 'CUSTOMER', roles: ['CUSTOMER'] }, 'admin'), false);
  assert.equal(canAccessDashboard({ role: 'FINANCE_MANAGER', roles: ['FINANCE_MANAGER'] }, 'finance'), true);
  assert.equal(canAccessDashboard({ role: 'ADMIN', roles: ['ADMIN'] }, 'analytics'), true);
  assert.equal(hasPermission({ role: 'CRM_MANAGER', roles: ['CRM_MANAGER'], permissions: ['crm:read'] }, 'crm:read'), true);
  assert.equal(hasPermission({ role: 'CUSTOMER', roles: ['CUSTOMER'], permissions: ['customer:self'] }, 'finance:write'), false);
});

test('Frontend SlotSyncAuth prevents open redirects, reads CSRF cookie, and attaches headers', async () => {
  let capturedHeaders = null;
  const sb = createFrontendSandbox({
    cookie: 'slotsync_csrf=csrf123token; other=1',
    fetchImpl: async (_url, opts) => {
      capturedHeaders = opts.headers;
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ user: { id: 1, role: 'CUSTOMER' } }),
      };
    },
  });
  loadFrontendScript(sb, 'public/js/auth/session.js');

  assert.equal(sb.window.SlotSyncAuth.getCsrfToken(), 'csrf123token');
  assert.equal(sb.window.SlotSyncAuth.sanitizeLocalRedirect('/finance.html?tab=overview'), '/finance.html?tab=overview');
  assert.equal(sb.window.SlotSyncAuth.sanitizeLocalRedirect('https://evil.example/steal'), '/index.html');
  assert.equal(sb.window.SlotSyncAuth.sanitizeLocalRedirect('//evil.example/steal'), '/index.html');

  await sb.window.SlotSyncAuth.requestAuth('/change-password', { method: 'POST', body: { a: 1 } });
  assert.equal(capturedHeaders.get('X-CSRF-Token'), 'csrf123token');
  assert.equal(capturedHeaders.get('Content-Type'), 'application/json');
});

test('Frontend SlotSyncAPI injects X-CSRF-Token and redirects to login on 401', async () => {
  let capturedMethodHeaders = null;
  const sb = createFrontendSandbox({
    cookie: 'slotsync_csrf=abc987',
    pathname: '/provider.html',
    fetchImpl: async (url, opts) => {
      capturedMethodHeaders = opts.headers;
      if (url === '/api/protected') {
        return {
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ error: 'Auth required' }),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ ok: true }),
      };
    },
  });
  loadFrontendScript(sb, 'public/js/api.js');

  await sb.window.SlotSyncAPI.post('/api/appointments', { x: 1 });
  assert.equal(capturedMethodHeaders.get('X-CSRF-Token'), 'abc987');

  await assert.rejects(() => sb.window.SlotSyncAPI.get('/api/protected'), { status: 401 });
  assert.equal(sb.window.location.href, '/login.html?next=%2Fprovider.html');
});
