const express = require('express');
const router = express.Router();

// Provider Dashboard Routes - Team Member: Provider Team
// Mounted at: /api/provider
// Dashboard: Provider Dashboard (provider.html)

// GET /api/provider/schedule - Get provider's schedule for a date range
// GET /api/provider/appointments - List provider's appointments
// PUT /api/provider/appointments/:id/status - Update appointment status
// POST /api/provider/blocked-slots - Add blocked time-off slot
// DELETE /api/provider/blocked-slots/:id - Remove blocked time-off slot
// GET /api/provider/blocked-slots - List blocked slots
// PUT /api/provider/profile - Update provider profile (hours, slot duration)

module.exports = router;