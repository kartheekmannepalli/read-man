import { initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  type Auth,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const useEmulators = import.meta.env.VITE_USE_EMULATORS === 'true';

/**
 * Firebase web config for the read-man project. These values are public by design (they identify
 * the project; security rules protect the data). VITE_FIREBASE_* env vars override them.
 */
const PROJECT_CONFIG: FirebaseOptions = {
  apiKey: 'AIzaSyCKuYX2Hd1rSCNGe0uBqCuqz7D4QtLrfao',
  authDomain: 'read-man.firebaseapp.com',
  projectId: 'read-man',
  storageBucket: 'read-man.firebasestorage.app',
  messagingSenderId: '622815477553',
  appId: '1:622815477553:web:9ad2ecb48ef4f115fe3a10',
};

/** Firebase Hosting serves the sign-in helper (/__/auth/handler) on every one of these hosts. */
const HOSTING_DOMAINS = new Set(['read-man.web.app', 'read-man.firebaseapp.com']);

/**
 * Sign in through the app's own domain when it is served from Firebase Hosting. With a different
 * auth domain the redirect result lives in another site's storage, which Chrome (and so the
 * installed Android app) partitions away: the app never learns the sign-in finished and shows the
 * sign-in screen again, a login loop.
 */
function authDomain(): string {
  const host = window.location.host;
  return HOSTING_DOMAINS.has(host) ? host : PROJECT_CONFIG.authDomain!;
}

function loadConfig(): FirebaseOptions {
  const env = import.meta.env;
  return {
    apiKey: env.VITE_FIREBASE_API_KEY || PROJECT_CONFIG.apiKey,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || authDomain(),
    projectId: env.VITE_FIREBASE_PROJECT_ID || PROJECT_CONFIG.projectId,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || PROJECT_CONFIG.storageBucket,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || PROJECT_CONFIG.messagingSenderId,
    appId: env.VITE_FIREBASE_APP_ID || PROJECT_CONFIG.appId,
  };
}

export interface FirebaseHandles {
  auth: Auth;
  db: Firestore;
}

let handles: FirebaseHandles | null = null;

export function firebase(): FirebaseHandles {
  if (handles) return handles;
  const app = initializeApp(loadConfig());
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  // The watchlist works offline and opens instantly from the local cache.
  const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  if (useEmulators) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  handles = { auth, db };
  return handles;
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export async function signInWithGoogle(): Promise<void> {
  const { auth } = firebase();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  if (isStandalone()) return signInWithRedirect(auth, provider);
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
    } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
      throw e;
    }
  }
}

/** The outcome of a sign-in redirect that just returned to the app; null when there was none. */
export async function redirectError(): Promise<string | null> {
  const { getRedirectResult } = await import('firebase/auth');
  try {
    await getRedirectResult(firebase().auth);
    return null;
  } catch (e) {
    return describeAuthError(e);
  }
}

export function describeAuthError(e: unknown): string {
  const code = (e as { code?: string }).code ?? '';
  if (code === 'auth/unauthorized-domain') return `This address (${window.location.host}) is not allowed to sign in. Add it under Firebase Authentication → Settings → Authorized domains.`;
  if (code === 'auth/network-request-failed') return 'No connection. Check your network and try again.';
  if (code === 'auth/web-storage-unsupported') return 'This browser blocks the storage sign-in needs. Allow site data and try again.';
  return (e as Error).message || 'Sign-in failed.';
}

export async function signOut(): Promise<void> {
  await fbSignOut(firebase().auth);
}
