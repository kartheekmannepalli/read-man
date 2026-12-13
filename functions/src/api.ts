// /api/** — a signed-in proxy to TMDB so the API token stays on the server.
import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import { TmdbError, type Tmdb } from './tmdb';
import type { Omdb } from './verdict';
import { parseSeeds, parseTaste, rankPicks } from './foryou';
import { titleKey } from './types';
import { DISCOVER_SORTS, LIST_KINDS, MEDIA_TYPES, type DiscoverSort, type ListKind, type MediaType } from './types';

export interface ApiDeps {
  tmdb: Tmdb;
  omdb: Omdb;
  ownerUid: () => string;
  /** Resolves a Firebase ID token to its uid, or throws. */
  verifyIdToken: (token: string) => Promise<string>;
}

class HttpError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}

async function authenticate(req: Request, deps: ApiDeps): Promise<void> {
  const m = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '');
  if (!m) throw new HttpError(401, 'Sign in required.');
  let uid: string;
  try {
    uid = await deps.verifyIdToken(m[1].trim());
  } catch {
    throw new HttpError(401, 'Sign in required.');
  }
  if (uid !== deps.ownerUid()) throw new HttpError(403, 'This app is private.');
}

function intParam(v: unknown, { min, max, fallback }: { min: number; max: number; fallback?: number }): number {
  if (v === undefined || v === '') {
    if (fallback !== undefined) return fallback;
    throw new HttpError(400, 'Missing number.');
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `Expected a whole number from ${min} to ${max}.`);
  return n;
}

function region(v: unknown): string {
  if (v === undefined || v === '') return 'US';
  if (typeof v !== 'string' || !/^[A-Za-z]{2}$/.test(v)) throw new HttpError(400, 'Region must be a two-letter country code.');
  return v.toUpperCase();
}

/** Countries for "where to watch": a comma list, the certification country when absent. */
function regions(v: unknown, fallback: string): string[] {
  if (v === undefined || v === '') return [fallback];
  if (typeof v !== 'string' || !/^[A-Za-z]{2}(,[A-Za-z]{2}){0,3}$/.test(v)) throw new HttpError(400, 'watch must be up to four two-letter country codes, comma separated.');
  return [...new Set(v.toUpperCase().split(','))];
}

function media(v: unknown, { all, fallback }: { all: boolean; fallback: MediaType | 'all' }): MediaType | 'all' {
  if (v === undefined || v === '') return fallback;
  if (v === 'all' && all) return 'all';
  if (typeof v === 'string' && (MEDIA_TYPES as readonly string[]).includes(v)) return v as MediaType;
  throw new HttpError(400, all ? 'media must be movie, tv or all.' : 'media must be movie or tv.');
}

/** Seconds the browser may reuse a response. */
const MAX_AGE = { search: 600, list: 3600, movie: 3600, person: 86400 };

export async function handleApi(req: Request, res: Response, deps: ApiDeps): Promise<void> {
  try {
    if (req.method !== 'GET') throw new HttpError(405, 'Only GET is supported.');
    await authenticate(req, deps);

    // Hosting forwards the full path (/api/…); the emulator may strip the prefix.
    const path = req.path.replace(/^\/api(?=\/|$)/, '') || '/';
    const q = req.query;
    const page = () => intParam(q.page, { min: 1, max: 500, fallback: 1 });
    let body: unknown;
    let maxAge: number;
    let m: RegExpExecArray | null;

    if (path === '/search') {
      const query = typeof q.q === 'string' ? q.q.trim() : '';
      if (!query) throw new HttpError(400, 'Missing search text.');
      if (query.length > 200) throw new HttpError(400, 'Search text is too long.');
      const year = q.year === undefined || q.year === '' ? undefined : intParam(q.year, { min: 1870, max: 2200 });
      body = await deps.tmdb.search(query, page(), media(q.media, { all: true, fallback: 'all' }), year);
      maxAge = MAX_AGE.search;
    } else if ((m = /^\/list\/([a-z_]+)$/.exec(path))) {
      const kind = m[1] as ListKind;
      if (!LIST_KINDS.includes(kind)) throw new HttpError(404, 'Unknown list.');
      const md = media(q.media, { all: true, fallback: 'movie' });
      if (md === 'all' && kind !== 'trending') throw new HttpError(400, 'Only trending mixes movies and series.');
      body = await deps.tmdb.list(kind, page(), region(q.region), md);
      maxAge = MAX_AGE.list;
    } else if (path === '/discover') {
      const languages = typeof q.lang === 'string' && q.lang ? q.lang.split(',') : [];
      if (languages.length > 10 || !languages.every((l) => /^[a-z]{2}$/.test(l))) throw new HttpError(400, 'lang must be two-letter language codes.');
      const sort = (q.sort ?? 'popular') as DiscoverSort;
      if (!DISCOVER_SORTS.includes(sort)) throw new HttpError(400, 'Unknown sort.');
      const genre = q.genre === undefined || q.genre === '' ? undefined : intParam(q.genre, { min: 1, max: 1e9 });
      const md = media(q.media, { all: false, fallback: 'movie' }) as MediaType;
      body = await deps.tmdb.discover({ media: md, languages, genre, sort, page: page(), kids: q.kids === '1' });
      maxAge = MAX_AGE.list;
    } else if (path === '/foryou') {
      const seeds = parseSeeds(typeof q.seeds === 'string' ? q.seeds : '');
      const taste = parseTaste(typeof q.taste === 'string' ? q.taste : '');
      if (!seeds) throw new HttpError(400, 'seeds must be up to 12 key:stars pairs.');
      if (!taste) throw new HttpError(400, 'taste must be up to 40 feature:weight pairs.');
      // One seed failing (say, a title TMDB removed) shouldn't sink the rest.
      const lists = await Promise.allSettled(seeds.map((s) => deps.tmdb.recommendations(s.media, s.id)));
      const ok = lists.flatMap((r, i) => (r.status === 'fulfilled' ? [[titleKey(seeds[i]), r.value] as const] : []));
      if (seeds.length && !ok.length) throw (lists[0] as PromiseRejectedResult).reason;
      body = { results: rankPicks(seeds, new Map(ok), taste, { kids: q.kids === '1' }) };
      maxAge = MAX_AGE.list;
    } else if ((m = /^\/(movie|tv)\/(\d+)$/.exec(path))) {
      const r = region(q.region);
      const title = await deps.tmdb.title(m[1] as MediaType, intParam(m[2], { min: 1, max: 1e9 }), r, regions(q.watch, r));
      body = { ...title, ratings: await deps.omdb.ratings(title.imdbId, title) };
      maxAge = MAX_AGE.movie;
    } else if ((m = /^\/person\/(\d+)$/.exec(path))) {
      body = await deps.tmdb.person(intParam(m[1], { min: 1, max: 1e9 }));
      maxAge = MAX_AGE.person;
    } else {
      throw new HttpError(404, 'Not found.');
    }

    res.set('Cache-Control', `private, max-age=${maxAge}`);
    res.status(200).json(body);
  } catch (e) {
    const [code, message] =
      e instanceof HttpError
        ? [e.code, e.message]
        : e instanceof TmdbError
          ? e.status === 404
            ? [404, 'TMDB has no such title or person.']
            : e.status === 401
              ? [502, 'The TMDB token was refused. Check the TMDB_READ_TOKEN secret.']
              : e.status === 429
                ? [503, 'TMDB is rate limiting; try again in a moment.']
                : [502, 'TMDB is not answering right now.']
          : [502, 'Movie search failed.'];
    if (!(e instanceof HttpError)) console.error('api error', e);
    res.set('Cache-Control', 'no-store');
    res.status(code).json({ error: message });
  }
}
