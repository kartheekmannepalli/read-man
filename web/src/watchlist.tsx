// Watchlist state and actions shared by every screen.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LIST_NAMES, toSavedRatings, type ListId, type MovieSummary, type WatchItem } from './types';
import { api } from './api';
import { currentPrefs } from './prefs';
import { newItem, type NewItemOptions, type Store } from './store';

export interface Toast {
  id: number;
  text: string;
  undo?: () => void;
}

interface Ctx {
  items: WatchItem[] | null;
  byId: Map<number, WatchItem>;
  categories: string[];
  error: Error | null;
  add(m: MovieSummary, o?: NewItemOptions): void;
  /** Rates a movie I've seen, saving it as watched if it isn't saved yet. null clears the rating. */
  rate(m: MovieSummary | WatchItem, stars: number | null, list?: ListId): void;
  moveTo(id: number, list: ListId): void;
  remove(id: number): void;
  update(id: number, patch: Partial<Omit<WatchItem, 'id'>>): void;
  toggleWatched(id: number): void;
  open(movie: MovieSummary | WatchItem, list?: ListId): void;
  toasts: Toast[];
  toast(text: string, undo?: () => void): void;
}

const WatchlistCtx = createContext<Ctx | null>(null);

export function useWatchlist(): Ctx {
  const c = useContext(WatchlistCtx);
  if (!c) throw new Error('useWatchlist outside provider');
  return c;
}

/** Which list a quick + adds to: the Kids screens set it to 'kids'. */
const ListTargetCtx = createContext<ListId>('mine');
export const ListTarget = ListTargetCtx.Provider;
export const useListTarget = () => useContext(ListTargetCtx);

export function WatchlistProvider({ store, onOpen, children }: { store: Store; onOpen: (m: MovieSummary | WatchItem, list?: ListId) => void; children: ReactNode }) {
  const [items, setItems] = useState<WatchItem[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextToast = useRef(1);

  useEffect(() => store.subscribe((xs) => (setItems(xs), setError(null)), setError), [store]);

  const toast = useCallback((text: string, undo?: () => void) => {
    const id = nextToast.current++;
    setToasts((t) => [...t.slice(-2), { id, text, undo }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), undo ? 5000 : 2600);
  }, []);

  const fail = useCallback((e: unknown) => toast(`Couldn't save: ${(e as Error).message || 'unknown error'}`), [toast]);

  // Quick-adds and ratings come from search results, which carry no IMDb/RT scores; fetch them now.
  // Scores also refresh whenever the movie is opened.
  const backfillRatings = useCallback(
    (item: WatchItem) => {
      if (item.ratings) return;
      api
        .movie(item.id, currentPrefs().region)
        .then((d) => (d.ratings.unavailable ? undefined : store.update(item.id, { ratings: toSavedRatings(d.ratings) })))
        .catch(() => {});
    },
    [store],
  );

  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items]);
  const categories = useMemo(() => [...new Set((items ?? []).map((i) => i.category))].sort((a, b) => a.localeCompare(b)), [items]);

  const value = useMemo<Ctx>(
    () => ({
      items,
      byId,
      categories,
      error,
      add(m, o) {
        const item = newItem(m, o);
        store.put(item).catch(fail);
        toast(item.list === 'kids' ? `Added to Kids · ${item.category}` : `Added to ${item.category}`, () => store.remove(item.id).catch(fail));
        backfillRatings(item);
      },
      rate(m, stars, list) {
        const it = byId.get(m.id);
        if (it) {
          const patch: Partial<WatchItem> = { myRating: stars };
          // Rating something on the to-watch list means I've now seen it.
          if (stars !== null && it.status !== 'watched') Object.assign(patch, { status: 'watched', watchedAt: Date.now() });
          store.update(it.id, patch).catch(fail);
          return;
        }
        if (stars === null) return;
        const item = newItem(m as MovieSummary, { list, status: 'watched', myRating: stars });
        store.put(item).catch(fail);
        backfillRatings(item);
      },
      moveTo(id, list) {
        const it = byId.get(id);
        if (!it || it.list === list) return;
        store.update(id, { list }).catch(fail);
        toast(`Moved ${it.title} to ${LIST_NAMES[list]}`, () => store.update(id, { list: it.list }).catch(fail));
      },
      remove(id) {
        const prev = byId.get(id);
        store.remove(id).catch(fail);
        if (prev) toast(`Removed ${prev.title}`, () => store.put(prev).catch(fail));
      },
      update(id, patch) {
        store.update(id, patch).catch(fail);
      },
      toggleWatched(id) {
        const it = byId.get(id);
        if (!it) return;
        const watched = it.status !== 'watched';
        store.update(id, { status: watched ? 'watched' : 'want', watchedAt: watched ? Date.now() : null }).catch(fail);
        if (watched) toast(`Marked ${it.title} as watched`, () => store.update(id, { status: 'want', watchedAt: null }).catch(fail));
      },
      open: onOpen,
      toasts,
      toast,
    }),
    [items, byId, categories, error, store, fail, toast, toasts, onOpen, backfillRatings],
  );

  return <WatchlistCtx.Provider value={value}>{children}</WatchlistCtx.Provider>;
}
