// Watchlist state and actions shared by every screen.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LIST_NAMES, titleKey, toSavedRatings, type ListId, type MediaType, type MovieSummary, type PersonSummary, type WatchItem, type WatchStatus } from './types';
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
  /** Saved titles by titleKey. */
  byKey: Map<string, WatchItem>;
  find(t: { media: MediaType; id: number }): WatchItem | undefined;
  categories: string[];
  error: Error | null;
  add(m: MovieSummary, o?: NewItemOptions): void;
  /** Rates a movie I've seen, saving it as watched if it isn't saved yet. null clears the rating. */
  rate(m: MovieSummary | WatchItem, stars: number | null, list?: ListId): void;
  moveTo(key: string, list: ListId): void;
  remove(key: string): void;
  update(key: string, patch: Partial<Omit<WatchItem, 'id' | 'media'>>): void;
  toggleWatched(key: string): void;
  setStatus(key: string, status: WatchStatus): void;
  open(movie: MovieSummary | WatchItem, list?: ListId): void;
  openPerson(person: Pick<PersonSummary, 'id' | 'name' | 'profile'>): void;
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

export function WatchlistProvider({
  store,
  onOpen,
  onOpenPerson,
  children,
}: {
  store: Store;
  onOpen: (m: MovieSummary | WatchItem, list?: ListId) => void;
  onOpenPerson: (p: Pick<PersonSummary, 'id' | 'name' | 'profile'>) => void;
  children: ReactNode;
}) {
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
        .title(item.media, item.id, currentPrefs().region)
        .then((d) => (d.ratings.unavailable ? undefined : store.update(titleKey(item), { ratings: toSavedRatings(d.ratings) })))
        .catch(() => {});
    },
    [store],
  );

  const byKey = useMemo(() => new Map((items ?? []).map((i) => [titleKey(i), i])), [items]);
  const categories = useMemo(() => [...new Set((items ?? []).map((i) => i.category))].sort((a, b) => a.localeCompare(b)), [items]);

  const value = useMemo<Ctx>(
    () => ({
      items,
      byKey,
      find: (t) => byKey.get(titleKey(t)),
      categories,
      error,
      add(m, o) {
        const item = newItem(m, o);
        const key = titleKey(item);
        store.put(item).catch(fail);
        toast(item.list === 'kids' ? `Added to Kids · ${item.category}` : `Added to ${item.category}`, () => store.remove(key).catch(fail));
        backfillRatings(item);
      },
      rate(m, stars, list) {
        const it = byKey.get(titleKey(m));
        if (it) {
          const patch: Partial<WatchItem> = { myRating: stars };
          // Rating something on the to-watch list means I've now seen it.
          if (stars !== null && it.status !== 'watched') Object.assign(patch, { status: 'watched', watchedAt: Date.now() });
          store.update(titleKey(it), patch).catch(fail);
          return;
        }
        if (stars === null) return;
        const item = newItem(m as MovieSummary, { list, status: 'watched', myRating: stars });
        store.put(item).catch(fail);
        backfillRatings(item);
      },
      moveTo(key, list) {
        const it = byKey.get(key);
        if (!it || it.list === list) return;
        store.update(key, { list }).catch(fail);
        toast(`Moved ${it.title} to ${LIST_NAMES[list]}`, () => store.update(key, { list: it.list }).catch(fail));
      },
      remove(key) {
        const prev = byKey.get(key);
        store.remove(key).catch(fail);
        if (prev) toast(`Removed ${prev.title}`, () => store.put(prev).catch(fail));
      },
      update(key, patch) {
        store.update(key, patch).catch(fail);
      },
      setStatus(key, status) {
        const it = byKey.get(key);
        if (!it || it.status === status) return;
        store.update(key, { status, watchedAt: status === 'watched' ? Date.now() : null }).catch(fail);
        if (status !== 'want') toast(`${status === 'watching' ? 'Watching' : 'Watched'}: ${it.title}`, () => store.update(key, { status: it.status, watchedAt: it.watchedAt }).catch(fail));
      },
      toggleWatched(key) {
        const it = byKey.get(key);
        if (!it) return;
        const watched = it.status !== 'watched';
        store.update(key, { status: watched ? 'watched' : 'want', watchedAt: watched ? Date.now() : null }).catch(fail);
        if (watched) toast(`Marked ${it.title} as watched`, () => store.update(key, { status: it.status, watchedAt: it.watchedAt }).catch(fail));
      },
      openPerson: onOpenPerson,
      open: onOpen,
      toasts,
      toast,
    }),
    [items, byKey, categories, error, store, fail, toast, toasts, onOpen, onOpenPerson, backfillRatings],
  );

  return <WatchlistCtx.Provider value={value}>{children}</WatchlistCtx.Provider>;
}
