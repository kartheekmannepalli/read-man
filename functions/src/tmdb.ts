// Thin TMDB v3 client. It owns the translation from TMDB's raw JSON to the
// trimmed shapes in ./types; nothing else reads TMDB fields.
import type { CastMember, DiscoverQuery, ListKind, MovieDetail, MovieSummary, Page, Provider, WatchProviders } from './types';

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
interface RawMovie {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genre_ids?: number[];
  genres?: { id: number; name: string }[];
  original_language?: string;
  vote_average?: number;
  vote_count?: number;
}
interface RawPage {
  page?: number;
  total_pages?: number;
  total_results?: number;
  results?: RawMovie[];
}
interface RawProvider {
  provider_id: number;
  provider_name: string;
  logo_path?: string | null;
  display_priority?: number;
}
interface RawDetail extends RawMovie {
  tagline?: string;
  runtime?: number | null;
  imdb_id?: string | null;
  homepage?: string | null;
  videos?: { results?: { key: string; name: string; site: string; type: string; official?: boolean }[] };
  credits?: {
    cast?: { id: number; name: string; character?: string; profile_path?: string | null; order?: number }[];
    crew?: { name: string; job?: string }[];
  };
  'watch/providers'?: {
    results?: Record<string, { link?: string; flatrate?: RawProvider[]; free?: RawProvider[]; ads?: RawProvider[]; rent?: RawProvider[]; buy?: RawProvider[] }>;
  };
  release_dates?: { results?: { iso_3166_1: string; release_dates?: { certification?: string; type?: number }[] }[] };
  recommendations?: RawPage;
}

// ---- mappers ----
export function toSummary(m: RawMovie): MovieSummary {
  const date = m.release_date && /^\d{4}-\d{2}-\d{2}$/.test(m.release_date) ? m.release_date : null;
  return {
    id: m.id,
    title: m.title || m.original_title || 'Untitled',
    year: date ? Number(date.slice(0, 4)) : null,
    releaseDate: date,
    overview: m.overview ?? '',
    poster: m.poster_path ?? null,
    backdrop: m.backdrop_path ?? null,
    genreIds: m.genre_ids ?? m.genres?.map((g) => g.id) ?? [],
    language: m.original_language ?? '',
    rating: Math.round((m.vote_average ?? 0) * 10) / 10,
    votes: m.vote_count ?? 0,
  };
}

export function toPage(raw: RawPage): Page<MovieSummary> {
  return {
    page: raw.page ?? 1,
    // TMDB refuses pages past 500.
    totalPages: Math.min(raw.total_pages ?? 1, 500),
    totalResults: raw.total_results ?? 0,
    results: (raw.results ?? []).map(toSummary),
  };
}

function providers(list: RawProvider[] | undefined): Provider[] {
  return [...(list ?? [])]
    .sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99))
    .map((p) => ({ id: p.provider_id, name: p.provider_name, logo: p.logo_path ?? null }));
}

export function toDetail(raw: RawDetail, region: string): Omit<MovieDetail, 'ratings'> {
  const videos = (raw.videos?.results ?? []).filter((v) => v.site === 'YouTube');
  const trailer =
    videos.find((v) => v.type === 'Trailer' && v.official) ?? videos.find((v) => v.type === 'Trailer') ?? videos.find((v) => v.type === 'Teaser') ?? null;

  const offers = raw['watch/providers']?.results?.[region];
  const watch: WatchProviders | null = offers
    ? {
        link: offers.link ?? null,
        stream: providers(offers.flatrate),
        free: providers([...(offers.free ?? []), ...(offers.ads ?? [])]),
        rent: providers(offers.rent),
        buy: providers(offers.buy),
      }
    : null;

  // Theatrical (3) or limited (2) certification first, then any non-empty one.
  const dates = raw.release_dates?.results?.find((r) => r.iso_3166_1 === region)?.release_dates ?? [];
  const cert =
    dates.find((d) => (d.type === 3 || d.type === 2) && d.certification)?.certification ?? dates.find((d) => d.certification)?.certification ?? null;

  const cast: CastMember[] = [...(raw.credits?.cast ?? [])]
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .slice(0, 15)
    .map((c) => ({ id: c.id, name: c.name, character: c.character ?? '', profile: c.profile_path ?? null }));

  return {
    ...toSummary(raw),
    tagline: raw.tagline ?? '',
    runtime: raw.runtime || null,
    genres: raw.genres ?? [],
    certification: cert,
    imdbId: raw.imdb_id || null,
    homepage: raw.homepage || null,
    trailer: trailer ? { key: trailer.key, name: trailer.name } : null,
    directors: (raw.credits?.crew ?? []).filter((c) => c.job === 'Director').map((c) => c.name),
    cast,
    providers: watch,
    region,
    recommendations: (raw.recommendations?.results ?? []).slice(0, 16).map(toSummary),
  };
}

// ---- client ----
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

  async search(query: string, page: number, year?: number): Promise<Page<MovieSummary>> {
    return toPage(await this.get<RawPage>('/search/movie', { query, page, year, include_adult: 'false' }));
  }

  async list(kind: ListKind, page: number, region: string): Promise<Page<MovieSummary>> {
    const path = kind === 'trending' ? '/trending/movie/week' : `/movie/${kind}`;
    return toPage(await this.get<RawPage>(path, { page, region: kind === 'trending' ? undefined : region }));
  }

  async discover(d: DiscoverQuery): Promise<Page<MovieSummary>> {
    const today = new Date().toISOString().slice(0, 10);
    const sort = { popular: 'popularity.desc', top_rated: 'vote_average.desc', new: 'primary_release_date.desc' }[d.sort];
    return toPage(
      await this.get<RawPage>('/discover/movie', {
        with_original_language: d.languages.join('|') || undefined,
        // Comma means AND, pipe means OR in TMDB's genre filters.
        with_genres: d.kids ? [d.genre, '10751|16'].filter(Boolean).join(',') : d.genre,
        without_genres: d.kids ? '27,53,80,10752' : undefined,
        page: d.page,
        sort_by: sort,
        include_adult: 'false',
        // Keep "top rated" and "new" from surfacing obscure or unreleased titles.
        'vote_count.gte': d.sort === 'top_rated' ? 200 : d.sort === 'new' ? 5 : 20,
        'primary_release_date.lte': d.sort === 'new' ? today : undefined,
      }),
    );
  }

  private recCache = new Map<number, { at: number; value: Promise<MovieSummary[]> }>();

  /** TMDB's "people who liked this also liked" list. Kept for 12 hours: it changes slowly and For you asks for many at once. */
  recommendations(id: number): Promise<MovieSummary[]> {
    const hit = this.recCache.get(id);
    if (hit && Date.now() - hit.at < 12 * 3600_000) return hit.value;
    const value = this.get<RawPage>(`/movie/${id}/recommendations`, { page: 1 }).then((p) => (p.results ?? []).map(toSummary));
    this.recCache.set(id, { at: Date.now(), value });
    value.catch(() => this.recCache.get(id)?.value === value && this.recCache.delete(id));
    if (this.recCache.size > 500) this.recCache.delete(this.recCache.keys().next().value!);
    return value;
  }

  async movie(id: number, region: string): Promise<Omit<MovieDetail, 'ratings'>> {
    const raw = await this.get<RawDetail>(`/movie/${id}`, {
      append_to_response: 'videos,credits,watch/providers,release_dates,recommendations',
    });
    return toDetail(raw, region);
  }
}
