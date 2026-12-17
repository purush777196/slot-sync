# SlotSync Automated Testing Guide

SlotSync uses Node.js's built-in test runner (`node --test`) and `node:assert/strict` (with Node's native `--experimental-test-coverage` V8 coverage reporter) to validate business logic, REST APIs, authentication/RBAC guards, SQLite constraints, frontend helper scripts, and cross-dashboard workflows without requiring extra third-party test frameworks.

---

## 1. Prerequisites & Setup

- **Node.js v22+** (built-in `node:test`, `node:vm`, native `fetch`, and `--experimental-test-coverage`).
- Project dependencies installed via `npm install` (`express`, `better-sqlite3`).

---

## 2. Test Commands (`package.json`)

| Script | Scope |
| :--- | :--- |
| `npm test` | Runs all unit, domain, integration, security, and cross-dashboard workflow tests |
| `npm run test:unit` | Runs fast unit & frontend helper tests under `tests/unit/` |
| `npm run test:integration` | Runs REST API, cross-dashboard workflow, and lifecycle integration tests under `tests/integration/`, `tests/workflows/`, and `tests/integration.test.js` |
| `npm run test:security` | Runs authentication, authorization, CSRF/SQLi/rate-limit regression, and SQLite integrity tests (`tests/security/`, `tests/auth.test.js`) |
| `npm run test:coverage` | Runs the complete test suite with V8 code coverage excluding `tests/**` |

---

## 3. Directory Architecture

```text
tests/
├── helpers/
│   ├── testAuth.js              # Seeded role users, cookie/CSRF helpers, HTTP JSON wrapper
│   ├── testDatabase.js          # Isolated :memory: / temp SQLite database initializers
│   ├── testFactories.js         # Deterministic provider, service, appointment & customer factories
│   └── testServer.js            # Isolated Express server factory mounting all routers against test DB
├── unit/
│   ├── analyticsStatistics.test.js
│   ├── currencyBilling.test.js
│   ├── frontendHelpers.test.js
│   ├── slotEngine.test.js
│   └── validators.test.js
├── integration/
│   ├── admin.test.js
│   ├── appointments.test.js
│   ├── notificationsBillingCrm.test.js
│   ├── providers.test.js
│   └── reception.test.js
├── security/
│   ├── databaseIntegrity.test.js
│   └── securityRegressions.test.js
├── workflows/
│   └── crossDashboardWorkflows.test.js
├── analytics.test.js
├── auth.test.js
├── crm.test.js
├── finance.test.js
└── integration.test.js
```

---

## 4. Database Isolation Strategy

- Unit, integration, security, database integrity, and workflow suites use `createIsolatedTestDb()` (`tests/helpers/testDatabase.js`), creating fresh `:memory:` SQLite instances (or isolated OS temp files when testing reopen persistence) initialized with `ensureCoreSchema`, `ensureFinanceSchema`, `ensureCrmSchema`, and `ensureAuthSchema`.
- Production `slotsync.db` is never truncated, reset, or dirtied during test execution.
- `tests/integration.test.js` exercises `server.js` directly with unique run-tagged identifiers (`e2e<timestamp>`) and rolls back/deletes only its own test rows inside a transactional `finally` block.

---

## 5. Testing Strategies & Limitations

- **Unit Strategy:** Validates pure validators, interval overlap calculations, minor-unit integer currency/tax/discount math, CSV formula neutralization, statistical/forecasting math, CRM segmentation evaluators, and vanilla JS auth/API helpers inside a Node `vm` sandbox.
- **Integration Strategy:** Spins up ephemeral Express listeners (`app.listen(0)`) wired with CSRF, rate limiters, session cookies, and RBAC middleware, asserting HTTP status codes, JSON responses, and underlying SQLite state.
- **Browser UI Limitation:** Full live-browser DOM clicking and Chart.js canvas rendering require a browser engine and remain unverified automatically; pure JS frontend permission/session/API helpers are verified under Node `vm`.
