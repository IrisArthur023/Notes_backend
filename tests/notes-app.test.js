import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VALID_FONTS,
  VALID_SIZES,
  MAX_TITLE_LENGTH,
  MAX_BODY_LENGTH,
  normalizeFormat,
  clampNoteFields,
  buildSidebarItems,
  isConfiguredValue
} from '../public/notes-helpers.js';
import {
  DRIVE_SCOPE,
  PICKER_MIME_TYPES,
  MAX_DRIVE_TEXT_LENGTH,
  DriveApiError,
  fetchDriveFileContent
} from '../public/drive.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('notes-helpers: normalizeFormat and clampNoteFields enforce valid defaults and limits', () => {
  assert.deepEqual(normalizeFormat({ font: 'Comic Sans', size: 99, bold: 1, italic: 0 }), {
    font: 'Georgia',
    size: 16,
    bold: true,
    italic: false,
    underline: false
  });
  assert.deepEqual(VALID_FONTS, ['Georgia', 'Arial', 'monospace']);
  assert.deepEqual(VALID_SIZES, [16, 18, 20, 24]);

  const longTitle = 'a'.repeat(250);
  const longBody = 'b'.repeat(100500);
  const clamped = clampNoteFields({ title: longTitle, body: longBody, font: 'Arial', size: 20, italic: true });
  assert.equal(clamped.title.length, MAX_TITLE_LENGTH);
  assert.equal(clamped.body.length, MAX_BODY_LENGTH);
  assert.equal(clamped.font, 'Arial');
  assert.equal(clamped.size, 20);
  assert.equal(clamped.italic, true);
});

test('notes-helpers: buildSidebarItems excludes soft-deleted notes and sorts notes + Drive files newest first', () => {
  const items = buildSidebarItems(
    [
      { id: 'n1', title: 'Old note', isDeleted: false, updatedAt: 1000 },
      { id: 'n2', title: 'Deleted note', isDeleted: true, updatedAt: 5000 },
      { id: 'n3', title: 'New note', isDeleted: false, updatedAt: 3000 }
    ],
    [
      { fileId: 'd1', name: 'Spec.txt', lastOpened: 2000 }
    ]
  );

  assert.deepEqual(items.map((item) => [item.kind, item.id]), [
    ['note', 'n3'],
    ['drive', 'd1'],
    ['note', 'n1']
  ]);
});

test('notes-helpers: isConfiguredValue rejects placeholders', () => {
  assert.equal(isConfiguredValue('YOUR_PROJECT_ID'), false);
  assert.equal(isConfiguredValue(''), false);
  assert.equal(isConfiguredValue('my-notes-project'), true);
});

test('drive: scope is drive.file only and Picker mime types exclude photos/videos', () => {
  assert.equal(DRIVE_SCOPE, 'https://www.googleapis.com/auth/drive.file');
  assert.equal(PICKER_MIME_TYPES, 'application/vnd.google-apps.document,text/plain,application/pdf');
});

test('drive: exports Google Docs as text/plain using Bearer token', async () => {
  const calls = [];
  const mockFetch = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('?fields=')) {
      return new Response(JSON.stringify({
        id: 'doc-1',
        name: 'Meeting Notes',
        mimeType: 'application/vnd.google-apps.document'
      }), { status: 200 });
    }
    return new Response('Hello from Google Docs', { status: 200 });
  };

  const result = await fetchDriveFileContent('doc-1', 'tok-123', mockFetch, true);
  assert.equal(result.previewOnly, false);
  assert.equal(result.name, 'Meeting Notes');
  assert.equal(result.text, 'Hello from Google Docs');
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /\/files\/doc-1\/export\?mimeType=text%2Fplain$/);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer tok-123');
});

test('drive: reads plain text files with alt=media', async () => {
  const calls = [];
  const mockFetch = async (url) => {
    calls.push(url);
    if (url.includes('?fields=')) {
      return new Response(JSON.stringify({
        id: 'txt-1',
        name: 'readme.txt',
        mimeType: 'text/plain'
      }), { status: 200 });
    }
    return new Response('Plain text body', { status: 200 });
  };

  const result = await fetchDriveFileContent('txt-1', 'tok-123', mockFetch, true);
  assert.equal(result.previewOnly, false);
  assert.equal(result.text, 'Plain text body');
  assert.match(calls[1], /\/files\/txt-1\?alt=media$/);
});

test('drive: PDFs return preview link only and sanitize non-https webViewLink', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({
      id: 'pdf-1',
      name: 'Report.pdf',
      mimeType: 'application/pdf',
      webViewLink: 'javascript:alert(1)'
    }), { status: 200 });
  };

  const result = await fetchDriveFileContent('pdf-1', 'tok-123', mockFetch, true);
  assert.equal(calls, 1);
  assert.equal(result.previewOnly, true);
  assert.equal(result.webViewLink, 'https://drive.google.com/file/d/pdf-1/view');
});

test('drive: maps 401, 403, 404, offline, missing token, unsupported mime, and oversized text errors', async () => {
  await assert.rejects(
    () => fetchDriveFileContent('doc-1', 'tok', async () => new Response('', { status: 401 }), true),
    (err) => err instanceof DriveApiError && err.code === 'token_expired' && err.requiresReauth === true
  );
  await assert.rejects(
    () => fetchDriveFileContent('doc-1', 'tok', async () => new Response('', { status: 403 }), true),
    (err) => err instanceof DriveApiError && err.code === 'access_denied' && err.requiresReauth === false
  );
  await assert.rejects(
    () => fetchDriveFileContent('doc-1', 'tok', async () => new Response('', { status: 404 }), true),
    (err) => err instanceof DriveApiError && err.code === 'not_found'
  );
  await assert.rejects(
    () => fetchDriveFileContent('doc-1', 'tok', async () => { throw new Error('offline'); }, false),
    (err) => err instanceof DriveApiError && err.code === 'offline'
  );
  await assert.rejects(
    () => fetchDriveFileContent('doc-1', null, async () => new Response('', { status: 200 }), true),
    (err) => err instanceof DriveApiError && err.code === 'token_missing' && err.requiresReauth === true
  );
  await assert.rejects(
    () => fetchDriveFileContent('img-1', 'tok', async () => new Response(JSON.stringify({
      id: 'img-1', name: 'photo.png', mimeType: 'image/png'
    }), { status: 200 }), true),
    (err) => err instanceof DriveApiError && err.code === 'unsupported_type'
  );
  await assert.rejects(
    () => fetchDriveFileContent('txt-big', 'tok', async (url) => {
      if (url.includes('?fields=')) {
        return new Response(JSON.stringify({ id: 'txt-big', name: 'big.txt', mimeType: 'text/plain' }), { status: 200 });
      }
      return new Response('x'.repeat(MAX_DRIVE_TEXT_LENGTH + 1), { status: 200 });
    }, true),
    (err) => err instanceof DriveApiError && err.code === 'too_large'
  );
});

test('frontend HTML, CSS, and JS meet spellcheck, privacy, accessibility, and XSS requirements', async () => {
  const [html, css, appJs, driveJs] = await Promise.all([
    readFile(path.join(rootDir, 'public/index.html'), 'utf8'),
    readFile(path.join(rootDir, 'public/styles.css'), 'utf8'),
    readFile(path.join(rootDir, 'public/app.js'), 'utf8'),
    readFile(path.join(rootDir, 'public/drive.js'), 'utf8')
  ]);

  // Browser-native spellcheck & autocorrect attributes on editable fields, off on Drive preview
  assert.match(html, /<html lang="en">/);
  assert.match(html, /id="titleInput"[^>]*spellcheck="true"[^>]*autocorrect="on"[^>]*lang="en"/);
  assert.match(html, /id="bodyInput"[^>]*spellcheck="true"[^>]*autocorrect="on"[^>]*autocapitalize="sentences"[^>]*lang="en"/);
  assert.match(html, /id="drivePreview"[^>]*spellcheck="false"/);
  assert.match(appJs, /setSpellcheckAttributes\(false\)/);
  assert.match(appJs, /setSpellcheckAttributes\(true\)/);

  // No AI features remain
  assert.doesNotMatch(html, /checkWriting|suggestionsPanel|Gemini/i);
  assert.doesNotMatch(appJs, /writing-check|generativelanguage|gemini/i);

  // Privacy note covers Firestore, Drive read-only, and browser enhanced spellcheck
  assert.match(html, /privacy-note/);
  assert.match(html, /Firestore/);
  assert.match(html, /read-only/i);
  assert.match(html, /enhanced spellcheck/i);

  // No innerHTML or localStorage anywhere in client JS
  assert.doesNotMatch(appJs, /innerHTML/);
  assert.doesNotMatch(driveJs, /innerHTML/);
  assert.doesNotMatch(appJs, /localStorage/);
  assert.doesNotMatch(driveJs, /localStorage/);

  // Sign-out clears in-memory tokens and Firestore IndexedDB cache
  assert.match(appJs, /clearDriveToken\(\)/);
  assert.match(appJs, /clearIndexedDbPersistence\(db\)/);
  assert.match(appJs, /window\.deleteAllMyNotes\s*=/);

  // 44px targets and focus-visible preserved in CSS
  assert.match(css, /min-height:44px/);
  assert.match(css, /:focus-visible/);
});
