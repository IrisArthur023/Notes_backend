import { randomUUID } from 'node:crypto';

let notes = [];

export function listNotesData() {
  return [...notes];
}

export function getNoteData(id) {
  return notes.find((note) => note.id === id) || null;
}

export function createNoteData({ title, body = '' }) {
  const now = new Date().toISOString();
  const note = {
    id: randomUUID(),
    title: title.trim(),
    body,
    createdAt: now,
    updatedAt: now
  };
  notes.push(note);
  return note;
}

export function updateNoteData(note, updates) {
  if (updates.title !== undefined) {
    note.title = updates.title.trim();
  }
  if (updates.body !== undefined) {
    note.body = updates.body;
  }
  note.updatedAt = new Date().toISOString();
  return note;
}

export function deleteNoteData(id) {
  const index = notes.findIndex((note) => note.id === id);
  if (index === -1) return null;
  const [removed] = notes.splice(index, 1);
  return removed;
}

export function resetNotesData(seed = []) {
  notes = seed.map((item) => ({ ...item }));
}
