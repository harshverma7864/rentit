// Error that carries an HTTP status (and optional extra JSON fields).
class HttpError extends Error {
  constructor(statusCode, message, extra = {}) {
    super(message);
    this.statusCode = statusCode;
    this.extra = extra;
  }
}

const sendError = (res, error) => {
  if (error instanceof HttpError) {
    return res.status(error.statusCode).json({ error: error.message, ...error.extra });
  }
  if (error.name === 'SequelizeUniqueConstraintError') {
    const field = error.errors?.[0]?.path || 'value';
    return res.status(400).json({ error: `That ${field.replace(/_/g, ' ')} is already in use` });
  }
  return res.status(400).json({ error: error.message });
};

module.exports = { HttpError, sendError };
