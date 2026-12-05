import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  clearIndexedDbPersistence,
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  writeBatch
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { firebaseConfig, pickerConfig } from './firebase-config.js';
import {
  DRIVE_SCOPE,
  PICKER_MIME_TYPES,
  DriveApiError,
  fetchDriveFileContent
} from './drive.js';
import {
  MAX_BODY_LENGTH,
  clampNoteFields,
  normalizeFormat,
  buildSidebarItems,
  isConfiguredValue
} from './notes-helpers.js';

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries(
  [
    'signInView', 'appView', 'signInButton', 'signInStatus', 'signInError',
    'newNoteButton', 'openDriveButton', 'signOutButton', 'userPhoto', 'userName',
    'noteList', 'listStatus', 'saveStatus', 'fontSelect', 'fontSize',
    'titleInput', 'bodyInput', 'drivePreview', 'sourceBadge', 'sourceName',
    'makeCopyButton', 'emptyEditor', 'deleteNoteButton', 'undoBar',
    'undoDeleteButton', 'errorBanner', 'errorBannerText', 'reauthButton'
  ].map((id) => [id, $(id)])
);
const formats = [...document.querySelectorAll('[data-format]')];

let app = null;
let auth = null;
let db = null;
let unsubscribeAuth = null;
let unsubscribeNotes = null;
let unsubscribeDriveFiles = null;

let currentUser = null;
let driveAccessToken = null;
let driveTokenExpiresAt = 0;
let notes = [];
let driveFiles = [];
let activeNoteId = null;
let activeDriveId = null;
let activeDriveText = '';
let activeDriveName = '';
let noteFormat = normalizeFormat();
let saveTimer = null;
let dirtyNoteId = null;
let undoTimer = null;
let undoNote = null;
let pickerReady = false;
let errorTimer = null;

function showError(message, { requiresReauth = false } = {}) {
  ui.errorBannerText.textContent = message;
  ui.reauthButton.hidden = !requiresReauth;
  ui.errorBanner.hidden = false;
  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => {
    ui.errorBanner.hidden = true;
    ui.reauthButton.hidden = true;
  }, requiresReauth ? 12000 : 7000);
}

function hideError() {
  clearTimeout(errorTimer);
  ui.errorBanner.hidden = true;
  ui.reauthButton.hidden = true;
  ui.errorBannerText.textContent = '';
}

function hasValidDriveToken() {
  return Boolean(driveAccessToken && Date.now() < driveTokenExpiresAt);
}

function clearDriveToken() {
  driveAccessToken = null;
  driveTokenExpiresAt = 0;
}

function createGoogleProvider() {
  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_SCOPE);
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

function initFirebaseServices() {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
}

function bindStaticEvents() {
  ui.signInButton.addEventListener('click', startGoogleSignIn);
  ui.reauthButton.addEventListener('click', startGoogleSignIn);
  ui.signOutButton.addEventListener('click', signOutUser);
  ui.newNoteButton.addEventListener('click', () => createNote());
  ui.openDriveButton.addEventListener('click', openPicker);
  ui.titleInput.addEventListener('input', scheduleSave);
  ui.bodyInput.addEventListener('input', scheduleSave);
  ui.fontSelect.addEventListener('change', () => {
    noteFormat.font = ui.fontSelect.value;
    applyFormat();
    scheduleSave();
  });
  ui.fontSize.addEventListener('change', () => {
    noteFormat.size = Number(ui.fontSize.value);
    applyFormat();
    scheduleSave();
  });
  formats.forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.format;
      noteFormat[key] = !noteFormat[key];
      button.setAttribute('aria-pressed', String(noteFormat[key]));
      applyFormat();
      scheduleSave();
    });
  });
  ui.deleteNoteButton.addEventListener('click', deleteActiveNote);
  ui.undoDeleteButton.addEventListener('click', undoDeletion);
  ui.makeCopyButton.addEventListener('click', makeEditableCopy);
  window.addEventListener('online', () => {
    if (activeNoteId && !saveTimer && ui.saveStatus.textContent === 'Saved offline') {
      ui.saveStatus.textContent = 'Syncing…';
    }
  });
  window.addEventListener('offline', () => {
    if (activeNoteId && ui.saveStatus.textContent === 'Saved') {
      ui.saveStatus.textContent = 'Offline';
    }
  });
}

async function initialize() {
  bindStaticEvents();

  const missingFirebase = !isConfiguredValue(firebaseConfig.apiKey) ||
    !isConfiguredValue(firebaseConfig.projectId) ||
    !isConfiguredValue(firebaseConfig.appId);
  if (missingFirebase) {
    ui.signInButton.disabled = true;
    ui.signInError.textContent = 'Configure public/firebase-config.js with your Firebase project settings, then reload.';
    return;
  }

  ui.signInButton.disabled = true;
  ui.signInStatus.textContent = 'Checking sign-in status…';
  initFirebaseServices();
  attachAuthListener();
}

function attachAuthListener() {
  if (unsubscribeAuth) unsubscribeAuth();
  unsubscribeAuth = onAuthStateChanged(auth, (user) => {
    ui.signInButton.disabled = false;
    ui.signInStatus.textContent = '';

    if (user) {
      enterApp(user);
    } else {
      exitAppView();
    }
  }, (err) => {
    ui.signInButton.disabled = false;
    ui.signInStatus.textContent = '';
    ui.signInError.textContent = err?.message || 'Could not verify authentication state.';
  });
}

async function startGoogleSignIn() {
  if (!auth) return;
  if (!navigator.onLine) {
    const msg = 'You appear to be offline. Connect to the internet to sign in with Google.';
    if (currentUser) showError(msg);
    else ui.signInError.textContent = msg;
    return;
  }

  ui.signInError.textContent = '';
  ui.signInButton.disabled = true;
  ui.signInButton.textContent = 'Signing in…';
  ui.reauthButton.disabled = true;

  try {
    const result = await signInWithPopup(auth, createGoogleProvider());
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      driveAccessToken = credential.accessToken;
      driveTokenExpiresAt = Date.now() + 55 * 60 * 1000;
      hideError();
    } else {
      clearDriveToken();
    }
  } catch (err) {
    const msg = mapAuthError(err);
    if (currentUser) showError(msg, { requiresReauth: true });
    else ui.signInError.textContent = msg;
  } finally {
    ui.signInButton.disabled = false;
    ui.signInButton.textContent = 'Sign in with Google';
    ui.reauthButton.disabled = false;
  }
}

function mapAuthError(err) {
  switch (err?.code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was closed before finishing. Please try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Network error during sign-in. Check your connection and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Authentication settings.';
    default:
      return 'Google sign-in could not finish. Please try again.';
  }
}

function enterApp(user) {
  const isNewUser = !currentUser || currentUser.uid !== user.uid;
  currentUser = user;
  ui.signInView.hidden = true;
  ui.appView.hidden = false;
  ui.userName.textContent = user.displayName || user.email || 'Signed in';
  if (typeof user.photoURL === 'string' && user.photoURL.startsWith('https://')) {
    ui.userPhoto.src = user.photoURL;
    ui.userPhoto.hidden = false;
  } else {
    ui.userPhoto.removeAttribute('src');
    ui.userPhoto.hidden = true;
  }

  if (isNewUser) {
    clearEditor();
    subscribeToUserData(user.uid);
  }
}

function exitAppView() {
  stopUserListeners();
  clearTimers();
  clearDriveToken();
  currentUser = null;
  notes = [];
  driveFiles = [];
  activeNoteId = null;
  activeDriveId = null;
  activeDriveText = '';
  activeDriveName = '';
  undoNote = null;
  ui.noteList.replaceChildren();
  ui.listStatus.textContent = '';
  ui.undoBar.hidden = true;
  hideError();
  clearEditor();
  ui.appView.hidden = true;
  ui.signInView.hidden = false;
}

function stopUserListeners() {
  if (unsubscribeNotes) {
    unsubscribeNotes();
    unsubscribeNotes = null;
  }
  if (unsubscribeDriveFiles) {
    unsubscribeDriveFiles();
    unsubscribeDriveFiles = null;
  }
}

function clearTimers() {
  clearTimeout(saveTimer);
  saveTimer = null;
  dirtyNoteId = null;
  clearTimeout(undoTimer);
  undoTimer = null;
}

async function signOutUser() {
  ui.signOutButton.disabled = true;
  try {
    if (saveTimer && dirtyNoteId && currentUser) {
      const pendingId = dirtyNoteId;
      clearTimeout(saveTimer);
      saveTimer = null;
      dirtyNoteId = null;
      await saveNote(pendingId, clampNoteFields({
        title: ui.titleInput.value,
        body: ui.bodyInput.value,
        ...noteFormat
      })).catch(() => {});
    }

    stopUserListeners();
    clearTimers();
    clearDriveToken();
    try {
      sessionStorage.clear();
    } catch {
      // Ignore storage access errors.
    }

    if (auth) {
      await signOut(auth);
    }

    // Clear Firestore offline IndexedDB cache and reset Firebase app so no local user data remains.
    if (db) {
      await terminate(db).catch(() => {});
      await clearIndexedDbPersistence(db).catch(() => {});
      db = null;
    }
    if (app) {
      if (unsubscribeAuth) {
        unsubscribeAuth();
        unsubscribeAuth = null;
      }
      await deleteApp(app).catch(() => {});
      app = null;
      auth = null;
      initFirebaseServices();
      attachAuthListener();
    }

    exitAppView();
  } finally {
    ui.signOutButton.disabled = false;
  }
}

function subscribeToUserData(uid) {
  stopUserListeners();
  ui.listStatus.textContent = 'Loading notes…';

  const notesQuery = query(
    collection(db, 'users', uid, 'notes'),
    orderBy('updatedAt', 'desc')
  );
  const driveQuery = query(
    collection(db, 'users', uid, 'driveFiles'),
    orderBy('lastOpened', 'desc')
  );

  let notesLoaded = false;
  let driveLoaded = false;

  unsubscribeNotes = onSnapshot(notesQuery, { includeMetadataChanges: true }, (snapshot) => {
    notesLoaded = true;
    notes = snapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data({ serverTimestamps: 'estimate' }),
      _hasPendingWrites: docSnap.metadata.hasPendingWrites
    }));

    if (activeNoteId) {
      const current = notes.find((n) => n.id === activeNoteId && !n.isDeleted);
      if (!current) {
        activeNoteId = null;
        clearEditor();
      } else {
        if (dirtyNoteId !== activeNoteId && !saveTimer) {
          syncEditorFromRemoteNote(current);
        }
        if (!saveTimer) {
          ui.saveStatus.textContent = current._hasPendingWrites
            ? (navigator.onLine ? 'Saving…' : 'Saved offline')
            : 'Saved';
        }
      }
    }

    renderList(notesLoaded && driveLoaded);
  }, (err) => {
    ui.listStatus.textContent = 'Notes could not load.';
    showError(err?.code === 'permission-denied'
      ? 'Permission denied when reading your notes.'
      : 'Could not sync notes from Firestore.');
  });

  unsubscribeDriveFiles = onSnapshot(driveQuery, (snapshot) => {
    driveLoaded = true;
    driveFiles = snapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data({ serverTimestamps: 'estimate' })
    }));
    renderList(notesLoaded && driveLoaded);
  }, () => {
    driveLoaded = true;
    renderList(notesLoaded && driveLoaded);
  });
}

function syncEditorFromRemoteNote(note) {
  if (ui.titleInput.value !== (note.title || '') && document.activeElement !== ui.titleInput) {
    ui.titleInput.value = note.title || '';
  }
  if (ui.bodyInput.value !== (note.body || '') && document.activeElement !== ui.bodyInput) {
    ui.bodyInput.value = note.body || '';
  }
  noteFormat = normalizeFormat(note);
  ui.fontSelect.value = noteFormat.font;
  ui.fontSize.value = String(noteFormat.size);
  formats.forEach((button) => {
    button.setAttribute('aria-pressed', String(noteFormat[button.dataset.format]));
  });
  applyFormat();
}

function renderList(loaded = true) {
  ui.noteList.replaceChildren();
  const items = buildSidebarItems(notes, driveFiles);

  if (!loaded && items.length === 0) {
    ui.listStatus.textContent = 'Loading notes…';
  } else {
    ui.listStatus.textContent = items.length ? '' : 'No notes yet. Create one or open a Drive file.';
  }

  for (const item of items) {
    const row = document.createElement('li');
    row.className = 'note-row';

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.title || 'Untitled';
    button.title = item.title || 'Untitled';

    if ((item.kind === 'note' && item.id === activeNoteId) ||
        (item.kind === 'drive' && item.id === activeDriveId)) {
      row.classList.add('active');
    }

    button.addEventListener('click', () => {
      if (item.kind === 'note') openNote(item);
      else openDriveRecord(item);
    });
    row.append(button);

    if (item.kind === 'drive') {
      const mark = document.createElement('span');
      mark.className = 'drive-marker';
      mark.textContent = '↗';
      mark.setAttribute('aria-label', 'Read-only Google Drive file');
      mark.title = 'From Google Drive (read only)';
      row.append(mark);
    }

    ui.noteList.append(row);
  }
}

function openNote(note) {
  flushPendingEditIfSwitching(note.id);
  loadNote(note);
}

function flushPendingEditIfSwitching(nextId) {
  if (saveTimer && dirtyNoteId && dirtyNoteId !== nextId && currentUser) {
    const idToSave = dirtyNoteId;
    const fields = clampNoteFields({
      title: ui.titleInput.value,
      body: ui.bodyInput.value,
      ...noteFormat
    });
    clearTimeout(saveTimer);
    saveTimer = null;
    dirtyNoteId = null;
    saveNote(idToSave, fields);
  }
}

async function createNote(initialData = {}) {
  if (!currentUser || !db) return null;
  flushPendingEditIfSwitching(null);

  const noteRef = doc(collection(db, 'users', currentUser.uid, 'notes'));
  const fields = clampNoteFields({
    title: initialData.title || '',
    body: initialData.body || '',
    ...normalizeFormat(initialData)
  });

  const localPreview = {
    id: noteRef.id,
    ...fields,
    isDeleted: false,
    deletedAt: null,
    _hasPendingWrites: !navigator.onLine
  };

  loadNote(localPreview);
  ui.saveStatus.textContent = navigator.onLine ? 'Saving…' : 'Saved offline';
  ui.titleInput.focus();

  const writePromise = setDoc(noteRef, {
    ...fields,
    isDeleted: false,
    deletedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  writePromise
    .then(() => {
      if (activeNoteId === noteRef.id && !saveTimer) {
        ui.saveStatus.textContent = 'Saved';
      }
    })
    .catch((err) => {
      showError(err?.code === 'permission-denied'
        ? 'Note could not be saved (check title/body limits).'
        : 'Could not save the new note.');
    });

  return noteRef.id;
}

function setSpellcheckAttributes(enabled) {
  const spell = enabled ? 'true' : 'false';
  const autocorrect = enabled ? 'on' : 'off';
  ui.titleInput.setAttribute('spellcheck', spell);
  ui.titleInput.setAttribute('autocorrect', autocorrect);
  ui.titleInput.setAttribute('lang', 'en');
  ui.bodyInput.setAttribute('spellcheck', spell);
  ui.bodyInput.setAttribute('autocorrect', autocorrect);
  ui.bodyInput.setAttribute('autocapitalize', enabled ? 'sentences' : 'off');
  ui.bodyInput.setAttribute('lang', 'en');
}

function loadNote(note) {
  activeNoteId = note.id;
  activeDriveId = null;
  activeDriveText = '';
  activeDriveName = '';

  ui.titleInput.value = note.title || '';
  ui.bodyInput.value = note.body || '';
  noteFormat = normalizeFormat(note);
  ui.fontSelect.value = noteFormat.font;
  ui.fontSize.value = String(noteFormat.size);
  applyFormat();
  setFormattingDisabled(false);
  setSpellcheckAttributes(true);

  ui.titleInput.disabled = false;
  ui.bodyInput.disabled = false;
  ui.bodyInput.hidden = false;
  ui.drivePreview.hidden = true;
  ui.drivePreview.replaceChildren();
  ui.sourceBadge.hidden = true;
  ui.makeCopyButton.hidden = true;
  ui.emptyEditor.hidden = true;
  ui.deleteNoteButton.disabled = false;
  ui.saveStatus.textContent = note._hasPendingWrites
    ? (navigator.onLine ? 'Saving…' : 'Saved offline')
    : 'Saved';

  formats.forEach((button) => {
    button.setAttribute('aria-pressed', String(noteFormat[button.dataset.format]));
  });
  renderList();
}

function clearEditor() {
  activeNoteId = null;
  activeDriveId = null;
  activeDriveText = '';
  activeDriveName = '';

  ui.titleInput.value = '';
  ui.bodyInput.value = '';
  ui.titleInput.disabled = true;
  ui.bodyInput.disabled = true;
  ui.bodyInput.hidden = false;
  ui.drivePreview.hidden = true;
  ui.drivePreview.replaceChildren();
  ui.sourceBadge.hidden = true;
  ui.makeCopyButton.hidden = true;
  ui.emptyEditor.hidden = false;
  ui.deleteNoteButton.disabled = true;
  ui.saveStatus.textContent = '';
  setFormattingDisabled(true);
  setSpellcheckAttributes(true);
  renderList();
}

function setFormattingDisabled(disabled) {
  ui.fontSelect.disabled = disabled;
  ui.fontSize.disabled = disabled;
  formats.forEach((button) => {
    button.disabled = disabled;
  });
}

function applyFormat() {
  ui.bodyInput.style.fontFamily = noteFormat.font;
  ui.bodyInput.style.fontSize = `${noteFormat.size}px`;
  ui.bodyInput.style.fontWeight = noteFormat.bold ? '700' : '400';
  ui.bodyInput.style.fontStyle = noteFormat.italic ? 'italic' : 'normal';
  ui.bodyInput.style.textDecoration = noteFormat.underline ? 'underline' : 'none';
}

function scheduleSave() {
  if (!currentUser || !activeNoteId || activeDriveId) return;
  const id = activeNoteId;
  const fields = clampNoteFields({
    title: ui.titleInput.value,
    body: ui.bodyInput.value,
    ...noteFormat
  });

  dirtyNoteId = id;
  ui.saveStatus.textContent = 'Saving…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    dirtyNoteId = null;
    saveNote(id, fields);
  }, 1000);
}

async function saveNote(id, fields) {
  if (!currentUser || !db) return;
  const noteRef = doc(db, 'users', currentUser.uid, 'notes', id);

  if (!navigator.onLine && activeNoteId === id) {
    ui.saveStatus.textContent = 'Saved offline';
  }

  try {
    await updateDoc(noteRef, {
      ...fields,
      updatedAt: serverTimestamp()
    });
    if (activeNoteId === id && !saveTimer) {
      ui.saveStatus.textContent = 'Saved';
    }
  } catch (err) {
    if (err?.code === 'not-found') return;
    showError('Could not save your note changes. Check size limits (title < 200, body <= 100,000).');
  }
}

async function finalizePendingUndo() {
  if (!undoNote || !currentUser || !db) return;
  clearTimeout(undoTimer);
  undoTimer = null;
  const toDeleteId = undoNote.id;
  undoNote = null;
  ui.undoBar.hidden = true;
  await deleteDoc(doc(db, 'users', currentUser.uid, 'notes', toDeleteId)).catch(() => {});
}

async function deleteActiveNote() {
  if (!currentUser || !db || !activeNoteId) return;
  await finalizePendingUndo();

  const id = activeNoteId;
  if (saveTimer && dirtyNoteId === id) {
    clearTimeout(saveTimer);
    saveTimer = null;
    dirtyNoteId = null;
  }

  const snapshotFields = clampNoteFields({
    title: ui.titleInput.value,
    body: ui.bodyInput.value,
    ...noteFormat
  });
  undoNote = { id, ...snapshotFields };
  activeNoteId = null;
  clearEditor();
  ui.undoBar.hidden = false;

  const noteRef = doc(db, 'users', currentUser.uid, 'notes', id);
  updateDoc(noteRef, {
    ...snapshotFields,
    isDeleted: true,
    deletedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }).catch(() => {
    showError('Could not mark note as deleted.');
  });

  clearTimeout(undoTimer);
  undoTimer = setTimeout(async () => {
    const expired = undoNote;
    undoNote = null;
    undoTimer = null;
    ui.undoBar.hidden = true;
    if (expired && currentUser && db) {
      deleteDoc(doc(db, 'users', currentUser.uid, 'notes', expired.id)).catch(() => {
        showError('The note could not be permanently removed right now.');
      });
    }
  }, 5000);
}

async function undoDeletion() {
  if (!undoNote || !currentUser || !db) return;
  clearTimeout(undoTimer);
  undoTimer = null;
  const restored = undoNote;
  undoNote = null;
  ui.undoBar.hidden = true;

  const noteRef = doc(db, 'users', currentUser.uid, 'notes', restored.id);
  loadNote({
    id: restored.id,
    ...restored,
    isDeleted: false,
    _hasPendingWrites: !navigator.onLine
  });

  updateDoc(noteRef, {
    isDeleted: false,
    deletedAt: null,
    updatedAt: serverTimestamp()
  }).catch(() => {
    showError('Could not restore the deleted note.');
  });
}

async function openPicker() {
  if (!currentUser) return;
  if (!navigator.onLine) {
    showError('You are offline. Connect to the internet to open Google Drive files.');
    return;
  }
  if (!hasValidDriveToken()) {
    showError('Your Google Drive access expired or is not active. Sign in again to pick a file.', {
      requiresReauth: true
    });
    return;
  }
  if (!isConfiguredValue(pickerConfig.apiKey) || !isConfiguredValue(pickerConfig.appId)) {
    showError('Configure pickerConfig.apiKey and pickerConfig.appId in public/firebase-config.js.');
    return;
  }

  ui.openDriveButton.disabled = true;
  ui.openDriveButton.textContent = 'Loading Drive…';
  try {
    await waitForPicker();
    const g = window.google.picker;
    const view = new g.DocsView(g.ViewId.DOCS)
      .setMimeTypes(PICKER_MIME_TYPES)
      .setIncludeFolders(false);

    new g.PickerBuilder()
      .setAppId(pickerConfig.appId)
      .setDeveloperKey(pickerConfig.apiKey)
      .setOAuthToken(driveAccessToken)
      .addView(view)
      .enableFeature(g.Feature.NAV_HIDDEN)
      .setTitle('Open a Google Drive file')
      .setCallback(handlePickerSelection)
      .build()
      .setVisible(true);
  } catch {
    showError('Google Picker could not load. Check your Picker API setup and connection.');
  } finally {
    ui.openDriveButton.disabled = false;
    ui.openDriveButton.textContent = 'Open from Google Drive';
  }
}

function waitForPicker() {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const poll = () => {
      if (!window.gapi?.load) {
        if (++tries > 60) return reject(new Error('Google Picker library unavailable.'));
        return setTimeout(poll, 100);
      }
      if (pickerReady && window.google?.picker) return resolve();
      window.gapi.load('picker', {
        callback: () => {
          pickerReady = true;
          resolve();
        },
        onerror: () => reject(new Error('Google Picker failed to load.'))
      });
    };
    poll();
  });
}

async function handlePickerSelection(data) {
  const g = window.google?.picker;
  if (!g || data.action !== g.Action.PICKED || !data.docs?.[0]) return;
  await loadDriveFileById(data.docs[0].id);
}

async function openDriveRecord(file) {
  await loadDriveFileById(file.fileId);
}

async function loadDriveFileById(fileId) {
  flushPendingEditIfSwitching(null);

  if (!navigator.onLine) {
    showError('You are offline. Connect to the internet to open Google Drive files.');
    return;
  }
  if (!hasValidDriveToken()) {
    showError('Sign in again to grant temporary Google Drive access for this file.', {
      requiresReauth: true
    });
    return;
  }

  activeNoteId = null;
  activeDriveId = fileId;
  ui.titleInput.value = 'Loading…';
  ui.titleInput.disabled = true;
  ui.bodyInput.hidden = true;
  ui.bodyInput.disabled = true;
  ui.emptyEditor.hidden = true;
  ui.sourceBadge.hidden = false;
  ui.sourceName.textContent = '';
  ui.makeCopyButton.hidden = true;
  ui.deleteNoteButton.disabled = true;
  setFormattingDisabled(true);
  setSpellcheckAttributes(false);
  ui.drivePreview.hidden = false;
  ui.drivePreview.textContent = 'Loading from Google Drive…';
  ui.saveStatus.textContent = 'Loading…';

  try {
    const result = await fetchDriveFileContent(fileId, driveAccessToken);
    displayDriveFile(result);
    if (currentUser && db) {
      const driveRef = doc(db, 'users', currentUser.uid, 'driveFiles', result.id);
      setDoc(driveRef, {
        fileId: result.id,
        name: result.name.slice(0, 999),
        lastOpened: serverTimestamp()
      }).catch(() => {});
    }
  } catch (err) {
    clearEditor();
    if (err instanceof DriveApiError) {
      if (err.requiresReauth) clearDriveToken();
      showError(err.message, { requiresReauth: err.requiresReauth });
    } else {
      showError('Could not open that Google Drive file.');
    }
  }
}

function displayDriveFile(result) {
  activeNoteId = null;
  activeDriveId = result.id;
  activeDriveName = result.name;
  activeDriveText = result.previewOnly ? '' : (result.text || '');

  ui.titleInput.value = result.name;
  ui.titleInput.disabled = true;
  ui.bodyInput.disabled = true;
  ui.bodyInput.hidden = true;
  setFormattingDisabled(true);
  setSpellcheckAttributes(false);

  ui.emptyEditor.hidden = true;
  ui.sourceBadge.hidden = false;
  ui.sourceName.textContent = result.name;
  ui.drivePreview.hidden = false;
  ui.drivePreview.setAttribute('spellcheck', 'false');
  ui.drivePreview.replaceChildren();

  if (result.previewOnly) {
    const info = document.createElement('p');
    info.textContent = 'PDF documents open as a link preview only. Text is not extracted.';
    const link = document.createElement('a');
    link.className = 'drive-pdf-link';
    link.href = result.webViewLink;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Open PDF preview in Google Drive';
    ui.drivePreview.append(info, link);
    ui.makeCopyButton.hidden = true;
  } else {
    ui.drivePreview.textContent = activeDriveText;
    ui.makeCopyButton.hidden = false;
  }

  ui.deleteNoteButton.disabled = true;
  ui.saveStatus.textContent = 'Read only';
  renderList();
}

async function makeEditableCopy() {
  if (!activeDriveId) return;
  if (activeDriveText.length > MAX_BODY_LENGTH) {
    showError(`This document is longer than the ${MAX_BODY_LENGTH.toLocaleString()} character note limit.`);
    return;
  }
  await createNote({
    title: activeDriveName,
    body: activeDriveText
  });
}

window.deleteAllMyNotes = async ({ includeDriveFiles = false } = {}) => {
  if (!currentUser || !db) {
    throw new Error('Sign in before deleting your notes.');
  }
  clearTimers();
  undoNote = null;
  ui.undoBar.hidden = true;
  clearEditor();

  const noteSnap = await getDocs(collection(db, 'users', currentUser.uid, 'notes'));
  const refs = noteSnap.docs.map((d) => d.ref);

  if (includeDriveFiles) {
    const driveSnap = await getDocs(collection(db, 'users', currentUser.uid, 'driveFiles'));
    refs.push(...driveSnap.docs.map((d) => d.ref));
  }

  for (let i = 0; i < refs.length; i += 450) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + 450)) {
      batch.delete(ref);
    }
    await batch.commit();
  }

  return `Deleted ${noteSnap.size} note(s)${includeDriveFiles ? ` and ${refs.length - noteSnap.size} Drive record(s)` : ''}.`;
};

initialize().catch((err) => {
  ui.signInButton.disabled = false;
  ui.signInStatus.textContent = '';
  ui.signInError.textContent = err?.message || 'The app could not start.';
});
