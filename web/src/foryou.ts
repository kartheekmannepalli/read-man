// Picks from my ratings. Ratings on my list drive my picks; the Kids list's drive the kids' picks.
import { useMemo } from 'react';
import { api } from './api';
import { useAsync } from './hooks';
import { pickSeeds, tasteProfile, type Pick, type Rated } from '../../functions/src/foryou';
import { titleKey, type ListId, type WatchItem } from './types';
import { useWatchlist } from './watchlist';

export interface ForYou {
  /** How many movies on the list I've rated. */
  rated: number;
  /** True when no rating is 4 stars or more, so there is nothing to recommend from yet. */
  needsRatings: boolean;
  status: 'idle' | 'loading' | 'ok' | 'error';
  picks: Pick[];
  error: string | null;
  /** "Because you liked …" for a pick. */
  because(p: Pick): string | undefined;
}

const toRated = (i: WatchItem): Rated => ({ media: i.media, id: i.id, stars: i.myRating!, genreIds: i.genreIds, language: i.language, at: i.watchedAt ?? i.addedAt });

export function useForYou(list: ListId): ForYou {
  const { items, byKey } = useWatchlist();
  const rated = useMemo(() => (items ?? []).filter((i) => i.list === list && i.myRating !== null).map(toRated), [items, list]);
  // Request only on rating changes: the query string is the cache key, so re-renders reuse it.
  const { seeds, taste, key } = useMemo(() => {
    const seeds = pickSeeds(rated);
    const taste = tasteProfile(rated);
    return { seeds, taste, key: JSON.stringify([seeds, taste]) };
  }, [rated]);
  const needsRatings = !seeds.some((s) => s.stars >= 4);
  const res = useAsync(() => (needsRatings ? Promise.resolve({ results: [] as Pick[] }) : api.forYou(seeds, taste, list === 'kids')), [key, needsRatings, list]);
  const picks = useMemo(() => (res.status === 'ok' ? res.value.results.filter((p) => !byKey.has(titleKey(p))) : []), [res, byKey]);
  return {
    rated: rated.length,
    needsRatings,
    status: needsRatings ? 'idle' : res.status,
    picks,
    error: res.status === 'error' ? res.error.message : null,
    because: (p) => {
      const names = p.because.map((key) => byKey.get(key)?.title).filter(Boolean);
      return names.length ? `Because you liked ${names.join(' & ')}` : undefined;
    },
  };
}
