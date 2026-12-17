# SlotSync Finance, Billing & Payments Dashboard

The **Finance, Billing & Payments Dashboard** (`public/finance.html`) provides end-to-end billing, manual payment ledger recording, refund processing, expense tracking, provider commission management, discount coupon administration, daily reconciliation, financial analytics, and printable/CSV reporting.

---

## Dashboard Features

- **Workspace Foundation (`public/finance.html`, `public/css/finance.css`)**:
  - Responsive collapsible sidebar navigation, synced tab bar (`Overview`, `Invoices`, `Payments`, `Refunds`, `Expenses`, `Commissions`, `Coupons`, `Analytics`, `Reconciliation`, `Reports & Audit`), and cross-dashboard links.
  - Persistent light/dark theme (`localStorage` key `slotsync-theme`), live `/api/health` badge, and date-range preset/custom filters (`7d`, `30d`, `90d`, `MTD`, custom `startDate`/`endDate`).
- **Financial Overview (`overview.js`)**:
  - Displays 14 KPI cards covering collected revenue (net of processed refunds), today/weekly/monthly revenue, invoiced amounts, estimated appointment revenue, outstanding payments, total expenses, net income, total refunds, commission liabilities, paid/unpaid/overdue invoice counts, average transaction value, and revenue growth.
  - Explicitly distinguishes **Collected Revenue** from **Invoiced Amounts** and **Estimated Appointment Revenue**.
- **Invoices (`invoices.js`)**:
  - Create invoices from eligible appointments or custom line items with historical unit price snapshots, discounts, coupons, configurable tax rates, and due dates.
  - Search, filter by status (`draft`, `issued`, `partially_paid`, `paid`, `overdue`, `void`), sort, paginate, inspect/print invoice modals, issue drafts, and void unpaid invoices with audit logging.
- **Payments (`payments.js`)**:
  - Record partial or full payments (`cash`, `card`, `upi`, `bank_transfer`) with duplicate prevention (`idempotencyKey`, `paymentReference`), overpayment guards, receipt modals, and clear distinction between `manual` ledger entries and `gateway_verified` transactions.
  - Rejects any request containing sensitive card numbers, CVV, PIN, or banking credentials.
- **Refunds (`refunds.js`)**:
  - Create full or partial refund requests with reason codes, approve/reject/process refunds, validate against collected payments, update invoice balances, adjust provider commissions, and honestly track `is_gateway_confirmed` status.
- **Expenses (`expenses.js`)**:
  - Manage business expenses across seeded default categories (`Rent`, `Salaries`, `Utilities`, `Equipment`, `Maintenance`, `Marketing`, `Miscellaneous`) or custom categories, with recurrence, approval status, voiding, filtering, and formula-safe CSV export.
- **Commissions (`commissions.js`)**:
  - Configure percentage or fixed provider commission rules, accrue commissions automatically on collected payments using historical rule snapshots, apply refund clawbacks, and settle pending commissions without duplicate payouts.
- **Discounts & Coupons (`coupons.js`)**:
  - Create fixed or percentage coupons with max caps, minimum invoice thresholds, usage limits, service scoping, date windows, and activation toggles.
- **Financial Analytics (`analytics.js`)**:
  - Interactive Chart.js visualizations (with native SVG fallback) for revenue vs expenses, net income, payment methods, revenue by provider/service, expense categories, invoice aging buckets, provider commissions, and refund trends.
- **Reconciliation (`reconciliation.js`)**:
  - Daily closing reconciliation comparing expected issued totals vs recorded payments by method, cash summary, outstanding balances, refunds, and commission liabilities—without ever mutating historical payment records.
- **Reports & Audit (`reports.js`)**:
  - Profit & Loss statement, printable management views, formula-safe CSV exports (`profit-loss`, `outstanding`, `refunds`, `provider-earnings`, `expenses`, `tax`), and searchable financial audit trail.

---

## Financial Workflows & Calculation Rules

1. **Integer Minor Units**: All monetary amounts are stored and calculated in integer minor units (cents) and formatted to 2 decimal places (`$0.00`) for display.
2. **Invoice Totals**:
   - `subtotal_cents = SUM(unit_price_cents * quantity)`
   - `discount_cents = min(subtotal_cents, manual_discount_cents + coupon_discount_cents)`
   - `taxable_cents = max(0, subtotal_cents - discount_cents)`
   - `tax_cents = round((taxable_cents * tax_rate_bps) / 10000)`
   - `total_cents = taxable_cents + tax_cents`
3. **Payment & Balance Flow**:
   - Recording a payment atomically increments `invoices.paid_cents`, decrements `balance_due_cents`, updates invoice status to `partially_paid` or `paid`, and accrues `provider_commissions` if an active rule exists.
4. **Refund Impact**:
   - Processing a refund increments `invoices.refunded_cents`, recalculates `balance_due_cents = max(0, total_cents - (paid_cents - refunded_cents))`, updates invoice status, and applies a proportional negative adjustment to the payment's commission record.

---

## Payment Limitations & Access Permissions

- **No Payment Gateway Integration**: SlotSync records manual payment/refund ledger entries (`record_source = 'manual'`, `is_gateway_confirmed = 0`) unless explicitly verified by an upstream gateway. Raw card numbers, CVV, and banking credentials are strictly rejected by the API.
- **Authorization (`middleware/financeAuth.js`)**:
  - All `/api/finance/*` routes enforce `requireFinanceAccess`.
  - When upstream authentication is absent and `FINANCE_API_TOKEN` is unset, all endpoints fail closed with `401 Unauthorized`.
  - With `req.user`, `admin` and `finance` (or `finance:write`) have full read/write access; `finance_viewer` / `auditor` (or `finance:read`) have read-only `GET` access; other roles receive `403 Forbidden`.
  - With `FINANCE_API_TOKEN` set, `Authorization: Bearer <token>` is verified via constant-time SHA-256 comparison.

---

## Testing Instructions

Run the automated finance and analytics test suites:

```bash
npm test
```

To test the UI against a running local server with Bearer-token authorization:

- **PowerShell**: `$env:FINANCE_API_TOKEN="dev-finance-token"; npm start`
- **Bash**: `FINANCE_API_TOKEN="dev-finance-token" npm start`

Open `http://localhost:3000/finance.html` and authorize the session with the configured token.
