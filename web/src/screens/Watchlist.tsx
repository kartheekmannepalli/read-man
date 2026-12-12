import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { useAsync } from '../hooks';
import { useForYou } from '../foryou';
import { INDIAN_LANGUAGES } from '../languages';
import { QuickRate } from '../components/QuickRate';
import { categoryHue } from '../genres';
import { ALL_LANGUAGES, LANGUAGE_FILTERS, matchesLanguage, type LanguageFilter } from '../languages';
import { LIST_NAMES, titleKey, type ListId, type WatchItem, type WatchStatus } from '../types';
import type { MediaFilter } from '../api';
import { ListTarget, useWatchlist } from '../watchlist';
import { CardSkeleton, MovieCard, Shelf } from '../components/MovieCard';
import { CompassIcon, StarIcon } from '../components/Icons';

const LIST_KEY = 'reelist-list';
const savedList = (): ListId => (localStorage.getItem(LIST_KEY) === 'kids' ? 'kids' : 'mine');

type Sort = 'added' | 'rating' | 'year' | 'title';
const SORTS: { key: Sort; label: string }[] = [
  { key: 'added', label: 'Recently added' },
  { key: 'rating', label: 'Rating' },
  { key: 'year', label: 'Newest' },
  { key: 'title', label: 'A–Z' },
];

function sortItems(items: WatchItem[], sort: Sort, status: WatchStatus): WatchItem[] {
  const by: Record<Sort, (a: WatchItem, b: WatchItem) => number> = {
    added: (a, b) => (status === 'watched' ? (b.watchedAt ?? 0) - (a.watchedAt ?? 0) : b.addedAt - a.addedAt),
    rating: (a, b) => (b.myRating ?? 0) - (a.myRating ?? 0) || b.rating - a.rating,
    year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
    title: (a, b) => a.title.localeCompare(b.title),
  };
  return [...items].sort(by[sort]);
}

export function Watchlist({ onDiscover }: { onDiscover: () => void }) {
  const { items: all, error } = useWatchlist();
  const [list, setList] = useState<ListId>(savedList);
  const [rating, setRating] = useState(false);
  useEffect(() => localStorage.setItem(LIST_KEY, list), [list]);
  const [media, setMedia] = useState<MediaFilter>('all');
  const items = useMemo(() => all?.filter((i) => i.list === list && (media === 'all' || i.media === media)) ?? null, [all, list, media]);
  const listCounts = useMemo(() => ({ mine: (all ?? []).filter((i) => i.list === 'mine').length, kids: (all ?? []).filter((i) => i.list === 'kids').length }), [all]);
  const unrated = useMemo(() => (items ?? []).filter((i) => i.status === 'watched' && i.myRating === null).length, [items]);
  const [status, setStatus] = useState<WatchStatus>('want');
  const [lang, setLang] = useState<LanguageFilter>(ALL_LANGUAGES);
  const [category, setCategory] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('added');

  const inStatus = useMemo(() => (items ?? []).filter((i) => i.status === status && matchesLanguage(lang, i.language)), [items, status, lang]);
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const i of inStatus) c.set(i.category, (c.get(i.category) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [inStatus]);
  const totals = useMemo(() => {
    const n = (s: WatchStatus) => (items ?? []).filter((i) => i.status === s).length;
    return { want: n('want'), watching: n('watching'), watched: n('watched') };
  }, [items]);
  // Watching is for series partway through: only shown once something is in it.
  const statuses: WatchStatus[] = totals.watching > 0 || status === 'watching' ? ['want', 'watching', 'watched'] : ['want', 'watched'];
  const activeCategory = category && counts.some(([c]) => c === category) ? category : null;

  if (error) {
    return (
      <div className="screen">
        <div className="empty">
          <p>Couldn't load your watchlist.</p>
          <p className="muted">{error.message}</p>
        </div>
      </div>
    );
  }

  return (
    <ListTarget value={list}>
    <div className="screen watchlist">
      <div className="list-switch" role="tablist" aria-label="Which list">
        {(['mine', 'kids'] as const).map((l) => (
          <button key={l} role="tab" aria-selected={list === l} className={list === l ? 'is-on' : ''} onClick={() => (setList(l), setCategory(null))}>
            {l === 'kids' ? '🧸 ' : ''}
            {LIST_NAMES[l]}
            <span className="count">{listCounts[l]}</span>
          </button>
        ))}
      </div>
      <header className="page-head">
        <div>
          <h1>{list === 'kids' ? 'Kids list' : 'Watchlist'}</h1>
          <p className="muted">
            {items ? [`${totals.want} to watch`, totals.watching ? `${totals.watching} watching` : null, `${totals.watched} watched`].filter(Boolean).join(' · ') : 'Loading…'}
          </p>
        </div>
        <div className="segmented" role="tablist" aria-label="Status">
          {statuses.map((s) => (
            <button key={s} role="tab" aria-selected={status === s} className={status === s ? 'is-on' : ''} onClick={() => setStatus(s)}>
              {s === 'want' ? 'To watch' : s === 'watching' ? 'Watching' : 'Watched'}
              <span className="count">{totals[s]}</span>
            </button>
          ))}
        </div>
      </header>

      <div className="filters">
        <div className="chips" role="tablist" aria-label="Language">
          <div className="segmented small" role="radiogroup" aria-label="Movies or series">
            {(['all', 'movie', 'tv'] as const).map((m) => (
              <button key={m} role="radio" aria-checked={media === m} className={media === m ? 'is-on' : ''} onClick={() => (setMedia(m), setCategory(null))}>
                {m === 'all' ? 'All' : m === 'movie' ? 'Movies' : 'Series'}
              </button>
            ))}
          </div>
          {LANGUAGE_FILTERS.slice(0, 3).map((f) => (
            <button key={f.key} className={`chip${lang.key === f.key ? ' is-on' : ''}`} onClick={() => setLang(f)} aria-selected={lang.key === f.key} role="tab">
              {f.label}
            </button>
          ))}
          <span className="chip-sep" />
          {LANGUAGE_FILTERS.slice(3).map((f) => (
            <button key={f.key} className={`chip${lang.key === f.key ? ' is-on' : ''}`} onClick={() => setLang(f)} aria-selected={lang.key === f.key} role="tab">
              {f.label}
            </button>
          ))}
        </div>
        {counts.length > 0 && (
          <div className="chips categories" role="tablist" aria-label="Category">
            <button className={`chip${!activeCategory ? ' is-on' : ''}`} onClick={() => setCategory(null)} role="tab" aria-selected={!activeCategory}>
              All shelves
            </button>
            {counts.map(([c, n]) => (
              <button
                key={c}
                role="tab"
                aria-selected={activeCategory === c}
                className={`chip cat${activeCategory === c ? ' is-on' : ''}`}
                style={{ '--hue': categoryHue(c) } as CSSProperties}
                onClick={() => setCategory(activeCategory === c ? null : c)}
              >
                <span className="dot" />
                {c}
                <span className="count">{n}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {status === 'watched' && unrated > 0 && (
        <button className="rate-banner" onClick={() => setRating(true)}>
          <StarIcon size={18} filled />
          <span>
            <strong>
              {unrated} watched movie{unrated === 1 ? '' : 's'} not rated yet.
            </strong>{' '}
            Rate {unrated === 1 ? 'it' : 'them'} to sharpen {list === 'kids' ? 'the Kids picks' : 'your For you picks'}.
          </span>
          <span className="link">Rate now</span>
        </button>
      )}
      {list === 'kids' && status === 'want' && <KidsPicks onRate={() => setRating(true)} />}

      {items === null ? (
        <div className="grid">
          {Array.from({ length: 12 }, (_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : inStatus.length === 0 ? (
        <div className="empty big">
          <div className="empty-art" aria-hidden>
            🎬
          </div>
          <p>
            {items.length === 0
              ? list === 'kids'
                ? 'Nothing on the Kids list yet. Add family movies from the picks above or from search.'
                : 'Your watchlist is empty.'
              : status === 'watched'
                ? `Nothing ${lang.codes.length ? `in ${lang.label} ` : ''}marked watched yet.`
                : status === 'watching'
                  ? 'No series in progress. Mark one as Watching from its page.'
                : `No ${lang.codes.length ? `${lang.label} ` : ''}movies waiting.`}
          </p>
          <button className="btn primary" onClick={onDiscover}>
            <CompassIcon size={18} /> Find movies
          </button>
        </div>
      ) : activeCategory ? (
        <section className="results">
          <header className="results-head">
            <h2 style={{ '--hue': categoryHue(activeCategory) } as CSSProperties}>
              <span className="dot" />
              {activeCategory}
            </h2>
            <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
              {SORTS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </header>
          <div className="grid">
            {sortItems(
              inStatus.filter((i) => i.category === activeCategory),
              sort,
              status,
            ).map((m, i) => (
              <MovieCard key={titleKey(m)} movie={m} style={{ animationDelay: `${Math.min(i, 12) * 18}ms` }} />
            ))}
          </div>
        </section>
      ) : (
        counts.map(([c, n]) => (
          <Shelf
            key={c}
            title={c}
            hint={String(n)}
            accent={categoryHue(c)}
            movies={sortItems(
              inStatus.filter((i) => i.category === c),
              'added',
              status,
            )}
            onMore={n > 4 ? () => setCategory(c) : undefined}
          />
        ))
      )}
      {rating && <QuickRate list={list} onClose={() => setRating(false)} />}
    </div>
    </ListTarget>
  );
}

/** Family picks for the Kids list: from the kids' ratings once there are some, otherwise popular family films. */
function KidsPicks({ onRate }: { onRate: () => void }) {
  const fy = useForYou('kids');
  const { byKey } = useWatchlist();
  const fallback = useAsync(() => api.discover({ languages: [...INDIAN_LANGUAGES, 'en'], kids: true }), []);
  const personal = fy.status === 'ok' && fy.picks.length > 0;
  const movies = personal ? fy.picks : fallback.status === 'ok' ? fallback.value.results.filter((m) => !byKey.has(titleKey(m))) : [];
  const loading = personal ? false : fy.status === 'loading' || fallback.status === 'loading';
  if (!loading && movies.length === 0) return null;
  return (
    <Shelf
      title={personal ? 'Picked for the kids' : 'Family favourites'}
      hint={personal ? `from ${fy.rated} rating${fy.rated === 1 ? '' : 's'}` : undefined}
      movies={movies}
      loading={loading}
      noteFor={personal ? (m) => fy.because(m as (typeof fy.picks)[number]) : undefined}
      action={{ label: fy.needsRatings ? 'Rate to personalise' : 'Rate more', onClick: onRate }}
    />
  );
}
