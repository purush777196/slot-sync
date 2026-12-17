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
   ├── Static Middleware ──► public/ (8 portals + CSS/JS assets)
   ├── Request Logger & Health Check (/api/health)
   ├── Modular Routers (routes/*.routes.js)
   │      ├── /api               ──► client.routes.js
   │      ├── /api/provider      ──► provider.routes.js
   │      ├── /api/reception     ──► reception.routes.js
   │      ├── /api/admin         ──► admin.routes.js
   │      ├── /api/notifications ──► notifications.routes.js
   │      ├── /api/analytics     ──► analytics.routes.js (admin-gated)
   │      ├── /api/finance       ──► finance.routes.js (finance/admin-gated)
   │      ├── /api/crm           ──► crm.routes.js (staff-gated)
   │      ├── /api/customers, /api/support, /api/feedback (ownership/staff-gated)
   │      └── /api/waitlist      ──► waitlist.routes.js (scaffold)
   ├── Services (services/analytics/*, services/finance/*, services/crm/*)
   ├── Shared Utilities
   │      ├── utils/slotEngine.js   (slot generation & interval overlap checks)
   │      ├── utils/validators.js   (date, time, email, numeric & enum validation)
   │      ├── utils/analytics/*     (dateRange, statistics, percentage, csvExport)
   │      ├── utils/finance/*       (currency, invoiceNumber, tax, discount, validation)
   │      └── utils/crm/*           (validation, segmentationRules, stats, import, ref)
   ├── Middleware (errorHandler.js, analyticsAuth.js, financeAuth.js, crmAuth.js)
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

SlotSync requires **no `.env` file** out of the box. Configuration uses built-in defaults:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port the Express server listens on (defined in `server.js`) |
| `ANALYTICS_API_TOKEN` | _(unset)_ | Optional Bearer token for `/api/analytics/*` when upstream user auth is absent; when unset, analytics endpoints fail closed with `401 Unauthorized` |
| `FINANCE_API_TOKEN` | _(unset)_ | Optional Bearer token for `/api/finance/*` when upstream user auth is absent; when unset, finance endpoints fail closed with `401 Unauthorized` |
| `CRM_API_TOKEN` | _(unset)_ | Optional Bearer token for `/api/crm/*` when upstream user auth is absent; when unset, CRM endpoints fail closed with `401 Unauthorized` |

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

Once running, open any portal in your browser:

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

Run the automated analytics test suite (Node built-in test runner):

```bash
npm test
```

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
│   ├── crm-api.md               # CRM REST API endpoint reference
│   ├── crm-dashboard.md         # CRM dashboard guide & segmentation rules
│   ├── crm-database-schema.md   # CRM SQLite schema & relationships
│   ├── customer-management-workflows.md # CRM operational & privacy workflows
│   ├── finance-api.md           # Finance REST API endpoint reference
│   ├── finance-dashboard.md     # Finance dashboard guide & calculation rules
│   └── finance-database-schema.md # Finance SQLite schema & constraints
├── middleware/
│   ├── analyticsAuth.js         # Admin/analytics authorization guard
│   ├── crmAuth.js               # Role-based CRM & ownership authorization guard
│   ├── errorHandler.js          # AppError class, API 404 handler, SQLite error mapping
│   └── financeAuth.js           # Role-based finance authorization guard
├── public/
│   ├── css/
│   │   ├── analytics.css        # Business Analytics dashboard & print styles
│   │   ├── customers.css        # CRM Management dashboard styles
│   │   ├── finance.css          # Finance dashboard & print statement styles
│   │   └── style.css            # Shared layout, component, and light/dark theme styles
│   ├── js/
│   │   ├── analytics/           # Modular Business Analytics frontend scripts (12 files)
│   │   ├── crm/                 # Modular CRM frontend scripts (19 files)
│   │   ├── finance/             # Modular Finance frontend scripts (15 files)
│   │   ├── admin.js             # Admin & Analytics portal logic
│   │   ├── api.js               # Fetch wrapper (window.SlotSyncAPI) with 10s timeout
│   │   ├── client.js            # Client Portal booking, lookup, and waitlist logic
│   │   ├── mock-data.js         # Client-side reference data
│   │   ├── nav.js               # Shared navbar, theme toggle, and live health badge
│   │   ├── notifications.js     # Waitlist priority & reminder outbox client logic
│   │   ├── provider.js          # Provider Dashboard agenda, stats, and roster logic
│   │   ├── reception.js         # Reception queue transitions and walk-in booking logic
│   │   ├── toast.js             # Toast notification helper
│   │   └── ui-states.js         # Shared UI loading/empty/error state helpers
│   ├── admin.html               # Admin & Analytics dashboard
│   ├── analytics.html           # Business Analytics & Intelligence dashboard
│   ├── customers.html           # CRM Management dashboard
│   ├── finance.html             # Finance, Billing & Payments dashboard
│   ├── index.html               # Client Portal (root page)
│   ├── provider.html            # Provider Dashboard
│   ├── reception.html           # Reception & Queue Desk
│   └── waitlist.html            # Waitlist & Alerts Hub
├── routes/
│   ├── admin.routes.js          # /api/admin endpoints
│   ├── analytics.routes.js      # /api/analytics endpoints
│   ├── client.routes.js         # /api client booking & slot endpoints
│   ├── crm.routes.js            # /api/crm staff management endpoints
│   ├── customer.routes.js       # /api/customers ownership-guarded endpoints
│   ├── feedback.routes.js       # /api/feedback endpoints
│   ├── finance.routes.js        # /api/finance endpoints
│   ├── notifications.routes.js  # /api/notifications & waitlist priority endpoints
│   ├── provider.routes.js       # /api/provider endpoints
│   ├── reception.routes.js      # /api/reception endpoints
│   ├── support.routes.js        # /api/support ownership-guarded ticket endpoints
│   └── waitlist.routes.js       # /api/waitlist router scaffold
├── services/
│   ├── analytics/               # Modular backend analytics calculation & reporting services
│   ├── crm/                     # Modular CRM services (profiles, segments, support, import/export)
│   └── finance/                 # Modular backend finance, billing, ledger & reporting services
├── tests/
│   ├── analytics.test.js        # Analytics unit, security, CSV, and API integration tests
│   ├── crm.test.js              # CRM profiles, permissions, feedback, support & import tests
│   └── finance.test.js          # Finance calculations, ledger, auth, and API integration tests
├── utils/
│   ├── analytics/               # Date-range, statistics, percentage, and CSV export helpers
│   ├── crm/                     # CRM validation, segment rules, stats & import helpers
│   ├── finance/                 # Minor-unit currency, tax, discount, ref, and validation helpers
│   ├── slotEngine.js            # Time conversion, slot generation, overlap detection
│   └── validators.js            # Date, time, email, phone, and input validators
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
