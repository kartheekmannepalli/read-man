// Rate movies I've already seen, one at a time, so For you has something to learn from.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { useBackToClose } from '../hooks';
import { INDIAN_LANGUAGES, languageName } from '../languages';
import { usePrefs } from '../prefs';
import { LIST_NAMES, titleKey, type ListId, type MovieSummary, type Page, type WatchItem } from '../types';
import { useWatchlist } from '../watchlist';
import { CloseIcon, PlusIcon } from './Icons';
import { PosterImage } from './MovieCard';
import { Stars } from './Stars';

/** Movies I said I haven't seen, so they don't come back. Kept on this device only. */
const SKIP_KEY = 'reelist-not-seen';
const MAX_SKIPS = 1000;
/** Title keys (see titleKey). Older entries are bare movie ids. */
const readSkips = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(SKIP_KEY) || '[]') as unknown;
    return Array.isArray(v) ? v.flatMap((x) => (typeof x === 'string' ? [x] : typeof x === 'number' ? [String(x)] : [])) : [];
  } catch {
    return [];
  }
};

type Source = (page: number) => Promise<Page<MovieSummary>>;

/** Well-known titles first: the ones I'm most likely to have seen. */
function sources(list: ListId, region: string): Source[] {
  if (list === 'kids') {
    return [
      (page) => api.discover({ languages: ['en'], kids: true, sort: 'top_rated', page }),
      (page) => api.discover({ languages: [...INDIAN_LANGUAGES, 'en'], kids: true, page }),
      (page) => api.discover({ media: 'tv', languages: [...INDIAN_LANGUAGES, 'en'], kids: true, page }),
    ];
  }
  return [
    (page) => api.discover({ languages: INDIAN_LANGUAGES, sort: 'top_rated', page }),
    (page) => api.discover({ languages: ['en'], sort: 'top_rated', page }),
    (page) => api.discover({ media: 'tv', languages: INDIAN_LANGUAGES, sort: 'top_rated', page }),
    (page) => api.discover({ languages: INDIAN_LANGUAGES, page }),
    (page) => api.discover({ media: 'tv', languages: ['en'], sort: 'top_rated', page }),
    (page) => api.list('trending', region, page, 'all'),
  ];
}

export function QuickRate({ list, onClose }: { list: ListId; onClose: () => void }) {
  const { items, byKey, rate, add } = useWatchlist();
  const { region } = usePrefs();
  useBackToClose('quickrate', true, onClose);

  // My watched-but-unrated movies come first, then popular titles to fill in.
  const [unrated] = useState<WatchItem[]>(() => (items ?? []).filter((i) => i.list === list && i.status === 'watched' && i.myRating === null));
  const [fetched, setFetched] = useState<MovieSummary[]>([]);
  const [done, setDone] = useState<Set<string>>(() => new Set(readSkips()));
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const cursor = useRef({ source: 0, page: 1, misses: 0 });
  const srcs = useMemo(() => sources(list, region), [list, region]);

  const queue = useMemo(() => {
    const seen = new Set<string>();
    return [...unrated, ...fetched].filter((m) => {
      const k = titleKey(m);
      if (seen.has(k) || done.has(k)) return false;
      seen.add(k);
      // Fetched titles already saved are either rated or on the to-watch list: not "have you seen it?" material.
      return unrated.includes(m as WatchItem) || !byKey.has(k);
    });
  }, [unrated, fetched, done, byKey]);
  const current = queue[0];

  // Keep a few titles ready: fetch the next page round-robin across sources.
  const fill = useCallback(() => {
    if (loading || exhausted || error) return;
    setLoading(true);
    const c = cursor.current;
    const src = srcs[c.source % srcs.length];
    src(c.page)
      .then((p) => {
        setFetched((f) => [...f, ...p.results.filter((m) => m.poster !== null || import.meta.env.VITE_MOCK === 'true')]);
        c.misses = p.page >= p.totalPages ? c.misses + 1 : 0;
        c.source += 1;
        if (c.source % srcs.length === 0) c.page += 1;
        if (c.misses >= srcs.length || c.page > 10) setExhausted(true);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [loading, exhausted, error, srcs]);
  useEffect(() => {
    if (queue.length < 4) fill();
  }, [queue.length, fill]);

  const next = (key: string) => setDone((d) => new Set(d).add(key));
  const notSeen = (key: string) => {
    const skips = [...readSkips().filter((x) => x !== key), key].slice(-MAX_SKIPS);
    localStorage.setItem(SKIP_KEY, JSON.stringify(skips));
    next(key);
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (!current || flash !== null) return;
      if (/^[1-5]$/.test(e.key)) onRate(Number(e.key));
      if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'n') notSeen(titleKey(current));
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  function onRate(stars: number | null) {
    if (!current || stars === null) return;
    rate(current, stars, list);
    setCount((n) => n + 1);
    // Let the stars light up before the next title slides in.
    setFlash(stars);
    const key = titleKey(current);
    setTimeout(() => (setFlash(null), next(key)), 280);
  }

  const lang = current ? languageName(current.language) : '';
  return (
    <div className="sheet-layer" onClick={onClose}>
      <div className="sheet small quickrate" role="dialog" aria-modal="true" aria-label="Rate movies you've seen" onClick={(e) => e.stopPropagation()}>
        <header className="quickrate-head">
          <div>
            <h2>Rate what you've seen{list === 'kids' ? ' · Kids' : ''}</h2>
            <p className="muted small">
              {count ? `${count} rated · ` : ''}
              {list === 'kids' ? 'Tunes the picks on the Kids list.' : 'Each rating sharpens your For you picks.'}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </header>

        {current ? (
          <div className="quickrate-card" key={titleKey(current)}>
            <div className="quickrate-poster">
              <PosterImage path={current.poster} title={current.title} size="w500" />
            </div>
            <h3>{current.title}</h3>
            <p className="muted">{[current.media === 'tv' ? 'Series' : null, current.year, lang].filter(Boolean).join(' · ')}</p>
            <Stars value={flash} onChange={onRate} size={34} />
            <div className="quickrate-actions">
              <button className="btn ghost" onClick={() => notSeen(titleKey(current))}>
                Haven't seen it
              </button>
              {!byKey.has(titleKey(current)) && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    add(current as MovieSummary, { list });
                    next(titleKey(current));
                  }}
                >
                  <PlusIcon size={16} /> Want to watch
                </button>
              )}
            </div>
            <p className="muted small kbd-help">Keys: 1–5 to rate · N to skip</p>
          </div>
        ) : loading ? (
          <div className="quickrate-card">
            <div className="quickrate-poster skeleton" />
          </div>
        ) : (
          <div className="empty">
            <p>{error ?? `That's everything for now${count ? ` — ${count} rated` : ''}.`}</p>
            <button className="btn primary" onClick={onClose}>
              Done
            </button>
          </div>
        )}
        {current && count > 0 && (
          <button className="btn primary wide quickrate-done" onClick={onClose}>
            Done · see {list === 'kids' ? `${LIST_NAMES.kids} picks` : 'For you'}
          </button>
        )}
      </div>
    </div>
  );
}
