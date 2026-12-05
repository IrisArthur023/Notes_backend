import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  Timestamp
} from 'firebase/firestore';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rules = await readFile(path.join(rootDir, 'firestore.rules'), 'utf8');

const testEnv = await initializeTestEnvironment({
  projectId: 'notes-app-rules-test',
  firestore: {
    rules,
    host: '127.0.0.1',
    port: 8080
  }
});

test.beforeEach(async () => {
  await testEnv.clearFirestore();
});

test.after(async () => {
  await testEnv.cleanup();
});

function validNoteData(overrides = {}) {
  return {
    title: 'My note',
    body: 'Hello world',
    font: 'Georgia',
    size: 16,
    bold: false,
    italic: false,
    underline: false,
    isDeleted: false,
    deletedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides
  };
}

test('unauthenticated users are denied everywhere', async () => {
  const anonDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anonDb, 'users/alice/notes/n1')));
  await assertFails(setDoc(doc(anonDb, 'users/alice/notes/n1'), validNoteData()));
  await assertFails(getDoc(doc(anonDb, 'users/alice/driveFiles/f1')));
  await assertFails(getDoc(doc(anonDb, 'notes/n1')));
});

test('users can only access their own users/{uid} notes and driveFiles', async () => {
  const aliceDb = testEnv.authenticatedContext('alice').firestore();
  const bobDb = testEnv.authenticatedContext('bob').firestore();

  await assertSucceeds(setDoc(doc(aliceDb, 'users/alice/notes/n1'), validNoteData()));
  await assertFails(getDoc(doc(bobDb, 'users/alice/notes/n1')));
  await assertFails(setDoc(doc(bobDb, 'users/alice/notes/n2'), validNoteData()));
  await assertFails(deleteDoc(doc(bobDb, 'users/alice/notes/n1')));
  await assertFails(setDoc(doc(aliceDb, 'users/alice/other/x'), { hello: 'world' }));
});

test('note validation enforces types, enums, and size limits (title < 200, body <= 100000)', async () => {
  const aliceDb = testEnv.authenticatedContext('alice').firestore();

  await assertFails(setDoc(doc(aliceDb, 'users/alice/notes/bad-title'), validNoteData({
    title: 'a'.repeat(200)
  })));
  await assertFails(setDoc(doc(aliceDb, 'users/alice/notes/bad-body'), validNoteData({
    body: 'b'.repeat(100001)
  })));
  await assertFails(setDoc(doc(aliceDb, 'users/alice/notes/bad-font'), validNoteData({
    font: 'Times New Roman'
  })));
  await assertFails(setDoc(doc(aliceDb, 'users/alice/notes/bad-size'), validNoteData({
    size: 42
  })));
  await assertFails(setDoc(doc(aliceDb, 'users/alice/notes/extra-field'), validNoteData({
    unexpected: true
  })));

  // Boundary values: title 199 chars, body 100,000 chars
  await assertSucceeds(setDoc(doc(aliceDb, 'users/alice/notes/max-ok'), validNoteData({
    title: 'a'.repeat(199),
    body: 'b'.repeat(100000)
  })));
});

test('soft-delete, undo, immutable createdAt, and permanent delete obey rules', async () => {
  const aliceDb = testEnv.authenticatedContext('alice').firestore();
  const noteRef = doc(aliceDb, 'users/alice/notes/n1');

  await assertSucceeds(setDoc(noteRef, validNoteData()));
  await assertSucceeds(updateDoc(noteRef, {
    isDeleted: true,
    deletedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(noteRef, {
    isDeleted: false,
    deletedAt: null,
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(noteRef, {
    createdAt: Timestamp.fromMillis(1000),
    updatedAt: serverTimestamp()
  }));
  await assertSucceeds(deleteDoc(noteRef));
});

test('driveFiles records validate fileId, name, and lastOpened', async () => {
  const aliceDb = testEnv.authenticatedContext('alice').firestore();
  const bobDb = testEnv.authenticatedContext('bob').firestore();

  await assertSucceeds(setDoc(doc(aliceDb, 'users/alice/driveFiles/drive-1'), {
    fileId: 'drive-1',
    name: 'Project Spec.gdoc',
    lastOpened: serverTimestamp()
  }));

  await assertFails(getDoc(doc(bobDb, 'users/alice/driveFiles/drive-1')));
  await assertFails(setDoc(doc(aliceDb, 'users/alice/driveFiles/drive-2'), {
    fileId: '',
    name: 'Empty ID',
    lastOpened: serverTimestamp()
  }));
  await assertFails(setDoc(doc(aliceDb, 'users/alice/driveFiles/drive-3'), {
    fileId: 'drive-3',
    name: 'Extra',
    lastOpened: serverTimestamp(),
    content: 'should not be allowed'
  }));
});
