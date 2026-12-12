import type { Ratings } from './verdict';
export type { Ratings, Scores, Verdict, VerdictLevel } from './verdict';

// Shapes the /api endpoints return. The web app imports these types directly.

/** A movie as it appears in search results and lists. Image fields are TMDB paths ("/abc.jpg"). */
export interface MovieSummary {
  id: number;
  title: string;
  /** Release year, or null when TMDB has no date. */
  year: number | null;
  releaseDate: string | null;
  overview: string;
  poster: string | null;
  backdrop: string | null;
  genreIds: number[];
  /** ISO 639-1 original language, e.g. "en", "hi", "te". */
  language: string;
  /** TMDB user score out of 10; 0 when there are no votes. */
  rating: number;
  votes: number;
}

export interface Page<T> {
  page: number;
  totalPages: number;
  totalResults: number;
  results: T[];
}

export interface Provider {
  id: number;
  name: string;
  logo: string | null;
}

export interface WatchProviders {
  /** TMDB's page for this title's offers in the region (data from JustWatch). */
  link: string | null;
  stream: Provider[];
  free: Provider[];
  rent: Provider[];
  buy: Provider[];
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profile: string | null;
}

export interface MovieDetail extends MovieSummary {
  tagline: string;
  runtime: number | null;
  genres: { id: number; name: string }[];
  certification: string | null;
  imdbId: string | null;
  homepage: string | null;
  /** YouTube video key of the best trailer. */
  trailer: { key: string; name: string } | null;
  directors: string[];
  cast: CastMember[];
  providers: WatchProviders | null;
  region: string;
  recommendations: MovieSummary[];
  /** IMDb / Rotten Tomatoes / Metacritic and the verdict built from them. */
  ratings: Ratings;
}

export type ListKind = 'trending' | 'popular' | 'top_rated' | 'upcoming' | 'now_playing';
export const LIST_KINDS: readonly ListKind[] = ['trending', 'popular', 'top_rated', 'upcoming', 'now_playing'];

export type DiscoverSort = 'popular' | 'top_rated' | 'new';
export const DISCOVER_SORTS: readonly DiscoverSort[] = ['popular', 'top_rated', 'new'];

export interface DiscoverQuery {
  /** Original languages to include (OR), e.g. ["hi", "te"]. Empty means any. */
  languages: string[];
  genre?: number;
  /** Family-friendly only: family or animation, and no horror, thriller, crime or war. */
  kids?: boolean;
  sort: DiscoverSort;
  page: number;
}
