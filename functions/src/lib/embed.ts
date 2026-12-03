import type { Firestore } from 'firebase-admin/firestore';
import type { Topic } from '@shared';
import { compact, ema, mean, normalize } from './vectors';

/**
 * Sentence embeddings with all-MiniLM-L6-v2 running inside the function (no API, no cost).
 * Loaded lazily so functions that never embed don't pay the import or the model download.
 */
const MODEL = 'Xenova/all-MiniLM-L6-v2';
const BATCH = 32;

type Extractor = (texts: string[], opts: { pooling: 'mean'; normalize: boolean }) => Promise<{ tolist(): number[][] }>;
let extractorP: Promise<Extractor> | null = null;

async function extractor(): Promise<Extractor> {
  extractorP ??= (async () => {
    const t = await import('@huggingface/transformers');
    t.env.cacheDir = '/tmp/hf-cache'; // the only writable path on Cloud Functions
    return (await t.pipeline('feature-extraction', MODEL, { dtype: 'q8' })) as unknown as Extractor;
  })().catch((e) => {
    extractorP = null;
    throw e;
  });
  return extractorP;
}

export async function embed(texts: string[]): Promise<number[][]> {
  const ex = await extractor();
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const res = await ex(texts.slice(i, i + BATCH), { pooling: 'mean', normalize: true });
    out.push(...res.tolist());
  }
  return out;
}

export const articleText = (title: string, dek: string) => (dek ? `${title}. ${dek}` : title).slice(0, 600);

/**
 * Vectors for these items, computed once and stored at embeddings/{articleId} (never recomputed).
 */
export async function ensureEmbeddings(
  db: Firestore,
  items: { id: string; title: string; dek: string }[],
): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  for (let i = 0; i < items.length; i += 300) {
    const refs = items.slice(i, i + 300).map((x) => db.doc(`embeddings/${x.id}`));
    if (!refs.length) continue;
    for (const snap of await db.getAll(...refs)) {
      const v = snap.get('v') as number[] | undefined;
      if (v?.length) out.set(snap.id, v);
    }
  }
  const missing = items.filter((x) => !out.has(x.id));
  if (missing.length) {
    const vecs = await embed(missing.map((x) => articleText(x.title, x.dek)));
    const fresh: [string, number[]][] = missing.map((x, j) => [x.id, compact(vecs[j])]);
    for (const [id, v] of fresh) out.set(id, v);
    // Caching is best effort: a failed write must never throw away vectors we already have.
    const failed = await cacheVectors(db, fresh);
    if (failed) console.warn(`embeddings: ${failed} of ${fresh.length} vectors not cached; they'll be recomputed next time`);
  }
  return out;
}

/** Small batches: each doc holds a 384-number array, so big batches hit "Transaction too big" and time out. */
export const CACHE_BATCH = 20;
const CACHE_PARALLEL = 4;

/** Write vectors to embeddings/{id}. Returns how many could not be written. */
export async function cacheVectors(db: Firestore, entries: [string, number[]][]): Promise<number> {
  const chunks: [string, number[]][][] = [];
  for (let i = 0; i < entries.length; i += CACHE_BATCH) chunks.push(entries.slice(i, i + CACHE_BATCH));
  let failed = 0;
  for (let i = 0; i < chunks.length; i += CACHE_PARALLEL) {
    const results = await Promise.allSettled(
      chunks.slice(i, i + CACHE_PARALLEL).map((chunk) => {
        const batch = db.batch();
        for (const [id, v] of chunk) batch.set(db.doc(`embeddings/${id}`), { v });
        return batch.commit();
      }),
    );
    results.forEach((r, k) => {
      if (r.status === 'rejected') failed += chunks[i + k].length;
    });
  }
  return failed;
}

/** Seed phrases describing each topic. Their mean is the cold-start interest profile. */
export const TOPIC_SEEDS: Record<Topic, string> = {
  World: 'International news, diplomacy, conflicts and global affairs',
  Politics: 'US politics, Congress, elections, the courts and government policy',
  'AI & Tech': 'Artificial intelligence, technology companies, software, chips and the internet',
  Science: 'Scientific discoveries, research studies, climate and the natural world',
  Business: 'The economy, markets, companies, jobs and inflation',
  Health: 'Medicine, public health, disease research and wellbeing',
  Space: 'Space exploration, NASA, rockets, astronomy and planets',
  Sports: 'Sports news, games, teams, athletes and championships',
  Culture: 'Books, film, music, art, television and ideas',
  'Long reads': 'In-depth long-form features, essays and investigations',
};

export interface Interest {
  /** EMA of saved, finished and thumbs-up article vectors. */
  learned?: number[] | null;
  updates?: number;
  /** EMA of thumbs-down ("less like this") article vectors. */
  disliked?: number[] | null;
  dislikes?: number;
}

/** Profile = topic seeds blended with what the reader actually saves and finishes. */
export async function profileVector(topics: Topic[], interest: Interest | undefined): Promise<number[]> {
  const seeds = await embed(topics.map((t) => TOPIC_SEEDS[t]));
  const seed = normalize(mean(seeds));
  return blendProfile(seed, interest);
}

/** seed + what you like − what you don't, each trusted more as ratings build up. */
export function blendProfile(seed: number[], interest: Interest | undefined): number[] {
  const learned = interest?.learned;
  const disliked = interest?.disliked;
  const w = learned?.length ? Math.min(1, (interest?.updates ?? 0) / 10) : 0;
  const wd = disliked?.length ? Math.min(0.6, (interest?.dislikes ?? 0) / 10) : 0;
  if (!w && !wd) return seed;
  return normalize(seed.map((x, i) => x + w * (learned?.[i] ?? 0) - wd * (disliked?.[i] ?? 0)));
}

/**
 * Nudge users/{uid}.interest toward an article the reader saved (~0.15), finished (~0.25)
 * or rated up (~0.35), or, with `dislike`, record it as "less like this".
 */
export async function learnFrom(
  db: Firestore,
  uid: string,
  article: { id: string; title: string; dek: string },
  weight: number,
  opts: { dislike?: boolean } = {},
) {
  const vec = (await ensureEmbeddings(db, [article])).get(article.id);
  if (!vec) return;
  const ref = db.doc(`users/${uid}`);
  await db.runTransaction(async (tx) => {
    const cur = ((await tx.get(ref)).get('interest') ?? {}) as Interest;
    const next = opts.dislike
      ? { disliked: compact(ema(cur.disliked, vec, weight)), dislikes: (cur.dislikes ?? 0) + 1 }
      : { learned: compact(ema(cur.learned, vec, weight)), updates: (cur.updates ?? 0) + 1 };
    tx.set(ref, { interest: next }, { merge: true });
  });
}

/** How much one rating moves the profile. Stronger than a save: it's an explicit signal. */
export const RATING_WEIGHT = 0.35;
