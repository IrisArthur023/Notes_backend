// Public identifiers for Firebase Hosting, Auth, Firestore, and Google Picker.
// These values are safe to expose in client code when properly restricted in
// Google Cloud Console (HTTP referrer restrictions on the Picker API key,
// authorized domains in Firebase Auth, and strict Firestore Security Rules).
// NEVER put OAuth client secrets, service account keys, or private API keys here.

export const firebaseConfig = {
  apiKey: 'YOUR_FIREBASE_WEB_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.firebasestorage.app',
  messagingSenderId: 'YOUR_NUMERIC_CLOUD_PROJECT_NUMBER',
  appId: 'YOUR_FIREBASE_APP_ID'
};

export const pickerConfig = {
  apiKey: 'YOUR_RESTRICTED_GOOGLE_PICKER_API_KEY',
  appId: 'YOUR_NUMERIC_CLOUD_PROJECT_NUMBER'
};
