import Parser from 'rss-parser';
import type { Candidate, Feed, Outlet, Region, Topic } from '@shared';
import { articleId, canonicalizeUrl, domainOf, matchOutletDomain } from './url';
import { plainText, truncate, wordCount } from './text';

export const USER_AGENT = 'Mozilla/5.0 (compatible; ReadMan/0.1; personal news reader)';
const FETCH_TIMEOUT_MS = 10_000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DEK_MAX = 280;

const parser = new Parser({ timeout: FETCH_TIMEOUT_MS });

async function fetchText(url: string, accept: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: accept },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

function isFresh(publishedAt: Date, now: Date): boolean {
  const age = now.getTime() - publishedAt.getTime();
  // Allow a little clock skew into the future.
  return age <= MAX_AGE_MS && age >= -60 * 60 * 1000;
}

function makeCandidate(
  link: string,
  title: string,
  dekHtml: string | undefined,
  contentHtml: string | undefined,
  publishedAt: Date,
  outletDomain: string,
  feedTopic: Topic | null,
  source: Candidate['source'],
  feedRegion: Region | null = null,
): Candidate | null {
  let canonicalUrl: string;
  try {
    canonicalUrl = canonicalizeUrl(link);
  } catch {
    return null;
  }
  const cleanTitle = plainText(title);
  if (!cleanTitle) return null;
  const dek = truncate(plainText(dekHtml), DEK_MAX);
  const words = contentHtml ? wordCount(plainText(contentHtml)) : 0;
  return {
    id: articleId(canonicalUrl),
    url: link,
    canonicalUrl,
    title: cleanTitle,
    dek: dek === cleanTitle ? '' : dek,
    outletDomain,
    feedTopic,
    feedRegion,
    publishedAt: publishedAt.toISOString(),
    words: words >= 150 ? words : null,
    source,
  };
}

/** Parse RSS/Atom XML into fresh candidates. Pure apart from the clock. */
export async function parseFeedXml(
  xml: string,
  outlet: Pick<Outlet, 'domain'>,
  feed: Feed,
  now = new Date(),
): Promise<Candidate[]> {
  const parsed = await parser.parseString(xml);
  const out: Candidate[] = [];
  for (const item of parsed.items ?? []) {
    const link = item.link ?? (typeof item.guid === 'string' && /^https?:/.test(item.guid) ? item.guid : undefined);
    const when = item.isoDate ?? item.pubDate;
    if (!link || !item.title || !when) continue;
    const publishedAt = new Date(when);
    if (Number.isNaN(publishedAt.getTime()) || !isFresh(publishedAt, now)) continue;
    const contentEncoded = (item as Record<string, unknown>)['content:encoded'] as string | undefined;
    const c = makeCandidate(
      link,
      item.title,
      item.contentSnippet || item.summary || item.content,
      contentEncoded,
      publishedAt,
      outlet.domain,
      feed.topic ?? null,
      'rss',
      feed.region ?? null,
    );
    if (c) out.push(c);
  }
  return out;
}

export async function collectFeed(outlet: Outlet, feed: Feed, now = new Date()): Promise<Candidate[]> {
  const xml = await fetchText(feed.url, 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5');
  return parseFeedXml(xml, outlet, feed, now);
}

// ---------------------------------------------------------------- Hacker News

interface HnItem {
  id: number;
  type?: string;
  title?: string;
  url?: string;
  time?: number;
  score?: number;
  dead?: boolean;
  deleted?: boolean;
}

/**
 * Top HN stories that link to an outlet we have a rating for. Links to unknown
 * sites are skipped so every pick carries a bias rating.
 */
export async function collectHackerNews(knownDomains: Set<string>, now = new Date(), limit = 40): Promise<Candidate[]> {
  const ids = JSON.parse(await fetchText('https://hacker-news.firebaseio.com/v0/topstories.json', 'application/json')) as number[];
  const items = await Promise.all(
    ids.slice(0, limit).map(async (id) => {
      try {
        return JSON.parse(await fetchText(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, 'application/json')) as HnItem;
      } catch {
        return null;
      }
    }),
  );
  const out: Candidate[] = [];
  for (const it of items) {
    if (!it || it.dead || it.deleted || it.type !== 'story' || !it.url || !it.title || !it.time) continue;
    let domain: string | null;
    try {
      domain = matchOutletDomain(domainOf(it.url), knownDomains);
    } catch {
      continue;
    }
    if (!domain) continue;
    const publishedAt = new Date(it.time * 1000);
    if (!isFresh(publishedAt, now)) continue;
    const c = makeCandidate(it.url, it.title, undefined, undefined, publishedAt, domain, null, 'hn');
    if (c) out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------------- GDELT

/** GDELT DOC API query text per topic. Kept short; GDELT rejects very long queries. */
export const GDELT_QUERIES: Record<Topic, string> = {
  World: '(diplomacy OR "foreign minister" OR ceasefire OR summit)',
  Politics: '(congress OR senate OR "supreme court" OR "white house")',
  'AI & Tech': '("artificial intelligence" OR "machine learning" OR semiconductor OR cybersecurity)',
  Science: '(scientists OR "new study" OR researchers)',
  Business: '(economy OR inflation OR "federal reserve" OR earnings)',
  Health: '(health OR vaccine OR medicine OR fda)',
  Space: '(nasa OR spacex OR telescope OR astronaut)',
  Sports: '(nfl OR nba OR "premier league" OR olympics)',
  Culture: '(film OR album OR novel OR museum)',
  'Long reads': '(essay OR investigation OR profile)',
};

interface GdeltArticle {
  url: string;
  title: string;
  seendate: string; // 20261202T051500Z
  domain: string;
  language?: string;
}

function parseGdeltDate(s: string): Date {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s);
  if (!m) return new Date(NaN);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

/** Parse a GDELT artlist JSON response. Only items from known outlets are kept. */
export function parseGdelt(json: string, topic: Topic, knownDomains: Set<string>, now = new Date()): Candidate[] {
  let data: { articles?: GdeltArticle[] };
  try {
    data = JSON.parse(json);
  } catch {
    return []; // GDELT answers errors as plain text.
  }
  const out: Candidate[] = [];
  for (const a of data.articles ?? []) {
    if (a.language && a.language !== 'English') continue;
    const domain = matchOutletDomain((a.domain || '').toLowerCase().replace(/^www\./, ''), knownDomains);
    if (!domain) continue;
    const publishedAt = parseGdeltDate(a.seendate);
    if (Number.isNaN(publishedAt.getTime()) || !isFresh(publishedAt, now)) continue;
    const c = makeCandidate(a.url, a.title, undefined, undefined, publishedAt, domain, topic, 'gdelt');
    if (c) out.push(c);
  }
  return out;
}

/** `country` narrows to outlets based there (GDELT FIPS code, e.g. "IN" for India). */
/** GDELT asks for at most one request every 5 seconds and is often slow to answer. */
export const GDELT_GAP_MS = 5_500;
const GDELT_TIMEOUT_MS = 25_000;
let gdeltQueue: Promise<unknown> = Promise.resolve();
let gdeltLast = 0;

/** Run GDELT requests one at a time, spaced out, within this function instance. */
function gdeltTurn<T>(fn: () => Promise<T>): Promise<T> {
  const run = gdeltQueue.then(async () => {
    const wait = gdeltLast + GDELT_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      return await fn();
    } finally {
      gdeltLast = Date.now();
    }
  });
  gdeltQueue = run.catch(() => {});
  return run;
}

export async function collectGdelt(
  topic: Topic,
  knownDomains: Set<string>,
  now = new Date(),
  country?: string,
): Promise<Candidate[]> {
  const params = new URLSearchParams({
    query: `${GDELT_QUERIES[topic]} sourcelang:english${country ? ` sourcecountry:${country}` : ''}`,
    mode: 'artlist',
    format: 'json',
    timespan: '24h',
    maxrecords: '75',
    sort: 'hybridrel',
  });
  const json = await gdeltTurn(() => fetchText(`https://api.gdeltproject.org/api/v2/doc/doc?${params}`, 'application/json', GDELT_TIMEOUT_MS));
  return parseGdelt(json, topic, knownDomains, now);
}
