import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getFunctions } from 'firebase-admin/functions';
import { setGlobalOptions, logger } from 'firebase-functions/v2';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onTaskDispatched } from 'firebase-functions/v2/tasks';
import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import type { Article, Prefs } from '@shared';
import { getStorage } from 'firebase-admin/storage';
import { editionDate, EDITION_TIME_ZONE, TOPICS, type Candidate, type Outlet, type SavedItem, type Topic } from '@shared';
import { collectFeed as fetchFeed, collectGdelt, collectHackerNews } from './lib/collect';
import { runFunnel } from './lib/edition';
import { learnFrom, RATING_WEIGHT, type Interest } from './lib/embed';
import { notifyIfDue } from './lib/push';
import { applyRead, EMPTY_STREAK, undoRead, type Streak } from './lib/streak';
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

/** Claude API key for the Haiku scoring pass (Secret Manager). */
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
/** Skip the LLM step once this month's spend reaches this many USD. */
const LLM_MONTHLY_CAP_USD = defineString('LLM_MONTHLY_CAP_USD', { default: '5' });

/** Minutes between the collection fan-out and building the edition. */
const BUILD_DELAY_MIN = 15;

type CollectJob =
  | { kind: 'rss'; date: string; domain: string; feedUrl: string }
  | { kind: 'hn'; date: string }
  | { kind: 'gdelt'; date: string; topic: Topic; country?: string };

function jobsFor(date: string, outlets: Map<string, Outlet>, topics: Topic[], wantIndia = true): CollectJob[] {
  const jobs: CollectJob[] = [];
  for (const o of outlets.values()) {
    if (o.paywall === 'hard') continue; // never picked, so don't fetch
    for (const f of o.feeds) jobs.push({ kind: 'rss', date, domain: o.domain, feedUrl: f.url });
  }
  jobs.push({ kind: 'hn', date });
  for (const t of topics) jobs.push({ kind: 'gdelt', date, topic: t });
  // Indian outlets for the same topics, so India picks aren't limited to the RSS feeds.
  if (wantIndia) for (const t of topics) jobs.push({ kind: 'gdelt', date, topic: t, country: 'IN' });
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
      // GDELT is a bonus source and often slow or rate-limited: a miss is fine, don't retry.
      try {
        return await collectGdelt(job.topic, known, new Date(), job.country);
      } catch (e) {
        logger.warn('GDELT query skipped', { topic: job.topic, country: job.country, error: (e as Error).message });
        return [];
      }
  }
}

async function buildFor(date: string) {
  const uid = OWNER_UID.value();
  const prefs = (await loadPrefs(db, uid)) as (Prefs & { interest?: Interest }) | null;
  if (!prefs) {
    logger.warn('Owner has not finished onboarding; skipping edition', { date });
    return null;
  }
  const [cands, outlets] = await Promise.all([readCandidates(db, date), loadOutlets(db)]);
  let apiKey: string | undefined;
  try {
    apiKey = ANTHROPIC_API_KEY.value() || undefined;
  } catch {
    apiKey = undefined;
  }
  const { result, log } = await runFunnel(cands, outlets, prefs, {
    db,
    apiKey,
    monthlyCapUsd: Number(LLM_MONTHLY_CAP_USD.value()) || 5,
    date,
  });
  await writeEdition(db, uid, date, result);
  logger.info('Edition written', {
    date,
    candidates: cands.length,
    picks: result.picks.length,
    challenge: result.challenge.length,
    funnel: log,
  });
  // If the delivery time has already passed (early deliverAt or a manual rebuild), notify now.
  await notifyIfDue(db, uid, date, prefs).catch((e) => logger.warn('Push failed', { error: (e as Error).message }));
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
    const jobs = jobsFor(date, outlets, prefs?.topics ?? [...TOPICS], (prefs?.regions?.India ?? 1) > 0);

    const collectQueue = getFunctions().taskQueue<CollectJob>(`locations/${REGION}/functions/collectFeed`);
    // Space GDELT queries ~6s apart (its rate limit); feeds go out right away.
    let g = 0;
    await Promise.all(
      jobs.map((j) =>
        collectQueue.enqueue(j, { dispatchDeadlineSeconds: 60, ...(j.kind === 'gdelt' ? { scheduleDelaySeconds: 6 * g++ } : {}) }),
      ),
    );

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
  {
    retryConfig: { maxAttempts: 3, minBackoffSeconds: 60 },
    timeoutSeconds: 300,
    memory: '2GiB', // in-process embedding model
    secrets: [ANTHROPIC_API_KEY],
  },
  async (req) => {
    await buildFor(req.data.date);
  },
);

/**
 * "Build my edition now": collects inline (no Cloud Tasks) and builds today's edition.
 * Used after onboarding and for testing. Owner only.
 */
export const buildEditionNow = onCall({ timeoutSeconds: 540, memory: '2GiB', secrets: [ANTHROPIC_API_KEY] }, async (req) => {
  if (!req.auth || req.auth.uid !== OWNER_UID.value()) {
    throw new HttpsError('permission-denied', 'This app is private.');
  }
  const date = editionDate();
  await syncOutlets(db);
  const outlets = await loadOutlets(db);
  const prefs = await loadPrefs(db, req.auth.uid);
  if (!prefs) throw new HttpsError('failed-precondition', 'Finish onboarding first.');

  const jobs = jobsFor(date, outlets, prefs.topics, (prefs.regions?.India ?? 0) > 0);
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
  handleApi(req, res, { db, ownerUid: () => OWNER_UID.value(), bucket: () => getStorage().bucket() }),
);

/**
 * Whenever a saved item becomes "pending" (new save, or the client retrying), fetch the page,
 * extract it with Readability, store body + images in Cloud Storage and mark it ready.
 */
export const processSavedArticle = onDocumentWritten(
  { document: 'users/{uid}/saved/{articleId}', timeoutSeconds: 180, memory: '2GiB', retry: false },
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
      if (result.outcome.status === 'ready' && result.article) {
        const a = result.article;
        await learnFrom(db, uid, { id: articleId, title: a.title ?? '', dek: a.dek ?? '' }, 0.15).catch((e) =>
          logger.warn('Profile update failed', { error: (e as Error).message }),
        );
      }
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

// ------------------------------------------------------------- week 4: habit + push

/**
 * users/{uid}/reads/{articleId} is written when the reader finishes an article (reader or Today card).
 * Updates the streak and daily goal, and teaches the interest profile.
 */
export const recordRead = onDocumentWritten(
  { document: 'users/{uid}/reads/{articleId}', memory: '2GiB', timeoutSeconds: 120, retry: false },
  async (event) => {
    const { uid, articleId } = event.params;
    if (uid !== OWNER_UID.value()) return;
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!!before === !!after) return; // only create / delete matter
    const ref = db.doc(`users/${uid}/stats/streak`);
    await db.runTransaction(async (tx) => {
      const cur = { ...EMPTY_STREAK, ...((await tx.get(ref)).data() as Partial<Streak> | undefined) };
      const next = after ? applyRead(cur, editionDate()) : undoRead(cur, (before?.date as string) ?? editionDate());
      tx.set(ref, next);
    });
    if (after) {
      const a = (await db.doc(`articles/${articleId}`).get()).data() as Partial<Article> | undefined;
      if (a?.title) {
        await learnFrom(db, uid, { id: articleId, title: a.title, dek: a.dek ?? '' }, 0.25).catch((e) =>
          logger.warn('Profile update failed', { error: (e as Error).message }),
        );
      }
    }
  },
);

/**
 * users/{uid}/ratings/{articleId} {r: 1 | -1}: "More like this" / "Less like this" from a card,
 * the reader or the Reading list. Each new or changed rating teaches the interest profile.
 */
export const recordRating = onDocumentWritten(
  { document: 'users/{uid}/ratings/{articleId}', memory: '2GiB', timeoutSeconds: 120, retry: false },
  async (event) => {
    const { uid, articleId } = event.params;
    if (uid !== OWNER_UID.value()) return;
    const before = event.data?.before.data() as { r?: number } | undefined;
    const after = event.data?.after.data() as { r?: number; title?: string; dek?: string } | undefined;
    if (!after || (after.r !== 1 && after.r !== -1) || before?.r === after.r) return; // cleared or unchanged
    const a = (await db.doc(`articles/${articleId}`).get()).data() as Partial<Article> | undefined;
    const title = a?.title || after.title;
    if (!title) return;
    await learnFrom(db, uid, { id: articleId, title, dek: a?.dek || after.dek || '' }, RATING_WEIGHT, { dislike: after.r === -1 }).catch(
      (e) => logger.warn('Profile update from rating failed', { error: (e as Error).message }),
    );
  },
);

/** Every 15 minutes through the morning: send the "edition ready" push once deliverAt has passed. */
export const deliveryCheck = onSchedule(
  { schedule: '*/15 4-11 * * *', timeZone: EDITION_TIME_ZONE, timeoutSeconds: 60 },
  async () => {
    const uid = OWNER_UID.value();
    const prefs = await loadPrefs(db, uid);
    if (!prefs) return;
    const outcome = await notifyIfDue(db, uid, editionDate(), prefs);
    if (outcome.startsWith('sent')) logger.info('Edition push', { outcome });
  },
);
