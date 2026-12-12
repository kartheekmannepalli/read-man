// The watchlist. Firestore in the real app; localStorage in mock/dev mode.
import type { ListId, MovieSummary, SavedRatings, WatchItem, WatchStatus } from './types';
import { defaultCategory } from './genres';

export interface Store {
  subscribe(onItems: (items: WatchItem[]) => void, onError: (e: Error) => void): () => void;
  put(item: WatchItem): Promise<void>;
  update(id: number, patch: Partial<Omit<WatchItem, 'id'>>): Promise<void>;
  remove(id: number): Promise<void>;
}

export interface NewItemOptions {
  list?: ListId;
  category?: string;
  ratings?: SavedRatings | null;
  status?: WatchStatus;
  myRating?: number | null;
}

export function newItem(m: MovieSummary, o: NewItemOptions = {}): WatchItem {
  const now = Date.now();
  const status = o.status ?? 'want';
  return {
    id: m.id,
    title: m.title,
    year: m.year,
    poster: m.poster,
    backdrop: m.backdrop,
    genreIds: m.genreIds,
    language: m.language,
    rating: m.rating,
    // Enough for a hover blurb; the full text comes from TMDB when the movie is opened.
    overview: m.overview.slice(0, 400),
    list: o.list ?? 'mine',
    category: o.category ?? defaultCategory(m.genreIds),
    status,
    addedAt: now,
    watchedAt: status === 'watched' ? now : null,
    ratings: o.ratings ?? null,
    myRating: o.myRating ?? null,
  };
}

/** Accepts documents written by older versions or by hand without crashing the list. */
export function parseItem(id: string, raw: Record<string, unknown>): WatchItem | null {
  const n = Number(id);
  if (!Number.isInteger(n) || typeof raw.title !== 'string') return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const genreIds = Array.isArray(raw.genreIds) ? raw.genreIds.filter((g): g is number => typeof g === 'number') : [];
  return {
    id: n,
    title: raw.title,
    year: num(raw.year),
    poster: str(raw.poster),
    backdrop: str(raw.backdrop),
    genreIds,
    language: typeof raw.language === 'string' ? raw.language : '',
    rating: num(raw.rating) ?? 0,
    overview: typeof raw.overview === 'string' ? raw.overview : '',
    // Saved before there were two lists: those are mine.
    list: raw.list === 'kids' ? 'kids' : 'mine',
    category: str(raw.category) ?? defaultCategory(genreIds),
    status: raw.status === 'watched' ? 'watched' : 'want',
    addedAt: num(raw.addedAt) ?? 0,
    watchedAt: num(raw.watchedAt),
    ratings: parseRatings(raw.ratings),
    myRating: stars(raw.myRating),
  };
}

const stars = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5 ? v : null);

const LEVELS = ['must', 'good', 'mixed', 'skip', 'unknown'] as const;

function parseRatings(v: unknown): SavedRatings | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const level = LEVELS.find((l) => l === r.verdict);
  if (!level) return null;
  return {
    imdb: n(r.imdb),
    rottenTomatoes: n(r.rottenTomatoes),
    metacritic: n(r.metacritic),
    verdict: level,
    verdictLabel: typeof r.verdictLabel === 'string' ? r.verdictLabel : level,
    at: n(r.at) ?? 0,
  };
}

export async function firestoreStore(uid: string): Promise<Store> {
  const { firebase } = await import('./firebase');
  const { collection, deleteDoc, doc, onSnapshot, setDoc, updateDoc } = await import('firebase/firestore');
  const { db } = firebase();
  const col = collection(db, 'users', uid, 'watchlist');
  return {
    subscribe(onItems, onError) {
      return onSnapshot(
        col,
        (snap) => onItems(snap.docs.map((d) => parseItem(d.id, d.data())).filter((x): x is WatchItem => x !== null)),
        onError,
      );
    },
    // Writes resolve when the server acknowledges; the snapshot updates locally right away.
    put: (item) => setDoc(doc(col, String(item.id)), item),
    update: (id, patch) => updateDoc(doc(col, String(id)), patch),
    remove: (id) => deleteDoc(doc(col, String(id))),
  };
}

export function localStore(key = 'reelist-mock-watchlist'): Store {
  const listeners = new Set<(items: WatchItem[]) => void>();
  const read = (): WatchItem[] => {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || '[]') as Record<string, unknown>[];
      return raw.map((r) => parseItem(String(r.id), r)).filter((x): x is WatchItem => x !== null);
    } catch {
      return [];
    }
  };
  const write = (items: WatchItem[]) => {
    localStorage.setItem(key, JSON.stringify(items));
    listeners.forEach((l) => l(items));
  };
  return {
    subscribe(onItems) {
      listeners.add(onItems);
      onItems(read());
      return () => listeners.delete(onItems);
    },
    async put(item) {
      write([...read().filter((i) => i.id !== item.id), item]);
    },
    async update(id, patch) {
      write(read().map((i) => (i.id === id ? { ...i, ...patch } : i)));
    },
    async remove(id) {
      write(read().filter((i) => i.id !== id));
    },
  };
}
