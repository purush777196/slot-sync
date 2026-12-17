# SlotSync Authentication & Security API Reference

All `/api/auth/*` and `/api/admin/*` security endpoints return consistent JSON responses and require valid CSRF tokens (`X-CSRF-Token` matching `slotsync_csrf` cookie) on cookie-authenticated `POST`, `PATCH`, and `DELETE` requests.

---

## 1. Public & User Authentication Endpoints (`/api/auth`)

### `POST /api/auth/register`
Registers a new `CUSTOMER` account.
- **Rate Limited:** Yes (`AUTH_RATE_LIMIT_MAX` per 15 min)
- **Request Body:**
  ```json
  {
    "fullName": "Alex Taylor",
    "email": "alex@example.com",
    "password": "StrongPassword1!"
  }
  ```
- **Security Rules:** Rejects any supplied privilege attributes (`role`, `roles`, `roleName`, `isAdmin`, `permissions`) with HTTP `403`. Rejects duplicate email (`409`). Enforces password complexity (`400`).
- **Response (`201 Created`):** Sets `slotsync_sid` (HttpOnly) and `slotsync_csrf` cookies and returns `{ user, csrfToken, expiresAt }`.

### `POST /api/auth/login`
Authenticates an existing user, rotates any prior session cookie, sets fresh session cookies, and clears failed login counters.
- **Rate Limited:** Yes
- **Request Body:** `{ "email": "user@example.com", "password": "..." }`
- **Error Codes:** `401` invalid credentials, `403` inactive account, `423` temporarily locked account.
- **Response (`200 OK`):** `{ user, csrfToken, expiresAt }`.

### `POST /api/auth/logout`
Revokes the active session and clears auth cookies.
- **Auth Required:** Cookie or authenticated session (+ `X-CSRF-Token` if cookie auth).
- **Response (`200 OK`):** `{ loggedOut: true }`.

### `GET /api/auth/me`
Returns the currently authenticated user's profile, roles, permissions, linked `providerId` / `customerId`, `defaultDashboard`, and active `csrfToken`.
- **Auth Required:** Yes (`401` if unauthenticated).

### `POST /api/auth/change-password`
Changes the authenticated user's password and revokes **all** active sessions.
- **Auth Required:** Yes (+ `X-CSRF-Token`)
- **Request Body:** `{ "currentPassword": "...", "newPassword": "..." }`
- **Response (`200 OK`):** `{ changed: true, sessionsRevoked: true }`.

### `POST /api/auth/forgot-password` & `POST /api/auth/reset-password`
Tokenized self-service password reset endpoints.
- **Current Status:** Disabled by default (`503 Service Unavailable`) unless `PASSWORD_RESET_DELIVERY_ENABLED=true` is configured with an active verified delivery channel, preventing reset token disclosure.

### `GET /api/auth/sessions`
Lists active (non-revoked, unexpired) sessions for the authenticated user, marking `isCurrent: true` on the active session.

### `DELETE /api/auth/sessions/:id`
Revokes a specific session belonging to the authenticated user. Returns `404` if not found or owned by another user.

---

## 2. Admin Security & User Management Endpoints (`/api/admin`)

All endpoints require an authenticated `ADMIN` account (`requireAuth` + `requireRole(['ADMIN'])`) and are rate limited (`ADMIN_RATE_LIMIT_MAX`).

### `GET /api/admin/users`
Lists user accounts with pagination, search, role, and status filters.
- **Query Params:** `search`, `role`, `status` (`active` | `inactive` | `locked`), `limit` (default 25, max 100), `offset`.
- **Response (`200 OK`):** `{ users: [...], pagination: { total, limit, offset } }`.

### `GET /api/admin/users/:id`
Returns detailed account metadata, active session count, recent `login_attempts` (up to 10), and recent `security_audit_logs` (up to 15) for user `:id`.

### `PATCH /api/admin/users/:id/role`
Replaces the target user's primary role (and optional linked `providerId` when assigning `PROVIDER`).
- **Request Body:** `{ "role": "FINANCE_MANAGER", "providerId": 3 }`
- **Safeguard:** Returns `409 Conflict` if removing `ADMIN` from the last active administrator.

### `PATCH /api/admin/users/:id/status`
Updates account `status` (`active` | `inactive` | `locked`). Revokes active sessions immediately when set to `inactive` or `locked`, and resets `failed_login_count` / `locked_until` when reactivated to `active`.
- **Safeguard:** Returns `409 Conflict` if deactivating/locking the last active administrator.

### `POST /api/admin/users/:id/revoke-sessions`
Force-revokes all active sessions for user `:id`.

### `GET /api/admin/security/audit-logs`
Lists paginated security audit records.
- **Query Params:** `action`, `outcome` (`success` | `failure` | `denied`), `actor`, `limit`, `offset`.

### `GET /api/admin/security/overview`
Returns summary metrics: total users, active users, locked/inactive accounts, active sessions, 24-hour failed logins, and 24-hour denied access events.

---

## 3. Running Security & Auth Tests

```bash
# Run the full test suite (Analytics, Finance, CRM, Auth & Security)
npm test

# Run only authentication & security tests
node --test tests/auth.test.js
```
