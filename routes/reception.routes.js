const express = require('express');
const router = express.Router();

// Reception & Queue Desk Routes - Team Member: Reception Team
// Mounted at: /api/reception
// Dashboard: Reception & Queue Desk (reception.html)

// GET /api/reception/schedule/:date - Get multi-provider schedule for a date
// GET /api/reception/queue/:date - Get live check-in queue for a date
// PUT /api/reception/appointments/:id/status - Update appointment status (check-in flow)
// POST /api/reception/walkin - Quick book a walk-in appointment
// GET /api/reception/providers - List providers with today's availability

module.exports = router;