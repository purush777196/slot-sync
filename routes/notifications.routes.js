const express = require('express');
const router = express.Router();

// Notifications Routes - Team Member: Notifications Team
// Mounted at: /api/notifications
// Dashboard: Shared (used by Waitlist & Admin)

// GET /api/notifications - List notification logs (with filters: type, status, date)
// POST /api/notifications - Send notification (email/sms/push)
// GET /api/notifications/:id - Get notification details
// POST /api/notifications/:id/retry - Retry failed notification
// GET /api/notifications/stats - Get notification delivery stats

module.exports = router;