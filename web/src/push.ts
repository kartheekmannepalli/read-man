import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';
import { firebase } from './firebase';

/**
 * Web Push VAPID public key from Firebase console > Project settings > Cloud Messaging >
 * Web Push certificates. Public by design. Set by `npm run configure -- --vapid <key>`.
 */
/** Public Web Push key for the read-man project (safe to commit). web/.env can override it. */
const DEFAULT_VAPID_KEY = 'BHqLwwox32551HxYQvTWosQmlPx7tMOsxpRaIunR3DpSnawk86P25tdSlkRt_akJKHu_EfSpQPSCp0sHYc2jbEI';
const VAPID_KEY = (import.meta.env.VITE_FCM_VAPID_KEY as string | undefined) || DEFAULT_VAPID_KEY;

export type PushState = 'unsupported' | 'not-configured' | 'needs-install' | 'off' | 'on' | 'blocked';

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent);
const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

async function tokenId(token: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(h)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function pushState(): Promise<PushState> {
  if (!VAPID_KEY) return 'not-configured';
  // iPhone only allows web push from the installed home-screen app.
  if (isIos() && !isStandalone()) return 'needs-install';
  if (!('serviceWorker' in navigator) || !(await isSupported())) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted') return 'off';
  try {
    return localStorage.getItem('mr-push') === 'on' ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

/** Ask permission (must run from a tap), get an FCM token and register it at users/{uid}/devices/{id}. */
export async function enablePush(uid: string): Promise<void> {
  if (!VAPID_KEY) throw new Error('Push isn’t configured yet.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications were not allowed.');
  const app = (await firebase()).db.app;
  const registration = await navigator.serviceWorker.ready;
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
  const { db } = await firebase();
  await setDoc(doc(db, 'users', uid, 'devices', await tokenId(token)), {
    token,
    platform: navigator.userAgent.slice(0, 200),
    createdAt: serverTimestamp(),
  });
  try {
    localStorage.setItem('mr-push', 'on');
    localStorage.setItem('mr-push-token', token);
  } catch {
    /* ignore */
  }
}

export async function disablePush(uid: string): Promise<void> {
  const { db } = await firebase();
  let token: string | null = null;
  try {
    token = localStorage.getItem('mr-push-token');
    localStorage.setItem('mr-push', 'off');
  } catch {
    /* ignore */
  }
  if (token) await deleteDoc(doc(db, 'users', uid, 'devices', await tokenId(token)));
  await deleteToken(getMessaging(db.app)).catch(() => {});
}
