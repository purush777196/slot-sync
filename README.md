# SlotSync

**SlotSync** is a full-stack smart appointment booking and clinic operations platform built with Node.js, Express, SQLite (`better-sqlite3`), and vanilla HTML/CSS/JavaScript. It provides dedicated, role-oriented portals for clients, providers, receptionists, administrators, and waitlist/notification coordinators—all backed by a unified SQLite database and modular REST API.

---

## Main Features

- **Client Portal (`public/index.html`)**
  - Browse active providers with search and specialty filtering.
  - View real-time available time slots factoring in provider working hours, slot durations, buffer minutes, service lengths, existing bookings, and blocked dates.
  - Book appointments with automatic double-booking prevention and unique `SS-XXXX` booking confirmation codes.
  - Look up existing appointments by booking code or email, reschedule confirmed appointments, cancel bookings with optional reasons, and join provider waitlists.
- **Provider Dashboard (`public/provider.html`)**
  - Inspect a 7-day agenda strip, daily KPIs (bookings, slot utilization, estimated revenue, 7-day pipeline), and slot capacity previews.
  - Filter appointment rosters by date, appointment status, queue status, or client search (`name`, `email`, or booking code).
  - Configure provider schedule hours, slot duration, and buffer minutes, update queue/appointment statuses, save session notes, inspect the provider waitlist, and export rosters to CSV.
- **Reception & Queue Desk (`public/reception.html`)**
  - View a multi-provider daily schedule across the clinic.
  - Advance patients sequentially through the check-in queue (`Expected` -> `Waiting` -> `In-Session` -> `Completed`).
  - Quick-book walk-in appointments with automatic active provider assignment or preferred provider selection.
- **Admin & Analytics (`public/admin.html`)**
  - Track clinic-wide KPIs (totals, completion rate, cancellation rate, completed revenue, peak booking hour) across `7d`, `30d`, and `all` time windows.
  - View per-provider utilization/revenue breakdowns and hourly booking distribution charts.
  - Create, edit, and activate/deactivate providers; create and remove services; update clinic settings (`business_name`, `timezone`, `max_advance_days`); review audit logs; export filtered appointments to CSV; and download full JSON database backups.
- **Waitlist & Alerts Hub (`public/waitlist.html`)**
  - Sort and filter waitlist entries by priority (`High` / `Normal`) or requested date, and toggle entry priorities.
  - Review notification outbox logs (`Confirmation`, `Reminder`, `Cancellation`, `Waitlist`), sync missing lifecycle notifications, log new notifications, and trigger batch 24-hour appointment reminders.
- **Business Analytics & Intelligence Dashboard (`public/analytics.html`)**
  - Role-gated executive dashboard with responsive sidebar navigation, breadcrumbs, custom date-range/provider/service filters, and interactive Chart.js visualizations (with offline SVG fallback).
  - Covers business overview KPIs (distinguishing estimated service revenue from unavailable collected payments), appointment trends & demand heatmaps, capacity-based provider utilization, service performance, privacy-safe customer intelligence, operational health, statistical 7d/30d demand forecasts, automated business insights, printable management reports, and formula-safe CSV exports.
  - Detailed guide: [docs/analytics-dashboard.md](docs/analytics-dashboard.md).
- **Finance, Billing & Payments Dashboard (`public/finance.html`)**
  - Role-gated financial workspace storing monetary amounts in integer minor units (cents) across 13 idempotent SQLite tables.
  - Covers financial overview KPIs (distinguishing collected payments, invoiced amounts, and estimated appointment revenue), appointment/custom invoicing with tax & coupons, manual payment ledger recording (rejecting sensitive card/CVV credentials), refund workflows, expense tracking, provider commission rules & settlements, daily closing reconciliation, financial Chart.js charts, P&L statements, formula-safe CSV exports, and immutable audit logs.
  - Documentation: [docs/finance-dashboard.md](docs/finance-dashboard.md), [docs/finance-api.md](docs/finance-api.md), and [docs/finance-database-schema.md](docs/finance-database-schema.md).
- **Customer Relationship Management (`public/customers.html`)**
  - Staff-gated CRM workspace integrated with existing appointments, notifications, and finance ledgers across 15 idempotent SQLite tables.
  - Covers customer overview KPIs, directory with search/filters/pagination, profile & consent management, automatic/manual segmentation, post-appointment feedback moderation, support tickets (with protected internal staff notes), follow-up tasks, communication logs, CRM analytics, rule-based recommendations, unified activity timelines, and formula-safe CSV import/export.
  - Documentation: [docs/crm-dashboard.md](docs/crm-dashboard.md), [docs/crm-api.md](docs/crm-api.md), [docs/crm-database-schema.md](docs/crm-database-schema.md), and [docs/customer-management-workflows.md](docs/customer-management-workflows.md).
- **Authentication, Role-Based Access Control & Security (`public/login.html`, `public/register.html`)**
  - Centralized server-side cookie session authentication (`slotsync_sid` HttpOnly signed cookie + `slotsync_csrf` synchronizer token), salted `crypto.scryptSync` password hashing, password strength enforcement, login attempt tracking, temporary account lockout, and session rotation/revocation.
  - 7 RBAC roles (`CUSTOMER`, `PROVIDER`, `RECEPTIONIST`, `ADMIN`, `ANALYTICS_MANAGER`, `FINANCE_MANAGER`, `CRM_MANAGER`) guarding dashboards and REST endpoints, with customer/provider ownership checks, Admin User & Security Audit administration in `public/admin.html`, HTTP security headers/CSP, restricted CORS, and rate limiting.
  - Documentation: [docs/authentication.md](docs/authentication.md), [docs/security-architecture.md](docs/security-architecture.md), [docs/role-permission-matrix.md](docs/role-permission-matrix.md), and [docs/auth-api.md](docs/auth-api.md).
- **Shared Navigation & Theme Support**
  - Persistent light/dark theme toggle (`localStorage`) and a live API/SQLite health indicator polling `/api/health`.

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| **Runtime** | Node.js (CommonJS) |
| **Backend Framework** | Express (`^4.21.2`) |
| **Database** | SQLite via `better-sqlite3` (`^13.2.0`, WAL mode, foreign keys enabled) |
| **Frontend** | Vanilla HTML5, CSS3, and ES6+ JavaScript (Fetch API, Chart.js via CDN with SVG fallback) |

---

## Project Architecture

SlotSync runs as a **single monolithic Express application** (`server.js`) that serves both the backend REST API and the static frontend portals:

```text
Browser (public/*.html + public/js/*.js)
   │
   │  HTTP / JSON (same-origin Fetch via public/js/api.js)
   ▼
Express Server (server.js)
   ├── Security Pipeline (securityHeaders, restrictedCors, 1mb limits, attachSessionUser, csrfProtection)
   ├── Static & Dashboard Guard ──► public/ (8 portals + 5 auth pages + CSS/JS assets)
   ├── Request Logger & Health Check (/api/health)
   ├── Modular Routers (routes/*.routes.js)
   │      ├── /api/auth          ──► auth.routes.js (register, login, logout, me, sessions)
   │      ├── /api/admin         ──► security.routes.js & admin.routes.js (ADMIN-gated)
   │      ├── /api               ──► client.routes.js (public browse/slots + authenticated bookings)
   │      ├── /api/provider      ──► provider.routes.js (PROVIDER/ADMIN + providerId guard)
   │      ├── /api/reception     ──► reception.routes.js (RECEPTIONIST/ADMIN)
   │      ├── /api/notifications ──► notifications.routes.js (RECEPTIONIST/CRM_MANAGER/ADMIN)
   │      ├── /api/analytics     ──► analytics.routes.js (ANALYTICS_MANAGER/ADMIN)
   │      ├── /api/finance       ──► finance.routes.js (FINANCE_MANAGER/ADMIN)
   │      ├── /api/crm           ──► crm.routes.js (staff-gated)
   │      ├── /api/customers, /api/support, /api/feedback (ownership/staff-gated)
   │      └── /api/waitlist      ──► waitlist.routes.js (scaffold)
   ├── Services (services/auth/*, services/analytics/*, services/finance/*, services/crm/*)
   ├── Shared Utilities
   │      ├── utils/slotEngine.js   (slot generation & interval overlap checks)
   │      ├── utils/validators.js   (date, time, email, numeric & enum validation)
   │      ├── utils/analytics/*     (dateRange, statistics, percentage, csvExport)
   │      ├── utils/finance/*       (currency, invoiceNumber, tax, discount, validation)
   │      └── utils/crm/*           (validation, segmentationRules, stats, import, ref)
   ├── Middleware (auth, role, permission, security, rateLimit, analyticsAuth, financeAuth, crmAuth, errorHandler)
   └── SQLite Database (database.js ──► slotsync.db)
```

---

## Prerequisites

- **Node.js** (v18+ LTS or newer recommended)
- **npm** (bundled with Node.js)

> **Note:** `better-sqlite3` uses prebuilt native binaries on most platforms; if your environment compiles from source during install, standard C++ build tools (`python3`, `make`, C++ compiler) may be required.

---

## Installation Instructions

1. Clone the repository and navigate into the project root:

   ```bash
   git clone <repository-url>
   cd slot-sync
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

---

## Environment Configuration

SlotSync uses sensible built-in defaults for local development (see [.env.example](.env.example) for a full template):

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port the Express server listens on (defined in `server.js`) |
| `NODE_ENV` | `development` | Set to `production` to enforce HTTPS `Secure` cookies, HSTS, and mandatory `SESSION_SECRET` |
| `SESSION_SECRET` | _(ephemeral in dev)_ | Secret (>=16 chars) used to HMAC-sign session cookies; **required in production** |
| `SESSION_TTL_HOURS` | `12` | Server-side session lifetime in hours |
| `MAX_FAILED_LOGIN_ATTEMPTS` | `5` | Consecutive login failures before temporary lockout |
| `ACCOUNT_LOCKOUT_MINUTES` | `15` | Account lockout duration in minutes |
| `AUTH_RATE_LIMIT_MAX` | `30` | Maximum `/api/auth/*` requests per 15-minute window per client |
| `ADMIN_RATE_LIMIT_MAX` | `120` | Maximum `/api/admin/*` security requests per 5-minute window per client |
| `CORS_ALLOWED_ORIGINS` | _(empty)_ | Comma-separated external origins allowed by CORS (`''` = same-origin only) |
| `PASSWORD_RESET_DELIVERY_ENABLED` | `false` | Keeps `/api/auth/forgot-password` and `/api/auth/reset-password` disabled (`503`) until a verified mail/SMS channel is connected |
| `ADMIN_BOOTSTRAP_EMAIL` | _(unset)_ | Optional initial admin email provisioned at startup when no active `ADMIN` user exists (requires `ADMIN_BOOTSTRAP_PASSWORD`) |
| `ANALYTICS_API_TOKEN` | _(unset)_ | Optional Bearer token for `/api/analytics/*` automated scripts alongside session RBAC |
| `FINANCE_API_TOKEN` | _(unset)_ | Optional Bearer token for `/api/finance/*` automated scripts alongside session RBAC |
| `CRM_API_TOKEN` | _(unset)_ | Optional Bearer token for `/api/crm/*` automated scripts alongside session RBAC |

To run on a custom port:

- **macOS / Linux (bash/zsh):**
  ```bash
  PORT=4000 npm start
  ```
- **Windows (PowerShell):**
  ```powershell
  $env:PORT=4000; npm start
  ```

The SQLite database path is fixed to `slotsync.db` in the project root (`database.js`).

---

## Frontend and Backend Startup Commands

Both the REST API and all frontend portals are served from the same Express process (`server.js`). There is no separate frontend build step or separate dev server.

Start the application:

```bash
npm start
```

This runs `node server.js` and logs:

```text
SQLite connected: .../slotsync.db
SlotSync server running at http://localhost:3000
```

Once running, open any portal in your browser (protected portals redirect unauthenticated visitors to `/login.html`):

- **Sign In / Register:** `http://localhost:3000/login.html` / `http://localhost:3000/register.html`
- **Client Portal:** `http://localhost:3000/` (or `http://localhost:3000/index.html`)
- **Provider Dashboard:** `http://localhost:3000/provider.html`
- **Reception & Queue Desk:** `http://localhost:3000/reception.html`
- **Admin & Analytics:** `http://localhost:3000/admin.html`
- **Business Analytics & Intelligence:** `http://localhost:3000/analytics.html`
- **Finance, Billing & Payments:** `http://localhost:3000/finance.html`
- **Customer Relationship Management (CRM):** `http://localhost:3000/customers.html`
- **Waitlist & Alerts Hub:** `http://localhost:3000/waitlist.html`
- **API Health Check:** `http://localhost:3000/api/health`

---

## Database Setup

Database initialization and seeding happen **automatically on server startup** when `server.js` loads `database.js`:

1. Opens or creates `slotsync.db` with `PRAGMA journal_mode = WAL` and `PRAGMA foreign_keys = ON`.
2. Creates all tables and indexes if they do not exist:
   - `providers` — Provider profiles, hours, slot duration, buffer minutes, and active status
   - `services` — Available services with duration and price
   - `appointments` — Bookings with unique `booking_code`, `status` (`Confirmed`, `Completed`, `Cancelled`, `No-Show`), `queue_status` (`Expected`, `Waiting`, `In-Session`, `Completed`), and partial unique index `idx_unique_active_slot` preventing double-booking of non-cancelled slots
   - `blocked_slots` — Provider time-off dates
   - `waitlist` — Provider waitlist requests with priority (`Normal`, `High`) and status (`Waiting`, `Promoted`, `Removed`)
   - `notifications` — Outbox log (`Confirmation`, `Reminder`, `Cancellation`, `Waitlist`)
   - `audit_logs` — Administrative action history
   - `clinic_settings` — Singleton clinic configuration row (`id = 1`, defaults to `SlotSync Clinic`, `America/New_York`, `30` max advance days)
3. Runs idempotent seeders (`seedCoreData()` and `seedOperationalData()`) when tables are empty:
   - **4 providers** (`Dr. Sarah Chen`, `Dr. Marcus Johnson`, `Dr. Emily Rodriguez`, `Dr. James Park`)
   - **4 services** (`Initial Consultation`, `Follow-Up Visit`, `Detailed Review`, `Express Checkup`)
   - **8 sample appointments** across today and tomorrow
   - **3 waitlist entries** and **4 sample notifications**

### Resetting the Database

To reset the database to a clean seeded state, stop the server, delete the SQLite files (`slotsync.db`, `slotsync.db-shm`, `slotsync.db-wal`), and start the server again with `npm start`.

---

## Available API Endpoints

All API routes return JSON (except CSV export endpoints) and return `{ error, code }` on errors.

### Authentication (`/api/auth`) & Admin Security (`/api/admin`)

Cookie-authenticated mutating endpoints require the `X-CSRF-Token` header matching the `slotsync_csrf` cookie. See [docs/auth-api.md](docs/auth-api.md) and [docs/role-permission-matrix.md](docs/role-permission-matrix.md) for full details.

| Area | Endpoints |
| --- | --- |
| **Auth Lifecycle** | `POST /api/auth/register` (CUSTOMER only), `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` |
| **Credentials & Sessions** | `POST /api/auth/change-password`, `POST /api/auth/forgot-password` (`503` until delivery configured), `POST /api/auth/reset-password`, `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:id` |
| **User & Security Admin (`ADMIN`)** | `GET /api/admin/users`, `GET /api/admin/users/:id`, `PATCH /api/admin/users/:id/role`, `PATCH /api/admin/users/:id/status`, `POST /api/admin/users/:id/revoke-sessions`, `GET /api/admin/security/audit-logs`, `GET /api/admin/security/overview` |

### Health

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Check database connectivity, server uptime, timestamp, and table record counts |

### Client Portal (`/api`)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/providers` | List active providers (optional query: `specialty`, `search`) |
| `GET` | `/api/services` | List all services |
| `GET` | `/api/providers/:id/slots` | Get base time slots for a provider on `date` (`YYYY-MM-DD`) |
| `GET` | `/api/slots` | Get available slots with buffer, blocked-date, and optional `serviceId` overlap checks (`providerId`, `date`, optional `serviceId`) |
| `POST` | `/api/client/waitlist` | Add a client to a provider's waitlist (`provider_id`, `client_name`, `client_email`, `requested_date`, optional `priority`) |
| `POST` | `/api/appointments` | Create a new appointment, generate `SS-XXXX` booking code, and log a confirmation notification |
| `GET` | `/api/appointments/lookup` | Look up appointments by `code` or `email` |
| `GET` | `/api/appointments/:id` | Get appointment details by ID |
| `PATCH` | `/api/appointments/:id/reschedule` | Reschedule a confirmed appointment to a new `date` and `time_slot` |
| `PATCH` / `PUT` | `/api/appointments/:id/cancel` | Cancel a confirmed appointment with an optional `reason` |

### Provider Dashboard (`/api/provider`)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/provider/:id/waitlist` | List waitlist entries for a provider (optional query: `date`, `status`) |
| `GET` | `/api/provider/:id/slot-preview` | Preview open/booked slot capacity and booking summaries (optional query: `date`, `serviceId`) |
| `GET` | `/api/provider/:id/week-summary` | Get a 7-day summary of booking counts and blocked dates (optional query: `startDate`) |
| `GET` | `/api/provider/:id/stats` | Get daily appointment counts, utilization percentage, estimated revenue, and 7-day pipeline (optional query: `date`) |
| `PATCH` | `/api/provider/:id/schedule` | Update provider `start_hour`, `end_hour`, `slot_duration`, and `buffer_minutes` |
| `GET` | `/api/provider/:id/export` | Export provider appointment roster as a CSV download (optional query: `date`, `status`) |
| `GET` | `/api/provider/appointments` | List filterable provider appointments (`providerId` required; optional `date`, `status`, `queueStatus`, `search`) |
| `PATCH` | `/api/provider/appointments/:id/queue-status` | Update queue status (`Expected`, `Waiting`/`Checked In`, `In-Session`/`In Session`, `Completed`/`Done`) |
| `PATCH` | `/api/provider/appointments/:id/notes` | Save session notes for an appointment (max 1000 characters) |
| `PATCH` | `/api/provider/appointments/:id/status` | Mark a confirmed appointment as `Completed` or `Cancelled` |
| `GET` | `/api/provider/:id/schedule` | Get a provider's schedule for a specific `date` (`YYYY-MM-DD`) |

### Reception & Queue Desk (`/api/reception`)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/reception/schedule` | Get multi-provider schedule for a required `date` (`YYYY-MM-DD`) |
| `PATCH` | `/api/reception/appointments/:id/queue` | Advance queue status (`Expected` -> `Waiting` -> `In-Session` -> `Completed`) |
| `POST` | `/api/reception/walk-in` | Quick-book a walk-in appointment with automatic active provider assignment or preferred `provider_id` |

### Admin & Analytics (`/api/admin`)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/admin/kpis` | Fetch clinic KPIs, completion/cancellation rates, revenue, and peak hour (optional query: `range=7d\|30d\|all`) |
| `GET` | `/api/admin/providers` | List all providers with today's active appointment count |
| `POST` | `/api/admin/providers` | Create a new provider |
| `PUT` | `/api/admin/providers/:id` | Update provider details |
| `PATCH` | `/api/admin/providers/:id/toggle` | Toggle or explicitly set provider `active` status |
| `GET` | `/api/admin/services` | List all services with appointment counts |
| `POST` | `/api/admin/services` | Create a new service |
| `DELETE` | `/api/admin/services/:id` | Delete a service |
| `GET` | `/api/admin/analytics/providers` | Get per-provider booking counts, revenue, and utilization (optional query: `range=7d\|30d\|all`) |
| `GET` | `/api/admin/analytics/hourly` | Get booking distribution grouped by hour (optional query: `range=7d\|30d\|all`) |
| `GET` | `/api/admin/export/csv` | Export filtered appointments as CSV (`range`, `from`, `to`, `providerId`, `status`) |
| `GET` | `/api/admin/audit-logs` | Fetch recent audit log entries (optional query: `limit` up to 100, `entityType`) |
| `GET` | `/api/admin/settings` | Fetch clinic settings |
| `PUT` | `/api/admin/settings` | Update clinic settings (`business_name`, `timezone`, `max_advance_days`) |
| `GET` | `/api/admin/backup` | Download a full JSON snapshot of all SQLite tables |

### Notifications & Waitlist Priority (`/api/notifications`)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/notifications` | List notification logs (optional query: `type`, `status`, `date`; syncs missing lifecycle events) |
| `POST` | `/api/notifications` | Log a notification record (`recipient`, `type`, `message`, optional `status`, `appointment_id`) |
| `POST` | `/api/notifications/sync` | Idempotently log missing `Confirmation` and `Cancellation` notifications |
| `POST` | `/api/notifications/send-reminders` | Send batch 24-hour reminders for confirmed appointments (optional `targetDate`) |
| `GET` | `/api/notifications/waitlist-priority` | List waitlist entries sorted/filtered by priority (`sort=priority\|date\|newest`, `priority=all\|High\|Normal`) |
| `PATCH` | `/api/notifications/waitlist-priority/:id` | Set or toggle a waitlist entry's priority (`Normal` / `High`) |

> **Note on `/api/waitlist`:** `routes/waitlist.routes.js` is mounted at `/api/waitlist` in `server.js` as a placeholder router module and currently has no active route handlers implemented. Waitlist enrollment is handled by `POST /api/client/waitlist`, provider waitlist retrieval by `GET /api/provider/:id/waitlist`, and waitlist priority management by `/api/notifications/waitlist-priority`.

### Business Analytics & Intelligence (`/api/analytics`)

All endpoints enforce authenticated admin/analytics authorization (`middleware/analyticsAuth.js`) and support bounded query parameters (`startDate`, `endDate`, `providerId`, `serviceId`, `groupBy`). See [docs/analytics-dashboard.md](docs/analytics-dashboard.md) for full schemas and definitions.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/analytics/overview` | Business overview KPIs and period-over-period growth |
| `GET` | `/api/analytics/appointment-trends` | Daily/weekly/monthly trends, moving averages, and upcoming distribution |
| `GET` | `/api/analytics/status-distribution` | Appointment status counts and percentages |
| `GET` | `/api/analytics/providers` | Provider utilization, completion/cancellation rates, and revenue |
| `GET` | `/api/analytics/services` | Service popularity, revenue, duration, and demand trends |
| `GET` | `/api/analytics/customers` | Privacy-safe customer retention, segmentation, and CLV estimates |
| `GET` | `/api/analytics/peak-hours` | Peak hours, busiest weekdays, and demand heatmap |
| `GET` | `/api/analytics/utilization` | Operational efficiency, queue states, blocked-slot impact, and workload |
| `GET` | `/api/analytics/cancellations` | Cancellation & no-show trends and reasons |
| `GET` | `/api/analytics/waitlist` | Waitlist demand, priorities, and promotion rate |
| `GET` | `/api/analytics/forecast` | Statistical 7-day & 30-day demand estimates and provider workload |
| `GET` | `/api/analytics/insights` | Automated business insight cards |
| `GET` | `/api/analytics/export` | Formula-safe CSV export (`reportType=summary\|providers\|services\|appointments`) |

### Finance, Billing & Payments (`/api/finance`)

All endpoints enforce authenticated admin/finance authorization (`middleware/financeAuth.js`). See [docs/finance-api.md](docs/finance-api.md) for full query parameters and payload specifications.

| Area | Endpoints |
| --- | --- |
| **Overview & Analytics** | `GET /api/finance/overview`, `GET /api/finance/trends`, `GET /api/finance/analytics`, `GET /api/finance/billable-appointments` |
| **Invoices** | `GET/POST /api/finance/invoices`, `GET/PATCH /api/finance/invoices/:id`, `POST /api/finance/invoices/:id/void` |
| **Payments** | `GET/POST /api/finance/payments`, `GET /api/finance/payments/:id` |
| **Refunds** | `GET/POST /api/finance/refunds`, `PATCH /api/finance/refunds/:id/status` |
| **Expenses** | `GET/POST /api/finance/expenses`, `PATCH /api/finance/expenses/:id`, `POST /api/finance/expenses/:id/void`, `GET /api/finance/expenses/export`, `GET/POST /api/finance/expense-categories` |
| **Commissions** | `GET /api/finance/commissions`, `GET /api/finance/commissions/providers/:id`, `POST /api/finance/commissions/rules`, `POST /api/finance/commissions/settlements` |
| **Coupons** | `GET/POST /api/finance/coupons`, `PATCH /api/finance/coupons/:id`, `POST /api/finance/coupons/validate` |
| **Reports & Audit** | `GET /api/finance/reports`, `GET /api/finance/reports/profit-loss`, `GET /api/finance/reports/export`, `GET/POST /api/finance/reconciliation`, `GET /api/finance/audit-logs` |

### Customer Relationship Management (`/api/crm`, `/api/customers`, `/api/support`, `/api/feedback`)

Staff endpoints (`/api/crm/*`) enforce `requireCrmStaff`, and portal endpoints enforce `requireCustomerOrStaff` with record-ownership checks (`middleware/crmAuth.js`). See [docs/crm-api.md](docs/crm-api.md) for full details.

| Area | Endpoints |
| --- | --- |
| **Overview & Profiles** | `GET /api/crm/overview`, `GET/POST /api/crm/customers`, `GET/PATCH /api/crm/customers/:id`, `POST /api/crm/customers/:id/archive`, `POST /api/crm/customers/:id/restore` |
| **History & Prefs** | `GET /api/crm/customers/:id/appointments`, `GET /api/crm/customers/:id/timeline`, `GET/PATCH /api/crm/customers/:id/preferences` |
| **Segmentation** | `GET/POST /api/crm/segments`, `PATCH /api/crm/segments/:id`, `GET /api/crm/segments/:id/customers` |
| **Feedback & Support** | `GET/POST /api/crm/feedback`, `PATCH /api/crm/feedback/:id/status`, `POST /api/crm/feedback/:id/respond`, `GET/POST /api/crm/tickets`, `GET /api/crm/tickets/:id`, `PATCH /api/crm/tickets/:id/status`, `POST /api/crm/tickets/:id/messages`, `PATCH /api/crm/tickets/:id/assign` |
| **Follow-Ups, Notes & Comms** | `GET/POST /api/crm/followups`, `PATCH /api/crm/followups/:id`, `POST /api/crm/followups/:id/complete`, `GET/POST /api/crm/customers/:id/notes`, `PATCH /api/crm/customers/:id/notes/:noteId`, `GET/POST /api/crm/tags`, `GET/POST /api/crm/communications` |
| **Analytics & Import/Export** | `GET /api/crm/analytics`, `GET /api/crm/recommendations`, `POST /api/crm/recommendations/dismiss`, `GET /api/crm/export`, `GET /api/crm/import/template`, `GET /api/crm/import/history`, `POST /api/crm/import/preview`, `POST /api/crm/import/execute` |
| **Customer-Owned Portal** | `GET/PATCH /api/customers/:id`, `GET/POST /api/support/tickets`, `GET/POST /api/feedback` |

---

## Testing Instructions

Run the complete automated test suite (Node built-in test runner):

```bash
npm test
```

Additional targeted test and coverage scripts:

```bash
npm run test:unit          # Unit & frontend helper tests (tests/unit/)
npm run test:integration   # API, cross-dashboard workflow & E2E suites
npm run test:security      # Auth, RBAC, security regression & DB integrity suites
npm run test:coverage      # Full suite with V8 code coverage (excludes tests/**)
```

See [docs/testing-guide.md](docs/testing-guide.md) and [docs/test-coverage-report.md](docs/test-coverage-report.md) for testing architecture, database isolation details, and coverage results.

You can also verify the running server manually:

1. Start the server:
   ```bash
   npm start
   ```

2. Verify the health endpoint and core API responses:
   - **macOS / Linux:**
     ```bash
     curl http://localhost:3000/api/health
     curl http://localhost:3000/api/providers
     curl http://localhost:3000/api/services
     ```
   - **Windows (PowerShell):**
     ```powershell
     Invoke-RestMethod http://localhost:3000/api/health
     Invoke-RestMethod http://localhost:3000/api/providers
     Invoke-RestMethod http://localhost:3000/api/services
     ```

3. Open each portal (`index.html`, `provider.html`, `reception.html`, `admin.html`, `waitlist.html`) in a browser and confirm the top navigation badge reports **API Online** and interactive actions succeed without console or network errors.

---

## Project Folder Structure

```text
slot-sync/
├── docs/
│   ├── analytics-dashboard.md   # Business Analytics & Intelligence documentation
│   ├── auth-api.md              # Authentication & Security Admin REST API reference
│   ├── authentication.md        # Authentication workflows, password policy & limitations
│   ├── crm-api.md               # CRM REST API endpoint reference
│   ├── crm-dashboard.md         # CRM dashboard guide & segmentation rules
│   ├── crm-database-schema.md   # CRM SQLite schema & relationships
│   ├── customer-management-workflows.md # CRM operational & privacy workflows
│   ├── dashboard-integration-report.md  # Cross-dashboard integration verification report
│   ├── finance-api.md           # Finance REST API endpoint reference
│   ├── finance-dashboard.md     # Finance dashboard guide & calculation rules
│   ├── finance-database-schema.md # Finance SQLite schema & constraints
│   ├── regression-testing.md    # Regression defect fixes & security verification log
│   ├── role-permission-matrix.md # RBAC roles, permissions & portal access matrix
│   ├── security-architecture.md # Security headers, CSRF, sessions & RBAC architecture
│   ├── test-coverage-report.md  # Observed V8 line, branch & function coverage report
│   ├── test-scenarios.md        # Unit, integration, security & workflow test scenarios
│   └── testing-guide.md         # Automated testing architecture, isolation & commands
├── middleware/
│   ├── analyticsAuth.js         # Admin/analytics authorization guard
│   ├── auth.middleware.js       # Session resolution, API auth & dashboard guards
│   ├── crmAuth.js               # Role-based CRM & ownership authorization guard
│   ├── errorHandler.js          # AppError class, API 404 handler, SQLite error mapping
│   ├── financeAuth.js           # Role-based finance authorization guard
│   ├── permission.middleware.js # Granular permission middleware
│   ├── rateLimit.middleware.js  # In-memory sliding-window rate limiter
│   ├── role.middleware.js       # Role authorization middleware
│   └── security.middleware.js   # CSP/security headers, restricted CORS, CSRF & open-redirect safety
├── public/
│   ├── css/
│   │   ├── analytics.css        # Business Analytics dashboard & print styles
│   │   ├── auth.css             # Authentication & Access Denied page styles
│   │   ├── customers.css        # CRM Management dashboard styles
│   │   ├── finance.css          # Finance dashboard & print statement styles
│   │   └── style.css            # Shared layout, component, and light/dark theme styles
│   ├── js/
│   │   ├── analytics/           # Modular Business Analytics frontend scripts (12 files)
│   │   ├── auth/                # Modular Auth UI, CSRF/session & RBAC nav helpers (5 files)
│   │   ├── crm/                 # Modular CRM frontend scripts (19 files)
│   │   ├── finance/             # Modular Finance frontend scripts (15 files)
│   │   ├── admin-security.js    # Admin user account & security audit panel logic
│   │   ├── admin.js             # Admin & Analytics portal logic
│   │   ├── api.js               # Fetch wrapper (window.SlotSyncAPI) with CSRF & 10s timeout
│   │   ├── client.js            # Client Portal booking, lookup, and waitlist logic
│   │   ├── mock-data.js         # Client-side reference data
│   │   ├── nav.js               # Shared navbar, theme toggle, role nav links & health badge
│   │   ├── notifications.js     # Waitlist priority & reminder outbox client logic
│   │   ├── provider.js          # Provider Dashboard agenda, stats, and roster logic
│   │   ├── reception.js         # Reception queue transitions and walk-in booking logic
│   │   ├── toast.js             # Toast notification helper
│   │   └── ui-states.js         # Shared UI loading/empty/error state helpers
│   ├── access-denied.html       # Role restriction / Access Denied page
│   ├── admin.html               # Admin & Analytics dashboard
│   ├── analytics.html           # Business Analytics & Intelligence dashboard
│   ├── customers.html           # CRM Management dashboard
│   ├── finance.html             # Finance, Billing & Payments dashboard
│   ├── forgot-password.html     # Password reset request page
│   ├── index.html               # Client Portal (root page)
│   ├── login.html               # User login portal
│   ├── provider.html            # Provider Dashboard
│   ├── reception.html           # Reception & Queue Desk
│   ├── register.html            # Customer registration page
│   ├── reset-password.html      # Tokenized password reset page
│   └── waitlist.html            # Waitlist & Alerts Hub
├── routes/
│   ├── admin.routes.js          # /api/admin clinic management endpoints
│   ├── analytics.routes.js      # /api/analytics endpoints
│   ├── auth.routes.js           # /api/auth endpoints
│   ├── client.routes.js         # /api client booking & slot endpoints
│   ├── crm.routes.js            # /api/crm staff management endpoints
│   ├── customer.routes.js       # /api/customers ownership-guarded endpoints
│   ├── feedback.routes.js       # /api/feedback endpoints
│   ├── finance.routes.js        # /api/finance endpoints
│   ├── notifications.routes.js  # /api/notifications & waitlist priority endpoints
│   ├── provider.routes.js       # /api/provider endpoints
│   ├── reception.routes.js      # /api/reception endpoints
│   ├── security.routes.js       # /api/admin user & security audit endpoints
│   ├── support.routes.js        # /api/support ownership-guarded ticket endpoints
│   └── waitlist.routes.js       # /api/waitlist router scaffold
├── services/
│   ├── analytics/               # Modular backend analytics calculation & reporting services
│   ├── auth/                    # Auth schema, password, session, RBAC, account & audit services
│   ├── crm/                     # Modular CRM services (profiles, segments, support, import/export)
│   └── finance/                 # Modular backend finance, billing, ledger & reporting services
├── tests/
│   ├── helpers/                 # Isolated DB, server, auth & data factory test helpers
│   ├── integration/             # API integration tests (appointments, providers, reception, admin, billing/CRM)
│   ├── security/                # Security regression & SQLite integrity/rollback tests
│   ├── unit/                    # Validators, slot engine, billing math, stats & frontend helper tests
│   ├── workflows/               # End-to-end 7-workflow cross-dashboard lifecycle suite
│   ├── analytics.test.js        # Analytics unit, security, CSV, and API integration tests
│   ├── auth.test.js             # Authentication, RBAC, lockout, CSRF, ownership & SQLi tests
│   ├── crm.test.js              # CRM profiles, permissions, feedback, support & import tests
│   ├── finance.test.js          # Finance calculations, ledger, auth, and API integration tests
│   └── integration.test.js      # Live server E2E integration & regression verification suite
├── utils/
│   ├── analytics/               # Date-range, statistics, percentage, and CSV export helpers
│   ├── crm/                     # CRM validation, segment rules, stats & import helpers
│   ├── finance/                 # Minor-unit currency, tax, discount, ref, and validation helpers
│   ├── slotEngine.js            # Time conversion, slot generation, overlap detection
│   └── validators.js            # Date, time, email, phone, and input validators
├── .env.example                 # Environment variable configuration template
├── .gitignore
├── database.js                  # SQLite connection, schema creation, and idempotent seeders
├── package.json                 # Package metadata, dependencies, and start script
├── package-lock.json
└── server.js                    # Express app entry point, middleware, and route mounting
```

---

## Contribution Guidelines

1. **Create a feature branch** from `main` for each change or pull request:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. **Follow existing project conventions**:
   - Place API endpoints in the appropriate module under `routes/`.
   - Reuse validation helpers in `utils/validators.js`, slot helpers in `utils/slotEngine.js`, and throw `AppError` from `middleware/errorHandler.js` for operational HTTP errors.
   - Keep database writes atomic using `db.transaction(...)` when modifying multiple tables.
3. **Keep repository artifacts clean**:
   - Do not commit `node_modules/` or generated SQLite files (`*.db`, `*.db-shm`, `*.db-wal`), which are excluded by `.gitignore`.
4. **Verify before opening a PR**:
   - Start the server with `npm start` and manually verify affected API endpoints and frontend portals.
   - Summarize your changes and verification steps clearly in the pull request description.
