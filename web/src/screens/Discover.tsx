import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { useAsync, useDebounced, useInfiniteScroll } from '../hooks';
import { ALL_LANGUAGES, INDIAN_LANGUAGES, LANGUAGE_FILTERS, matchesLanguage, type LanguageFilter } from '../languages';
import { GENRE_IDS, GENRES } from '../genres';
import { usePrefs } from '../prefs';
import type { MovieSummary, Page } from '../types';
import { CardSkeleton, MovieCard, Shelf } from '../components/MovieCard';
import { CloseIcon, SearchIcon, StarIcon } from '../components/Icons';
import { QuickRate } from '../components/QuickRate';
import { useForYou } from '../foryou';

type Browse = { title: string; load: (page: number) => Promise<Page<MovieSummary>> };

/**
 * What I'm browsing, independent of the language chip, so switching languages re-asks TMDB for the
 * same thing in the new language instead of keeping the old one.
 */
type BrowseRef = { kind: 'genre'; genre: number } | { kind: 'shelf'; id: ShelfId } | { kind: 'foryou'; picks: MovieSummary[] };
type ShelfId = 'trending' | 'popular' | 'new' | 'upcoming' | 'top' | 'popular-en' | 'top-en';
type ShelfDef = Browse & { id: ShelfId };

function shelvesFor(lang: LanguageFilter, region: string): ShelfDef[] {
  if (lang.codes.length) {
    const codes = lang.codes;
    const label = lang.label;
    return [
      { id: 'popular', title: `Popular ${label}`, load: (page) => api.discover({ languages: codes, page }) },
      { id: 'new', title: `New ${label} releases`, load: (page) => api.discover({ languages: codes, sort: 'new', page }) },
      { id: 'top', title: `Top rated ${label}`, load: (page) => api.discover({ languages: codes, sort: 'top_rated', page }) },
    ];
  }
  return [
    { id: 'trending', title: 'Trending this week', load: (page) => api.list('trending', region, page) },
    { id: 'popular', title: 'Popular Indian', load: (page) => api.discover({ languages: INDIAN_LANGUAGES, page }) },
    { id: 'new', title: 'New Indian releases', load: (page) => api.discover({ languages: INDIAN_LANGUAGES, sort: 'new', page }) },
    { id: 'popular-en', title: 'Popular Hollywood', load: (page) => api.discover({ languages: ['en'], page }) },
    { id: 'upcoming', title: 'Coming soon', load: (page) => api.list('upcoming', region, page) },
    { id: 'top', title: 'Top rated Indian', load: (page) => api.discover({ languages: INDIAN_LANGUAGES, sort: 'top_rated', page }) },
    { id: 'top-en', title: 'All-time English greats', load: (page) => api.discover({ languages: ['en'], sort: 'top_rated', page }) },
  ];
}

/** The closest shelf under a different language: same id, else the same kind of list (popular, new, top). */
const SIMILAR: Record<ShelfId, ShelfId> = { trending: 'popular', 'popular-en': 'popular', upcoming: 'new', 'top-en': 'top', popular: 'popular', new: 'new', top: 'top' };

function resolveBrowse(ref: BrowseRef, lang: LanguageFilter, region: string): Browse {
  if (ref.kind === 'genre') {
    return {
      title: `${GENRES[ref.genre]}${lang.codes.length ? ` · ${lang.label}` : ''}`,
      load: (page) => api.discover({ languages: langCodes(lang), genre: ref.genre, page }),
    };
  }
  if (ref.kind === 'foryou') {
    return { title: 'For you', load: async () => ({ page: 1, totalPages: 1, totalResults: ref.picks.length, results: ref.picks }) };
  }
  const shelves = shelvesFor(lang, region);
  return shelves.find((s) => s.id === ref.id) ?? shelves.find((s) => s.id === SIMILAR[ref.id]) ?? shelves[0];
}

export function Discover({ focusSignal }: { focusSignal: number }) {
  const { region } = usePrefs();
  const [query, setQuery] = useState(() => new URLSearchParams(location.search).get('q') ?? '');
  const [lang, setLang] = useState<LanguageFilter>(ALL_LANGUAGES);
  const [browseRef, setBrowse] = useState<BrowseRef | null>(null);
  const browse = useMemo(() => (browseRef ? resolveBrowse(browseRef, lang, region) : null), [browseRef, lang, region]);
  const input = useRef<HTMLInputElement>(null);
  const q = useDebounced(query.trim(), 250);

  useEffect(() => {
    if (focusSignal) input.current?.focus();
  }, [focusSignal]);

  // Keep the query in the URL so back/refresh return to the same search.
  useEffect(() => {
    const url = new URL(location.href);
    if (q) url.searchParams.set('q', q);
    else url.searchParams.delete('q');
    history.replaceState(history.state, '', url);
  }, [q]);

  // "/" or Ctrl/Cmd-K focuses search from anywhere on the page.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, textarea, select');
      if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const searchLoad = useCallback((page: number) => api.search(q, page), [q]);
  const mode: Browse | null = q ? { title: `Results for “${q}”`, load: searchLoad } : browse;

  return (
    <div className="screen discover">
      <div className="search-wrap">
        <label className="search">
          <SearchIcon size={18} />
          <input
            ref={input}
            type="search"
            inputMode="search"
            enterKeyHint="search"
            placeholder="Search any movie — Hindi, Telugu, Tamil, English…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
            aria-label="Search movies"
          />
          {query && (
            <button className="icon-btn subtle" onClick={() => (setQuery(''), input.current?.focus())} aria-label="Clear search">
              <CloseIcon size={16} />
            </button>
          )}
          <kbd className="kbd-hint">/</kbd>
        </label>
        <div className="chips" role="tablist" aria-label="Language">
          {LANGUAGE_FILTERS.map((f) => (
            <button key={f.key} role="tab" aria-selected={lang.key === f.key} className={`chip${lang.key === f.key ? ' is-on' : ''}`} onClick={() => setLang(f)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {mode ? (
        <Results key={`${mode.title}|${lang.key}`} mode={mode} lang={lang} searching={!!q} onBack={q ? undefined : () => setBrowse(null)} />
      ) : (
        <Home lang={lang} region={region} onBrowse={setBrowse} />
      )}
    </div>
  );
}

/** Languages to ask TMDB for under the current chip; "All" means my two worlds, Indian + English. */
function langCodes(lang: LanguageFilter): readonly string[] {
  return lang.codes.length ? lang.codes : [...INDIAN_LANGUAGES, 'en'];
}

function Home({ lang, region, onBrowse }: { lang: LanguageFilter; region: string; onBrowse: (b: BrowseRef) => void }) {
  const shelves = useMemo(() => shelvesFor(lang, region), [lang, region]);

  return (
    <>
      <ForYouShelf lang={lang} onBrowse={onBrowse} />
      <section className="genre-grid" aria-label="Browse by genre">
        {GENRE_IDS.filter((g) => g !== 10770).map((g) => (
          <button
            key={g}
            className="genre-tile"
            style={{ "--hue": (g * 47) % 360 } as CSSProperties}
            onClick={() => onBrowse({ kind: 'genre', genre: g })}
          >
            {GENRES[g]}
          </button>
        ))}
      </section>
      {shelves.map((s) => (
        <LazyShelf key={s.title} browse={s} lang={lang} onMore={() => onBrowse({ kind: 'shelf', id: s.id })} />
      ))}
    </>
  );
}

/** Picks from my ratings; until I've liked something, an invitation to rate what I've seen. */
function ForYouShelf({ lang, onBrowse }: { lang: LanguageFilter; onBrowse: (b: BrowseRef) => void }) {
  const fy = useForYou('mine');
  const [rating, setRating] = useState(false);
  const picks = useMemo(() => fy.picks.filter((m) => matchesLanguage(lang, m.language)), [fy.picks, lang]);
  const quick = rating && <QuickRate list="mine" onClose={() => setRating(false)} />;

  if (fy.needsRatings) {
    return (
      <>
        <button className="rate-cta" onClick={() => setRating(true)}>
          <span className="rate-cta-stars" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <StarIcon key={i} size={18} filled />
            ))}
          </span>
          <span>
            <strong>Get picks made for you</strong>
            <span className="muted">
              {fy.rated ? 'Give a few movies 4 or 5 stars' : "Rate a few movies you've already seen"} and For you learns what you like.
            </span>
          </span>
          <span className="btn primary">Start rating</span>
        </button>
        {quick}
      </>
    );
  }
  if (fy.status === 'error') {
    return (
      <div className="shelf">
        <h2 className="shelf-head">For you</h2>
        <p className="muted">{fy.error}</p>
      </div>
    );
  }
  if (fy.status === 'ok' && picks.length === 0) return quick || null;
  return (
    <>
      <Shelf
        title="For you"
        hint={`from ${fy.rated} rating${fy.rated === 1 ? '' : 's'}`}
        movies={picks.slice(0, 20)}
        loading={fy.status === 'loading'}
        noteFor={(m) => fy.because(m as (typeof picks)[number])}
        action={{ label: 'Rate more', onClick: () => setRating(true) }}
        onMore={
          picks.length > 8
            ? () => onBrowse({ kind: 'foryou', picks: fy.picks })
            : undefined
        }
      />
      {quick}
    </>
  );
}

function LazyShelf({ browse, lang, onMore }: { browse: Browse; lang: LanguageFilter; onMore: () => void }) {
  // Only fetch once the shelf is near the viewport.
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setVisible(true), { rootMargin: '300px 0px' });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  const res = useAsync(() => (visible ? browse.load(1) : new Promise<never>(() => {})), [visible, browse]);
  const movies = res.status === "ok" ? res.value.results.filter((m) => matchesLanguage(lang, m.language)) : [];
  if (res.status === 'error') {
    return (
      <div ref={ref} className="shelf">
        <h2 className="shelf-head">{browse.title}</h2>
        <p className="muted">{res.error.message}</p>
      </div>
    );
  }
  if (res.status === 'ok' && movies.length === 0) return <div ref={ref} />;
  return (
    <div ref={ref}>
      <Shelf title={browse.title} movies={movies} loading={res.status === 'loading'} onMore={onMore} />
    </div>
  );
}

function Results({ mode, lang, searching, onBack }: { mode: Browse; lang: LanguageFilter; searching: boolean; onBack?: () => void }) {
  const [pages, setPages] = useState<Page<MovieSummary>[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const nextPage = pages.length ? pages[pages.length - 1].page + 1 : 1;
  const done = pages.length > 0 && nextPage > pages[pages.length - 1].totalPages;

  const loadMore = useCallback(() => {
    if (busy.current || done || error) return;
    busy.current = true;
    setLoading(true);
    mode
      .load(nextPage)
      .then((p) => setPages((ps) => [...ps, p]))
      .catch((e: Error) => setError(e.message))
      .finally(() => ((busy.current = false), setLoading(false)));
  }, [mode, nextPage, done, error]);

  const all = useMemo(() => {
    const seen = new Set<number>();
    return pages.flatMap((p) => p.results).filter((m) => !seen.has(m.id) && (seen.add(m.id), true));
  }, [pages]);
  // Search and some lists (trending, For you) can't be filtered by language at TMDB, so filter every
  // view here too; the grid keeps paging until it fills.
  const shown = all.filter((m) => matchesLanguage(lang, m.language));
  const sentinel = useInfiniteScroll(loadMore, !done && !error, pages.length);

  return (
    <section className="results">
      <header className="results-head">
        {onBack && (
          <button className="link" onClick={onBack}>
            ← Browse
          </button>
        )}
        <h2>{mode.title}</h2>
        {pages[0] && searching && <span className="muted">{pages[0].totalResults.toLocaleString()} found</span>}
      </header>
      <div className="grid">
        {shown.map((m, i) => (
          <MovieCard key={m.id} movie={m} style={{ animationDelay: `${Math.min(i % 20, 12) * 18}ms` }} />
        ))}
        {loading && Array.from({ length: pages.length ? 6 : 12 }, (_, i) => <CardSkeleton key={`s${i}`} />)}
      </div>
      {error && (
        <div className="empty">
          <p>{error}</p>
          <button className="btn" onClick={() => setError(null)}>
            Try again
          </button>
        </div>
      )}
      {done && shown.length === 0 && (
        <div className="empty">
          <p>No {lang.codes.length ? `${lang.label} ` : ''}movies match.</p>
          {lang.codes.length > 0 && <p className="muted">Try the “All” language filter.</p>}
        </div>
      )}
      <div ref={sentinel} className="sentinel" />
    </section>
  );
}
