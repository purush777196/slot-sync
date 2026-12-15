const express = require('express');
const router = express.Router();

// Waitlist & Alerts Hub Routes - Team Member: Waitlist Team
// Mounted at: /api/waitlist
// Dashboard: Waitlist & Alerts Hub (waitlist.html)

// GET /api/waitlist - List waitlist entries (with filters: date, provider, status)
// POST /api/waitlist - Add patient to waitlist
// PUT /api/waitlist/:id/promote - Promote waitlist entry to appointment
// PUT /api/waitlist/:id/cancel - Cancel waitlist entry
// PUT /api/waitlist/:id/notify - Mark as notified
// GET /api/waitlist/available-slots - Get available slots for waitlist promotion

module.exports = router;