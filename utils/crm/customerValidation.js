const { AppError } = require('../../middleware/errorHandler');
const {
  isNonEmptyString,
  isValidEmail,
  isValidPhoneNumber,
  isValidDate,
  parsePositiveInt,
  parsePaginationParams,
} = require('../validators');

const CUSTOMER_STATUSES = ['active', 'inactive', 'archived'];
const COMMUNICATION_CHANNELS = ['email', 'sms', 'phone', 'none'];
const NOTE_CATEGORIES = ['general', 'clinical_admin', 'billing', 'preference', 'alert'];
const TICKET_CATEGORIES = ['booking', 'billing', 'service', 'technical', 'feedback', 'other'];
const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const TICKET_STATUSES = ['open', 'assigned', 'in_progress', 'resolved', 'closed'];
const FOLLOWUP_STATUSES = ['pending', 'completed', 'cancelled'];
const FEEDBACK_STATUSES = ['pending', 'published', 'flagged', 'hidden'];

function validateCustomerInput(body = {}, { partial = false } = {}) {
  const out = {};

  if (!partial || body.fullName !== undefined) {
    if (!isNonEmptyString(body.fullName)) {
      throw new AppError('fullName must be a non-empty string', 400);
    }
    out.fullName = body.fullName.trim();
  }

  if (body.email !== undefined) {
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    if (email && !isValidEmail(email)) {
      throw new AppError('Invalid email format', 400);
    }
    out.email = email;
  } else if (!partial) {
    out.email = '';
  }

  if (body.phone !== undefined) {
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    if (phone && !isValidPhoneNumber(phone)) {
      throw new AppError('Invalid phone number format', 400);
    }
    out.phone = phone;
  } else if (!partial) {
    out.phone = '';
  }

  if (body.status !== undefined) {
    if (!CUSTOMER_STATUSES.includes(body.status)) {
      throw new AppError(`Invalid customer status. Allowed: ${CUSTOMER_STATUSES.join(', ')}`, 400);
    }
    out.status = body.status;
  }

  if (body.preferredProviderId !== undefined) {
    out.preferredProviderId = body.preferredProviderId === null || body.preferredProviderId === ''
      ? null
      : parsePositiveInt(body.preferredProviderId, 'preferredProviderId');
  }

  if (body.preferredServiceId !== undefined) {
    out.preferredServiceId = body.preferredServiceId === null || body.preferredServiceId === ''
      ? null
      : parsePositiveInt(body.preferredServiceId, 'preferredServiceId');
  }

  if (body.registeredAt !== undefined) {
    if (!isValidDate(body.registeredAt)) {
      throw new AppError('Invalid registeredAt date (expected YYYY-MM-DD)', 400);
    }
    out.registeredAt = body.registeredAt;
  }

  return out;
}

function resolveCrmActor(req) {
  if (req?.user?.email) return String(req.user.email);
  if (req?.user?.name) return String(req.user.name);
  if (req?.user?.id !== undefined) return `User:${req.user.id}`;
  return 'AuthorizedStaff';
}

module.exports = {
  CUSTOMER_STATUSES,
  COMMUNICATION_CHANNELS,
  NOTE_CATEGORIES,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  FOLLOWUP_STATUSES,
  FEEDBACK_STATUSES,
  validateCustomerInput,
  resolveCrmActor,
  parsePositiveInt,
  parsePaginationParams,
};
