// Thin TMDB v3 client. It owns the translation from TMDB's raw JSON to the
// trimmed shapes in ./types; nothing else reads TMDB fields.
import type {
  CastMember,
  Credit,
  CrewMember,
  DiscoverQuery,
  ListKind,
  MediaType,
  MovieDetail,
  MovieSummary,
  Page,
  PersonDetail,
  PersonSummary,
  Provider,
  SearchPage,
  RegionalOffers,
} from './types';
import { MOVIE_TO_TV, normalizeTvGenres, TV_TO_MOVIE } from './genres';

const BASE = 'https://api.themoviedb.org/3';

export type Fetch = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export class TmdbError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// ---- raw shapes (only the fields we read) ----
interface RawTitle {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genre_ids?: number[];
  genres?: { id: number; name: string }[];
  original_language?: string;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  adult?: boolean;
}
interface RawPerson {
  id: number;
  media_type?: string;
  name?: string;
  profile_path?: string | null;
  known_for_department?: string;
  known_for?: RawTitle[];
  popularity?: number;
}
interface RawPage<T = RawTitle> {
  page?: number;
  total_pages?: number;
  total_results?: number;
  results?: T[];
}
interface RawProvider {
  provider_id: number;
  provider_name: string;
  logo_path?: string | null;
  display_priority?: number;
}
interface RawCast {
  id: number;
  name: string;
  character?: string;
  roles?: { character?: string; episode_count?: number }[];
  profile_path?: string | null;
  order?: number;
}
interface RawDetail extends RawTitle {
  tagline?: string;
  runtime?: number | null;
  episode_run_time?: number[];
  imdb_id?: string | null;
  external_ids?: { imdb_id?: string | null };
  homepage?: string | null;
  videos?: { results?: { key: string; name: string; site: string; type: string; official?: boolean }[] };
  credits?: { cast?: RawCast[]; crew?: { id: number; name: string; job?: string }[] };
  aggregate_credits?: { cast?: RawCast[] };
  created_by?: { id: number; name: string }[];
  'watch/providers'?: {
    results?: Record<string, { link?: string; flatrate?: RawProvider[]; free?: RawProvider[]; ads?: RawProvider[]; rent?: RawProvider[]; buy?: RawProvider[] }>;
  };
  release_dates?: { results?: { iso_3166_1: string; release_dates?: { certification?: string; type?: number }[] }[] };
  content_ratings?: { results?: { iso_3166_1: string; rating?: string }[] };
  recommendations?: RawPage;
  number_of_seasons?: number;
  number_of_episodes?: number;
  status?: string;
  last_air_date?: string | null;
  next_episode_to_air?: { air_date?: string; season_number?: number; episode_number?: number; name?: string } | null;
  networks?: { name: string }[];
}
interface RawCredit extends RawTitle {
  character?: string;
  job?: string;
  department?: string;
}
interface RawPersonDetail extends RawPerson {
  biography?: string;
  birthday?: string | null;
  deathday?: string | null;
  place_of_birth?: string | null;
  imdb_id?: string | null;
  combined_credits?: { cast?: RawCredit[]; crew?: RawCredit[] };
}

// ---- mappers ----
const isoDate = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);

/** `media` comes from the endpoint, or from media_type on mixed results (search/multi, trending/all, credits). */
export function toSummary(m: RawTitle, media: MediaType): MovieSummary {
  const tv = media === 'tv';
  const date = isoDate(tv ? m.first_air_date : m.release_date);
  const genreIds = m.genre_ids ?? m.genres?.map((g) => g.id) ?? [];
  return {
    media,
    id: m.id,
    title: (tv ? m.name || m.original_name : m.title || m.original_title) || 'Untitled',
    year: date ? Number(date.slice(0, 4)) : null,
    releaseDate: date,
    overview: m.overview ?? '',
    poster: m.poster_path ?? null,
    backdrop: m.backdrop_path ?? null,
    genreIds: tv ? normalizeTvGenres(genreIds) : genreIds,
    language: m.original_language ?? '',
    rating: Math.round((m.vote_average ?? 0) * 10) / 10,
    votes: m.vote_count ?? 0,
  };
}

const mediaOf = (t: { media_type?: string }): MediaType | null => (t.media_type === 'movie' ? 'movie' : t.media_type === 'tv' ? 'tv' : null);

/** Results of mixed endpoints, keeping only movies and series. */
function mixed(results: RawTitle[] | undefined): MovieSummary[] {
  return (results ?? []).flatMap((r) => {
    const media = mediaOf(r);
    return media && !r.adult ? [toSummary(r, media)] : [];
  });
}

export function toPage(raw: RawPage, media: MediaType | 'all'): Page<MovieSummary> {
  return {
    page: raw.page ?? 1,
    // TMDB refuses pages past 500.
    totalPages: Math.min(raw.total_pages ?? 1, 500),
    totalResults: raw.total_results ?? 0,
    results: media === 'all' ? mixed(raw.results) : (raw.results ?? []).map((r) => toSummary(r, media)),
  };
}

export function toPerson(p: RawPerson): PersonSummary {
  return {
    id: p.id,
    name: p.name || 'Unknown',
    profile: p.profile_path ?? null,
    department: p.known_for_department || '',
    knownFor: (p.known_for ?? []).map((t) => t.title || t.name || '').filter(Boolean).slice(0, 3),
  };
}

/** Genres that make a credit an appearance rather than a role: talk shows, news, reality TV. */
const APPEARANCE_GENRES = new Set([10767, 10763, 10764]);

export function toPersonDetail(raw: RawPersonDetail): PersonDetail {
  const byKey = new Map<string, Credit>();
  const add = (c: RawCredit, role: string | undefined, department: string) => {
    const media = mediaOf(c);
    if (!media || c.adult || (c.genre_ids ?? []).some((g) => APPEARANCE_GENRES.has(g))) return;
    const key = `${media}-${c.id}`;
    const credit = byKey.get(key) ?? { ...toSummary(c, media), roles: [], departments: [], popularity: c.popularity ?? 0 };
    if (role && !credit.roles.includes(role)) credit.roles.push(role);
    if (!credit.departments.includes(department)) credit.departments.push(department);
    byKey.set(key, credit);
  };
  for (const c of raw.combined_credits?.cast ?? []) add(c, c.character?.trim() ? `as ${c.character.trim()}` : undefined, 'Acting');
  for (const c of raw.combined_credits?.crew ?? []) add(c, c.job, c.department || 'Crew');
  return {
    ...toPerson(raw),
    biography: raw.biography ?? '',
    birthday: isoDate(raw.birthday),
    deathday: isoDate(raw.deathday),
    placeOfBirth: raw.place_of_birth || null,
    imdbId: raw.imdb_id || null,
    credits: [...byKey.values()].sort((a, b) => b.popularity - a.popularity).slice(0, 300),
  };
}

function providers(list: RawProvider[] | undefined): Provider[] {
  return [...(list ?? [])]
    .sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99))
    .map((p) => ({ id: p.provider_id, name: p.provider_name, logo: p.logo_path ?? null }));
}

export function toDetail(raw: RawDetail, media: MediaType, region: string, watchRegions: string[] = [region]): Omit<MovieDetail, 'ratings'> {
  const tv = media === 'tv';
  const videos = (raw.videos?.results ?? []).filter((v) => v.site === 'YouTube');
  const trailer =
    videos.find((v) => v.type === 'Trailer' && v.official) ?? videos.find((v) => v.type === 'Trailer') ?? videos.find((v) => v.type === 'Teaser') ?? null;

  // TMDB returns every country's offers in one response, so extra countries cost no extra calls.
  const watch: RegionalOffers[] = watchRegions.map((r) => {
    const offers = raw['watch/providers']?.results?.[r];
    return {
      region: r,
      link: offers?.link ?? null,
      stream: providers(offers?.flatrate),
      free: providers([...(offers?.free ?? []), ...(offers?.ads ?? [])]),
      rent: providers(offers?.rent),
      buy: providers(offers?.buy),
    };
  });

  let cert: string | null;
  if (tv) {
    cert = raw.content_ratings?.results?.find((r) => r.iso_3166_1 === region)?.rating || null;
  } else {
    // Theatrical (3) or limited (2) certification first, then any non-empty one.
    const dates = raw.release_dates?.results?.find((r) => r.iso_3166_1 === region)?.release_dates ?? [];
    cert = dates.find((d) => (d.type === 3 || d.type === 2) && d.certification)?.certification ?? dates.find((d) => d.certification)?.certification ?? null;
  }

  // A series' whole-run cast lists each actor once with every character they played.
  const rawCast = tv ? (raw.aggregate_credits?.cast ?? raw.credits?.cast ?? []) : (raw.credits?.cast ?? []);
  const cast: CastMember[] = [...rawCast]
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .slice(0, 15)
    .map((c) => ({ id: c.id, name: c.name, character: c.character || c.roles?.[0]?.character || '', profile: c.profile_path ?? null }));

  const directors: CrewMember[] = tv
    ? (raw.created_by ?? []).map((c) => ({ id: c.id, name: c.name }))
    : (raw.credits?.crew ?? []).filter((c) => c.job === 'Director').map((c) => ({ id: c.id, name: c.name }));

  const next = raw.next_episode_to_air;
  const lastAir = isoDate(raw.last_air_date);
  return {
    ...toSummary(raw, media),
    tagline: raw.tagline ?? '',
    runtime: (tv ? raw.episode_run_time?.[0] : raw.runtime) || null,
    genres: (raw.genres ?? []).map((g) => ({ id: tv ? (TV_TO_MOVIE[g.id] ?? g.id) : g.id, name: g.name })),
    certification: cert,
    imdbId: (tv ? raw.external_ids?.imdb_id : raw.imdb_id) || null,
    homepage: raw.homepage || null,
    trailer: trailer ? { key: trailer.key, name: trailer.name } : null,
    directors,
    cast,
    watch,
    region,
    recommendations: (raw.recommendations?.results ?? []).slice(0, 16).map((r) => toSummary(r, media)),
    series: tv
      ? {
          seasons: raw.number_of_seasons ?? null,
          episodes: raw.number_of_episodes ?? null,
          status: raw.status || null,
          lastYear: lastAir ? Number(lastAir.slice(0, 4)) : null,
          nextEpisode:
            next && isoDate(next.air_date)
              ? { date: next.air_date!, season: next.season_number ?? 0, episode: next.episode_number ?? 0, name: next.name ?? '' }
              : null,
          networks: (raw.networks ?? []).map((n) => n.name).slice(0, 3),
        }
      : null,
  };
}

// ---- client ----
/** Daily soaps, talk shows and news crowd out the shows people mean by "series" unless asked for. */
const NOT_SERIES = '10766,10767,10763';

export class Tmdb {
  constructor(
    private token: () => string,
    private fetchImpl: Fetch = fetch as unknown as Fetch,
  ) {}

  private async get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    const res = await this.fetchImpl(url.toString(), {
      headers: { Authorization: `Bearer ${this.token()}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new TmdbError(res.status, `TMDB answered ${res.status} for ${path}`);
    return (await res.json()) as T;
  }

  /** Movies and series; with media 'all', also the people on the first page. */
  async search(query: string, page: number, media: MediaType | 'all', year?: number): Promise<SearchPage> {
    if (media === 'all') {
      const raw = await this.get<RawPage<RawTitle & RawPerson>>('/search/multi', { query, page, include_adult: 'false' });
      const people = (raw.results ?? []).filter((r) => r.media_type === 'person' && r.profile_path).map(toPerson);
      return { ...toPage(raw, 'all'), people };
    }
    const raw = await this.get<RawPage>(`/search/${media}`, {
      query,
      page,
      include_adult: 'false',
      [media === 'tv' ? 'first_air_date_year' : 'year']: year,
    });
    return { ...toPage(raw, media), people: [] };
  }

  async list(kind: ListKind, page: number, region: string, media: MediaType | 'all'): Promise<Page<MovieSummary>> {
    if (kind === 'trending') return toPage(await this.get<RawPage>(`/trending/${media}/week`, { page }), media);
    if (media === 'all') throw new TmdbError(400, 'Only trending mixes movies and series.');
    const tvPath: Record<ListKind, string> = { trending: '', popular: 'popular', top_rated: 'top_rated', upcoming: 'on_the_air', now_playing: 'airing_today' };
    const path = media === 'tv' ? `/tv/${tvPath[kind]}` : `/movie/${kind}`;
    return toPage(await this.get<RawPage>(path, { page, region: media === 'movie' ? region : undefined }), media);
  }

  async discover(d: DiscoverQuery): Promise<Page<MovieSummary>> {
    const today = new Date().toISOString().slice(0, 10);
    const tv = d.media === 'tv';
    const dateField = tv ? 'first_air_date' : 'primary_release_date';
    const sort = { popular: 'popularity.desc', top_rated: 'vote_average.desc', new: `${dateField}.desc` }[d.sort];
    const genre = d.genre === undefined ? undefined : tv ? MOVIE_TO_TV[d.genre] : d.genre;
    if (d.genre !== undefined && genre === undefined) return { page: 1, totalPages: 1, totalResults: 0, results: [] };
    const kidsGenres = tv ? '10762|10751|16' : '10751|16';
    const without = d.kids ? (tv ? '80,10768' : '27,53,80,10752') : tv && genre === undefined ? NOT_SERIES : undefined;
    return toPage(
      await this.get<RawPage>(`/discover/${d.media}`, {
        with_original_language: d.languages.join('|') || undefined,
        // Comma means AND, pipe means OR in TMDB's genre filters.
        with_genres: d.kids ? [genre, kidsGenres].filter(Boolean).join(',') : genre,
        without_genres: without,
        page: d.page,
        sort_by: sort,
        include_adult: 'false',
        // Keep "top rated" and "new" from surfacing obscure or unreleased titles. Series get fewer votes.
        'vote_count.gte': d.sort === 'top_rated' ? (tv ? 60 : 200) : d.sort === 'new' ? 5 : 20,
        [`${dateField}.lte`]: d.sort === 'new' ? today : undefined,
      }),
      d.media,
    );
  }

  private recCache = new Map<string, { at: number; value: Promise<MovieSummary[]> }>();

  /** TMDB's "people who liked this also liked" list. Kept for 12 hours: it changes slowly and For you asks for many at once. */
  recommendations(media: MediaType, id: number): Promise<MovieSummary[]> {
    const key = `${media}-${id}`;
    const hit = this.recCache.get(key);
    if (hit && Date.now() - hit.at < 12 * 3600_000) return hit.value;
    const value = this.get<RawPage>(`/${media}/${id}/recommendations`, { page: 1 }).then((p) => (p.results ?? []).map((r) => toSummary(r, media)));
    this.recCache.set(key, { at: Date.now(), value });
    value.catch(() => this.recCache.get(key)?.value === value && this.recCache.delete(key));
    if (this.recCache.size > 500) this.recCache.delete(this.recCache.keys().next().value!);
    return value;
  }

  async title(media: MediaType, id: number, region: string, watchRegions: string[] = [region]): Promise<Omit<MovieDetail, 'ratings'>> {
    const append =
      media === 'tv'
        ? 'videos,aggregate_credits,watch/providers,content_ratings,recommendations,external_ids'
        : 'videos,credits,watch/providers,release_dates,recommendations';
    return toDetail(await this.get<RawDetail>(`/${media}/${id}`, { append_to_response: append }), media, region, watchRegions);
  }

  async person(id: number): Promise<PersonDetail> {
    return toPersonDetail(await this.get<RawPersonDetail>(`/person/${id}`, { append_to_response: 'combined_credits' }));
  }
}
