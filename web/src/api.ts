// Client for the /api TMDB proxy, with a small in-memory cache so going back and forth is instant.
import type { DiscoverSort, ListKind, MovieDetail, MovieSummary, Page } from './types';
import { encodeSeeds, encodeTaste, type Pick, type Seed, type Taste } from '../../functions/src/foryou';

export const MOCK = import.meta.env.VITE_MOCK === 'true';

let tokenSource: () => Promise<string | null> = async () => null;
export function setTokenSource(fn: () => Promise<string | null>) {
  tokenSource = fn;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const cache = new Map<string, { at: number; value: Promise<unknown> }>();
const TTL_MS = 10 * 60_000;
const MAX_ENTRIES = 200;

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const token = await tokenSource();
  const res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal });
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new ApiError(res.status, body?.error || `Request failed (${res.status}).`);
  return body as T;
}

function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as Promise<T>;
  const value = request<T>(path, signal);
  cache.set(path, { at: Date.now(), value });
  // Never keep failures (including aborts) around.
  value.catch(() => cache.get(path)?.value === value && cache.delete(path));
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  return value;
}

const qs = (p: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== '') as [string, string][]).toString();

export const api = {
  search: (q: string, page = 1, signal?: AbortSignal) => get<Page<MovieSummary>>(`/api/search?${qs({ q: q.trim(), page })}`, signal),
  list: (kind: ListKind, region: string, page = 1) => get<Page<MovieSummary>>(`/api/list/${kind}?${qs({ region, page })}`),
  discover: (o: { languages: readonly string[]; genre?: number; sort?: DiscoverSort; page?: number; kids?: boolean }) =>
    get<Page<MovieSummary>>(
      `/api/discover?${qs({ lang: o.languages.join(','), genre: o.genre, sort: o.sort ?? 'popular', page: o.page ?? 1, kids: o.kids ? 1 : undefined })}`,
    ),
  forYou: (seeds: Seed[], taste: Taste, kids: boolean) =>
    get<{ results: Pick[] }>(`/api/foryou?${qs({ seeds: encodeSeeds(seeds), taste: encodeTaste(taste), kids: kids ? 1 : undefined })}`),
  movie: (id: number, region: string) => get<MovieDetail>(`/api/movie/${id}?${qs({ region })}`),
};

export type ImageSize = 'w92' | 'w185' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original';
export function img(path: string | null | undefined, size: ImageSize): string | undefined {
  return path ? `https://image.tmdb.org/t/p/${size}${path}` : undefined;
}
