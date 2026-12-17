# Customer Management Workflows

1. **Registration & Duplicate Handling**:
   - Staff register customers via `POST /api/crm/customers` (or bulk CSV import).
   - Exact case-insensitive email duplicates are rejected (`409 Conflict`). Matching phone numbers or names surface `duplicateWarnings` for manual review—profiles are **never** automatically merged by name alone.
2. **Appointment & Timeline Synchronization**:
   - Existing appointments are matched to customer profiles via normalized `client_email` (`syncCustomersFromAppointments` backfills missing customer profiles on startup without modifying appointments).
   - Customer profiles aggregate appointment history, feedback, tickets, follow-ups, and authorized finance summaries into a unified chronological timeline.
3. **Post-Appointment Feedback**:
   - Only `Completed` appointments can receive feedback (`POST /api/crm/feedback` or `/api/feedback`), limited to one submission per appointment. Ratings of `<= 2` are automatically flagged for staff attention.
4. **Support Ticket & Internal Notes**:
   - Tickets transition across `open` -> `assigned` -> `in_progress` -> `resolved` -> `closed` with audit history in `support_ticket_history`. Reopening a resolved/closed ticket increments `reopened_count`.
   - Staff may add `isInternal: true` notes visible only to staff; customer endpoints strictly filter out internal messages.
5. **Follow-Up Tasks & Communication Consent**:
   - Staff assign due dates and priorities to follow-up tasks, send reminders (logged in `customer_communications` with `delivery_confirmed = 0` unless confirmed), and record outcomes on completion.
   - Outbound outreach and smart recommendations respect `customer_preferences` (`email_opt_in`, `sms_opt_in`, `marketing_opt_in`, `preferred_channel`).
6. **Safe CSV Import & Export**:
   - Imports validate header schemas, email/phone formats, row limits (1000 rows / 512 KB), and duplicates in preview mode before executing inside a single SQLite transaction.
   - Exports require `crm:export` / admin/staff permission and neutralize spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).
