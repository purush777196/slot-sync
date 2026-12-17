# SlotSync Business Analytics & Intelligence Dashboard

The **Business Analytics & Intelligence Dashboard** (`public/analytics.html`) extends SlotSync with executive KPIs, appointment demand analytics, provider utilization tracking, service performance comparisons, privacy-safe customer intelligence, operational bottleneck metrics, statistical demand forecasting, and formula-safe CSV/printable reporting.

---

## Dashboard Features

- **Dashboard Foundation (`public/analytics.html`, `public/css/analytics.css`)**
  - Collapsible responsive sidebar navigation with section anchors and direct links to all existing SlotSync dashboards (`index.html`, `provider.html`, `reception.html`, `admin.html`, `waitlist.html`).
  - Breadcrumb header, light/dark theme persistence (`localStorage` key `slotsync-theme`), live `/api/health` status badge, and global refresh/print controls.
  - Global filters for preset or custom date ranges (`7d`, `30d`, `90d`, `MTD`, custom `startDate`/`endDate`), granularity (`day`, `week`, `month`), provider, and service.
  - Consistent loading, empty, and error states powered by `window.SlotSyncUI` and `window.SlotSyncToast`.
- **Business Overview KPIs (`public/js/analytics/overview.js`)**
  - Total appointments, today's appointments, confirmed, completed, cancelled, and no-show counts, unique customers, active providers, average scheduled duration, completion/cancellation rates, period-over-period growth, and estimated appointment revenue (distinct from unavailable collected payments).
- **Appointment Analytics (`public/js/analytics/appointments.js`)**
  - Interactive Chart.js visualizations (with native SVG fallback when offline) for daily/weekly/monthly trends + 7-period moving average, status distribution doughnut chart, peak booking hours, busiest weekdays, upcoming 14-day distribution, and a weekday × hour demand heatmap.
- **Provider Performance (`public/js/analytics/providers.js`)**
  - Comparison charts and searchable/sortable table covering appointment counts, completion & cancellation rates, capacity utilization, estimated revenue, and average scheduled duration.
- **Service Performance (`public/js/analytics/services.js`)**
  - Most popular vs least booked services, share of bookings, weighted average duration, estimated revenue, popularity doughnut chart, and multi-series demand trends.
- **Customer Intelligence (`public/js/analytics/customers.js`)**
  - Privacy-safe aggregate metrics using normalized `client_email` identifiers (no raw emails/names returned): unique customers, new vs returning customers, repeat booking rate, retention rate, frequency segmentation (`One-Time`, `Occasional (2-3)`, `Frequent (4+)`), and aggregate estimated lifetime value.
- **Operational Analytics (`public/js/analytics/operations.js`)**
  - Cancellation and no-show rates, parsed cancellation reasons, waitlist demand and promotion rates, queue status distribution, slot availability utilization, blocked-slot impact (lost hours/slots), daily workload comparison, and explicit `Unavailable` reporting where check-in/session timestamps are absent.
- **Forecasting & Business Insights (`public/js/analytics/forecasting.js`)**
  - Statistical 7-day and 30-day demand estimates, provider workload projections, and automated insight cards (high-demand services, cancellation warnings, low-utilization provider alerts, peak-hour demand, and waitlist pressure).
- **Advanced Reporting (`public/js/analytics/reports.js`)**
  - Formula-injection-safe CSV downloads (`summary`, `providers`, `services`, `appointments`) and print-optimized management reports (`@media print`).

---

## Access Permissions & Authorization

All endpoints under `/api/analytics/*` are protected by `middleware/analyticsAuth.js` (`requireAnalyticsAccess`):

1. **Default / Missing Auth Infrastructure (`401 Unauthorized`)**: Because SlotSync does not yet ship user login/session authentication, all `/api/analytics/*` endpoints **fail closed** by default and return `401 Unauthorized` so sensitive business and customer metrics are inaccessible until authorization is configured.
2. **Upstream Role-Based Auth (`req.user`)**: When an upstream auth middleware attaches `req.user`, access is granted only if `req.user.role` is `'admin'` or `'analytics'` (or `req.user.permissions` includes `'analytics:read'`). Other roles receive `403 Forbidden`.
3. **Server Bearer Token (`ANALYTICS_API_TOKEN`)**: When `ANALYTICS_API_TOKEN` is explicitly set in the server environment, requests carrying a matching `Authorization: Bearer <token>` header (verified via constant-time SHA-256 comparison) are authorized. Invalid tokens receive `403 Forbidden`.

---

## Backend API Endpoints (`/api/analytics`)

All endpoints accept validated, bounded query parameters:
- `startDate` (`YYYY-MM-DD`, defaults to 29 days prior to `endDate`)
- `endDate` (`YYYY-MM-DD`, defaults to today UTC; max span `366` days)
- `providerId` (optional positive integer)
- `serviceId` (optional positive integer)
- `groupBy` (`day` | `week` | `month`, defaults to `day`)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/analytics/overview` | Business overview KPIs and previous-period growth comparison |
| `GET` | `/api/analytics/appointment-trends` | Daily/weekly/monthly trends, 7-period moving average, and upcoming 14-day distribution |
| `GET` | `/api/analytics/status-distribution` | Appointment counts and percentage share across statuses |
| `GET` | `/api/analytics/providers` | Provider performance, utilization, revenue, and filtering/sorting (`search`, `sortBy`, `sortOrder`) |
| `GET` | `/api/analytics/services` | Service popularity, revenue, average duration, and demand trends |
| `GET` | `/api/analytics/customers` | Privacy-safe aggregate customer retention, segmentation, and CLV estimates |
| `GET` | `/api/analytics/peak-hours` | Peak booking hours, busiest weekdays, and weekday × hour heatmap |
| `GET` | `/api/analytics/utilization` | Capacity utilization, queue distribution, blocked-slot impact, and daily workload |
| `GET` | `/api/analytics/cancellations` | Cancellation & no-show counts, rates, trends, and parsed cancellation reasons |
| `GET` | `/api/analytics/waitlist` | Waitlist demand, priority breakdown, and promotion rate |
| `GET` | `/api/analytics/forecast` | Statistical 7-day and 30-day demand estimates and provider workload projections |
| `GET` | `/api/analytics/insights` | Automated business insight cards |
| `GET` | `/api/analytics/export` | Formula-safe CSV export (`reportType=summary\|providers\|services\|appointments`) |

---

## Metric Definitions

- **Estimated Appointment Revenue**: Sum of `services.price` for `Confirmed` and `Completed` appointments in the selected window (`Cancelled` and `No-Show` excluded). Broken out into `completedEstimatedValue` (`Completed` only) and `projectedConfirmedValue` (`Confirmed` only).
- **Actual Collected Payments**: Explicitly reported as `unavailable` because no payment ledger/transaction table exists in SlotSync.
- **Provider Utilization (%)**:
  - `availableWorkingMinutes = max(0, dayCount - blockedDays) * (end_hour - start_hour in minutes)` for active providers.
  - `bookedMinutes = SUM(COALESCE(services.duration_minutes, providers.slot_duration))` for `Confirmed` and `Completed` appointments.
  - `utilizationPct = min(100, round((bookedMinutes / availableWorkingMinutes) * 100, 1))`.
- **Period-over-Period Growth (%)**: Compares `[startDate, endDate]` against the immediately preceding window of identical length (`dayCount`). Returns `null` when the prior period had `0` bookings and the current period has `> 0`.
- **Unavailable Operational Timestamps**: `actualSessionDuration` and `averageWaitingTime` are returned with `available: false` and `status: "unavailable"` because check-in and session start/end timestamps are not stored in `appointments`.

---

## Forecast Methodology

`services/analytics/forecasting.service.js` computes lightweight statistical estimates without external AI services:
1. Fetches up to 60 trailing days of non-cancelled daily booking counts ending on `endDate`.
2. Computes trailing 7-day and 14-day simple moving averages (`utils/analytics/statistics.js`), damped ordinary least squares trend slope, and per-weekday seasonality multipliers.
3. Projects daily bookings for the next **7 days** and **30 days**, tagging all outputs with `isEstimate: true`.
4. Flags `insufficientHistoricalData: true` when fewer than `7` active booking days exist in the historical window.

---

## Setup, Usage, and Testing

1. Start SlotSync:
   ```bash
   npm start
   ```
2. (Optional) To enable admin Bearer-token access for testing or local review, start with `ANALYTICS_API_TOKEN`:
   - PowerShell: `$env:ANALYTICS_API_TOKEN="your-secret-token"; npm start`
   - Bash: `ANALYTICS_API_TOKEN="your-secret-token" npm start`
3. Open `http://localhost:3000/analytics.html` in a browser.
4. Run focused analytics tests:
   ```bash
   npm test
   ```
