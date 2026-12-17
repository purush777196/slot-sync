# SlotSync Customer Relationship Management (CRM) Dashboard

The **CRM Management Dashboard** (`public/customers.html`) unifies customer profiles, appointment histories, configurable segmentation, post-appointment feedback, support tickets, follow-up tasks, communication logs, customer analytics, rule-based recommendations, and bulk CSV import/export.

---

## Dashboard Features

- **CRM Workspace (`public/customers.html`, `public/css/customers.css`)**:
  - Collapsible responsive sidebar and synced top tabs (`Overview`, `Directory`, `Segmentation`, `Feedback`, `Support`, `Follow-Ups`, `Communications`, `Analytics`, `Recommendations`, `Import / Export`), plus cross-dashboard links.
  - Persistent light/dark theme (`localStorage` key `slotsync-theme`) and live `/api/health` badge.
- **Customer Overview (`overview.js`)**:
  - 12 live KPI cards: total, active, new this month, returning, and inactive customers; repeat booking rate; average appointments per customer; retention rate; average estimated booking value; open support tickets; pending follow-ups; and satisfaction score.
- **Directory & Profile Management (`customers.js`, `customerProfile.js`, `notes.js`, `appointmentHistory.js`, `activityTimeline.js`)**:
  - Register/edit profiles, preferred provider/service, communication consent preferences, profile completion indicator, tags, private staff notes, duplicate detection warnings (never auto-merging based on name alone), safe archival/restoration, appointment history timeline (reusing `appointments`), and unified chronological activity timeline.
- **Segmentation (`segmentation.js`)**:
  - Automatic rule-based segments (`New Customers`, `Returning Customers`, `Frequent Customers`, `High-Value Customers`, `Inactive Customers`, `Requires Follow-Up`, `Repeated Cancellations`) plus custom automatic/manual segments and distribution charts.
- **Feedback & Support (`feedback.js`, `supportTickets.js`)**:
  - Post-appointment ratings (1-5 provider/service/overall) restricted to `Completed` appointments with duplicate prevention, moderation statuses, provider replies, and negative-rating alerts (`<= 2`).
  - Support tickets with unique `TKT-...` references, priority/category/status workflows, staff assignment, reopening counter, conversation thread, and strict internal-note protection (`is_internal = 1`).
- **Follow-Ups, Communications, Recommendations & Import/Export**:
  - Follow-up tasks with overdue alerts, reminders, and outcome completion; unified communication ledger combining `customer_communications` and existing `notifications`; lightweight rule-based recommendations respecting consent; and size-bounded CSV import/export with formula injection protection.

---

## Segmentation Rules & Thresholds

Automatic segment rules are stored in `customer_segments.rules_json` and evaluated in `utils/crm/segmentationRules.js`:

| Slug | Default Threshold |
| --- | --- |
| `new-customers` | Registered within `30` days and `<= 1` non-cancelled booking |
| `returning-customers` | `>= 2` non-cancelled bookings |
| `frequent-customers` | `>= 4` non-cancelled bookings |
| `high-value-customers` | `>= $500` in estimated booking value or collected payments |
| `inactive-customers` | Non-archived with no booking in the past `60` days (or never booked) |
| `requires-follow-up` | `> 0` pending follow-up tasks |
| `repeated-cancellations` | `>= 2` cancelled appointments |

---

## Privacy, Access Permissions & Testing

- **Authorization (`middleware/crmAuth.js`)**:
  - `/api/crm/*` enforces `requireCrmStaff`. When upstream auth is absent and `CRM_API_TOKEN` is unset, all endpoints fail closed with `401 Unauthorized`.
  - Bulk CSV exports (`/api/crm/export`, `/api/crm/import/template`) require `admin`, `crm`, `staff`, or `crm:export` permission (`403 Forbidden` for `crm_viewer` or `provider`).
  - `/api/customers/*`, `/api/support/*`, and `/api/feedback/*` enforce `requireCustomerOrStaff` with customer record ownership checks (`assertCustomerOwnership`) and strip `is_internal = 1` ticket notes from customer callers.
- **Consent & Delivery Honesty**: Recommendations and outbound communications respect `customer_preferences`; external messages are marked `logged` (`delivery_confirmed = 0`) unless delivery confirmation exists.
- **Tests**: Run `npm test` to execute all analytics, finance, and CRM tests (`tests/crm.test.js`).
