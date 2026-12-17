const express = require('express');
const defaultDb = require('../database');
const { requireCustomerOrStaff, assertCustomerOwnership } = require('../middleware/crmAuth');
const { resolveCrmActor } = require('../utils/crm/customerValidation');
const {
  createTicket,
  listTickets,
  getTicketById,
  addTicketMessage,
} = require('../services/crm/supportTicket.service');

/**
 * Support ticket portal routes enforcing ownership and hiding internal staff notes
 * (`is_internal = 1`) from customer callers.
 */
function createSupportRouter(db = defaultDb) {
  const router = express.Router();
  router.use(requireCustomerOrStaff);

  router.get('/tickets', (req, res, next) => {
    try {
      const query = { ...req.query };
      if (!req.crmPermissions.isStaff) {
        if (!req.crmPermissions.customerId) {
          return res.json({ tickets: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } });
        }
        query.customerId = req.crmPermissions.customerId;
      }
      res.json(listTickets(db, query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/tickets', (req, res, next) => {
    try {
      const body = { ...(req.body || {}) };
      if (!req.crmPermissions.isStaff) {
        const cid = body.customerId ?? req.crmPermissions.customerId;
        assertCustomerOwnership(req, db, cid);
        body.customerId = cid;
        body.senderType = 'customer';
      }
      const created = createTicket(db, body, resolveCrmActor(req));
      if (!req.crmPermissions.isStaff) {
        created.messages = created.messages.filter(m => !m.isInternal);
        created.history = [];
      }
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  router.get('/tickets/:id', (req, res, next) => {
    try {
      const data = getTicketById(db, req.params.id, {
        includeInternal: req.crmPermissions.isStaff,
      });
      assertCustomerOwnership(req, db, data.ticket.customerId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/tickets/:id/messages', (req, res, next) => {
    try {
      const existing = getTicketById(db, req.params.id, { includeInternal: false });
      assertCustomerOwnership(req, db, existing.ticket.customerId);
      const updated = addTicketMessage(db, req.params.id, req.body || {}, {
        actor: resolveCrmActor(req),
        isStaff: req.crmPermissions.isStaff,
      });
      res.status(201).json(updated);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

const defaultRouter = createSupportRouter(defaultDb);
defaultRouter.createSupportRouter = createSupportRouter;

module.exports = defaultRouter;
