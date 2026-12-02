import { deleteDoc, deleteField, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { editionDate, type Article, type Prefs } from '@shared';
import { firebase } from './firebase';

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

/** POST /api/save. Used by the paste box and the share target. */
export async function saveLink(url: string, source: 'link' | 'share' = 'link'): Promise<{ id: string; status: string }> {
  const { auth } = await firebase();
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  const res = await fetch('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ url, source }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Couldn’t save (${res.status}).`);
  return body;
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
