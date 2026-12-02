import { initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  GoogleAuthProvider,
  initializeAuth,
  browserPopupRedirectResolver,
  indexedDBLocalPersistence,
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
import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';

/** Must match REGION in functions/src/index.ts. */
export const FUNCTIONS_REGION = 'us-west1';

const useEmulators = import.meta.env.VITE_USE_EMULATORS === 'true';

/**
 * Firebase web config for the read-man project. These values are public by
 * design (they identify the project; security rules protect the data), so they
 * live in the repo. VITE_FIREBASE_* env vars override them if set.
 */
const PROJECT_CONFIG: FirebaseOptions = {
  apiKey: 'AIzaSyCKuYX2Hd1rSCNGe0uBqCuqz7D4QtLrfao',
  authDomain: 'read-man.firebaseapp.com',
  projectId: 'read-man',
  storageBucket: 'read-man.firebasestorage.app',
  messagingSenderId: '622815477553',
  appId: '1:622815477553:web:9ad2ecb48ef4f115fe3a10',
};

/** Set true after adding the web.app redirect URI (see loadConfig). */
const SAME_ORIGIN_AUTH = false;

function loadConfig(): FirebaseOptions {
  const env = import.meta.env;
  const cfg: FirebaseOptions = {
    apiKey: env.VITE_FIREBASE_API_KEY || PROJECT_CONFIG.apiKey,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || PROJECT_CONFIG.authDomain,
    projectId: env.VITE_FIREBASE_PROJECT_ID || PROJECT_CONFIG.projectId,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || PROJECT_CONFIG.storageBucket,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || PROJECT_CONFIG.messagingSenderId,
    appId: env.VITE_FIREBASE_APP_ID || PROJECT_CONFIG.appId,
  };
  // Serving the auth handler from our own origin makes sign-in from the iPhone home-screen app
  // more reliable (Safari blocks the cross-site storage the firebaseapp.com handler needs). It only
  // works once https://read-man.web.app/__/auth/handler is an authorized redirect URI on the OAuth
  // client (Google Cloud console > APIs & Services > Credentials); otherwise Google answers
  // "redirect_uri_mismatch". Only read-man.firebaseapp.com is authorized by default.
  if (SAME_ORIGIN_AUTH && location.hostname === 'read-man.web.app') cfg.authDomain = location.host;
  return cfg;
}

export interface FirebaseHandles {
  auth: Auth;
  db: Firestore;
  functions: Functions;
  storage: FirebaseStorage;
}

let handles: Promise<FirebaseHandles> | null = null;

export function firebase(): Promise<FirebaseHandles> {
  handles ??= Promise.resolve().then(() => {
    const app = initializeApp(loadConfig());
    const auth = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
    const db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
    const functions = getFunctions(app, FUNCTIONS_REGION);
    const storage = getStorage(app);
    if (useEmulators) {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
      connectFunctionsEmulator(functions, '127.0.0.1', 5001);
      connectStorageEmulator(storage, '127.0.0.1', 9199);
    }
    return { auth, db, functions, storage };
  });
  return handles;
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export async function signInWithGoogle(): Promise<void> {
  const { auth } = await firebase();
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

export async function signOut(): Promise<void> {
  const { auth } = await firebase();
  await fbSignOut(auth);
}

export interface BuildResult {
  date: string;
  feeds: number;
  failedFeeds: number;
  candidates: number;
  picks: number;
  challenge: number;
}

export async function buildEditionNow(): Promise<BuildResult> {
  const { functions } = await firebase();
  const call = httpsCallable<void, BuildResult>(functions, 'buildEditionNow', { timeout: 300_000 });
  return (await call()).data;
}
