const express = require('express');
const router = express.Router();

// Admin & Analytics Routes - Team Member: Admin Team
// Mounted at: /api/admin
// Dashboard: Admin & Analytics (admin.html)

// GET /api/admin/kpis - Get key metrics (KPIs)
// GET /api/admin/providers - List all providers with stats
// POST /api/admin/providers - Create new provider
// PUT /api/admin/providers/:id - Update provider
// DELETE /api/admin/providers/:id - Delete provider
// GET /api/admin/services - List all services
// POST /api/admin/services - Create new service
// PUT /api/admin/services/:id - Update service
// DELETE /api/admin/services/:id - Delete service
// GET /api/admin/export/:type - Export data (appointments/providers/services) as CSV

module.exports = router;