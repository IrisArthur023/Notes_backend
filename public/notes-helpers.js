export const VALID_FONTS = ['Georgia', 'Arial', 'monospace'];
export const VALID_SIZES = [16, 18, 20, 24];
export const MAX_TITLE_LENGTH = 199;
export const MAX_BODY_LENGTH = 100000;

export function normalizeFormat(note = {}) {
  const font = VALID_FONTS.includes(note.font) ? note.font : 'Georgia';
  const sizeNum = Number(note.size);
  const size = VALID_SIZES.includes(sizeNum) ? sizeNum : 16;
  return {
    font,
    size,
    bold: Boolean(note.bold),
    italic: Boolean(note.italic),
    underline: Boolean(note.underline)
  };
}

export function clampNoteFields({ title = '', body = '', font, size, bold, italic, underline }) {
  const format = normalizeFormat({ font, size, bold, italic, underline });
  return {
    title: String(title).slice(0, MAX_TITLE_LENGTH),
    body: String(body).slice(0, MAX_BODY_LENGTH),
    ...format
  };
}

export function toMillis(value) {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  return 0;
}

export function buildSidebarItems(notes = [], driveFiles = []) {
  const activeNotes = notes
    .filter((note) => !note.isDeleted)
    .map((note) => ({
      ...note,
      kind: 'note',
      sortTime: toMillis(note.updatedAt) || toMillis(note.createdAt)
    }));

  const readonlyDrive = driveFiles.map((file) => ({
    ...file,
    id: file.fileId,
    title: file.name,
    kind: 'drive',
    sortTime: toMillis(file.lastOpened)
  }));

  return [...activeNotes, ...readonlyDrive].sort((a, b) => b.sortTime - a.sortTime);
}

export function isConfiguredValue(value) {
  return Boolean(value && typeof value === 'string' && !value.startsWith('YOUR_'));
}
