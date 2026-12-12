import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api, bothMedia, img, type MediaFilter } from '../api';
import { useAsync, useDebounced, useInfiniteScroll } from '../hooks';
import { ALL_LANGUAGES, INDIAN_LANGUAGES, LANGUAGE_FILTERS, matchesLanguage, type LanguageFilter } from '../languages';
import { GENRE_IDS, GENRES } from '../genres';
import { usePrefs } from '../prefs';
import { titleKey, type DiscoverSort, type MediaType, type MovieSummary, type Page, type PersonSummary } from '../types';
import { MOVIE_TO_TV } from '../../../functions/src/genres';
import { useWatchlist } from '../watchlist';
import { CardSkeleton, MovieCard, Shelf } from '../components/MovieCard';
import { CloseIcon, SearchIcon, StarIcon } from '../components/Icons';
import { QuickRate } from '../components/QuickRate';
import { useForYou } from '../foryou';

type Browse = { title: string; load: (page: number) => Promise<Page<MovieSummary> & { people?: PersonSummary[] }> };

/**
 * What I'm browsing, independent of the language chip and the Movies/Series switch, so changing
 * either re-asks TMDB for the same thing instead of keeping the old filter.
 */
type BrowseRef = { kind: 'genre'; genre: number } | { kind: 'shelf'; id: string } | { kind: 'foryou'; picks: MovieSummary[] };
type ShelfDef = Browse & { id: string };

/** Genres that only exist for series (news, reality, soap, talk) and TV movies: not offered as tiles. */
const HIDDEN_GENRES = new Set([10763, 10764, 10766, 10767, 10770]);
function genresFor(media: MediaFilter): number[] {
  return GENRE_IDS.filter((g) => !HIDDEN_GENRES.has(g) && (media !== 'tv' || MOVIE_TO_TV[g] !== undefined));
}

/**
 * Shelf ids say what a shelf is (`popular`, `tv-top`, …). Movie and series shelves share the part
 * after `tv-`, which is how a "See all" survives switching between Movies and Series.
 */
function shelvesFor(lang: LanguageFilter, region: string, media: MediaFilter): ShelfDef[] {
  const movies = media !== 'tv';
  const series = media !== 'movie';
  const d = (media: MediaType, languages: readonly string[], sort?: DiscoverSort) => (page: number) => api.discover({ media, languages, sort, page });
  if (lang.codes.length) {
    const c = lang.codes;
    const l = lang.label;
    return [
      movies && { id: 'popular', title: `Popular ${l}`, load: d('movie', c) },
      series && { id: 'tv-popular', title: `Popular ${l} series`, load: d('tv', c) },
      movies && { id: 'new', title: `New ${l} releases`, load: d('movie', c, 'new') },
      series && { id: 'tv-new', title: `New ${l} series`, load: d('tv', c, 'new') },
      movies && { id: 'top', title: `Top rated ${l}`, load: d('movie', c, 'top_rated') },
      series && { id: 'tv-top', title: `Top rated ${l} series`, load: d('tv', c, 'top_rated') },
    ].filter((x): x is ShelfDef => !!x);
  }
  return [
    { id: media === 'tv' ? 'tv-trending' : 'trending', title: media === 'tv' ? 'Trending series' : 'Trending this week', load: (page: number) => api.list('trending', region, page, media) },
    movies && { id: 'popular', title: 'Popular Indian', load: d('movie', INDIAN_LANGUAGES) },
    series && { id: 'tv-popular', title: 'Popular Indian series', load: d('tv', INDIAN_LANGUAGES) },
    movies && { id: 'new', title: 'New Indian releases', load: d('movie', INDIAN_LANGUAGES, 'new') },
    movies && { id: 'popular-en', title: 'Popular Hollywood', load: d('movie', ['en']) },
    series && { id: 'tv-popular-en', title: 'Popular English series', load: d('tv', ['en']) },
    movies && { id: 'upcoming', title: 'Coming soon', load: (page: number) => api.list('upcoming', region, page) },
    series && { id: 'tv-upcoming', title: 'New episodes this week', load: (page: number) => api.list('upcoming', region, page, 'tv') },
    movies && { id: 'top', title: 'Top rated Indian', load: d('movie', INDIAN_LANGUAGES, 'top_rated') },
    series && { id: 'tv-top', title: 'Top rated Indian series', load: d('tv', INDIAN_LANGUAGES, 'top_rated') },
    movies && { id: 'top-en', title: 'All-time English greats', load: d('movie', ['en'], 'top_rated') },
    series && { id: 'tv-top-en', title: 'Top rated English series', load: d('tv', ['en'], 'top_rated') },
  ].filter((x): x is ShelfDef => !!x);
}

/** The closest shelf under new filters: same shelf, then the same kind for the other media, then the same kind of list. */
function closestShelf(id: string, shelves: ShelfDef[]): ShelfDef {
  const bare = id.replace(/^tv-/, '');
  const kind = bare.replace(/-en$/, '').replace('trending', 'popular').replace('upcoming', 'new');
  const want = [id, bare, `tv-${bare}`, kind, `tv-${kind}`];
  for (const w of want) {
    const hit = shelves.find((s) => s.id === w);
    if (hit) return hit;
  }
  return shelves[0];
}

function resolveBrowse(ref: BrowseRef, lang: LanguageFilter, region: string, media: MediaFilter): Browse {
  if (ref.kind === 'genre') {
    const name = GENRES[ref.genre];
    const what = media === 'tv' ? `${name} series` : media === 'movie' ? `${name} movies` : name;
    const load = (m: MediaType, page: number) => api.discover({ media: m, languages: langCodes(lang), genre: ref.genre, page });
    return {
      title: `${what}${lang.codes.length ? ` · ${lang.label}` : ''}`,
      load: (page) => (media === 'all' ? bothMedia((m) => load(m, page)) : load(media, page)),
    };
  }
  if (ref.kind === 'foryou') {
    const picks = ref.picks.filter((p) => media === 'all' || p.media === media);
    return { title: 'For you', load: async () => ({ page: 1, totalPages: 1, totalResults: picks.length, results: picks }) };
  }
  return closestShelf(ref.id, shelvesFor(lang, region, media));
}

const MEDIA_LABEL: Record<MediaFilter, string> = { all: 'All', movie: 'Movies', tv: 'Series' };

export function Discover({ focusSignal }: { focusSignal: number }) {
  const { region } = usePrefs();
  const [query, setQuery] = useState(() => new URLSearchParams(location.search).get('q') ?? '');
  const [lang, setLang] = useState<LanguageFilter>(ALL_LANGUAGES);
  const [media, setMedia] = useState<MediaFilter>('all');
  const [browseRef, setBrowse] = useState<BrowseRef | null>(null);
  const browse = useMemo(() => (browseRef ? resolveBrowse(browseRef, lang, region, media) : null), [browseRef, lang, region, media]);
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

  const searchLoad = useCallback((page: number) => api.search(q, page, media), [q, media]);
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
            placeholder="Movies, series, actors, directors…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
            aria-label="Search movies, series and people"
          />
          {query && (
            <button className="icon-btn subtle" onClick={() => (setQuery(''), input.current?.focus())} aria-label="Clear search">
              <CloseIcon size={16} />
            </button>
          )}
          <kbd className="kbd-hint">/</kbd>
        </label>
        <div className="chips" role="tablist" aria-label="Filters">
          <div className="segmented small" role="radiogroup" aria-label="Movies or series">
            {(['all', 'movie', 'tv'] as const).map((m) => (
              <button key={m} role="radio" aria-checked={media === m} className={media === m ? 'is-on' : ''} onClick={() => setMedia(m)}>
                {MEDIA_LABEL[m]}
              </button>
            ))}
          </div>
          {LANGUAGE_FILTERS.map((f) => (
            <button key={f.key} role="tab" aria-selected={lang.key === f.key} className={`chip${lang.key === f.key ? ' is-on' : ''}`} onClick={() => setLang(f)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {mode ? (
        <Results key={`${mode.title}|${lang.key}|${media}`} mode={mode} lang={lang} media={media} searching={!!q} onBack={q ? undefined : () => setBrowse(null)} />
      ) : (
        <Home lang={lang} region={region} media={media} onBrowse={setBrowse} />
      )}
    </div>
  );
}

/** Languages to ask TMDB for under the current chip; "All" means my two worlds, Indian + English. */
function langCodes(lang: LanguageFilter): readonly string[] {
  return lang.codes.length ? lang.codes : [...INDIAN_LANGUAGES, 'en'];
}

function Home({ lang, region, media, onBrowse }: { lang: LanguageFilter; region: string; media: MediaFilter; onBrowse: (b: BrowseRef) => void }) {
  const shelves = useMemo(() => shelvesFor(lang, region, media), [lang, region, media]);

  return (
    <>
      <ForYouShelf lang={lang} media={media} onBrowse={onBrowse} />
      <section className="genre-grid" aria-label="Browse by genre">
        {genresFor(media).map((g) => (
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
function ForYouShelf({ lang, media, onBrowse }: { lang: LanguageFilter; media: MediaFilter; onBrowse: (b: BrowseRef) => void }) {
  const fy = useForYou('mine');
  const [rating, setRating] = useState(false);
  const picks = useMemo(() => fy.picks.filter((m) => matchesLanguage(lang, m.language) && (media === 'all' || m.media === media)), [fy.picks, lang, media]);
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

function Results({ mode, lang, media, searching, onBack }: { mode: Browse; lang: LanguageFilter; media: MediaFilter; searching: boolean; onBack?: () => void }) {
  const [pages, setPages] = useState<(Page<MovieSummary> & { people?: PersonSummary[] })[]>([]);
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
    const seen = new Set<string>();
    return pages.flatMap((p) => p.results).filter((m) => !seen.has(titleKey(m)) && (seen.add(titleKey(m)), true));
  }, [pages]);
  const people = pages[0]?.people ?? [];
  // Search and some lists (trending, For you) can't be filtered by language at TMDB, so filter every
  // view here too; the grid keeps paging until it fills.
  const shown = all.filter((m) => matchesLanguage(lang, m.language) && (media === 'all' || m.media === media));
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
      {people.length > 0 && <PeopleRow people={people} />}
      <div className="grid">
        {shown.map((m, i) => (
          <MovieCard key={titleKey(m)} movie={m} style={{ animationDelay: `${Math.min(i % 20, 12) * 18}ms` }} />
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

/** Actors and directors matching a search; tapping one opens their page. */
function PeopleRow({ people }: { people: PersonSummary[] }) {
  const { openPerson } = useWatchlist();
  return (
    <section className="people" aria-label="People">
      <h3>People</h3>
      <div className="people-row">
        {people.slice(0, 12).map((p) => (
          <button key={p.id} className="person-chip" onClick={() => openPerson(p)}>
            <span className="person-chip-photo">{p.profile ? <img src={img(p.profile, 'w185')} alt="" loading="lazy" /> : p.name[0]}</span>
            <span className="person-chip-name">{p.name}</span>
            <span className="person-chip-sub">{[p.department === 'Acting' ? 'Actor' : p.department, p.knownFor[0]].filter(Boolean).join(' · ')}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
