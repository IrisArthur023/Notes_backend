import { getNoteData } from '../data/db.js';

export function findNote(req, res, next) {
  const note = getNoteData(req.params.id);
  if (!note) {
    return res.status(404).json({ error: 'Note not found.' });
  }
  req.note = note;
  next();
}
