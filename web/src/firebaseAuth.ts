/**
 * Official Firebase Auth (Google Sign-In) integration for Universal Phone Tracker v9.0.
 * Uses signInWithPopup(auth, new GoogleAuthProvider()) exclusively (never signInWithRedirect),
 * normalizes 127.0.0.1 -> localhost, and detects embedded webviews / blocked popups.
 */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type Auth } from 'firebase/auth';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  messagingSenderId?: string;
  storageBucket?: string;
  firestoreDatabaseId?: string;
}

export interface GoogleSignInResult {
  idToken: string;
  email: string;
  displayName: string;
  photoURL: string | null;
}

export class GooglePopupFallbackError extends Error {
  constructor(
    message: string,
    public readonly standaloneUrl: string,
  ) {
    super(message);
  }
}

let cachedAuthPromise: Promise<Auth> | null = null;

async function ensureFirebaseAuth(apiBaseUrl: string): Promise<Auth> {
  if (!cachedAuthPromise) {
    cachedAuthPromise = (async () => {
      const base = apiBaseUrl.trim().replace(/\/+$/, '');
      const res = await fetch(`${base}/api/firebase-config`, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error('Firebase Sign-In configuration is unavailable on this server.');
      }
      const cfg = (await res.json()) as FirebaseWebConfig;
      if (!cfg.apiKey || !cfg.authDomain || !cfg.projectId) {
        throw new Error('Incomplete Firebase Web App configuration.');
      }
      const app: FirebaseApp = initializeApp(cfg);
      return getAuth(app);
    })().catch((err) => {
      cachedAuthPromise = null;
      throw err;
    });
  }
  return cachedAuthPromise;
}

export async function signInWithGooglePopup(apiBaseUrl: string): Promise<GoogleSignInResult> {
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    throw new Error('Redirecting to localhost for Google Sign-In...');
  }

  if (window.self !== window.top) {
    throw new GooglePopupFallbackError(
      'Google Sign-In requires a full browser tab. Tap "Open in Browser to Sign In" below.',
      standaloneUrl.toString(),
    );
  }

  const auth = await ensureFirebaseAuth(apiBaseUrl);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const cred = await signInWithPopup(auth, provider);
    const user = cred.user;
    const idToken = await user.getIdToken(true);
    return {
      idToken,
      email: user.email || '',
      displayName: user.displayName || user.email?.split('@')[0] || 'User',
      photoURL: user.photoURL || null,
    };
  } catch (err) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: string }).code) : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/unauthorized-domain'
    ) {
      throw new GooglePopupFallbackError(
        code === 'auth/unauthorized-domain'
          ? 'Google Sign-In domain is still propagating (up to 60s) — reload or open in your main browser tab.'
          : 'Google Sign-In popup was blocked or closed. Tap "Open in Browser to Sign In" or try again.',
        standaloneUrl.toString(),
      );
    }
    throw err instanceof Error ? err : new Error('Google Sign-In failed.');
  }
}

export async function signOutFirebase(apiBaseUrl: string): Promise<void> {
  try {
    const auth = await ensureFirebaseAuth(apiBaseUrl);
    await signOut(auth);
  } catch {
    // Ignore if not signed into Firebase client
  }
}
