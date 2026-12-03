import { deleteDoc, deleteField, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { editionDate, type Article, type Highlight, type Prefs } from '@shared';
import { firebase } from './firebase';
import { queueLink, queuedLinks, unqueueLink } from './offline';

export async function savePrefs(uid: string, prefs: Partial<Prefs>, opts: { onboard?: boolean } = {}) {
  const { db } = await firebase();
  await setDoc(
    doc(db, 'users', uid),
    { ...prefs, updatedAt: serverTimestamp(), ...(opts.onboard ? { onboardedAt: serverTimestamp() } : {}) },
    { merge: true },
  );
}

/** Week 1 save: records the article; week 2's /api/save fetches and stores the body. */
export async function saveArticle(uid: string, a: Article) {
  if (a.paywalled) throw new Error('Paywalled articles can’t be saved.');
  const { db } = await firebase();
  await setDoc(doc(db, 'users', uid, 'saved', a.id), {
    url: a.url,
    title: a.title,
    outlet: a.outlet,
    savedAt: serverTimestamp(),
    source: 'pick',
    status: 'pending',
  });
}

export async function unsaveArticle(uid: string, articleId: string) {
  const { db } = await firebase();
  await deleteDoc(doc(db, 'users', uid, 'saved', articleId));
}

export type SaveLinkResult = { id: string; status: string; queued?: false } | { queued: true };

/** POST /api/save. Used by the paste box and the share target. */
async function postSave(url: string, source: 'link' | 'share'): Promise<{ id: string; status: string }> {
  const { auth } = await firebase();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  const res = await fetch('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ url, source }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || `Couldn’t save (${res.status}).`), { status: res.status });
  return body;
}

/**
 * Save a link. Offline (or the network drops), it's queued on this device and
 * sent by flushOutbox() when the connection is back.
 */
export async function saveLink(url: string, source: 'link' | 'share' = 'link'): Promise<SaveLinkResult> {
  if (!navigator.onLine) {
    await queueLink(url, source);
    return { queued: true };
  }
  try {
    return await postSave(url, source);
  } catch (e) {
    // fetch() rejects with a TypeError on network failure; HTTP errors carry a status.
    if (e instanceof TypeError) {
      await queueLink(url, source);
      return { queued: true };
    }
    throw e;
  }
}

let flushing = false;
/** Send links queued while offline. Bad links are dropped so one can't block the rest. */
export async function flushOutbox(): Promise<number> {
  if (flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const q of await queuedLinks()) {
      try {
        await postSave(q.url, q.source);
        await unqueueLink(q.url);
        sent++;
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (status && status >= 400 && status < 500 && status !== 401) await unqueueLink(q.url);
        else break; // still offline or signed out: try again later
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}

/** Hide from To read / Finished without deleting (or bring it back). */
export async function setArchived(uid: string, articleId: string, archived: boolean) {
  const { db } = await firebase();
  await setDoc(doc(db, 'users', uid, 'saved', articleId), { archivedAt: archived ? serverTimestamp() : deleteField() }, { merge: true });
}

/** Reading position, 0–1. */
export async function saveProgress(uid: string, articleId: string, progress: number) {
  const { db } = await firebase();
  const p = Math.round(Math.min(1, Math.max(0, progress)) * 1000) / 1000;
  await setDoc(doc(db, 'users', uid, 'saved', articleId), { progress: p }, { merge: true });
}

export async function saveHighlights(uid: string, articleId: string, highlights: Highlight[]) {
  const { db } = await firebase();
  await setDoc(doc(db, 'users', uid, 'saved', articleId), { highlights }, { merge: true });
}

/** Re-queue a failed save; the backend trigger picks it up again. */
export async function retrySave(uid: string, articleId: string) {
  const { db } = await firebase();
  await setDoc(doc(db, 'users', uid, 'saved', articleId), { status: 'pending' }, { merge: true });
}

/**
 * Record (or undo) finishing an article. users/{uid}/reads drives the streak and daily goal;
 * saved.readAt moves a saved item to "Finished".
 */
export async function markRead(uid: string, articleId: string, done: boolean, opts: { saved?: boolean } = {}) {
  const { db } = await firebase();
  const readRef = doc(db, 'users', uid, 'reads', articleId);
  if (done) await setDoc(readRef, { at: serverTimestamp(), date: editionDate() });
  else await deleteDoc(readRef);
  if (opts.saved) {
    await setDoc(doc(db, 'users', uid, 'saved', articleId), { readAt: done ? serverTimestamp() : deleteField() }, { merge: true });
  }
}

const frameCache = new Map<string, boolean>();
/** Ask the backend whether a page allows being shown in the in-app viewer. Cached per site. */
export async function canFrame(url: string): Promise<boolean> {
  let host: string;
  try {
    host = new URL(url).host;
  } catch {
    return false;
  }
  if (frameCache.has(host)) return frameCache.get(host)!;
  if (!navigator.onLine) return false;
  try {
    const { auth } = await firebase();
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) return false;
    const res = await fetch(`/api/frameable?url=${encodeURIComponent(url)}`, {
      headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      signal: AbortSignal.timeout(6000),
    });
    const ok = res.ok && (await res.json()).frameable === true;
    frameCache.set(host, ok);
    return ok;
  } catch {
    return false;
  }
}

export type Rating = 1 | -1;

/** "More like this" (1) / "Less like this" (-1), or clear (0). The backend learns from it. */
export async function rateArticle(uid: string, a: { id: string; title?: string; dek?: string }, r: Rating | 0) {
  const { db } = await firebase();
  const ref = doc(db, 'users', uid, 'ratings', a.id);
  if (r === 0) await deleteDoc(ref);
  else await setDoc(ref, { r, title: a.title ?? '', dek: (a.dek ?? '').slice(0, 400), at: serverTimestamp() });
}
