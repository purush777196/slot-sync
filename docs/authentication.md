# SlotSync Authentication Guide

SlotSync provides centralized cookie-based authentication, strong password hashing, server-side session management, login lockout protection, and role-based dashboard routing across every portal.

---

## 1. Core Authentication Flows

### Registration (`POST /api/auth/register` / `/register.html`)
1. Validates full name, unique email address (`COLLATE NOCASE`), and password complexity.
2. **Privilege escalation protection:** Public registration always assigns the `CUSTOMER` role. Any `role`, `roles`, `roleName`, `isAdmin`, or `permissions` field submitted in the registration payload is rejected with HTTP `403`.
3. Automatically links to an existing `customers` record with matching email or creates a new CRM customer profile (`Created_by = 'SelfRegister'`).
4. Issues a signed HttpOnly session cookie (`slotsync_sid`) and a CSRF token cookie (`slotsync_csrf`), and redirects to `/index.html`.

### Login (`POST /api/auth/login` / `/login.html`)
1. Validates credentials against the salted `scrypt` hash in `users.password_hash` using `crypto.timingSafeEqual`.
2. Checks account `status` (`active`, `inactive`, `locked`) and temporary lockout timestamp (`locked_until`).
3. Tracks every attempt in `login_attempts` (with email, user ID if resolved, IP, outcome, and reason).
4. **Account Lockout:** Repeated failures reaching `MAX_FAILED_LOGIN_ATTEMPTS` (default `5`) set `locked_until` for `ACCOUNT_LOCKOUT_MINUTES` (default `15`) and return HTTP `423 Locked`.
5. **Session Rotation:** On successful login, any previously active session cookie passed in the request is immediately revoked, a new random session ID is persisted to `user_sessions`, cookies are updated, and `users.last_login_at` + `failed_login_count = 0` are recorded.
6. Redirects to the safe `next` parameter (validated against open redirects) or the user's role-specific default dashboard.

### Password Policy (`services/auth/password.service.js`)
Every new password must satisfy:
- Minimum length: **8 characters** (max **128 characters**)
- At least one **uppercase letter** (`A-Z`)
- At least one **lowercase letter** (`a-z`)
- At least one **number** (`0-9`)
- At least one **special character** (`[^A-Za-z0-9]`)

Passwords are hashed with Node.js `crypto.scryptSync` using a 16-byte random salt (`N=16384, r=8, p=1`, 64-byte key). Passwords are never logged or returned by any API.

### Password Change & Session Revocation (`POST /api/auth/change-password`)
- Requires valid current password verification.
- Updates `users.password_hash` and revokes **all** active sessions in `user_sessions` for that user so compromised sessions cannot persist.

### Password Reset (`POST /api/auth/forgot-password` & `POST /api/auth/reset-password`)
- Single-use, SHA-256-hashed expiring reset tokens are implemented in `password_reset_tokens` (`createPasswordResetToken` and `consumePasswordResetToken` in `services/auth/password.service.js`).
- **Important Security Limitation:** Because SlotSync does not ship with a configured outbound SMTP/SMS provider, external reset token delivery is **disabled by default** (`PASSWORD_RESET_DELIVERY_ENABLED=false`).
- Calling `/api/auth/forgot-password` or `/api/auth/reset-password` while disabled returns HTTP `503 Service Unavailable` rather than leaking reset tokens in HTTP responses or logs. Users should contact an Administrator to trigger a session revocation or account update until verified email delivery is connected.

### Logout (`POST /api/auth/logout`)
- Revokes the current session row (`revoked_at = CURRENT_TIMESTAMP`), clears `slotsync_sid` and `slotsync_csrf`, and records a `LOGOUT` event in `security_audit_logs`.

---

## 2. Dashboard Session UX & Navigation
- Authenticated dashboards (`index.html`, `provider.html`, `reception.html`, `admin.html`, `analytics.html`, `finance.html`, `customers.html`, `waitlist.html`) verify authentication server-side before serving static HTML.
- Unauthenticated requests are redirected to `/login.html?next=<requested-path>`.
- Authenticated users lacking access to a specific dashboard are redirected to `/access-denied.html?page=<requested-path>`.
- `public/js/auth/session.js` fetches `/api/auth/me`, renders the user identity badge and `Sign Out` button via `SlotSyncAuth.hydrateWorkspaceHeader`, hides unauthorized navigation links, attaches `X-CSRF-Token` headers to state-changing `fetch()` requests, and redirects to `/login.html` on HTTP `401`.
