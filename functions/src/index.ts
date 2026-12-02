import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getFunctions } from 'firebase-admin/functions';
import { setGlobalOptions, logger } from 'firebase-functions/v2';
import { defineString } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onTaskDispatched } from 'firebase-functions/v2/tasks';
import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { getStorage } from 'firebase-admin/storage';
import { editionDate, EDITION_TIME_ZONE, TOPICS, type Candidate, type Outlet, type SavedItem, type Topic } from '@shared';
import { collectFeed as fetchFeed, collectGdelt, collectHackerNews } from './lib/collect';
import { rank } from './lib/rank';
import { processSave, recordSave } from './lib/save';
import { handleApi, hashToken } from './api';
import { randomBytes } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { loadOutlets, loadPrefs, readCandidates, syncOutlets, writeCandidates, writeEdition } from './lib/store';

// Same region as Firestore/Storage. Must match FUNCTIONS_REGION in web/src/firebase.ts.
const REGION = 'us-west1';
setGlobalOptions({ region: REGION, maxInstances: 5 });

initializeApp();
const db = getFirestore();

/** Firebase Auth UID of the only allowed user. Set in functions/.env. */
const OWNER_UID = defineString('OWNER_UID');

/** Minutes between the collection fan-out and building the edition. */
const BUILD_DELAY_MIN = 15;

type CollectJob =
  | { kind: 'rss'; date: string; domain: string; feedUrl: string }
  | { kind: 'hn'; date: string }
  | { kind: 'gdelt'; date: string; topic: Topic };

function jobsFor(date: string, outlets: Map<string, Outlet>, topics: Topic[]): CollectJob[] {
  const jobs: CollectJob[] = [];
  for (const o of outlets.values()) {
    if (o.paywall === 'hard') continue; // never picked, so don't fetch
    for (const f of o.feeds) jobs.push({ kind: 'rss', date, domain: o.domain, feedUrl: f.url });
  }
  jobs.push({ kind: 'hn', date });
  for (const t of topics) jobs.push({ kind: 'gdelt', date, topic: t });
  return jobs;
}

async function runJob(job: CollectJob, outlets: Map<string, Outlet>): Promise<Candidate[]> {
  const known = new Set(outlets.keys());
  switch (job.kind) {
    case 'rss': {
      const outlet = outlets.get(job.domain);
      const feed = outlet?.feeds.find((f) => f.url === job.feedUrl);
      if (!outlet || !feed) return [];
      return fetchFeed(outlet, feed);
    }
    case 'hn':
      return collectHackerNews(known);
    case 'gdelt':
      return collectGdelt(job.topic, known);
  }
}

async function buildFor(date: string) {
  const uid = OWNER_UID.value();
  const prefs = await loadPrefs(db, uid);
  if (!prefs) {
    logger.warn('Owner has not finished onboarding; skipping edition', { date });
    return null;
  }
  const [cands, outlets] = await Promise.all([readCandidates(db, date), loadOutlets(db)]);
  const result = rank(cands, outlets, prefs);
  await writeEdition(db, uid, date, result);
  logger.info('Edition written', {
    date,
    candidates: cands.length,
    considered: result.considered,
    picks: result.picks.length,
    challenge: result.challenge.length,
  });
  return result;
}

/** 05:30 Pacific: sync outlets, then fan out one Cloud Task per feed and schedule the build. */
export const morningCollect = onSchedule(
  { schedule: '30 5 * * *', timeZone: EDITION_TIME_ZONE, timeoutSeconds: 120 },
  async () => {
    const date = editionDate();
    await syncOutlets(db);
    const outlets = await loadOutlets(db);
    const prefs = await loadPrefs(db, OWNER_UID.value());
    const jobs = jobsFor(date, outlets, prefs?.topics ?? [...TOPICS]);

    const collectQueue = getFunctions().taskQueue<CollectJob>(`locations/${REGION}/functions/collectFeed`);
    await Promise.all(jobs.map((j) => collectQueue.enqueue(j, { dispatchDeadlineSeconds: 60 })));

    const buildQueue = getFunctions().taskQueue<{ date: string }>(`locations/${REGION}/functions/buildEdition`);
    await buildQueue.enqueue({ date }, { scheduleDelaySeconds: BUILD_DELAY_MIN * 60 });
    logger.info('Collection enqueued', { date, jobs: jobs.length });
  },
);

/** One feed / HN / GDELT query per task. Rate-limited so we stay polite to each site. */
export const collectFeed = onTaskDispatched<CollectJob>(
  {
    retryConfig: { maxAttempts: 2, minBackoffSeconds: 30 },
    rateLimits: { maxConcurrentDispatches: 6, maxDispatchesPerSecond: 3 },
    timeoutSeconds: 60,
    memory: '256MiB',
  },
  async (req) => {
    const job = req.data;
    const outlets = await loadOutlets(db);
    const cands = await runJob(job, outlets);
    await writeCandidates(db, job.date, cands);
    logger.debug('Collected', { job, count: cands.length });
  },
);

export const buildEdition = onTaskDispatched<{ date: string }>(
  { retryConfig: { maxAttempts: 3, minBackoffSeconds: 60 }, timeoutSeconds: 120 },
  async (req) => {
    await buildFor(req.data.date);
  },
);

/**
 * "Build my edition now": collects inline (no Cloud Tasks) and builds today's edition.
 * Used after onboarding and for testing. Owner only.
 */
export const buildEditionNow = onCall({ timeoutSeconds: 300, memory: '512MiB' }, async (req) => {
  if (!req.auth || req.auth.uid !== OWNER_UID.value()) {
    throw new HttpsError('permission-denied', 'This app is private.');
  }
  const date = editionDate();
  await syncOutlets(db);
  const outlets = await loadOutlets(db);
  const prefs = await loadPrefs(db, req.auth.uid);
  if (!prefs) throw new HttpsError('failed-precondition', 'Finish onboarding first.');

  const jobs = jobsFor(date, outlets, prefs.topics);
  const all: Candidate[] = [];
  let failed = 0;
  const CONCURRENCY = 8;
  for (let i = 0; i < jobs.length; i += CONCURRENCY) {
    const settled = await Promise.allSettled(jobs.slice(i, i + CONCURRENCY).map((j) => runJob(j, outlets)));
    for (const s of settled) {
      if (s.status === 'fulfilled') all.push(...s.value);
      else failed++;
    }
  }
  await writeCandidates(db, date, all);
  logger.info('Inline collection done', { date, jobs: jobs.length, failed, candidates: all.length });
  const result = await buildFor(date);
  return {
    date,
    feeds: jobs.length,
    failedFeeds: failed,
    candidates: all.length,
    picks: result?.picks.length ?? 0,
    challenge: result?.challenge.length ?? 0,
  };
});

// ------------------------------------------------------------------ week 2: save

/** POST /api/save {url}: paste-link, share target, iOS Shortcut, bookmarklet. Served via a Hosting rewrite. */
export const api = onRequest({ timeoutSeconds: 30, memory: '256MiB' }, (req, res) =>
  handleApi(req, res, { db, ownerUid: () => OWNER_UID.value() }),
);

/**
 * Whenever a saved item becomes "pending" (new save, or the client retrying), fetch the page,
 * extract it with Readability, store body + images in Cloud Storage and mark it ready.
 */
export const processSavedArticle = onDocumentWritten(
  { document: 'users/{uid}/saved/{articleId}', timeoutSeconds: 120, memory: '1GiB', retry: false },
  async (event) => {
    const after = event.data?.after.data() as SavedItem | undefined;
    const before = event.data?.before.data() as SavedItem | undefined;
    if (!after || after.status !== 'pending' || before?.status === 'pending') return;
    const { uid, articleId } = event.params;
    if (uid !== OWNER_UID.value()) return;
    const outlets = await loadOutlets(db);
    try {
      const result = await processSave(db, getStorage().bucket(), articleId, after, outlets);
      await recordSave(db, uid, articleId, result);
      logger.info('Saved article processed', { articleId, status: result.outcome.status });
    } catch (e) {
      logger.error('Save failed', { articleId, error: (e as Error).message });
      await recordSave(db, uid, articleId, { outcome: { status: 'failed', error: 'Something went wrong saving this page.' } });
    }
  },
);

// ------------------------------------------------------------- week 3: shortcut

/**
 * Make a new personal token for the iOS Shortcut (replaces any previous one).
 * The raw token is returned once; only its SHA-256 is stored.
 */
export const createShortcutToken = onCall(async (req) => {
  if (!req.auth || req.auth.uid !== OWNER_UID.value()) {
    throw new HttpsError('permission-denied', 'This app is private.');
  }
  const token = `mr_${randomBytes(32).toString('base64url')}`;
  await db.doc(`users/${req.auth.uid}/private/shortcut`).set({
    hash: hashToken(token),
    createdAt: FieldValue.serverTimestamp(),
  });
  return { token };
});
