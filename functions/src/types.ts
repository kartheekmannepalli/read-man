import type { Ratings } from './verdict';
export type { Ratings, Scores, Verdict, VerdictLevel } from './verdict';

// Shapes the /api endpoints return. The web app imports these types directly.

/** TMDB keeps separate id spaces for movies and series. */
export type MediaType = 'movie' | 'tv';
export const MEDIA_TYPES: readonly MediaType[] = ['movie', 'tv'];

/** One id for a title across both spaces: "603" for a movie, "tv-1399" for a series. Also its Firestore document id. */
export const titleKey = (t: { media: MediaType; id: number }) => (t.media === 'tv' ? `tv-${t.id}` : String(t.id));

/** Parses a titleKey; null when malformed. */
export function parseTitleKey(key: string): { media: MediaType; id: number } | null {
  const m = /^(tv-)?(\d{1,10})$/.exec(key);
  return m ? { media: m[1] ? 'tv' : 'movie', id: Number(m[2]) } : null;
}

/**
 * A movie or series as it appears in search results and lists. Image fields are TMDB paths ("/abc.jpg").
 * For a series, title is its name and releaseDate its first air date.
 */
export interface MovieSummary {
  media: MediaType;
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

/** Search results; people only come with mixed (movies + series) searches. */
export interface SearchPage extends Page<MovieSummary> {
  people: PersonSummary[];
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

/** One country's offers. Every requested country is listed, with empty lists where nothing is offered. */
export interface RegionalOffers extends WatchProviders {
  region: string;
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profile: string | null;
}

export interface CrewMember {
  id: number;
  name: string;
}

export interface SeriesInfo {
  seasons: number | null;
  episodes: number | null;
  /** TMDB's status, e.g. "Returning Series", "Ended", "Canceled". */
  status: string | null;
  /** Year of the last episode so far. */
  lastYear: number | null;
  nextEpisode: { date: string; season: number; episode: number; name: string } | null;
  networks: string[];
}

export interface MovieDetail extends MovieSummary {
  tagline: string;
  /** Minutes; for a series, a typical episode. */
  runtime: number | null;
  genres: { id: number; name: string }[];
  certification: string | null;
  imdbId: string | null;
  homepage: string | null;
  /** YouTube video key of the best trailer. */
  trailer: { key: string; name: string } | null;
  /** Directors of a movie, creators of a series. */
  directors: CrewMember[];
  cast: CastMember[];
  /** Where to watch, per requested country, in the order asked for. */
  watch: RegionalOffers[];
  /** Country the certification is for. */
  region: string;
  recommendations: MovieSummary[];
  /** Null for movies. */
  series: SeriesInfo | null;
  /** IMDb / Rotten Tomatoes / Metacritic and the verdict built from them. */
  ratings: Ratings;
}

export interface PersonSummary {
  id: number;
  name: string;
  profile: string | null;
  /** "Acting", "Directing", … */
  department: string;
  knownFor: string[];
}

/** A title someone worked on, with what they did on it. */
export interface Credit extends MovieSummary {
  /** Ready to show: "as Bheem" for a role, the job (e.g. "Director") for crew work. */
  roles: string[];
  departments: string[];
  /** TMDB popularity, for "best known" ordering. */
  popularity: number;
}

export interface PersonDetail extends PersonSummary {
  biography: string;
  birthday: string | null;
  deathday: string | null;
  placeOfBirth: string | null;
  imdbId: string | null;
  credits: Credit[];
}

/** Movie lists. For series, upcoming means on the air this week and now_playing airing today. */
export type ListKind = 'trending' | 'popular' | 'top_rated' | 'upcoming' | 'now_playing';
export const LIST_KINDS: readonly ListKind[] = ['trending', 'popular', 'top_rated', 'upcoming', 'now_playing'];

export type DiscoverSort = 'popular' | 'top_rated' | 'new';
export const DISCOVER_SORTS: readonly DiscoverSort[] = ['popular', 'top_rated', 'new'];

export interface DiscoverQuery {
  media: MediaType;
  /** Original languages to include (OR), e.g. ["hi", "te"]. Empty means any. */
  languages: string[];
  /** A movie genre id; for series it is translated to TMDB's TV genre (see ./genres). */
  genre?: number;
  /** Family-friendly only: family or animation, and no horror, thriller, crime or war. */
  kids?: boolean;
  sort: DiscoverSort;
  page: number;
}
