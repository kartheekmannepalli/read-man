// "For you": picks ranked from my star ratings. Shared by the function (ranking) and the web app
// (which turns saved ratings into seeds and a taste profile), so both read ratings the same way.
import type { MovieSummary } from './types';

/** What one star rating says about my taste: 5 is a strong yes, 1 a strong no, 3 says nothing. */
export const STAR_WEIGHT: Record<number, number> = { 1: -1, 2: -0.5, 3: 0, 4: 0.6, 5: 1 };

/** A rated movie, as the taste functions need it. */
export interface Rated {
  id: number;
  stars: number;
  genreIds: number[];
  language: string;
  /** When it was rated or watched (ms); newer ratings break ties. */
  at: number;
}

export interface Seed {
  id: number;
  stars: number;
}

/** Feature keys: `g<genre id>` and `l<language>`. Values are -1…1. */
export type Taste = Record<string, number>;

export const MAX_SEEDS = 12;
export const MAX_TASTE = 40;

/** The movies whose recommendations get pulled: my favourites, plus a few I disliked to push away from. */
export function pickSeeds(rated: Rated[]): Seed[] {
  const order = (a: Rated, b: Rated) => b.stars - a.stars || b.at - a.at;
  const liked = rated.filter((r) => r.stars >= 4).sort(order).slice(0, 8);
  const disliked = rated
    .filter((r) => r.stars <= 2)
    .sort((a, b) => a.stars - b.stars || b.at - a.at)
    .slice(0, Math.min(4, MAX_SEEDS - liked.length));
  return [...liked, ...disliked].map((r) => ({ id: r.id, stars: r.stars }));
}

const features = (m: { genreIds: number[]; language: string }) => [...m.genreIds.map((g) => `g${g}`), ...(m.language ? [`l${m.language}`] : [])];

/** How much I like each genre and language, from every rating: the mean star weight, shrunk toward 0 for small counts. */
export function tasteProfile(rated: Rated[]): Taste {
  const sum = new Map<string, { total: number; n: number }>();
  for (const r of rated) {
    const w = STAR_WEIGHT[r.stars] ?? 0;
    for (const f of features(r)) {
      const s = sum.get(f) ?? { total: 0, n: 0 };
      s.total += w;
      s.n += 1;
      sum.set(f, s);
    }
  }
  const taste = [...sum.entries()]
    .map(([f, { total, n }]) => [f, round(total / (n + 2))] as const) // two phantom neutral votes keep one rating from dominating
    .filter(([, v]) => v !== 0)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, MAX_TASTE);
  return Object.fromEntries(taste);
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Genres that keep a pick off the Kids list: horror, thriller, crime, war. */
const NOT_FOR_KIDS = new Set([27, 53, 80, 10752]);
/** A pick for the Kids list must be family or animation. */
export const isKidFriendly = (m: { genreIds: number[] }) => m.genreIds.some((g) => g === 10751 || g === 16) && !m.genreIds.some((g) => NOT_FOR_KIDS.has(g));

export interface Pick extends MovieSummary {
  /** Ids of the liked seeds that recommended it, strongest first. */
  because: number[];
}

/**
 * Ranks TMDB's recommendations for each seed. A pick scores for every liked seed that recommends
 * it (higher in that seed's list counts more) and loses for disliked ones; my genre/language taste
 * and its audience score adjust the order. Only movies a liked seed recommends are returned.
 */
export function rankPicks(seeds: Seed[], recs: Map<number, MovieSummary[]>, taste: Taste, opts: { kids: boolean; limit?: number }): Pick[] {
  const seedIds = new Set(seeds.map((s) => s.id));
  const acc = new Map<number, { movie: MovieSummary; rec: number; because: { id: number; w: number }[] }>();
  for (const s of seeds) {
    const w = STAR_WEIGHT[s.stars] ?? 0;
    const list = recs.get(s.id) ?? [];
    list.forEach((m, i) => {
      if (seedIds.has(m.id)) return;
      const a = acc.get(m.id) ?? { movie: m, rec: 0, because: [] };
      const strength = w * (1 - (0.6 * i) / Math.max(list.length, 1));
      a.rec += strength;
      if (w > 0) a.because.push({ id: s.id, w: strength });
      acc.set(m.id, a);
    });
  }
  const scored: { pick: Pick; score: number }[] = [];
  for (const { movie, rec, because } of acc.values()) {
    if (!because.length || rec <= 0) continue;
    if (opts.kids && !isKidFriendly(movie)) continue;
    const fs = features(movie);
    const t = fs.length ? fs.reduce((sum, f) => sum + (taste[f] ?? 0), 0) / Math.sqrt(fs.length) : 0;
    const quality = movie.votes >= 50 ? (movie.rating - 6.5) / 10 : -0.1;
    const score = rec + 0.35 * t + quality;
    scored.push({ pick: { ...movie, because: because.sort((a, b) => b.w - a.w).map((b) => b.id).slice(0, 2) }, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit ?? 40)
    .map((s) => s.pick);
}

/** Query-string forms, so the request URL (and its browser cache entry) changes only when ratings do. */
export const encodeSeeds = (seeds: Seed[]) => seeds.map((s) => `${s.id}:${s.stars}`).join(',');
export const encodeTaste = (t: Taste) =>
  Object.entries(t)
    .map(([k, v]) => `${k}:${v}`)
    .join(',');

/** Parses `id:stars,…`; null when malformed. */
export function parseSeeds(v: string): Seed[] | null {
  if (!v) return [];
  const out: Seed[] = [];
  for (const part of v.split(',')) {
    const m = /^(\d{1,10}):([1-5])$/.exec(part);
    if (!m) return null;
    out.push({ id: Number(m[1]), stars: Number(m[2]) });
  }
  return out.length > MAX_SEEDS ? null : out;
}

/** Parses `g28:0.4,lhi:-0.2,…`; null when malformed. */
export function parseTaste(v: string): Taste | null {
  if (!v) return {};
  const out: Taste = {};
  const parts = v.split(',');
  if (parts.length > MAX_TASTE) return null;
  for (const part of parts) {
    const m = /^(g\d{1,6}|l[a-z]{2}):(-?\d(?:\.\d{1,3})?)$/.exec(part);
    if (!m) return null;
    const n = Number(m[2]);
    if (n < -1 || n > 1) return null;
    out[m[1]] = n;
  }
  return out;
}
