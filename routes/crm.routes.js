const express = require('express');
const defaultDb = require('../database');
const { requireCrmStaff, requireCrmExportPermission } = require('../middleware/crmAuth');
const { resolveCrmActor } = require('../utils/crm/customerValidation');

const {
  getCrmOverview,
  listCustomers,
  createCustomer,
  getCustomerById,
  updateCustomer,
  getCustomerPreferences,
  updateCustomerPreferencesTx,
  archiveCustomer,
  restoreCustomer,
} = require('../services/crm/customer.service');
const { getCustomerAppointments } = require('../services/crm/customerHistory.service');
const { getCustomerTimeline, logCustomerActivity } = require('../services/crm/activityTimeline.service');
const {
  listSegments,
  createSegment,
  updateSegment,
  getSegmentCustomers,
} = require('../services/crm/segmentation.service');
const {
  submitFeedback,
  listFeedback,
  updateFeedbackStatus,
  respondToFeedback,
} = require('../services/crm/feedback.service');
const {
  createTicket,
  listTickets,
  getTicketById,
  updateTicketStatus,
  assignTicket,
  addTicketMessage,
} = require('../services/crm/supportTicket.service');
const {
  createFollowup,
  listFollowups,
  updateFollowup,
  completeFollowup,
} = require('../services/crm/followup.service');
const {
  listCustomerNotes,
  createCustomerNote,
  updateCustomerNote,
  listTags,
  createTag,
  assignTagToCustomer,
  removeTagFromCustomer,
} = require('../services/crm/customerNotes.service');
const { listCustomerCommunications, logCommunication } = require('../services/crm/communication.service');
const { getCustomerAnalytics } = require('../services/crm/customerAnalytics.service');
const { getCustomerRecommendations, dismissRecommendation } = require('../services/crm/recommendation.service');
const {
  getImportTemplateCsv,
  previewCustomerImport,
  executeCustomerImport,
  listImportHistory,
} = require('../services/crm/customerImport.service');
const { exportCrmCsv } = require('../services/crm/customerExport.service');

/**
 * Creates the CRM management Express router bound to a SQLite database.
 * @param {import('better-sqlite3').Database} [db]
 * @returns {import('express').Router}
 */
function createCrmRouter(db = defaultDb) {
  const router = express.Router();
  router.use(requireCrmStaff);

  // Overview
  router.get('/overview', (req, res, next) => {
    try {
      res.json(getCrmOverview(db));
    } catch (err) {
      next(err);
    }
  });

  // Customer management
  router.get('/customers', (req, res, next) => {
    try {
      res.json(listCustomers(db, req.query, {
        includeContactInfo: req.crmPermissions.includeContactInfo,
      }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/customers', (req, res, next) => {
    try {
      const created = createCustomer(db, req.body || {}, resolveCrmActor(req));
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  router.get('/customers/:id', (req, res, next) => {
    try {
      res.json(getCustomerById(db, req.params.id, {
        includeContactInfo: req.crmPermissions.includeContactInfo,
        includePrivate: req.crmPermissions.includePrivateNotes,
      }));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/customers/:id', (req, res, next) => {
    try {
      res.json(updateCustomer(db, req.params.id, req.body || {}, resolveCrmActor(req)));
    } catch (err) {
      next(err);
    }
  });

  router.post('/customers/:id/archive', (req, res, next) => {
    try {
      res.json(archiveCustomer(db, req.params.id, resolveCrmActor(req)));
    } catch (err) {
      next(err);
    }
  });

  router.post('/customers/:id/restore', (req, res, next) => {
    try {
      res.json(restoreCustomer(db, req.params.id, resolveCrmActor(req)));
    } catch (err) {
      next(err);
    }
  });

  // Customer history & preferences
  router.get('/customers/:id/appointments', (req, res, next) => {
    try {
      res.json(getCustomerAppointments(db, req.params.id, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.get('/customers/:id/timeline', (req, res, next) => {
    try {
      res.json(getCustomerTimeline(db, req.params.id, req.query, { includeFinancial: true }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/customers/:id/preferences', (req, res, next) => {
    try {
      res.json(getCustomerPreferences(db, req.params.id));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/customers/:id/preferences', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const actor = resolveCrmActor(req);
      const current = getCustomerPreferences(db, id);
      updateCustomerPreferencesTx(db, current.customerId, req.body || {});
      logCustomerActivity(db, {
        customerId: current.customerId,
        actor,
        activityType: 'PREFERENCES_UPDATED',
        entityType: 'preferences',
        entityId: current.customerId,
        summary: 'Updated communication preferences',
      });
      res.json(getCustomerPreferences(db, id));
    } catch (err) {
      next(err);
    }
  });

  // Segmentation
  router.get('/segments', (req, res, next) => {
    try {
      res.json(listSegments(db));
    } catch (err) {
      next(err);
    }
  });

  router.post('/segments', (req, res, next) => {
    try {
      const segment = createSegment(db, req.body || {}, resolveCrmActor(req));
      res.status(201).json({ segment });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/segments/:id', (req, res, next) => {
    try {
      const segment = updateSegment(db, req.params.id, req.body || {}, resolveCrmActor(req));
      res.json({ segment });
    } catch (err) {
      next(err);
    }
  });

  router.get('/segments/:id/customers', (req, res, next) => {
    try {
      res.json(getSegmentCustomers(db, req.params.id, req.query, {
        includeContactInfo: req.crmPermissions.includeContactInfo,
      }));
    } catch (err) {
      next(err);
    }
  });

  // Feedback
  router.get('/feedback', (req, res, next) => {
    try {
      res.json(listFeedback(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/feedback', (req, res, next) => {
    try {
      const feedback = submitFeedback(db, req.body || {}, resolveCrmActor(req));
      res.status(201).json({ feedback });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/feedback/:id/status', (req, res, next) => {
    try {
      const feedback = updateFeedbackStatus(db, req.params.id, req.body?.status, resolveCrmActor(req));
      res.json({ feedback });
    } catch (err) {
      next(err);
    }
  });

  router.post('/feedback/:id/respond', (req, res, next) => {
    try {
      const feedback = respondToFeedback(db, req.params.id, req.body?.response, resolveCrmActor(req));
      res.json({ feedback });
    } catch (err) {
      next(err);
    }
  });

  // Support tickets
  router.get('/tickets', (req, res, next) => {
    try {
      res.json(listTickets(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/tickets', (req, res, next) => {
    try {
      const ticket = createTicket(db, { ...(req.body || {}), senderType: 'staff' }, resolveCrmActor(req));
      res.status(201).json(ticket);
    } catch (err) {
      next(err);
    }
  });

  router.get('/tickets/:id', (req, res, next) => {
    try {
      res.json(getTicketById(db, req.params.id, { includeInternal: true }));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/tickets/:id/status', (req, res, next) => {
    try {
      res.json(updateTicketStatus(db, req.params.id, req.body || {}, resolveCrmActor(req)));
    } catch (err) {
      next(err);
    }
  });

  router.post('/tickets/:id/messages', (req, res, next) => {
    try {
      const data = addTicketMessage(db, req.params.id, req.body || {}, {
        actor: resolveCrmActor(req),
        isStaff: true,
      });
      res.status(201).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/tickets/:id/assign', (req, res, next) => {
    try {
      res.json(assignTicket(db, req.params.id, req.body?.assignedTo, resolveCrmActor(req)));
    } catch (err) {
      next(err);
    }
  });

  // Follow-ups
  router.get('/followups', (req, res, next) => {
    try {
      res.json(listFollowups(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/followups', (req, res, next) => {
    try {
      const followup = createFollowup(db, req.body || {}, resolveCrmActor(req));
      res.status(201).json({ followup });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/followups/:id', (req, res, next) => {
    try {
      const followup = updateFollowup(db, req.params.id, req.body || {}, resolveCrmActor(req));
      res.json({ followup });
    } catch (err) {
      next(err);
    }
  });

  router.post('/followups/:id/complete', (req, res, next) => {
    try {
      const followup = completeFollowup(db, req.params.id, req.body || {}, resolveCrmActor(req));
      res.json({ followup });
    } catch (err) {
      next(err);
    }
  });

  // Notes & Tags
  router.get('/customers/:id/notes', (req, res, next) => {
    try {
      res.json(listCustomerNotes(db, req.params.id, {
        includePrivate: req.crmPermissions.includePrivateNotes,
      }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/customers/:id/notes', (req, res, next) => {
    try {
      const note = createCustomerNote(db, req.params.id, req.body || {}, resolveCrmActor(req));
      res.status(201).json({ note });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/customers/:id/notes/:noteId', (req, res, next) => {
    try {
      const note = updateCustomerNote(db, req.params.id, req.params.noteId, req.body || {}, resolveCrmActor(req));
      res.json({ note });
    } catch (err) {
      next(err);
    }
  });

  router.get('/tags', (req, res, next) => {
    try {
      res.json(listTags(db));
    } catch (err) {
      next(err);
    }
  });

  router.post('/tags', (req, res, next) => {
    try {
      const tag = createTag(db, req.body || {}, resolveCrmActor(req));
      res.status(201).json({ tag });
    } catch (err) {
      next(err);
    }
  });

  router.post('/customers/:id/tags', (req, res, next) => {
    try {
      res.status(201).json(assignTagToCustomer(db, req.params.id, req.body?.tagId, resolveCrmActor(req)));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/customers/:id/tags/:tagId', (req, res, next) => {
    try {
      res.json(removeTagFromCustomer(db, req.params.id, req.params.tagId, resolveCrmActor(req)));
    } catch (err) {
      next(err);
    }
  });

  // Communications
  router.get('/communications', (req, res, next) => {
    try {
      res.json(listCustomerCommunications(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/communications', (req, res, next) => {
    try {
      const b = req.body || {};
      const id = logCommunication(db, {
        customerId: Number(b.customerId),
        type: b.type || 'general',
        channel: b.channel || 'email',
        subject: b.subject || '',
        message: b.message || '',
        deliveryConfirmed: b.deliveryConfirmed === true,
        actor: resolveCrmActor(req),
      });
      res.status(201).json({ id, deliveryConfirmed: b.deliveryConfirmed === true });
    } catch (err) {
      next(err);
    }
  });

  // Analytics & Recommendations
  router.get('/analytics', (req, res, next) => {
    try {
      res.json(getCustomerAnalytics(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.get('/recommendations', (req, res, next) => {
    try {
      res.json(getCustomerRecommendations(db, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/recommendations/dismiss', (req, res, next) => {
    try {
      res.json(dismissRecommendation(db, req.body || {}, resolveCrmActor(req)));
    } catch (err) {
      next(err);
    }
  });

  // Import & Export
  router.get('/export', requireCrmExportPermission, (req, res, next) => {
    try {
      const exported = exportCrmCsv(db, req.query);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(exported.csv);
    } catch (err) {
      next(err);
    }
  });

  router.get('/import/template', requireCrmExportPermission, (req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="slotsync-customer-import-template.csv"');
    res.send(getImportTemplateCsv());
  });

  router.get('/import/history', (req, res, next) => {
    try {
      res.json(listImportHistory(db));
    } catch (err) {
      next(err);
    }
  });

  router.post('/import/preview', (req, res, next) => {
    try {
      res.json(previewCustomerImport(db, req.body || {}));
    } catch (err) {
      next(err);
    }
  });

  router.post('/import/execute', (req, res, next) => {
    try {
      res.status(201).json(executeCustomerImport(db, req.body || {}, resolveCrmActor(req)));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

const defaultRouter = createCrmRouter(defaultDb);
defaultRouter.createCrmRouter = createCrmRouter;

module.exports = defaultRouter;
