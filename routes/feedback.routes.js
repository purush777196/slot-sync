const express = require('express');
const defaultDb = require('../database');
const { requireCustomerOrStaff, assertCustomerOwnership } = require('../middleware/crmAuth');
const { resolveCrmActor } = require('../utils/crm/customerValidation');
const { submitFeedback, listFeedback } = require('../services/crm/feedback.service');

/**
 * Feedback routes supporting customer submissions (completed appointment eligibility
 * and ownership checks) and published feedback listing.
 */
function createFeedbackRouter(db = defaultDb) {
  const router = express.Router();
  router.use(requireCustomerOrStaff);

  router.get('/', (req, res, next) => {
    try {
      const query = { ...req.query };
      if (!req.crmPermissions.isStaff) {
        query.status = 'published';
      }
      res.json(listFeedback(db, query));
    } catch (err) {
      next(err);
    }
  });

  router.post('/', (req, res, next) => {
    try {
      const body = { ...(req.body || {}) };
      if (!req.crmPermissions.isStaff && body.customerId) {
        assertCustomerOwnership(req, db, body.customerId);
      }
      const feedback = submitFeedback(db, body, resolveCrmActor(req));
      res.status(201).json({ feedback });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

const defaultRouter = createFeedbackRouter(defaultDb);
defaultRouter.createFeedbackRouter = createFeedbackRouter;

module.exports = defaultRouter;
