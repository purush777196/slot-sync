class AppError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

function notFoundHandler(req, res, next) {
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(404).json({ error: 'API route not found', path: req.originalUrl });
  }
  next();
}

function errorHandler(err, req, res, next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';
  let code = err.code;

  if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    statusCode = 409;
    message = 'This time slot or record already exists.';
    code = 'CONFLICT';
  } else if (err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY' || err.code === 'SQLITE_CONSTRAINT_CHECK') {
    statusCode = 400;
    message = 'Invalid request: constraint violation.';
    code = 'BAD_REQUEST';
  } else if (err instanceof AppError) {
    statusCode = err.statusCode;
    message = err.message;
    code = err.code;
  } else if (statusCode === 500) {
    console.error('Unexpected error:', err);
    message = 'Internal Server Error';
  }

  res.status(statusCode).json({ error: message, code });
}

module.exports = { AppError, notFoundHandler, errorHandler };