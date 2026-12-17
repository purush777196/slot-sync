const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Database = require('better-sqlite3');
const express = require('express');

const { notFoundHandler, errorHandler } = require('../middleware/errorHandler');
const { createAnalyticsRouter } = require('../routes/analytics.routes');
const { parseAnalyticsFilters } = require('../utils/analytics/dateRange');
const { escapeCsvFormulaCell, buildCsv } = require('../utils/analytics/csvExport');
const { calculateMovingAverage } = require('../utils/analytics/statistics');
const { getBusinessOverview } = require('../services/analytics/overview.service');
const {
  getAppointmentTrends,
  getStatusDistribution,
  getPeakHoursAndWeekdays,
} = require('../services/analytics/appointment.service');
const { getProviderPerformance } = require('../services/analytics/provider.service');
const { getServicePerformance } = require('../services/analytics/service-performance.service');
const { getCustomerIntelligence } = require('../services/analytics/customer.service');
const {
  getCancellationAnalytics,
  getWaitlistAnalytics,
  getUtilizationAndOperations,
} = require('../services/analytics/operational.service');
const {
  getDemandForecast,
  getBusinessInsights,
} = require('../services/analytics/forecasting.service');
const { generateAnalyticsCsvReport } = require('../services/analytics/reporting.service');

function createTestDb() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      specialty TEXT NOT NULL,
      start_hour TEXT NOT NULL DEFAULT '09:00',
      end_hour TEXT NOT NULL DEFAULT '17:00',
      slot_duration INTEGER NOT NULL DEFAULT 30,
      buffer_minutes INTEGER NOT NULL DEFAULT 10,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      price REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT NOT NULL UNIQUE,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Confirmed' CHECK(status IN ('Confirmed', 'Completed', 'Cancelled', 'No-Show')),
      queue_status TEXT NOT NULL DEFAULT 'Expected' CHECK(queue_status IN ('Expected', 'Waiting', 'In-Session', 'Completed')),
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE blocked_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      reason TEXT DEFAULT 'Time Off',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(provider_id, date)
    );
    CREATE TABLE waitlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      requested_date TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Normal', 'High')),
      status TEXT NOT NULL DEFAULT 'Waiting' CHECK(status IN ('Waiting', 'Promoted', 'Removed')),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  return db;
}

function seedFixtureData(db) {
  db.prepare(`
    INSERT INTO providers (id, name, specialty, start_hour, end_hour, slot_duration, buffer_minutes, active)
    VALUES
      (1, 'Dr. Alice', 'Cardiology', '09:00', '13:00', 30, 0, 1),
      (2, 'Dr. Bob', 'Dermatology', '10:00', '14:00', 60, 0, 1),
      (3, 'Dr. Inactive', 'General', '09:00', '17:00', 30, 0, 0)
  `).run();

  db.prepare(`
    INSERT INTO services (id, name, duration_minutes, price)
    VALUES
      (1, 'Consultation', 60, 200.00),
      (2, 'Quick Check', 30, 100.00)
  `).run();

  // Current period: 2026-12-01 to 2026-12-10 (10 days)
  // Prior period: 2026-11-21 to 2026-11-30 (10 days)
  const appts = [
    // Prior period (2 bookings)
    ['SS-0001', 1, 2, 'Sam', 'sam@example.com', '2026-11-25', '09:00', 'Completed', 'Completed', ''],
    ['SS-0002', 2, 1, 'Pat', 'pat@example.com', '2026-11-26', '10:00', 'Confirmed', 'Expected', ''],
    // Current period (5 bookings)
    ['SS-1001', 1, 1, 'Sam', 'sam@example.com', '2026-12-01', '09:00', 'Completed', 'Completed', ''],
    ['SS-1002', 1, 2, 'Dana', 'dana@example.com', '2026-12-02', '10:00', 'Confirmed', 'Waiting', ''],
    ['SS-1003', 1, 2, 'Evan', 'evan@example.com', '2026-12-03', '11:00', 'Cancelled', 'Expected', 'Cancellation reason: Scheduling conflict'],
    ['SS-1004', 2, 1, 'Fran', 'fran@example.com', '2026-12-04', '10:00', 'No-Show', 'Expected', ''],
    ['SS-1005', 1, 1, 'Dana', 'DANA@example.com', '2026-12-05', '09:00', 'Completed', 'Completed', ''],
  ];

  const insertAppt = db.prepare(`
    INSERT INTO appointments (booking_code, provider_id, service_id, client_name, client_email, date, time_slot, status, queue_status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const row of appts) insertAppt.run(...row);

  // Block 2 days for Dr. Alice in current 10-day window => 8 working days * 240 min = 1920 min available
  db.prepare(`INSERT INTO blocked_slots (provider_id, date, reason) VALUES (1, '2026-12-06', 'Conference'), (1, '2026-12-07', 'Off')`).run();

  // Waitlist entries
  db.prepare(`
    INSERT INTO waitlist (provider_id, client_name, client_email, requested_date, priority, status)
    VALUES
      (1, 'Wait One', 'w1@example.com', '2026-12-05', 'High', 'Waiting'),
      (2, 'Wait Two', 'w2@example.com', '2026-12-08', 'Normal', 'Promoted')
  `).run();
}

function startTestServer(db, injectUser = null) {
  const app = express();
  app.use(express.json());
  if (injectUser) {
    app.use((req, _res, next) => {
      req.user = injectUser;
      next();
    });
  }
  app.use('/api/analytics', createAnalyticsRouter(db));
  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
      });
    });
  });
}

test('Date-range validation enforces format, ordering, max span, and groupBy', () => {
  const valid = parseAnalyticsFilters({
    startDate: '2026-12-01',
    endDate: '2026-12-10',
    providerId: '2',
    serviceId: '1',
    groupBy: 'week',
  });
  assert.equal(valid.dayCount, 10);
  assert.equal(valid.prevStartDate, '2026-11-21');
  assert.equal(valid.prevEndDate, '2026-11-30');
  assert.equal(valid.providerId, 2);
  assert.equal(valid.serviceId, 1);
  assert.equal(valid.groupBy, 'week');

  assert.throws(() => parseAnalyticsFilters({ startDate: '2026-02-30', endDate: '2026-03-01' }), /Invalid startDate/);
  assert.throws(() => parseAnalyticsFilters({ startDate: '2026-12-10', endDate: '2026-12-01' }), /endDate must not be before startDate/);
  assert.throws(() => parseAnalyticsFilters({ startDate: '2025-01-01', endDate: '2026-06-01' }), /cannot exceed 366 days/);
  assert.throws(() => parseAnalyticsFilters({ startDate: '2026-12-01', endDate: '2026-12-05', groupBy: 'quarter' }), /Invalid groupBy/);
  assert.throws(() => parseAnalyticsFilters({ startDate: '2026-12-01', endDate: '2026-12-05', providerId: 'abc' }), /Invalid providerId/);
});

test('Overview KPIs distinguish estimated revenue from unavailable collected payments and compute growth', () => {
  const db = createTestDb();
  seedFixtureData(db);
  const filters = parseAnalyticsFilters({ startDate: '2026-12-01', endDate: '2026-12-10' });
  filters.today = '2026-12-05';

  const res = getBusinessOverview(db, filters);
  assert.equal(res.kpis.totalAppointments, 5);
  assert.equal(res.kpis.todaysAppointments, 1);
  assert.equal(res.kpis.confirmedAppointments, 1);
  assert.equal(res.kpis.completedAppointments, 2);
  assert.equal(res.kpis.cancelledAppointments, 1);
  assert.equal(res.kpis.noShowAppointments, 1);
  assert.equal(res.kpis.uniqueCustomers, 4); // sam, dana (case-insensitive), evan, fran
  assert.equal(res.kpis.activeProviders, 2);
  assert.equal(res.kpis.estimatedAppointmentRevenue, 500); // 200 + 100 + 200
  assert.equal(res.kpis.completedEstimatedValue, 400); // 200 + 200
  assert.equal(res.kpis.actualCollectedPayments.available, false);
  assert.equal(res.kpis.actualCollectedPayments.status, 'unavailable');
  assert.equal(res.kpis.completionRatePct, 40);
  assert.equal(res.kpis.cancellationRatePct, 20);
  assert.equal(res.kpis.periodGrowthPct, 150); // 5 vs 2 => +150%
});

test('Provider utilization uses working hours minus blocked days and marks actual session duration unavailable', () => {
  const db = createTestDb();
  seedFixtureData(db);
  const filters = parseAnalyticsFilters({ startDate: '2026-12-01', endDate: '2026-12-10' });

  const perf = getProviderPerformance(db, filters);
  const alice = perf.providers.find(p => p.providerId === 1);
  assert.ok(alice);
  assert.equal(alice.blockedDays, 2);
  assert.equal(alice.availableWorkingMinutes, 1920); // (10 - 2) * 240
  assert.equal(alice.bookedMinutes, 150); // 60 + 30 + 60 (Completed + Confirmed)
  assert.equal(alice.utilizationPct, 7.8); // 150 / 1920 = 7.8125%
  assert.equal(alice.actualSessionDuration.available, false);
});

test('Appointment trends, status distribution, peak hours, and heatmap aggregate accurately', () => {
  const db = createTestDb();
  seedFixtureData(db);
  const filters = parseAnalyticsFilters({ startDate: '2026-12-01', endDate: '2026-12-10', groupBy: 'day' });

  const trends = getAppointmentTrends(db, filters);
  assert.equal(trends.series.length, 10);
  assert.equal(trends.comparison.currentPeriodTotal, 5);
  assert.equal(trends.comparison.previousPeriodTotal, 2);

  const dist = getStatusDistribution(db, filters);
  assert.equal(dist.total, 5);
  assert.equal(dist.distribution.find(d => d.status === 'Completed').count, 2);

  const peak = getPeakHoursAndWeekdays(db, filters);
  assert.equal(peak.topPeakHour.hour, '09:00');
  assert.equal(peak.topPeakHour.activeCount, 2);
  assert.equal(peak.heatmap.matrix.length, 7);
});

test('Service performance, customer intelligence, and operational analytics preserve privacy and mark missing timestamps unavailable', () => {
  const db = createTestDb();
  seedFixtureData(db);
  const filters = parseAnalyticsFilters({ startDate: '2026-12-01', endDate: '2026-12-10' });

  const svc = getServicePerformance(db, filters);
  assert.equal(svc.summary.mostPopularService.name, 'Consultation');
  assert.equal(svc.summary.leastBookedService.name, 'Quick Check');

  const cust = getCustomerIntelligence(db, filters);
  assert.equal(cust.uniqueCustomers, 4);
  assert.equal(cust.newCustomers, 3); // dana, evan, fran
  assert.equal(cust.returningCustomers, 1); // sam booked in Nov
  const serializedCust = JSON.stringify(cust);
  assert.equal(serializedCust.includes('sam@example.com'), false);
  assert.equal(serializedCust.includes('dana@example.com'), false);

  const ops = getUtilizationAndOperations(db, filters);
  assert.equal(ops.averageWaitingTime.available, false);
  assert.equal(ops.blockedSlotImpact.blockedProviderDays, 2);
  assert.equal(ops.blockedSlotImpact.estimatedLostHours, 8);

  const cancel = getCancellationAnalytics(db, filters);
  assert.equal(cancel.cancelledCount, 1);
  assert.equal(cancel.reasons[0].reason, 'Scheduling conflict');

  const wl = getWaitlistAnalytics(db, filters);
  assert.equal(wl.totalRequests, 2);
  assert.equal(wl.highPriorityCount, 1);
  assert.equal(wl.promotionRatePct, 50);
});

test('Forecasting produces labeled 7d/30d estimates and flags insufficient history', () => {
  const db = createTestDb();
  seedFixtureData(db);
  const filters = parseAnalyticsFilters({ startDate: '2026-12-01', endDate: '2026-12-10' });

  const forecast = getDemandForecast(db, filters);
  assert.equal(forecast.isEstimate, true);
  assert.equal(forecast.insufficientHistoricalData, true); // Only 6 active days in fixture
  assert.equal(forecast.forecast7Day.horizonDays, 7);
  assert.equal(forecast.forecast7Day.dailySeries.length, 7);
  assert.equal(forecast.forecast30Day.horizonDays, 30);
  assert.equal(forecast.forecast30Day.dailySeries.length, 30);

  const ma = calculateMovingAverage([2, 4, 6, 8], 2);
  assert.deepEqual(ma, [2, 3, 5, 7]);

  const insights = getBusinessInsights(db, filters);
  assert.ok(insights.insights.length > 0);
});

test('Empty database handles all analytics services without NaN or errors', () => {
  const db = createTestDb();
  const filters = parseAnalyticsFilters({ startDate: '2026-12-01', endDate: '2026-12-10' });

  const overview = getBusinessOverview(db, filters);
  assert.equal(overview.kpis.totalAppointments, 0);
  assert.equal(overview.kpis.completionRatePct, 0);
  assert.equal(overview.kpis.periodGrowthPct, 0);

  const trends = getAppointmentTrends(db, filters);
  assert.equal(trends.series.length, 10);

  const providers = getProviderPerformance(db, filters);
  assert.equal(providers.providers.length, 0);
  assert.equal(providers.summary.overallUtilizationPct, 0);

  const services = getServicePerformance(db, filters);
  assert.equal(services.services.length, 0);

  const customers = getCustomerIntelligence(db, filters);
  assert.equal(customers.uniqueCustomers, 0);
  assert.equal(customers.repeatBookingRatePct, 0);

  const ops = getUtilizationAndOperations(db, filters);
  assert.equal(ops.overallUtilizationPct, 0);

  const forecast = getDemandForecast(db, filters);
  assert.equal(forecast.insufficientHistoricalData, true);
  assert.equal(forecast.forecast7Day.estimatedTotalAppointments, 0);
});

test('CSV export neutralizes spreadsheet formula injection characters', () => {
  assert.equal(escapeCsvFormulaCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvFormulaCell('+1+1'), "'+1+1");
  assert.equal(escapeCsvFormulaCell('-2+3'), "'-2+3");
  assert.equal(escapeCsvFormulaCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(escapeCsvFormulaCell(' =1+1'), "' =1+1");
  assert.equal(escapeCsvFormulaCell('\t1+1'), "'\t1+1");

  const csv = buildCsv(['Name', 'Formula'], [['Safe', '=HYPERLINK("http://evil")']]);
  assert.ok(csv.includes(`"'=HYPERLINK(""http://evil"")"`));

  const db = createTestDb();
  seedFixtureData(db);
  db.prepare(`UPDATE providers SET name = '=EVIL()' WHERE id = 1`).run();
  const filters = parseAnalyticsFilters({ startDate: '2026-12-01', endDate: '2026-12-10' });
  const report = generateAnalyticsCsvReport(db, filters, 'providers');
  assert.ok(report.csv.includes("'=EVIL()"));
});

test('Analytics API endpoints enforce authorization and validate filters', async () => {
  const db = createTestDb();
  seedFixtureData(db);

  // 1. Default server without auth infrastructure must reject all analytics endpoints with 401
  const prevToken = process.env.ANALYTICS_API_TOKEN;
  delete process.env.ANALYTICS_API_TOKEN;
  const unauthServer = await startTestServer(db, null);

  try {
    const endpoints = [
      '/api/analytics/overview',
      '/api/analytics/appointment-trends',
      '/api/analytics/status-distribution',
      '/api/analytics/providers',
      '/api/analytics/services',
      '/api/analytics/customers',
      '/api/analytics/peak-hours',
      '/api/analytics/utilization',
      '/api/analytics/cancellations',
      '/api/analytics/waitlist',
      '/api/analytics/forecast',
      '/api/analytics/insights',
      '/api/analytics/export',
    ];

    for (const ep of endpoints) {
      const res = await fetch(`${unauthServer.baseUrl}${ep}`);
      assert.equal(res.status, 401, `Expected 401 for unauthenticated ${ep}`);
    }
  } finally {
    await new Promise(r => unauthServer.server.close(r));
    if (prevToken !== undefined) process.env.ANALYTICS_API_TOKEN = prevToken;
  }

  // 2. Non-admin role must receive 403 Forbidden
  const nonAdminServer = await startTestServer(db, { id: 9, role: 'client' });
  try {
    const res = await fetch(`${nonAdminServer.baseUrl}/api/analytics/overview`);
    assert.equal(res.status, 403);
  } finally {
    await new Promise(r => nonAdminServer.server.close(r));
  }

  // 3. Authorized admin user can access endpoints and receives 400 on invalid filters
  const adminServer = await startTestServer(db, { id: 1, role: 'admin' });
  try {
    const okRes = await fetch(`${adminServer.baseUrl}/api/analytics/overview?startDate=2026-12-01&endDate=2026-12-10`);
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.equal(body.kpis.totalAppointments, 5);

    const badDate = await fetch(`${adminServer.baseUrl}/api/analytics/overview?startDate=invalid-date`);
    assert.equal(badDate.status, 400);

    const exportRes = await fetch(`${adminServer.baseUrl}/api/analytics/export?startDate=2026-12-01&endDate=2026-12-10&reportType=summary`);
    assert.equal(exportRes.status, 200);
    assert.match(exportRes.headers.get('content-type'), /text\/csv/);
    const csvText = await exportRes.text();
    assert.ok(csvText.includes('Total Appointments,5'));
  } finally {
    await new Promise(r => adminServer.server.close(r));
  }
});
