export type {
  MovieSummary,
  MovieDetail,
  MediaType,
  Page,
  SearchPage,
  Provider,
  WatchProviders,
  CastMember,
  CrewMember,
  SeriesInfo,
  PersonSummary,
  PersonDetail,
  Credit,
  ListKind,
  DiscoverSort,
  Ratings,
  Verdict,
  VerdictLevel,
} from '../../functions/src/types';
export { titleKey, parseTitleKey } from '../../functions/src/types';

import type { MediaType, Ratings, VerdictLevel } from '../../functions/src/types';

/** The outside scores kept on a saved movie, so the list can show them without a request. */
export interface SavedRatings {
  imdb: number | null;
  rottenTomatoes: number | null;
  metacritic: number | null;
  verdict: VerdictLevel;
  verdictLabel: string;
  /** When these were fetched (ms). */
  at: number;
}

export function toSavedRatings(r: Ratings): SavedRatings {
  return {
    imdb: r.imdb?.rating ?? null,
    rottenTomatoes: r.rottenTomatoes,
    metacritic: r.metacritic,
    verdict: r.verdict.level,
    verdictLabel: r.verdict.label,
    at: Date.now(),
  };
}

/** 'watching' is for series I'm partway through. */
export type WatchStatus = 'want' | 'watching' | 'watched';

/** Which watchlist a movie is on: mine, or the separate one for the kids. */
export type ListId = 'mine' | 'kids';
export const LIST_NAMES: Record<ListId, string> = { mine: 'My list', kids: 'Kids' };

/** One saved movie or series: users/{uid}/watchlist/{titleKey}. A snapshot of TMDB fields plus my own. */
export interface WatchItem {
  media: MediaType;
  id: number;
  title: string;
  year: number | null;
  poster: string | null;
  backdrop: string | null;
  genreIds: number[];
  /** Original language (ISO 639-1); '' when unknown. */
  language: string;
  rating: number;
  overview: string;
  list: ListId;
  /** The shelf it lives on: a genre name by default, or my own label. */
  category: string;
  status: WatchStatus;
  addedAt: number;
  watchedAt: number | null;
  /** IMDb/RT/Metacritic and verdict as of the last time the movie was opened; null until then. */
  ratings: SavedRatings | null;
  /** My rating, 1–5. Ratings on my list drive For you; ratings on the Kids list drive the kids' picks. */
  myRating: number | null;
}
