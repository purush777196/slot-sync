require('./database');
const db = require('./database');

const express = require('express');
const path = require('path');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

// Modular route handlers
const clientRoutes = require('./routes/client.routes');
const providerRoutes = require('./routes/provider.routes');
const receptionRoutes = require('./routes/reception.routes');
const adminRoutes = require('./routes/admin.routes');
const waitlistRoutes = require('./routes/waitlist.routes');
const notificationsRoutes = require('./routes/notifications.routes');
const analyticsRoutes = require('./routes/analytics.routes');
const financeRoutes = require('./routes/finance.routes');
const crmRoutes = require('./routes/crm.routes');
const customerRoutes = require('./routes/customer.routes');
const supportRoutes = require('./routes/support.routes');
const feedbackRoutes = require('./routes/feedback.routes');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`[${req.method}] ${req.originalUrl} -> ${res.statusCode} (${durationMs.toFixed(0)}ms)`);
  });
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/api/health', (req, res) => {
  try {
    db.prepare('SELECT 1').get();

    const counts = {
      providers: db.prepare('SELECT COUNT(*) as count FROM providers').get().count,
      services: db.prepare('SELECT COUNT(*) as count FROM services').get().count,
      appointments: db.prepare('SELECT COUNT(*) as count FROM appointments').get().count,
      waitlist: db.prepare('SELECT COUNT(*) as count FROM waitlist').get().count,
      notifications: db.prepare('SELECT COUNT(*) as count FROM notifications').get().count,
    };

    res.json({
      status: 'ok',
      database: 'connected',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      counts,
    });
  } catch (err) {
    console.error('Health check failed:', err);
    res.status(500).json({ status: 'error', database: 'disconnected' });
  }
});

// Modular API routes
app.use('/api', clientRoutes);
app.use('/api/provider', providerRoutes);
app.use('/api/reception', receptionRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/waitlist', waitlistRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/crm', crmRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/feedback', feedbackRoutes);

app.use('/api', notFoundHandler);
app.use(errorHandler);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`SlotSync server running at http://localhost:${PORT}`);
  });
}

module.exports = app;