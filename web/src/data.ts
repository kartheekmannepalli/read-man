import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import type { Article, Prefs } from '@shared';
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
