// Outside ratings (IMDb, Rotten Tomatoes, Metacritic via OMDb) and the "is it good?" verdict.
// This module owns both: OMDb's raw strings are parsed here once, and the verdict is derived
// only from the parsed scores, so the reasoning shown in the app matches what was computed.
import type { Fetch } from './tmdb';

export interface Scores {
  /** IMDb rating out of 10, and how many votes it rests on. */
  imdb: { rating: number; votes: number } | null;
  /** Rotten Tomatoes critics score, 0–100. */
  rottenTomatoes: number | null;
  metacritic: number | null;
}

export type VerdictLevel = 'must' | 'good' | 'mixed' | 'skip' | 'unknown';

export interface Verdict {
  level: VerdictLevel;
  label: string;
  /** One line explaining which scores led here. */
  reason: string;
  /** 0–100 blend of the available scores, or null when there was too little to go on. */
  score: number | null;
}

export interface Ratings extends Scores {
  verdict: Verdict;
  /** Set when OMDb could not be asked or answered with an error; the verdict then uses TMDB alone. */
  unavailable: string | null;
}

interface RawOmdb {
  Response?: string;
  Error?: string;
  imdbRating?: string;
  imdbVotes?: string;
  Metascore?: string;
  Ratings?: { Source: string; Value: string }[];
}

const num = (s: string | undefined, re: RegExp): number | null => {
  const m = s ? re.exec(s.replace(/,/g, '')) : null;
  return m ? Number(m[1]) : null;
};

export function parseOmdb(raw: RawOmdb): Scores {
  const rating = num(raw.imdbRating, /^(\d+(?:\.\d+)?)$/);
  const votes = num(raw.imdbVotes, /^(\d+)$/);
  const rt = raw.Ratings?.find((r) => r.Source === 'Rotten Tomatoes')?.Value;
  const mcFromList = raw.Ratings?.find((r) => r.Source === 'Metacritic')?.Value;
  return {
    imdb: rating !== null ? { rating, votes: votes ?? 0 } : null,
    rottenTomatoes: num(rt, /^(\d{1,3})%$/),
    metacritic: num(raw.Metascore, /^(\d{1,3})$/) ?? num(mcFromList, /^(\d{1,3})\/100$/),
  };
}

/**
 * Blend what we have into one 0–100 score and a plain-language verdict.
 * Critics (RT, Metacritic) and audiences (IMDb, TMDB) each count; audience scores count less
 * when few people voted. Indian films often lack RT/Metacritic, so audience scores alone are
 * enough, but the reason says so.
 */
export function verdictFor(s: Scores, tmdb: { rating: number; votes: number }): Verdict {
  const parts: { value: number; weight: number; label: string }[] = [];
  if (s.rottenTomatoes !== null) parts.push({ value: s.rottenTomatoes, weight: 1, label: `RT ${s.rottenTomatoes}%` });
  if (s.metacritic !== null) parts.push({ value: s.metacritic, weight: 0.8, label: `Metacritic ${s.metacritic}` });
  if (s.imdb && s.imdb.votes >= 100) {
    // IMDb clusters between 5 and 8.5; stretch it so 7.0 → 60 ("worth watching") and 8.0 → 80 ("must watch").
    const stretched = Math.max(0, Math.min(100, (s.imdb.rating - 4) * (100 / 5)));
    parts.push({ value: stretched, weight: s.imdb.votes >= 5000 ? 1.2 : 0.6, label: `IMDb ${s.imdb.rating.toFixed(1)}` });
  }
  if (tmdb.votes >= 50) {
    const stretched = Math.max(0, Math.min(100, (tmdb.rating - 4) * (100 / 5)));
    parts.push({ value: stretched, weight: s.imdb ? 0.3 : 0.8, label: `TMDB ${tmdb.rating.toFixed(1)}` });
  }

  if (parts.length === 0) {
    return { level: 'unknown', label: 'Not enough ratings', reason: 'Too few votes anywhere to judge yet.', score: null };
  }
  const score = Math.round(parts.reduce((a, p) => a + p.value * p.weight, 0) / parts.reduce((a, p) => a + p.weight, 0));
  const hasCritics = s.rottenTomatoes !== null || s.metacritic !== null;
  const thin = parts.reduce((a, p) => a + p.weight, 0) < 1;

  // Critics and audiences disagreeing is worth saying out loud.
  let split = '';
  const audience = s.imdb ? (s.imdb.rating - 4) * 20 : null;
  if (s.rottenTomatoes !== null && audience !== null) {
    if (s.rottenTomatoes - audience >= 25) split = ' Critics liked it more than audiences.';
    else if (audience - s.rottenTomatoes >= 25) split = ' Audiences liked it more than critics.';
  }

  const [level, label]: [VerdictLevel, string] =
    score >= 78 ? ['must', 'Must watch'] : score >= 60 ? ['good', 'Worth watching'] : score >= 42 ? ['mixed', 'Mixed'] : ['skip', 'Probably skip'];
  const basis = parts.map((p) => p.label).join(' · ');
  const caveat = !hasCritics ? ' No critic scores; based on audiences.' : '';
  const low = thin ? ' Few votes so far.' : '';
  return { level, label, reason: `${basis}.${split}${caveat}${low}`.trim(), score };
}

export class Omdb {
  constructor(
    private key: () => string,
    private fetchImpl: Fetch = fetch as unknown as Fetch,
  ) {}

  /** Never throws: the movie page still works without outside ratings. */
  async ratings(imdbId: string | null, tmdb: { rating: number; votes: number }): Promise<Ratings> {
    const none: Scores = { imdb: null, rottenTomatoes: null, metacritic: null };
    const fallback = (why: string): Ratings => ({ ...none, verdict: verdictFor(none, tmdb), unavailable: why });
    if (!imdbId || !/^tt\d+$/.test(imdbId)) return fallback('No IMDb entry for this title.');
    let key: string;
    try {
      key = this.key();
    } catch {
      return fallback('OMDb key not configured.');
    }
    if (!key) return fallback('OMDb key not configured.');
    try {
      const url = `https://www.omdbapi.com/?i=${imdbId}&apikey=${encodeURIComponent(key)}`;
      const res = await this.fetchImpl(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
      if (!res.ok) return fallback(`OMDb answered ${res.status}.`);
      const raw = (await res.json()) as RawOmdb;
      if (raw.Response === 'False') return fallback(raw.Error ? `OMDb: ${raw.Error}` : 'OMDb has no ratings for this title.');
      const scores = parseOmdb(raw);
      return { ...scores, verdict: verdictFor(scores, tmdb), unavailable: null };
    } catch (e) {
      console.warn('omdb failed', imdbId, (e as Error).message);
      return fallback('OMDb did not answer.');
    }
  }
}
