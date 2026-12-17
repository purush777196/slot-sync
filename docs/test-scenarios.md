# SlotSync Automated Test Scenarios Catalog

Summary of automated test scenarios organized by test suite.

---

## 1. Unit & Frontend Helper Scenarios (`tests/unit/`)
- **`validators.test.js`:** Calendar date/leap-year validity, date ranges, past-date rejection, 24h time validation, email/phone/UUID/postal code/username/URL/JSON formats, strong password complexity, positive integer & pagination bounds, required field assertions.
- **`slotEngine.test.js`:** Time/minute conversions across day boundaries, base/buffered/service-duration slot generation, short windows, reversed hour rejection, half-open interval `[start, end)` overlap math.
- **`currencyBilling.test.js`:** Integer minor-unit precision (`$19.99 + $0.01 = 2000¢`), basis-point tax calculation, fixed & percentage coupon caps, collision-checked `INV-YYYYMMDD-XXXXXX` uniqueness, OWASP CSV formula injection prefixing.
- **`analyticsStatistics.test.js`:** Mean, moving average, OLS linear trend, safe zero-division/growth rate, analytics filter bounds, CRM rule evaluation (`new`, `returning`, `frequent`, `high_value`, `inactive`, `repeated_cancellations`, `requires_followup`).
- **`frontendHelpers.test.js`:** Role dashboard access matrix (`SlotSyncPermissions`), open-redirect blocking (`SlotSyncAuth.sanitizeLocalRedirect`), CSRF header injection (`SlotSyncAPI`, `SlotSyncAuth`), and `401` login redirection inside a Node `vm` sandbox.

## 2. API & Feature Integration Scenarios (`tests/integration/` & Domain Suites)
- **`appointments.test.js`:** Booking lifecycle, invalid provider/service/past-date/time rejections, blocked-slot conflicts, overlapping multi-duration checks, concurrent booking race (`201` vs `409`), customer lookup ownership, rescheduling, cancellation & immediate slot release.
- **`providers.test.js`:** Provider stats/week-summary/slot-preview, working hours validation, `blocked_slots` CRUD, session notes, queue progression, completion status, cross-provider `403` restriction, formula-safe CSV export.
- **`reception.test.js`:** Schedule filtering, walk-in booking skipping occupied slots, sequential queue check-in/checkout transitions updating `status = 'Completed'`, waitlist creation, duplicate rejection, priority toggle, and slot promotion.
- **`admin.test.js`:** Provider/service catalog management, clinic appointment search & status overrides, KPIs, settings, audit logs, JSON backup, role/status governance, last-admin protection (`409`), non-admin `403` rejection, deactivated session revocation (`401`).
- **`notificationsBillingCrm.test.js`:** Notification outbox logging/sync & 24h reminders, finance expense categories/expenses/coupons/commissions/invoices/payments/refunds/reconciliation/P&L exports, CRM notes/tags/tickets & hidden internal notes, session revocation on password change.
- **`analytics.test.js`, `finance.test.js`, `crm.test.js`, `auth.test.js`:** Deep service & REST API verification for Business Analytics, Finance minor-unit ledger, CRM modules, and Authentication/RBAC.

## 3. Security & Database Integrity Scenarios (`tests/security/`)
- **`securityRegressions.test.js`:** SQLi payloads across auth & search endpoints, HttpOnly/SameSite cookies, zero `password_hash` exposure, CSRF rejection without token, cross-customer/finance/analytics unauthorized denial (`403`), oversized `>1MB` payload `413`, invalid JSON `400`, rate limit `429` + `Retry-After`.
- **`databaseIntegrity.test.js`:** Idempotent re-execution of all schema migrations without losing records, persistence across SQLite close/reopen, foreign key enforcement, CHECK status constraints, partial unique slot index (`WHERE status != 'Cancelled'`), and multi-table transaction rollback atomicity.

## 4. End-to-End Cross-Dashboard Workflows (`tests/workflows/crossDashboardWorkflows.test.js` & `tests/integration.test.js`)
1. Customer registration -> Login -> Appointment booking -> Provider roster visibility.
2. Booking -> Reception check-in -> Queue transitions -> Appointment completion (`status = 'Completed'`).
3. Completed appointment -> Invoice generation -> Payment recording -> Financial P&L report update.
4. Completed appointment -> Feedback submission -> CRM history & timeline -> Analytics KPI reflection.
5. Provider schedule hour update -> Slot generation -> Booking validation.
6. Admin deactivation of user account -> Active session invalidation -> `401` API rejection.
7. Appointment cancellation -> Slot release -> Waitlist promotion into freed slot.
