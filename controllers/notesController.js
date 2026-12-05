import {
  listNotesData,
  createNoteData,
  updateNoteData,
  deleteNoteData
} from '../data/db.js';

export function getAllNotes(_req, res) {
  res.json(listNotesData());
}

export function getOneNote(req, res) {
  res.json(req.note);
}

export function createNote(req, res) {
  const note = createNoteData({
    title: req.body.title,
    body: req.body.body ?? ''
  });
  res.status(201).json(note);
}

export function updateNote(req, res) {
  const { title, body } = req.body ?? {};
  if (title !== undefined && (typeof title !== 'string' || title.trim().length < 3)) {
    return res.status(400).json({ error: 'Title must be at least 3 characters long.' });
  }
  if (body !== undefined && typeof body !== 'string') {
    return res.status(400).json({ error: 'Body must be a string.' });
  }
  if (title === undefined && body === undefined) {
    return res.status(400).json({ error: 'Provide title or body to update.' });
  }
  const updated = updateNoteData(req.note, { title, body });
  res.json(updated);
}

export function deleteNote(req, res) {
  const deleted = deleteNoteData(req.note.id);
  res.json({ deleted });
}
