# SlotSync Finance REST API Reference

Base URL: `/api/finance`

All endpoints enforce `requireFinanceAccess` ([middleware/financeAuth.js](../middleware/financeAuth.js)), return JSON (except CSV exports), and map errors consistently to `{ error, code }`.

---

## Overview, Trends & Analytics

| Method | Path | Query Parameters | Description |
| --- | --- | --- | --- |
| `GET` | `/api/finance/overview` | `startDate`, `endDate` | Financial overview KPIs distinguishing collected payments, invoiced amounts, and estimated appointment revenue |
| `GET` | `/api/finance/trends` | `startDate`, `endDate`, `groupBy` (`day`\|`week`\|`month`) | Revenue, refunds, expenses, and net income time series |
| `GET` | `/api/finance/analytics` | `startDate`, `endDate` | Revenue by provider/service, payment methods, expense categories, invoice aging, commissions, and MoM performance |
| `GET` | `/api/finance/billable-appointments` | — | Non-cancelled appointments without an active invoice |

---

## Invoices

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/finance/invoices` | List invoices (`page`, `limit`, `status`, `providerId`, `startDate`, `endDate`, `search`, `sortBy`, `sortOrder`) |
| `POST` | `/api/finance/invoices` | Create invoice from `appointmentId` or custom `items[]`, optional `couponCode`, `discount`, `taxRatePct`, `dueDate`, `status` (`draft`\|`issued`) |
| `GET` | `/api/finance/invoices/:id` | Fetch invoice details with line items, payments, and refunds |
| `PATCH` | `/api/finance/invoices/:id` | Update `dueDate`, `notes`, or issue a `draft` invoice (`status: 'issued'`) |
| `POST` | `/api/finance/invoices/:id/void` | Void an invoice without active unrefunded payments (`reason` required) |

---

## Payments

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/finance/payments` | List payments (`page`, `limit`, `method`, `recordSource`, `invoiceId`, `startDate`, `endDate`, `search`) + method distribution |
| `POST` | `/api/finance/payments` | Record payment (`invoiceId`, `amount`\|`amountCents`, `method`: `cash`\|`card`\|`upi`\|`bank_transfer`, optional `idempotencyKey`, `paymentDate`, `notes`). Rejects overpayments, duplicates, and raw card/bank credentials |
| `GET` | `/api/finance/payments/:id` | Get payment details and printable receipt payload |

---

## Refunds

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/finance/refunds` | List refund requests (`page`, `limit`, `status`, `startDate`, `endDate`) |
| `POST` | `/api/finance/refunds` | Create `pending` refund request (`paymentId`, `refundType`: `full`\|`partial`, `amount`, `reason`) |
| `PATCH` | `/api/finance/refunds/:id/status` | Transition refund (`approved`, `rejected`, `processed`); processing updates invoice balance and adjusts provider commissions |

---

## Expenses & Categories

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/finance/expenses` | List expenses (`page`, `limit`, `categoryId`, `approvalStatus`, `startDate`, `endDate`, `search`) + category & monthly breakdowns |
| `POST` | `/api/finance/expenses` | Create expense (`categoryId`, `vendorName`, `description`, `amount`, `expenseDate`, `isRecurring`, `recurrenceInterval`, `approvalStatus`) |
| `PATCH` | `/api/finance/expenses/:id` | Edit eligible non-void expense |
| `POST` | `/api/finance/expenses/:id/void` | Void expense with audit entry (`reason`) |
| `GET` | `/api/finance/expenses/export` | Download formula-safe CSV of filtered expenses |
| `GET` | `/api/finance/expense-categories` | List expense categories with counts and totals |
| `POST` | `/api/finance/expense-categories` | Create custom expense category (`name`, `description`) |

---

## Provider Commissions

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/finance/commissions` | List commission entries, active rules, provider earnings summaries, and settlements |
| `GET` | `/api/finance/commissions/providers/:id` | Provider-specific commission statement and monthly earnings breakdown |
| `POST` | `/api/finance/commissions/rules` | Set active `percentage` (`ratePct`\|`rateBps`) or `fixed` (`fixedAmount`) commission rule for a provider |
| `POST` | `/api/finance/commissions/settlements` | Atomically settle pending commissions for `providerId` within `periodStart`..`periodEnd` |

---

## Discounts & Coupons

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/finance/coupons` | List coupons and aggregate redemption metrics |
| `POST` | `/api/finance/coupons` | Create coupon (`code`, `discountType`, `discountValue`, `maxDiscount`, `minInvoice`, `usageLimit`, `serviceId`, `startDate`, `expiryDate`) |
| `PATCH` | `/api/finance/coupons/:id` | Activate/deactivate coupon or update `expiryDate` / `usageLimit` |
| `POST` | `/api/finance/coupons/validate` | Server-side coupon validation (`code`, `subtotal`, `serviceIds`, `date`) |

---

## Reporting, Reconciliation & Audit

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/finance/reports` | Generate JSON report (`reportType`: `daily`, `weekly`, `monthly`, `profit-loss`, `outstanding`, `aging`, `refunds`, `provider-earnings`, `expenses`, `tax`, `custom`) |
| `GET` | `/api/finance/reports/profit-loss` | Detailed Profit & Loss statement |
| `GET` | `/api/finance/reports/export` | Download formula-safe CSV report (`reportType`, `startDate`, `endDate`) |
| `GET` | `/api/finance/reconciliation` | Compute daily reconciliation snapshot (`date`) + history |
| `POST` | `/api/finance/reconciliation` | Save daily closing reconciliation status & notes without mutating payments |
| `GET` | `/api/finance/audit-logs` | Paginated financial audit trail (`page`, `limit`, `entityType`, `action`, `search`) |
