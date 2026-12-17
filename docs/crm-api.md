# SlotSync CRM REST API Reference

## Staff CRM Endpoints (`/api/crm`)

Protected by `requireCrmStaff` ([middleware/crmAuth.js](../middleware/crmAuth.js)).

| Area | Method & Path | Description |
| --- | --- | --- |
| **Overview** | `GET /api/crm/overview` | 12 customer overview KPIs |
| **Directory & Profiles** | `GET /api/crm/customers` | Paginated, filterable, sortable directory (`search`, `status`, `segmentId`, `preferredProviderId`, `tagId`, `registeredFrom`, `registeredTo`, `sortBy`, `sortOrder`, `page`, `limit`) |
| | `POST /api/crm/customers` | Register customer (enforces unique email, flags phone/name warnings) |
| | `GET /api/crm/customers/:id` | Customer profile, preferences, tags, segments, completion %, duplicate warnings |
| | `PATCH /api/crm/customers/:id` | Update profile and preferences |
| | `POST /api/crm/customers/:id/archive` | Archive customer |
| | `POST /api/crm/customers/:id/restore` | Restore archived customer |
| **History & Prefs** | `GET /api/crm/customers/:id/appointments` | Paginated appointment history from `appointments` (`status`, `providerId`, `startDate`, `endDate`) |
| | `GET /api/crm/customers/:id/timeline` | Unified chronological activity timeline (includes authorized financial summary) |
| | `GET /api/crm/customers/:id/preferences` | Fetch communication preferences |
| | `PATCH /api/crm/customers/:id/preferences` | Update communication consent & channel preferences |
| **Segmentation** | `GET /api/crm/segments` | List segments (recalculates automatic segment memberships) |
| | `POST /api/crm/segments` | Create automatic or manual segment |
| | `PATCH /api/crm/segments/:id` | Edit segment rules or manual members |
| | `GET /api/crm/segments/:id/customers` | Paginated customers in segment |
| **Feedback** | `GET /api/crm/feedback` | List feedback with rating summary (`status`, `customerId`, `providerId`, `negativeOnly`) |
| | `POST /api/crm/feedback` | Submit post-appointment feedback (`Completed` appointments only, 1 per appointment) |
| | `PATCH /api/crm/feedback/:id/status` | Moderate status (`pending`, `published`, `flagged`, `hidden`) |
| | `POST /api/crm/feedback/:id/respond` | Add provider/staff response |
| **Support Tickets** | `GET /api/crm/tickets` | List support tickets (`status`, `priority`, `category`, `search`, `customerId`) |
| | `POST /api/crm/tickets` | Create ticket with unique `TKT-...` reference |
| | `GET /api/crm/tickets/:id` | Ticket detail, messages (including internal notes for staff), and status history |
| | `PATCH /api/crm/tickets/:id/status` | Update status (`open`, `assigned`, `in_progress`, `resolved`, `closed`) |
| | `POST /api/crm/tickets/:id/messages` | Post public reply or internal staff note (`isInternal`) |
| | `PATCH /api/crm/tickets/:id/assign` | Assign ticket to staff member |
| **Follow-Ups** | `GET /api/crm/followups` | List follow-up tasks (`status=pending\|overdue\|completed\|cancelled`, `assignedTo`, `customerId`) |
| | `POST /api/crm/followups` | Create follow-up task |
| | `PATCH /api/crm/followups/:id` | Update follow-up or send reminder |
| | `POST /api/crm/followups/:id/complete` | Record outcome and mark completed |
| **Notes, Tags & Comms** | `GET/POST /api/crm/customers/:id/notes` | List or create staff notes |
| | `PATCH /api/crm/customers/:id/notes/:noteId` | Edit staff note |
| | `GET/POST /api/crm/tags` | List or create tags |
| | `POST /api/crm/customers/:id/tags` | Assign tag to customer |
| | `DELETE /api/crm/customers/:id/tags/:tagId` | Remove tag from customer |
| | `GET/POST /api/crm/communications` | Unified communication timeline & logging |
| **Intelligence & I/O** | `GET /api/crm/analytics` | Acquisition, retention, CLV vs collected revenue, inactivity, satisfaction, preferences |
| | `GET /api/crm/recommendations` | Rule-based service/provider/re-engagement recommendations |
| | `POST /api/crm/recommendations/dismiss` | Dismiss recommendation key |
| | `GET /api/crm/export` | Restricted CSV export (`exportType=directory\|segment\|activity\|appointments`) |
| | `GET /api/crm/import/template` | Restricted CSV import template download |
| | `GET /api/crm/import/history` | List bulk import batches |
| | `POST /api/crm/import/preview` | Validate CSV payload, detect duplicates & invalid rows |
| | `POST /api/crm/import/execute` | Transactional bulk customer import |

---

## Customer-Owned Portal Endpoints

Protected by `requireCustomerOrStaff` with `assertCustomerOwnership` (enforcing `req.user.customerId` / `email` ownership for `role: 'customer'`):
- `GET/PATCH /api/customers/:id`, `GET /api/customers/:id/appointments`, `GET /api/customers/:id/timeline`, `GET/PATCH /api/customers/:id/preferences`
- `GET/POST /api/support/tickets`, `GET /api/support/tickets/:id`, `POST /api/support/tickets/:id/messages` (internal staff notes strictly stripped for customers)
- `GET/POST /api/feedback` (customer GET restricted to `published` feedback)
