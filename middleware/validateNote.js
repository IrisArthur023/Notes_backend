export function validateNote(req, res, next) {
  const { title, body } = req.body ?? {};
  if (typeof title !== 'string' || title.trim().length < 3) {
    return res.status(400).json({ error: 'Title must be at least 3 characters long.' });
  }
  if (body !== undefined && typeof body !== 'string') {
    return res.status(400).json({ error: 'Body must be a string.' });
  }
  next();
}
