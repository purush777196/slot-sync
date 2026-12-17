# SlotSync Role & Permission Matrix

SlotSync implements Role-Based Access Control (RBAC) backed by `roles`, `permissions`, `role_permissions`, and `user_roles` tables in SQLite.

---

## 1. Roles Overview

| Role | Default Dashboard | Purpose |
| :--- | :--- | :--- |
| `CUSTOMER` | `/index.html` | Self-service booking, own appointment management, own feedback, and own support tickets |
| `PROVIDER` | `/provider.html` | Own provider schedule, availability blocking, appointment completion, and clinical/customer CRM notes |
| `RECEPTIONIST` | `/reception.html` | Clinic queue management, check-ins, walk-in booking, waitlist, and CRM directory |
| `ANALYTICS_MANAGER` | `/analytics.html` | Business analytics, demand forecasting, operational metrics, and CSV reports |
| `FINANCE_MANAGER` | `/finance.html` | Invoices, payments, refunds, expenses, commissions, coupons, reconciliation, and P&L exports |
| `CRM_MANAGER` | `/customers.html` | Full CRM directory, segmentation, feedback moderation, tickets, follow-ups, and CSV import/export |
| `ADMIN` | `/admin.html` | Full platform governance, user administration, role/status management, and security audit logs |

---

## 2. Dashboard Page Access Matrix (`DASHBOARD_ACCESS_MAP`)

| Page | `CUSTOMER` | `PROVIDER` | `RECEPTIONIST` | `ANALYTICS_MANAGER` | `FINANCE_MANAGER` | `CRM_MANAGER` | `ADMIN` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `/index.html` (Client Portal) | Yes | Yes | Yes | No | No | No | Yes |
| `/provider.html` (Provider Portal) | No | Yes | No | No | No | No | Yes |
| `/reception.html` (Reception Desk) | No | No | Yes | No | No | No | Yes |
| `/admin.html` (Admin & Security) | No | No | No | No | No | No | Yes |
| `/analytics.html` (Business Analytics) | No | No | No | Yes | No | No | Yes |
| `/finance.html` (Finance & Billing) | No | No | No | No | Yes | No | Yes |
| `/customers.html` (Customer CRM) | No | Yes | Yes | No | No | Yes | Yes |
| `/waitlist.html` (Waitlist Queue) | No | No | Yes | No | No | Yes | Yes |

Public auth pages (`/login.html`, `/register.html`, `/forgot-password.html`, `/reset-password.html`, `/access-denied.html`) remain accessible without authentication.

---

## 3. Permissions by Role

| Permission Key | Description | Roles Granted |
| :--- | :--- | :--- |
| `client:portal` | Access client booking portal | `CUSTOMER`, `PROVIDER`, `RECEPTIONIST`, `ADMIN` |
| `appointment:own` | Book and manage own appointments | `CUSTOMER`, `ADMIN` |
| `customer:self` | View/edit own customer profile and preferences | `CUSTOMER`, `ADMIN` |
| `support:self` | Create and view own support tickets | `CUSTOMER`, `ADMIN` |
| `feedback:self` | Submit feedback for own completed appointments | `CUSTOMER`, `ADMIN` |
| `provider:read` | View provider schedules and stats | `PROVIDER`, `ADMIN` |
| `provider:write` | Update provider schedule, notes, and appointment status | `PROVIDER`, `ADMIN` |
| `reception:read` | View clinic reception schedule | `RECEPTIONIST`, `ADMIN` |
| `reception:write` | Update queue status and book walk-ins | `RECEPTIONIST`, `ADMIN` |
| `analytics:read` | View business analytics and forecasting | `ANALYTICS_MANAGER`, `ADMIN` |
| `analytics:export` | Export business analytics CSV reports | `ANALYTICS_MANAGER`, `ADMIN` |
| `finance:read` | View financial overview, ledgers, and reports | `FINANCE_MANAGER`, `ADMIN` |
| `finance:write` | Manage invoices, payments, refunds, expenses, commissions, coupons | `FINANCE_MANAGER`, `ADMIN` |
| `finance:export` | Export financial CSV statements | `FINANCE_MANAGER`, `ADMIN` |
| `crm:read` | View CRM overview, directory, segments, feedback, tickets, follow-ups | `PROVIDER`, `RECEPTIONIST`, `CRM_MANAGER`, `ADMIN` |
| `crm:write` | Create/update CRM customers, segments, tickets, follow-ups | `RECEPTIONIST`, `CRM_MANAGER`, `ADMIN` |
| `crm:export` | Export CRM customer directories and reports | `CRM_MANAGER`, `ADMIN` |
| `crm:notes` | View and author internal staff notes | `PROVIDER`, `CRM_MANAGER`, `ADMIN` |
| `crm:pii` | View customer contact information (email/phone) | `PROVIDER`, `RECEPTIONIST`, `CRM_MANAGER`, `ADMIN` |
| `admin:read` | View admin dashboard metrics and audit logs | `ADMIN` |
| `admin:write` | Manage providers, services, and clinic settings | `ADMIN` |
| `admin:users` | Manage user accounts, roles, status, and sessions | `ADMIN` |
| `admin:security` | View security overview and security audit logs | `ADMIN` |

---

## 4. API Authorization & Ownership Summary

- **Public Endpoints:** `GET /api/health`, `GET /api/providers`, `GET /api/services`, `GET /api/providers/:id/slots`, `GET /api/slots`.
- **Client Appointment Endpoints (`/api/appointments*`, `/api/waitlist`):** Requires authenticated `CUSTOMER`, `RECEPTIONIST`, `PROVIDER`, or `ADMIN`. `CUSTOMER` scope filters strictly to matching email/customer ID.
- **Provider Endpoints (`/api/providers/:id/*`):** Requires `PROVIDER` or `ADMIN`. Non-admin `PROVIDER` accounts can access only their linked `providerId`.
- **Reception Endpoints (`/api/reception/*`, `GET /api/waitlist`):** Requires `RECEPTIONIST` or `ADMIN`.
- **Analytics Endpoints (`/api/analytics/*`):** Requires `ANALYTICS_MANAGER`, `ADMIN` (or configured `ANALYTICS_API_TOKEN` bearer token).
- **Finance Endpoints (`/api/finance/*`):** Requires `FINANCE_MANAGER`, `ADMIN` (or configured `FINANCE_API_TOKEN` bearer token). Read vs write vs export operations check granular roles/permissions.
- **CRM Endpoints (`/api/crm/*`, `/api/customers/*`, `/api/support/*`, `/api/feedback/*`):** Enforces ownership for `CUSTOMER` self-service vs staff CRM permissions (`PROVIDER`, `RECEPTIONIST`, `CRM_MANAGER`, `ADMIN`, or `CRM_API_TOKEN`).
- **Admin & Security Endpoints (`/api/admin/*`):** Requires `ADMIN`.
