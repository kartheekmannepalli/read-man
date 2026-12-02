import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { DEFAULT_PREFS, type Candidate, type Outlet, type Prefs, type UserDoc } from '@shared';
import seedOutlets from '../../../seed/outlets.json';
import type { RankResult } from './rank';

const CANDIDATE_TTL_DAYS = 7;
const BATCH_LIMIT = 450;

/** The bundled seed is the source of truth; it is upserted at the start of each run. */
export const SEED_OUTLETS = seedOutlets as Outlet[];

async function commitInChunks<T>(db: Firestore, items: T[], write: (b: FirebaseFirestore.WriteBatch, item: T) => void) {
  for (let i = 0; i < items.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const item of items.slice(i, i + BATCH_LIMIT)) write(batch, item);
    await batch.commit();
  }
}

export async function syncOutlets(db: Firestore, outlets: Outlet[] = SEED_OUTLETS): Promise<void> {
  await commitInChunks(db, outlets, (b, o) => b.set(db.doc(`outlets/${o.domain}`), o));
}

export async function loadOutlets(db: Firestore): Promise<Map<string, Outlet>> {
  const snap = await db.collection('outlets').get();
  const list = snap.empty ? SEED_OUTLETS : snap.docs.map((d) => d.data() as Outlet);
  return new Map(list.map((o) => [o.domain, o]));
}

/** Owner prefs merged over defaults, or null if onboarding hasn't finished. */
export async function loadPrefs(db: Firestore, uid: string): Promise<Prefs | null> {
  const snap = await db.doc(`users/${uid}`).get();
  const data = snap.data() as UserDoc | undefined;
  if (!data?.onboardedAt) return null;
  const { onboardedAt: _o, updatedAt: _u, ...prefs } = data;
  return { ...DEFAULT_PREFS, ...prefs } as Prefs;
}

export async function writeCandidates(db: Firestore, date: string, cands: Candidate[]): Promise<void> {
  const expireAt = Timestamp.fromMillis(Date.now() + CANDIDATE_TTL_DAYS * 86_400_000);
  await commitInChunks(db, cands, (b, c) =>
    b.set(db.doc(`candidates/${date}/items/${c.id}`), { ...c, expireAt }, { merge: true }),
  );
}

export async function readCandidates(db: Firestore, date: string): Promise<Candidate[]> {
  const snap = await db.collection(`candidates/${date}/items`).get();
  return snap.docs.map((d) => {
    const { expireAt: _e, ...c } = d.data();
    return c as Candidate;
  });
}

export async function writeEdition(db: Firestore, uid: string, date: string, result: RankResult): Promise<void> {
  const all = [...result.picks, ...result.challenge];
  const batch = db.batch();
  for (const { article } of all) {
    batch.set(db.doc(`articles/${article.id}`), { ...article, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  batch.set(db.doc(`users/${uid}/editions/${date}`), {
    date,
    picks: result.picks.map((p) => p.article.id),
    challenge: result.challenge.map((p) => p.article.id),
    why: Object.fromEntries(all.map((p) => [p.article.id, p.why])),
    scores: Object.fromEntries(all.map((p) => [p.article.id, p.score])),
    candidateCount: result.considered,
    createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
}
