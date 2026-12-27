import { discardRequestFiles } from './uploadMiddleware.js';

export const notFound = (req, res, next) => {
  const error = new Error('Resource not found.');
  res.status(404);
  next(error);
};

export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);

  let statusCode = err.statusCode || (res.statusCode !== 200 ? res.statusCode : 500);
  let message = err.message || 'Internal server error';

  if (err.name === 'CastError') {
    statusCode = 400;
    message = 'Invalid resource identifier.';
  }

  if (err.name === 'ValidationError') {
    statusCode = 400;
    message = Object.values(err.errors).map((item) => item.message).join(' ');
  }

  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    statusCode = 400;
    message = 'Invalid JSON payload.';
  }

  if (err.type === 'entity.too.large') {
    statusCode = 413;
    message = 'Request payload is too large.';
  }

  if (err.code === 11000) {
    statusCode = 400;
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    message = `A record with this ${field} already exists.`;
  }

  if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 400;
    message = 'File is too large. Maximum size is 5 MB.';
  }

  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
    statusCode = 400;
    message = 'Too many or unexpected file uploads.';
  }

  if (statusCode >= 400 && !req.uploadCommitted) {
    discardRequestFiles(req);
  }

  if (statusCode >= 500) {
    console.error('Server error:', err);
  }

  const safeMessage = statusCode >= 500 && process.env.NODE_ENV === 'production'
    ? 'Internal server error'
    : message;

  res.status(statusCode).json({ message: safeMessage });
};

export default errorHandler;
