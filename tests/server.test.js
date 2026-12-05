import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import app from '../server.js';
import { resetNotesData } from '../data/db.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test.beforeEach(() => {
  resetNotesData();
});

test('server.js stays under 25 lines', async () => {
  const source = await readFile(path.join(rootDir, 'server.js'), 'utf8');
  const lines = source.trimEnd().split(/\r?\n/);
  assert.ok(lines.length < 25, `Expected server.js < 25 lines, got ${lines.length}`);
});

test('validateNote rejects POST /notes with title shorter than 3 characters', async () => {
  for (const title of ['', 'ab', '  a ', 123]) {
    const res = await fetch(`${baseUrl}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, body: 'content' })
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.match(data.error, /3 characters/);
  }
});

test('CRUD lifecycle: POST /notes, GET /notes, GET /notes/:id, PATCH /notes/:id, DELETE /notes/:id', async () => {
  // POST /notes
  const createRes = await fetch(`${baseUrl}/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '  Grocery List  ', body: 'Milk and eggs' })
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.title, 'Grocery List');
  assert.equal(created.body, 'Milk and eggs');
  assert.ok(created.id);

  // GET /notes
  const listRes = await fetch(`${baseUrl}/notes`);
  assert.equal(listRes.status, 200);
  const list = await listRes.json();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, created.id);

  // GET /notes/:id (findNote -> req.note)
  const oneRes = await fetch(`${baseUrl}/notes/${created.id}`);
  assert.equal(oneRes.status, 200);
  const one = await oneRes.json();
  assert.equal(one.id, created.id);

  // PATCH /notes/:id (findNote -> req.note)
  const patchRes = await fetch(`${baseUrl}/notes/${created.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Updated List', body: 'Bread' })
  });
  assert.equal(patchRes.status, 200);
  const patched = await patchRes.json();
  assert.equal(patched.title, 'Updated List');
  assert.equal(patched.body, 'Bread');

  // PATCH invalid title
  const badPatch = await fetch(`${baseUrl}/notes/${created.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'hi' })
  });
  assert.equal(badPatch.status, 400);

  // DELETE /notes/:id (findNote -> req.note)
  const delRes = await fetch(`${baseUrl}/notes/${created.id}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  const delBody = await delRes.json();
  assert.equal(delBody.deleted.id, created.id);

  // Subsequent GET / PATCH / DELETE return 404 via findNote
  for (const method of ['GET', 'PATCH', 'DELETE']) {
    const missingRes = await fetch(`${baseUrl}/notes/${created.id}`, {
      method,
      headers: method === 'PATCH' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'PATCH' ? JSON.stringify({ body: 'nope' }) : undefined
    });
    assert.equal(missingRes.status, 404);
  }
});

test('GET /nothing triggers notFound 404 handler and logger runs on every request', async () => {
  const logs = [];
  const originalLog = console.log;
  console.log = (...args) => logs.push(args.join(' '));
  try {
    const res = await fetch(`${baseUrl}/nothing`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.match(body.error, /GET \/nothing/);
  } finally {
    console.log = originalLog;
  }
  assert.ok(logs.some((line) => line.includes('GET /nothing 404')));
});

test('errorHandler returns 400 JSON for malformed JSON bodies', async () => {
  const res = await fetch(`${baseUrl}/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"title": "Broken'
  });
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.match(data.error, /Invalid JSON/);
});
