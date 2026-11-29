export function notFound(req, res, next) {
  const error = new Error(`Resource Not Found - ${req.originalUrl}`);
  res.status(404);
  next(error);
}

export function errorHandler(err, req, res, next) {
  const statusCode =
    res.statusCode !== 200
      ? res.statusCode
      : err?.status || err?.statusCode || 500;
  res.status(statusCode).json({
    success: false,
    message: err.message,
    code: err?.code,
    stack: process.env.NODE_ENV === 'production' ? null : err.stack,
  });
}
