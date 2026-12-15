const express = require('express');
const router = express.Router();
const db = require('../database');
const { AppError } = require('../middleware/errorHandler');

// Admin & Analytics Routes - Member 4
// Mounted at: /api/admin
// Dashboard: Admin & Analytics (admin.html)

function getIsoDateStr(offsetDays = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().split('T')[0];
}

// GET /api/admin/kpis - Totals, completion rate, cancellation rate, peak hour & summary counts
// Optional query: range=7d|30d|all (default: all)
router.get('/kpis', (req, res, next) => {
  try {
    const range = (req.query.range || 'all').toLowerCase();
    if (!['7d', '30d', 'all'].includes(range)) {
      throw new AppError('Invalid range filter. Use 7d, 30d, or all.', 400);
    }

    let dateFilterSql = '';
    const params = [];
    if (range === '7d') {
      dateFilterSql = 'WHERE a.date >= ?';
      params.push(getIsoDateStr(-6));
    } else if (range === '30d') {
      dateFilterSql = 'WHERE a.date >= ?';
      params.push(getIsoDateStr(-29));
    }

    const totals = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN a.status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed,
        SUM(CASE WHEN a.status = 'Completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN a.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled,
        SUM(CASE WHEN a.status = 'No-Show' THEN 1 ELSE 0 END) AS no_show,
        COALESCE(SUM(CASE WHEN a.status = 'Completed' THEN s.price ELSE 0 END), 0) AS completed_revenue
      FROM appointments a
      LEFT JOIN services s ON a.service_id = s.id
      ${dateFilterSql}
    `).get(...params);

    const total = totals.total || 0;
    const confirmed = totals.confirmed || 0;
    const completed = totals.completed || 0;
    const cancelled = totals.cancelled || 0;
    const noShow = totals.no_show || 0;

    const completionRate = total > 0 ? Number(((completed / total) * 100).toFixed(1)) : 0;
    const cancellationRate = total > 0 ? Number(((cancelled / total) * 100).toFixed(1)) : 0;

    const peakHourRow = db.prepare(`
      SELECT substr(a.time_slot, 1, 2) || ':00' AS hour, COUNT(*) AS count
      FROM appointments a
      ${dateFilterSql ? `${dateFilterSql} AND a.status != 'Cancelled'` : `WHERE a.status != 'Cancelled'`}
      GROUP BY substr(a.time_slot, 1, 2)
      ORDER BY count DESC, hour ASC
      LIMIT 1
    `).get(...params);

    const today = new Date().toISOString().split('T')[0];
    const todayTotals = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed,
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled
      FROM appointments
      WHERE date = ?
    `).get(today);

    const providerStats = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) AS active
      FROM providers
    `).get();

    const serviceCount = db.prepare('SELECT COUNT(*) AS total FROM services').get().total;
    const waitlistStats = db.prepare(`
      SELECT
        SUM(CASE WHEN status = 'Waiting' THEN 1 ELSE 0 END) AS waiting_total,
        SUM(CASE WHEN status = 'Waiting' AND requested_date = ? THEN 1 ELSE 0 END) AS waiting_today
      FROM waitlist
    `).get(today);

    res.json({
      range,
      kpis: {
        totalAppointments: total,
        confirmed,
        completed,
        cancelled,
        noShow,
        completionRate,
        cancellationRate,
        completedRevenue: Number((totals.completed_revenue || 0).toFixed(2)),
        peakHour: peakHourRow ? { hour: peakHourRow.hour, count: peakHourRow.count } : null,
        today: {
          date: today,
          total: todayTotals.total || 0,
          confirmed: todayTotals.confirmed || 0,
          completed: todayTotals.completed || 0,
          cancelled: todayTotals.cancelled || 0,
        },
        providers: {
          total: providerStats.total || 0,
          active: providerStats.active || 0,
        },
        services: {
          total: serviceCount || 0,
        },
        waitlist: {
          waitingTotal: waitlistStats.waiting_total || 0,
          waitingToday: waitlistStats.waiting_today || 0,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
