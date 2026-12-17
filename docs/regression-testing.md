# SlotSync Regression Testing & Defect Resolution Log

This document records defects uncovered during integration and regression verification along with the implemented fixes and automated regression coverage added to prevent recurrence.

---

## 1. Regression Defects Fixed & Covered

| Defect | Root Cause | Fix Applied | Regression Test Coverage |
| :--- | :--- | :--- | :--- |
| **Reception Queue Transition 404** | `public/js/reception.js` sent `PATCH /api/appointments/:id/queue` instead of `/api/reception/appointments/:id/queue` | Corrected URL in `public/js/reception.js` | `tests/integration/reception.test.js`, `tests/integration.test.js` |
| **Reception Completion Desync** | `PATCH /api/reception/appointments/:id/queue` left `appointments.status` as `'Confirmed'` when `queue_status` became `'Completed'` | Synced `status = 'Completed'` atomically in `routes/reception.routes.js` and blocked queue changes on cancelled bookings | `tests/integration/reception.test.js`, `tests/workflows/crossDashboardWorkflows.test.js` |
| **Walk-In Slot Overlap Bug** | `routes/reception.routes.js` passed service/appointment durations as interval end values into `slotsOverlap(startA, endA, startB, endB)` | Converted intervals using `timeToMinutes` (`[startMin, endMin)`) | `tests/integration/reception.test.js`, `tests/integration.test.js` |
| **Provider Blocked Slots Preview Only** | `public/js/provider.js` used a static `timeOffData` array instead of SQLite `blocked_slots` and ignored `user.providerId` scoping on init | Implemented `GET/POST/DELETE /api/provider/:id/blocked-slots` and auto-scoped provider dropdown to `user.providerId` | `tests/integration/providers.test.js`, `tests/integration.test.js` |
| **Waitlist & Reception Legacy Mock Scripts** | `waitlist.html` and `reception.html` contained conflicting `MOCK_DATA` inline scripts & duplicate modal DOM | Stripped inline mock scripts, added `POST /api/notifications/waitlist` & `.../promote`, wired live forms | `tests/integration/reception.test.js`, `tests/integration/notificationsBillingCrm.test.js` |
| **Client-Side CSRF Missing in Re-Login Test** | Re-login with active `slotsync_sid` cookie requires matching `X-CSRF-Token` header per `csrfProtection` | Updated session rotation check in `tests/auth.test.js` to send `X-CSRF-Token` | `tests/auth.test.js`, `tests/security/securityRegressions.test.js` |

---

## 2. Security Regression Controls Tested

- **SQL Injection Prevention:** Parameterized `better-sqlite3` queries tested against `' OR '1'='1'; DROP TABLE appointments;--` payloads in login, lookup, CRM search, and admin search (`tests/security/securityRegressions.test.js`).
- **CSRF Protection:** Cookie-authenticated mutating requests without `X-CSRF-Token` return HTTP `403`.
- **Rate Limiting & Payload Caps:** Exceeding `AUTH_RATE_LIMIT_MAX` returns `429 Too Many Requests` with `Retry-After`; >1 MB payloads return `413`; malformed JSON returns `400`.
- **Cookie & Credential Hygiene:** `slotsync_sid` sets `HttpOnly` and `SameSite=Lax`; neither `password_hash` nor session secrets are returned in JSON API payloads.
- **CSV Formula Injection Neutralization:** All CSV exporters prefix `=`, `+`, `-`, `@`, `\t`, `\r` cells cleanly (`tests/unit/currencyBilling.test.js`, `tests/integration/providers.test.js`).
