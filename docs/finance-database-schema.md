# SlotSync Finance Database Schema

Defined and migrated idempotently by `ensureFinanceSchema(db)` in [services/finance/schema.js](../services/finance/schema.js) and invoked automatically during startup in [database.js](../database.js). All monetary amounts are stored as **integer minor units (cents)** to prevent floating-point rounding drift.

---

## Entity Relationships

```text
providers ◄──┬── invoices ◄── invoice_items ──► services
             │       ▲
appointments ┘       ├── payments ◄── refunds
                     │      ▲
discount_coupons ◄── coupon_redemptions     provider_commissions ──► commission_settlements
                                                ▲
provider_commission_rules ──────────────────────┘

expense_categories ◄── expenses

financial_reconciliations        financial_audit_logs
```

---

## Tables & Constraints

### 1. `invoices`
- Primary key: `id`
- Unique: `invoice_number`
- Foreign keys: `appointment_id -> appointments(id) ON DELETE SET NULL`, `provider_id -> providers(id) ON DELETE SET NULL`
- Partial unique index: `idx_unique_active_invoice_appt` on `(appointment_id) WHERE appointment_id IS NOT NULL AND status != 'void'` (prevents duplicate active invoices per appointment)
- Constraints: `status IN ('draft','issued','partially_paid','paid','overdue','void')`, non-negative minor-unit money columns (`subtotal_cents`, `discount_cents`, `tax_cents`, `total_cents`, `paid_cents`, `refunded_cents`, `balance_due_cents`), `tax_rate_bps` in `0..10000`.

### 2. `invoice_items`
- Foreign keys: `invoice_id -> invoices(id) ON DELETE CASCADE`, `service_id -> services(id) ON DELETE SET NULL`
- Stores `unit_price_cents` independently from `services.price` to preserve historical pricing.

### 3. `payments`
- Unique: `payment_reference`, `idempotency_key`
- Foreign keys: `invoice_id -> invoices(id) ON DELETE RESTRICT`, `appointment_id -> appointments(id) ON DELETE SET NULL`
- Constraints: `amount_cents > 0`, `method IN ('cash','card','upi','bank_transfer')`, `record_source IN ('manual','gateway_verified')`, `gateway_verified IN (0, 1)`.
- Contains no card PANs, CVVs, or banking credentials.

### 4. `refunds`
- Unique: `refund_reference`
- Foreign keys: `payment_id -> payments(id) ON DELETE RESTRICT`, `invoice_id -> invoices(id) ON DELETE RESTRICT`
- Constraints: `amount_cents > 0`, `status IN ('pending','approved','rejected','processed')`, `is_gateway_confirmed IN (0, 1)`.

### 5. `expense_categories` & `expenses`
- `expense_categories`: Unique `name COLLATE NOCASE`. Idempotently seeded with `Rent`, `Salaries`, `Utilities`, `Equipment`, `Maintenance`, `Marketing`, `Miscellaneous`.
- `expenses`: Unique `expense_reference`, FK `category_id -> expense_categories(id) ON DELETE RESTRICT`, `amount_cents > 0`, `recurrence_interval IN ('none','weekly','monthly','quarterly','yearly')`, `approval_status IN ('pending','approved','rejected','void')`.

### 6. `provider_commission_rules`, `provider_commissions` & `commission_settlements`
- `provider_commission_rules`: FK `provider_id -> providers(id) ON DELETE CASCADE`, partial unique index `idx_unique_active_commission_rule` on `(provider_id) WHERE active = 1`.
- `provider_commissions`: FKs to `providers`, `invoices`, `payments`, `provider_commission_rules`, and `commission_settlements`; partial unique index `idx_unique_commission_per_payment` on `(payment_id) WHERE status != 'void'`; stores `rate_bps_snapshot` and `fixed_amount_cents_snapshot` to preserve historical rates.
- `commission_settlements`: Unique `settlement_reference`, FK `provider_id -> providers(id) ON DELETE RESTRICT`.

### 7. `discount_coupons` & `coupon_redemptions`
- `discount_coupons`: Unique `code COLLATE NOCASE`, FK `service_id -> services(id) ON DELETE SET NULL`, `discount_type IN ('fixed','percentage')`.
- `coupon_redemptions`: Unique `invoice_id`, FKs `coupon_id -> discount_coupons(id) ON DELETE RESTRICT` and `invoice_id -> invoices(id) ON DELETE CASCADE`.

### 8. `financial_reconciliations` & `financial_audit_logs`
- `financial_reconciliations`: Unique `reconciliation_date`, `status IN ('matched','discrepancy','resolved')`.
- `financial_audit_logs`: Immutable actor, action, entity type/ID, details, metadata JSON, and timestamp log.
