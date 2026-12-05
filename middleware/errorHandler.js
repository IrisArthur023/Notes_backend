export function notFound(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, _req, res, _next) {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  const status = err?.status || err?.statusCode || 500;
  const message = status >= 500 ? 'Internal server error.' : (err.message || 'Request failed.');
  if (status >= 500) {
    console.error(err);
  }
  res.status(status).json({ error: message });
}
