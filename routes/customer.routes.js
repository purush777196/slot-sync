const express = require('express');
const defaultDb = require('../database');
const { requireCustomerOrStaff, assertCustomerOwnership } = require('../middleware/crmAuth');
const { resolveCrmActor } = require('../utils/crm/customerValidation');
const {
  getCustomerById,
  updateCustomer,
  getCustomerPreferences,
  updateCustomerPreferencesTx,
} = require('../services/crm/customer.service');
const { getCustomerAppointments } = require('../services/crm/customerHistory.service');
const { getCustomerTimeline } = require('../services/crm/activityTimeline.service');

/**
 * Customer self-service / portal routes with record-ownership enforcement.
 */
function createCustomerRouter(db = defaultDb) {
  const router = express.Router();
  router.use(requireCustomerOrStaff);

  router.get('/:id', (req, res, next) => {
    try {
      assertCustomerOwnership(req, db, req.params.id);
      res.json(getCustomerById(db, req.params.id, {
        includeContactInfo: true,
        includePrivate: req.crmPermissions.isStaff,
      }));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', (req, res, next) => {
    try {
      assertCustomerOwnership(req, db, req.params.id);
      const body = { ...(req.body || {}) };
      if (!req.crmPermissions.isStaff) delete body.status; // Customers cannot alter their archive/status
      res.json(updateCustomer(db, req.params.id, body, resolveCrmActor(req)));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/appointments', (req, res, next) => {
    try {
      assertCustomerOwnership(req, db, req.params.id);
      res.json(getCustomerAppointments(db, req.params.id, req.query));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/timeline', (req, res, next) => {
    try {
      assertCustomerOwnership(req, db, req.params.id);
      res.json(getCustomerTimeline(db, req.params.id, req.query, {
        includeFinancial: req.crmPermissions.isStaff,
      }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/preferences', (req, res, next) => {
    try {
      assertCustomerOwnership(req, db, req.params.id);
      res.json(getCustomerPreferences(db, req.params.id));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id/preferences', (req, res, next) => {
    try {
      assertCustomerOwnership(req, db, req.params.id);
      updateCustomerPreferencesTx(db, Number(req.params.id), req.body || {});
      res.json(getCustomerPreferences(db, req.params.id));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

const defaultRouter = createCustomerRouter(defaultDb);
defaultRouter.createCustomerRouter = createCustomerRouter;

module.exports = defaultRouter;
