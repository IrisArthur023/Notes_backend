# Notes App Setup Guide (Firebase + Google Drive Picker)

This app runs as a static site on **Firebase Hosting** using official Firebase Web SDK ES modules (Authentication and Cloud Firestore with offline persistence) plus the **Google Picker API** and **Google Drive API v3** directly in the browser. There is no custom backend server and no AI service.

---

## Manual Setup Steps (In Order)

### 1. Create the Firebase Project
1. Go to the [Firebase Console](https://console.firebase.google.com/) and create a new project (or select an existing one).
2. In **Project settings → General → Your apps**, click **Add app → Web** (`</>`), register the app, and optionally enable Firebase Hosting.
3. Copy the public web app config (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`) into [`public/firebase-config.js`](public/firebase-config.js).
4. In **Project settings → General**, note your numeric **Project number** (`messagingSenderId` is the same number) and set it as `pickerConfig.appId` in [`public/firebase-config.js`](public/firebase-config.js).
5. Copy `.firebaserc.example` to `.firebaserc` and replace `YOUR_FIREBASE_PROJECT_ID` with your Firebase `projectId`.

### 2. Enable Google Sign-In (Firebase Authentication)
1. In the Firebase Console, open **Authentication → Sign-in method**.
2. Enable the **Google** provider, set a project support email, and save.
3. Under **Authentication → Settings → Authorized domains**, ensure `localhost` (for local testing) and your Firebase Hosting domains (`<project-id>.web.app`, `<project-id>.firebaseapp.com`, and any custom domain) are listed.

### 3. Enable Google Drive API and Google Picker API in Google Cloud
1. Open the [Google Cloud Console](https://console.cloud.google.com/) and select the same project as your Firebase project.
2. Open **APIs & Services → Library** and enable:
   - **Google Drive API**
   - **Google Picker API**

### 4. Create and Restrict the Picker API Key
1. In Google Cloud Console, go to **APIs & Services → Credentials → Create credentials → API key**.
2. Click the new key to edit its restrictions:
   - **Application restrictions**: select **Websites (HTTP referrers)** and add your allowed origins:
     - `https://<your-project-id>.web.app/*`
     - `https://<your-project-id>.firebaseapp.com/*`
     - `http://localhost:5000/*` (only while developing locally with the Hosting emulator)
   - **API restrictions**: select **Restrict key** and choose **Google Picker API** only.
3. Paste this restricted browser key into `pickerConfig.apiKey` in [`public/firebase-config.js`](public/firebase-config.js).

*(Recommended)* Also restrict your Firebase Web `apiKey` in **Google Cloud Console → Credentials** to the websites above and to the Firebase APIs your app uses (Identity Toolkit API, Token Service API, Cloud Firestore API).

### 5. Configure the OAuth Consent Screen (`drive.file` Scope Only)
1. In Google Cloud Console, go to **Google Auth platform** (or **APIs & Services → OAuth consent screen**).
2. Choose **External** (or **Internal** for a Google Workspace org), fill in the app name, user support email, and developer contact email.
3. Under **Data Access / Scopes**, add **only**:
   - `https://www.googleapis.com/auth/drive.file` (See, edit, create, and delete **only the specific Google Drive files you use with this app** — this app uses read-only requests on picked files and never modifies Drive).
   - Keep basic sign-in scopes (`openid`, `email`, `profile`).
   - Do **not** add `drive.readonly` or full `drive` access.
4. Add your test user Google accounts if the app is in **Testing** publishing status.
5. In **Clients** (the Web client created by Firebase Auth), verify your authorized JavaScript origins include your Firebase Hosting URLs and `http://localhost:5000` for local testing.

### 6. Enable Cloud Firestore and Deploy Security Rules
1. In Firebase Console, open **Firestore Database → Create database**.
2. Choose **Production mode** and select your Firestore location.
3. Review [`firestore.rules`](firestore.rules) and deploy the rules with the Firebase CLI:
   ```bash
   firebase login
   firebase deploy --only firestore:rules
   ```

### 7. Deploy with Firebase Hosting
1. Verify [`public/firebase-config.js`](public/firebase-config.js) has your real public Firebase and Picker values (no placeholder `YOUR_...` strings).
2. Deploy Hosting and Firestore rules:
   ```bash
   firebase deploy --only hosting,firestore:rules
   ```
3. Open your live `https://<your-project-id>.web.app` URL and test sign-in, Google Picker, note saving, offline editing, and sign-out.

---

## Public Identifiers vs. Private Secrets

### Safe to Keep in Front-End Config (`public/firebase-config.js`)
- `firebaseConfig.apiKey` (Firebase Web API key — identifies your project, protected by Firebase Auth + Firestore Security Rules + HTTP referrer restrictions)
- `firebaseConfig.authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`
- `pickerConfig.apiKey` (browser Picker key — restricted by HTTP referrer and limited to Google Picker API)
- `pickerConfig.appId` (numeric Google Cloud project number)

### Must Stay Private (NEVER Put in `public/` or Commit to Git)
- **OAuth 2.0 Client Secret** (e.g., `GOCSPX-...` or `client_secret_*.json`) — not needed by this client-side Firebase Auth flow; keep out of the repository and delete/rotate if unneeded
- **Service Account JSON keys** or Firebase Admin SDK credentials
- **User OAuth access tokens** — read from `GoogleAuthProvider.credentialFromResult(result)` in memory only, never saved to `localStorage`, `sessionStorage`, or Firestore

---

## Deleting All Signed-In User Notes

While signed in to the app, open the browser Developer Console and run:

```js
await window.deleteAllMyNotes()
```

This deletes every document in `users/{uid}/notes` in Firestore batches and returns the count deleted. To also remove the saved read-only Drive file history in `users/{uid}/driveFiles`, run:

```js
await window.deleteAllMyNotes({ includeDriveFiles: true })
```

---

## Local Development & Automated Tests

- Run unit tests (helpers, Drive API v3 error handling, HTML/CSS spellcheck & security checks):
  ```bash
  npm test
  ```
- Run Firestore Security Rules tests against the local Firestore emulator (requires Java 17+ and `npm install`):
  ```bash
  npm run test:rules
  ```
- Serve locally via Firebase Hosting emulator:
  ```bash
  npm run serve
  ```
