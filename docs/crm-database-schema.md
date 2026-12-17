# SlotSync CRM Database Schema

Defined idempotently by `ensureCrmSchema(db)` in [services/crm/schema.js](../services/crm/schema.js) and invoked on startup by [database.js](../database.js). Existing `appointments`, `providers`, `services`, `notifications`, `invoices`, and `payments` tables are reused without altering or duplicating appointment rows.

---

## Entity Relationships

```text
providers ◄──┐
services  ◄──┼── customers ──┬── customer_preferences (1:1)
             │               ├── customer_tag_assignments ──► customer_tags
             │               ├── customer_segment_members ──► customer_segments
             │               ├── customer_notes
             │               ├── customer_feedback ──► appointments
             │               ├── support_tickets ──┬── support_ticket_messages
             │               │                     └── support_ticket_history
             │               ├── customer_followups
             │               ├── customer_communications ──► notifications
             │               └── customer_activity_logs

customer_import_history (standalone batch audit)
```

---

## Tables

1. **`customers`**: `id`, `customer_code` (UNIQUE), `full_name`, `email` (partial unique index `idx_customers_unique_email` on `LOWER(TRIM(email))` when non-empty), `phone`, `preferred_provider_id`, `preferred_service_id`, `status` (`active`|`inactive`|`archived`), `registered_at`, `archived_at`, timestamps.
2. **`customer_preferences`**: `customer_id` (UNIQUE FK), `email_opt_in`, `sms_opt_in`, `marketing_opt_in`, `preferred_channel` (`email`|`sms`|`phone`|`none`), `reminder_hours_before` (1..168).
3. **`customer_tags`** & **`customer_tag_assignments`**: Reusable colored tags and unique `(customer_id, tag_id)` assignments.
4. **`customer_segments`** & **`customer_segment_members`**: Configurable `automatic` (with `rules_json`) and `manual` segments with `(segment_id, customer_id)` uniqueness.
5. **`customer_notes`**: Staff notes with `category` (`general`, `clinical_admin`, `billing`, `preference`, `alert`), `is_important`, `is_private`, `author`.
6. **`customer_feedback`**: `appointment_id` (UNIQUE FK enforcing 1 review per appointment), `provider_rating`, `service_rating`, `overall_rating` (`1..5`), `status` (`pending`|`published`|`flagged`|`hidden`), `provider_response`.
7. **`support_tickets`**, **`support_ticket_messages`**, **`support_ticket_history`**: Unique `ticket_reference`, `priority` (`low`|`medium`|`high`|`urgent`), `status` (`open`|`assigned`|`in_progress`|`resolved`|`closed`), `reopened_count`, and message-level `is_internal` flag.
8. **`customer_followups`**: `assigned_to`, `due_date`, `priority`, `reason`, `status` (`pending`|`completed`|`cancelled`), `outcome`, `reminder_sent`.
9. **`customer_communications`**: Links to `notifications`, `appointments`, `support_tickets`, `customer_followups`, tracking `channel`, `delivery_status` (`queued`|`logged`|`delivered_confirmed`|`failed`), and `delivery_confirmed`.
10. **`customer_activity_logs`**: Chronological audit stream per customer (`activity_type`, `entity_type`, `entity_id`, `summary`, `metadata_json`).
11. **`customer_import_history`**: Batch reference, filename, row counts, duplicate/invalid counts, and error summary JSON.
