const express = require('express');
const router = express.Router();

// Client Portal Routes - Team Member: Client Team
// Mounted at: /api
// Dashboard: Client Portal (index.html)

// GET /api/providers - List all providers with available slots
// GET /api/providers/:id/slots - Get available slots for a provider on a date
// POST /api/appointments - Book a new appointment
// GET /api/appointments/:id - Get appointment details
// PUT /api/appointments/:id/cancel - Cancel an appointment

module.exports = router;