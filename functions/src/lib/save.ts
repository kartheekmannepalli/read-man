import type { getStorage } from 'firebase-admin/storage';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { classifyTopic, type Article, type Outlet, type SavedItem } from '@shared';
import { extract, MIN_TEXT_CHARS, rewriteImages } from './extract';
import { isAllowed } from './robots';
import { articleId as idFor, canonicalizeUrl, domainOf, matchOutletDomain } from './url';

type Bucket = ReturnType<ReturnType<typeof getStorage>['bucket']>;

/** A current desktop Chrome UA. Many sites serve stripped or blocked pages to unknown agents. */
export const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PAGE_TIMEOUT_MS = 10_000;
const IMAGE_TIMEOUT_MS = 8_000;
const MAX_PAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Title/dek/outlet for a "Read on site" card when the text itself isn't stored. */
export interface CardMeta {
  title?: string;
  dek?: string;
  outlet?: string;
}

export type SaveOutcome =
  | { status: 'ready'; title: string }
  | { status: 'external' | 'blocked' | 'paywalled'; error: string; meta?: CardMeta }
  | { status: 'failed'; error: string };

/** Honest identity, tried when a site rejects the browser-like request. */
export const HONEST_UA = 'Mozilla/5.0 (compatible; ReadMan/0.1; personal reading list; one page per save)';

async function readCapped(res: Response, cap: number): Promise<Buffer> {
  const len = Number(res.headers.get('content-length') || 0);
  if (len > cap) throw new Error('too large');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > cap) throw new Error('too large');
  return buf;
}

async function robotsAllows(url: URL): Promise<boolean> {
  try {
    const res = await fetch(`${url.origin}/robots.txt`, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return true; // no robots.txt (or an error page) means no restrictions
    return isAllowed(await res.text(), url.pathname + url.search);
  } catch {
    return true;
  }
}

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
};

async function storeImages(bucket: Bucket, articleId: string, urls: string[]): Promise<{ stored: Map<string, number>; paths: string[] }> {
  const stored = new Map<string, number>();
  const paths: string[] = [];
  const results = await Promise.allSettled(
    urls.map(async (u, i) => {
      const res = await fetch(u, { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) });
      const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!res.ok || !EXT[type] || type === 'image/svg+xml') throw new Error('not an image');
      const buf = await readCapped(res, MAX_IMAGE_BYTES);
      const path = `articles/${articleId}/img-${i}.${EXT[type]}`;
      await bucket.file(path).save(buf, { contentType: type, resumable: false, metadata: { cacheControl: 'private, max-age=31536000' } });
      return { u, i, path };
    }),
  );
  for (const r of results) {
    if (r.status === 'fulfilled') {
      stored.set(r.value.u, r.value.i);
      paths[r.value.i] = r.value.path;
    }
  }
  return { stored, paths: paths.filter(Boolean) };
}

/**
 * Fetch, extract and store one saved article. Never bypasses paywalls: hard-paywalled
 * outlets aren't fetched at all, and pages marked or detected as paywalled are labelled.
 */
export async function processSave(
  db: Firestore,
  bucket: Bucket,
  articleId: string,
  saved: Pick<SavedItem, 'url'>,
  outlets: Map<string, Outlet>,
): Promise<{ outcome: SaveOutcome; article?: Partial<Article> }> {
  let url: URL;
  try {
    url = new URL(saved.url);
    if (!/^https?:$/.test(url.protocol)) throw new Error();
  } catch {
    return { outcome: { status: 'failed', error: 'That doesn’t look like a web link.' } };
  }
  const outletDomain = matchOutletDomain(domainOf(url.toString()), new Set(outlets.keys()));
  const outlet = outletDomain ? outlets.get(outletDomain) : undefined;
  if (outlet?.paywall === 'hard') {
    return { outcome: { status: 'paywalled', error: `${outlet.name} is behind a paywall.`, meta: { outlet: outlet.name } } };
  }
  if (!(await robotsAllows(url))) {
    return { outcome: { status: 'failed', error: 'This site asks automated readers not to fetch this page.' } };
  }

  const fallbackMeta: CardMeta = { outlet: outlet?.name || url.hostname.replace(/^www\./, '') };
  let html: string;
  let finalUrl = url.toString();
  try {
    const get = (ua: string) =>
      fetch(url, {
        headers: {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      });
    let res = await get(BROWSER_UA);
    // Bot walls often reject a browser UA coming from a data centre but let an honest reader through.
    if (res.status === 403 || res.status === 429) res = await get(HONEST_UA);
    if (res.status === 401 || res.status === 402) {
      return {
        outcome: { status: 'external', error: 'Needs a login or subscription. Tap Read to open the site.', meta: fallbackMeta },
      };
    }
    if (res.status === 403 || res.status === 429) {
      return {
        outcome: { status: 'blocked', error: 'This site blocks automated readers. Tap Read to open the site.', meta: fallbackMeta },
      };
    }
    if (!res.ok) return { outcome: { status: 'failed', error: `The site answered with an error (${res.status}).` } };
    const type = res.headers.get('content-type') || '';
    if (!/html|xml/.test(type)) return { outcome: { status: 'failed', error: 'That link isn’t a web page.' } };
    html = (await readCapped(res, MAX_PAGE_BYTES)).toString('utf8');
    finalUrl = res.url || finalUrl;
  } catch (e) {
    const msg = (e as Error).name === 'TimeoutError' ? 'The site took too long to answer.' : 'Couldn’t reach the site.';
    return { outcome: { status: 'failed', error: msg } };
  }

  const ex = extract(html, finalUrl);
  if (!ex) return { outcome: { status: 'failed', error: 'Couldn’t find an article on that page.' } };
  const meta: CardMeta = { title: ex.title || undefined, dek: ex.excerpt || undefined, outlet: outlet?.name || ex.siteName || fallbackMeta.outlet };
  // Never store text the site gates behind its meter or subscription: link out instead,
  // where the reader's own free articles or subscription apply.
  if (ex.markedPaywalled) {
    const error =
      outlet?.paywall === 'metered'
        ? `${outlet.name} limits free articles. Tap Read to open it with your own free reads or subscription.`
        : 'This page is for subscribers. Tap Read to open the site.';
    return { outcome: { status: 'external', error, meta } };
  }
  // A short extract from a free site usually means a preview or a page we couldn't read well.
  // Metered outlets skip this check: their unmarked short pieces are just short.
  if (ex.textLength < MIN_TEXT_CHARS && outlet?.paywall !== 'metered') {
    return { outcome: { status: 'external', error: 'Only a preview could be saved. Tap Read to open the site.', meta } };
  }

  const { stored, paths } = await storeImages(bucket, articleId, ex.images);
  const body = rewriteImages(ex.html, stored);
  const storagePath = `articles/${articleId}/content.html`;
  await bucket.file(storagePath).save(body, {
    contentType: 'text/html; charset=utf-8',
    resumable: false,
    metadata: { cacheControl: 'private, max-age=3600' },
  });

  const existing = (await db.doc(`articles/${articleId}`).get()).data() as Partial<Article> | undefined;
  let canonical = existing?.canonicalUrl;
  if (!canonical) {
    try {
      canonical = canonicalizeUrl(finalUrl);
    } catch {
      canonical = finalUrl;
    }
  }
  const title = existing?.title || ex.title || url.hostname;
  const article: Partial<Article> = {
    id: articleId,
    url: existing?.url || saved.url,
    canonicalUrl: canonical,
    title,
    dek: existing?.dek || ex.excerpt,
    outlet: existing?.outlet || outlet?.name || ex.siteName || domainOf(finalUrl),
    outletDomain: existing?.outletDomain || outlet?.domain || domainOf(finalUrl),
    bias: existing?.bias ?? outlet?.bias ?? null,
    topic: existing?.topic ?? classifyTopic(`${title} ${ex.excerpt}`),
    publishedAt: existing?.publishedAt || ex.publishedAt || new Date().toISOString(),
    minutes: ex.minutes,
    paywalled: false,
    paywall: outlet?.paywall ?? 'none',
    byline: ex.byline,
    storagePath,
    imagePaths: paths,
  };
  return { outcome: { status: 'ready', title }, article };
}

/** Apply a processSave result to Firestore. */
export async function recordSave(
  db: Firestore,
  uid: string,
  articleId: string,
  result: Awaited<ReturnType<typeof processSave>>,
) {
  const { outcome, article } = result;
  const batch = db.batch();
  if (article) batch.set(db.doc(`articles/${articleId}`), { ...article, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  const update: Record<string, unknown> = { status: outcome.status };
  if (outcome.status === 'ready') {
    Object.assign(update, {
      title: article!.title,
      outlet: article!.outlet,
      excerpt: article!.dek ?? '',
      minutes: article!.minutes ?? null,
      readyAt: FieldValue.serverTimestamp(),
      error: FieldValue.delete(),
    });
  } else {
    update.error = outcome.error;
    // Fill in what a "Read on site" card shows, without overwriting what a pick already set.
    if ('meta' in outcome && outcome.meta) {
      const cur = (await db.doc(`users/${uid}/saved/${articleId}`).get()).data() as SavedItem | undefined;
      if (outcome.meta.title && !cur?.title) update.title = outcome.meta.title;
      if (outcome.meta.outlet && !cur?.outlet) update.outlet = outcome.meta.outlet;
      if (outcome.meta.dek && !cur?.excerpt) update.excerpt = outcome.meta.dek;
    }
  }
  batch.set(db.doc(`users/${uid}/saved/${articleId}`), update, { merge: true });
  await batch.commit();
}

/**
 * Create (or re-queue) users/{uid}/saved/{id} for a URL. The Firestore trigger does the fetching.
 * Returns the article id and the doc's status after the call.
 */
export async function requestSave(
  db: Firestore,
  uid: string,
  rawUrl: string,
  source: SavedItem['source'],
): Promise<{ id: string; status: SavedItem['status'] }> {
  const url = new URL(rawUrl.trim());
  if (!/^https?:$/.test(url.protocol)) throw new Error('Only http and https links can be saved.');
  const id = idFor(canonicalizeUrl(url.toString()));
  const ref = db.doc(`users/${uid}/saved/${id}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const cur = snap.data() as SavedItem | undefined;
    if (cur && (cur.status === 'ready' || cur.status === 'pending')) {
      // Saving an archived article again brings it back to the list.
      if (cur.archivedAt) tx.set(ref, { archivedAt: FieldValue.delete() }, { merge: true });
      return { id, status: cur.status };
    }
    tx.set(
      ref,
      cur
        ? { status: 'pending', error: FieldValue.delete() }
        : { url: url.toString(), savedAt: FieldValue.serverTimestamp(), source, status: 'pending' },
      { merge: true },
    );
    return { id, status: 'pending' as const };
  });
}
