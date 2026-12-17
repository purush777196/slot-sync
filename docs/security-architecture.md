# SlotSync Security Architecture

This document describes SlotSync's defense-in-depth security controls covering HTTP transport hardening, session lifecycle, CSRF protection, API authorization, data protection, and audit logging.

---

## 1. Security Middleware Pipeline (`server.js` & `middleware/`)

Requests pass through layers in the following order:
1. **`securityHeaders` (`middleware/security.middleware.js`)**
   - Sets `X-Content-Type-Options: nosniff`
   - Sets `X-Frame-Options: DENY`
   - Sets `Referrer-Policy: strict-origin-when-cross-origin`
   - Sets `X-XSS-Protection: 0`
   - Sets `Permissions-Policy: camera=(), microphone=(), geolocation=()`
   - Enforces Content Security Policy (`default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`)
   - Sets `Strict-Transport-Security` when `NODE_ENV=production`
2. **`restrictedCors` (`middleware/security.middleware.js`)**
   - Allows same-origin requests and origins explicitly listed in `CORS_ALLOWED_ORIGINS`.
   - Rejects disallowed preflight `OPTIONS` requests with HTTP `403`.
3. **Body Size Limits**
   - `express.json({ limit: '1mb' })` and `express.urlencoded({ extended: true, limit: '1mb' })` mitigate oversized payload exhaustion.
4. **Cookie Parser & `attachSessionUser`**
   - Parses `slotsync_sid` and `slotsync_csrf` cookies.
   - Verifies HMAC-SHA256 cookie signatures with `crypto.timingSafeEqual` and checks `user_sessions` (`revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP`) and `users.status = 'active'`.
   - Populates `req.user` (without `password_hash`) and `req.authType = 'cookie'`.
5. **`csrfProtection`**
   - Enforces synchronizer token validation on all mutating HTTP methods (`POST`, `PUT`, `PATCH`, `DELETE`) whenever `req.authType === 'cookie'`.
   - Compares `X-CSRF-Token` header against the persisted `user_sessions.csrf_token` using `crypto.timingSafeEqual`.
   - Returns HTTP `403` (`code: 'CSRF_INVALID'`) on mismatch or missing header.
6. **Rate Limiting (`middleware/rateLimit.middleware.js`)**
   - In-memory sliding-window limiter (`AUTH_RATE_LIMIT_MAX` on `/api/auth/*`, `ADMIN_RATE_LIMIT_MAX` on `/api/admin/*`) emitting standard `Retry-After` and `X-RateLimit-*` headers and returning HTTP `429`.
7. **Dashboard & Route Guards**
   - `createDashboardGuard` validates authenticated session and role membership for every HTML dashboard page before `express.static` serves it.

---

## 2. Session Storage & Secrets (`services/auth/session.service.js`)

- **Signing Key:** `SESSION_SECRET` env var (minimum 16 characters required when `NODE_ENV=production`; ephemeral random 32-byte fallback key generated only in non-production environments).
- **Database Storage:** Only the SHA-256 hash (`session_id_hash`) of the random 32-byte session token is stored in `user_sessions`. Raw tokens never touch disk or logs.
- **Cookies:**
  - `slotsync_sid`: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production.
  - `slotsync_csrf`: readable by same-origin frontend JavaScript (`HttpOnly=false`) to attach `X-CSRF-Token` headers.
- **Session Expiration & Cleanup:** Default TTL is `12` hours (`SESSION_TTL_HOURS`). Expired rows are pruned on session creation (`cleanupExpiredSessions`).

---

## 3. Resource Ownership & Data Privacy

- **Client Endpoints (`routes/client.routes.js`):**
  - Public browsing remains accessible without login: `GET /api/providers`, `GET /api/services`, `GET /api/providers/:id/slots`, `GET /api/slots`, `GET /api/health`.
  - Booking, cancellation, rescheduling, waitlist signup, and appointment lookup (`POST /api/appointments`, `PATCH /api/appointments/:id/*`, `GET /api/appointments`, `POST /api/waitlist`) require authentication (`CUSTOMER` or staff roles). `CUSTOMER` users can view/mutate only appointments matching their own email/customer record.
- **Provider Endpoints (`routes/provider.routes.js`):**
  - `PROVIDER` accounts are restricted to their linked `user.providerId`; attempts to access or modify another provider's ID return HTTP `403`.
- **CRM & Support (`middleware/crmAuth.js`, `services/crm/*`):**
  - `CUSTOMER` users can inspect only their own profile (`crm:customer:read`), own support tickets, and own completed appointments for feedback.
  - Internal staff support notes (`is_internal = 1`) and `customer_notes` require `crm:notes` / staff roles and are stripped from customer responses.
- **CSV Export Protection:** Analytics, Finance, and CRM CSV exporters neutralize leading formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`) to prevent spreadsheet formula injection.
- **SQL Injection Prevention:** All database operations use parameterized `better-sqlite3` prepared statements. Dynamic filters validate sorting/paging inputs through whitelists.
- **Open Redirect Prevention:** `sanitizeRedirectTarget` rejects external URLs, protocol-relative `//`, and backslashes; only same-origin relative paths beginning with a single `/` are permitted.

---

## 4. Database Schema Additions (`services/auth/schema.js`)

Idempotent `ensureAuthSchema(db)` creates and seeds:
- `users` (references optional `providers.id` and `customers.id`)
- `roles` & `permissions` & `role_permissions` & `user_roles`
- `user_sessions`
- `login_attempts`
- `password_reset_tokens`
- `security_audit_logs`

Existing operational data in `slotsync.db` (`appointments`, `providers`, `services`, `invoices`, `customers`, etc.) is preserved across restarts and migrations.

---

## 5. Last-Admin Safeguard & Security Audit Logging

- `services/auth/account.service.js` counts active administrators before applying role changes or account deactivations, returning HTTP `409 Conflict` if an action would leave zero active `ADMIN` users.
- `services/auth/audit.service.js` logs authentication events (`LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGIN_LOCKED`, `LOGOUT`, `USER_REGISTERED`, `PASSWORD_CHANGED`), RBAC changes (`USER_ROLE_UPDATED`, `USER_STATUS_UPDATED`, `USER_SESSIONS_REVOKED`), and authorization denials (`ACCESS_DENIED`) into `security_audit_logs`, filterable by `ADMIN` in the Admin Dashboard.
