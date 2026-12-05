import { Router } from 'express';
import { validateNote } from '../middleware/validateNote.js';
import { findNote } from '../middleware/findNote.js';
import {
  getAllNotes,
  getOneNote,
  createNote,
  updateNote,
  deleteNote
} from '../controllers/notesController.js';

const router = Router();

router.get('/', getAllNotes);
router.post('/', validateNote, createNote);
router.get('/:id', findNote, getOneNote);
router.patch('/:id', findNote, updateNote);
router.delete('/:id', findNote, deleteNote);

export default router;
