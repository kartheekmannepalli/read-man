import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { api, img } from '../api';
import { useAsync } from '../hooks';
import { categoryHue, defaultCategory, GENRES, genreNames } from '../genres';
import { languageName } from '../languages';
import { usePrefs, REGIONS, watchRegions } from '../prefs';
import {
  LIST_NAMES,
  titleKey,
  toSavedRatings,
  type ListId,
  type MovieDetail,
  type MovieSummary,
  type Ratings,
  type SeriesInfo,
  type WatchItem,
  type WatchStatus,
} from '../types';
import { useListTarget, useWatchlist } from '../watchlist';
import { offerLabel, offers, watchLink } from '../watch';
import { Stars } from './Stars';
import { MovieCard, PosterImage } from './MovieCard';
import { BackIcon, CheckIcon, CloseIcon, ExternalIcon, EyeIcon, PlayIcon, PlusIcon, TrashIcon } from './Icons';

export interface SheetNav {
  /** Back one page (Android back, Escape, the arrow). */
  onBack: () => void;
  /** Close every open page. */
  onClose: () => void;
  canGoBack: boolean;
}

/** The close (and, when there's a page underneath, back) buttons shared by movie and person pages. */
export function SheetButtons({ onBack, onClose, canGoBack }: SheetNav) {
  return (
    <>
      {canGoBack && (
        <button className="icon-btn sheet-back" onClick={onBack} aria-label="Back">
          <BackIcon />
        </button>
      )}
      <button className="icon-btn sheet-close" onClick={onClose} aria-label="Close">
        <CloseIcon />
      </button>
    </>
  );
}

/** Escape goes back a page; the page behind the sheet doesn't scroll. */
export function useSheetKeys(onBack: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onBack();
    window.addEventListener('keydown', on);
    document.body.classList.add('no-scroll');
    return () => (window.removeEventListener('keydown', on), document.body.classList.remove('no-scroll'));
  }, [onBack]);
}

const STATUS_LABEL: Record<WatchStatus, string> = { want: 'To watch', watching: 'Watching', watched: 'Watched' };

export function MovieSheet({ movie, onBack, onClose, canGoBack }: { movie: MovieSummary | WatchItem } & SheetNav) {
  const { region } = usePrefs();
  const { find, add, remove, update, toggleWatched, setStatus, rate, moveTo, categories, openPerson } = useWatchlist();
  const target = useListTarget();
  const saved = find(movie);
  const key = titleKey(movie);
  const tv = movie.media === 'tv';
  const list: ListId = saved?.list ?? target;
  const other: ListId = list === 'kids' ? 'mine' : 'kids';
  const detail = useAsync(() => api.title(movie.media, movie.id, region, watchRegions(region)), [movie.media, movie.id, region]);
  const d = detail.status === 'ok' ? detail.value : null;
  const panel = useRef<HTMLDivElement>(null);

  useSheetKeys(onBack);

  // Keep the scores on a saved movie fresh: refresh them whenever it's opened and they've changed.
  useEffect(() => {
    if (!d || !saved) return;
    const next = toSavedRatings(d.ratings);
    const cur = saved.ratings;
    if (
      !cur ||
      cur.imdb !== next.imdb ||
      cur.rottenTomatoes !== next.rottenTomatoes ||
      cur.metacritic !== next.metacritic ||
      cur.verdict !== next.verdict
    ) {
      // OMDb being down shouldn't wipe scores we already have.
      if (d.ratings.unavailable && cur) return;
      update(key, { ratings: next, language: d.language || saved.language });
    }
  }, [d, saved, update, key]);

  const genres = d?.genres.map((g) => GENRES[g.id] ?? g.name) ?? genreNames(movie.genreIds);
  const lang = languageName(d?.language ?? movie.language);
  const backdrop = img(d?.backdrop ?? movie.backdrop, 'w1280');

  return (
    <div className="sheet-layer" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={movie.title} ref={panel} onClick={(e) => e.stopPropagation()}>
        <SheetButtons onBack={onBack} onClose={onClose} canGoBack={canGoBack} />
        <div className={`hero${backdrop ? '' : ' is-empty'}`}>
          {backdrop && <img className="hero-img" src={backdrop} alt="" />}
          <div className="hero-fade" />
        </div>

        <div className="sheet-body">
          <div className="sheet-top">
            <div className="sheet-poster">
              <PosterImage path={d?.poster ?? movie.poster} title={movie.title} size="w500" />
            </div>
            <div className="sheet-title">
              <h1>{d?.title ?? movie.title}</h1>
              <p className="facts">{facts(d, movie, lang || null).join(' · ')}</p>
              {d?.series && <SeriesStatus s={d.series} />}
              {d?.directors.length ? (
                <p className="muted crew-line">
                  {tv ? 'Created by ' : 'Directed by '}
                  {d.directors.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && ', '}
                      <button className="link-plain" onClick={() => openPerson({ id: p.id, name: p.name, profile: null })}>
                        {p.name}
                      </button>
                    </span>
                  ))}
                </p>
              ) : null}
              <div className="genre-tags">
                {genres.map((g) => (
                  <span key={g} className="tag" style={{ '--hue': categoryHue(g) } as CSSProperties}>
                    {g}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <RatingsPanel detail={d} loading={detail.status === 'loading'} tmdb={{ rating: movie.rating }} />

          <div className="actions">
            {saved ? (
              <>
                {tv ? (
                  <div className="segmented status-pick" role="radiogroup" aria-label="Status">
                    {(['want', 'watching', 'watched'] as const).map((st) => (
                      <button key={st} role="radio" aria-checked={saved.status === st} className={saved.status === st ? 'is-on' : ''} onClick={() => setStatus(key, st)}>
                        {STATUS_LABEL[st]}
                      </button>
                    ))}
                  </div>
                ) : (
                  <button className={`btn ${saved.status === 'watched' ? 'is-watched' : 'primary'}`} onClick={() => toggleWatched(key)}>
                    {saved.status === 'watched' ? <CheckIcon size={18} /> : <EyeIcon size={18} />}
                    {saved.status === 'watched' ? 'Watched' : 'Mark watched'}
                  </button>
                )}
                <button className="btn ghost" onClick={() => moveTo(key, other)}>
                  Move to {LIST_NAMES[other]}
                </button>
                <button className="btn ghost" onClick={() => remove(key)} aria-label="Remove from watchlist">
                  <TrashIcon size={18} />
                  Remove
                </button>
              </>
            ) : (
              <>
                <button className="btn primary" onClick={() => add(d ?? (movie as MovieSummary), { list, ratings: d ? toSavedRatings(d.ratings) : null })}>
                  <PlusIcon size={18} /> {list === 'kids' ? 'Add to Kids list' : 'Add to watchlist'}
                </button>
                <button className="btn ghost" onClick={() => add(d ?? (movie as MovieSummary), { list: other, ratings: d ? toSavedRatings(d.ratings) : null })}>
                  <PlusIcon size={16} /> {other === 'kids' ? 'Kids list' : 'My list'}
                </button>
              </>
            )}
            {d?.trailer && (
              <a className="btn ghost" href={`https://www.youtube.com/watch?v=${d.trailer.key}`} target="_blank" rel="noreferrer">
                <PlayIcon size={16} /> Trailer
              </a>
            )}
          </div>

          {d ? <WhereToWatch d={d} /> : detail.status === 'loading' && <div className="watch skeleton" style={{ height: 120 }} />}

          <div className="rate-row">
            <div>
              <span className="label">{saved?.myRating ? 'Your rating' : 'Seen it? Rate it'}</span>
              <p className="muted small">
                {saved?.myRating ? 'Shapes your ' : 'Saves it as watched and shapes your '}
                {list === 'kids' ? 'Kids picks' : 'For you picks'}.
              </p>
            </div>
            <Stars value={saved?.myRating ?? null} onChange={(v) => rate(d ?? movie, v, list)} />
          </div>

          {saved && (
            <div className="saved-controls">
              <CategoryPicker
                value={saved.category}
                suggested={defaultCategory(d?.genreIds ?? movie.genreIds)}
                genres={genres}
                existing={categories}
                onChange={(category) => update(key, { category })}
              />
            </div>
          )}

          {d?.tagline && <p className="tagline">“{d.tagline}”</p>}
          <p className="overview">{d?.overview || movie.overview || (detail.status === 'loading' ? '' : 'No synopsis yet.')}</p>
          {detail.status === 'error' && <p className="error-note">{detail.error.message}</p>}


          {d && d.cast.length > 0 && (
            <section className="sheet-section">
              <h3>Cast</h3>
              <div className="cast-row">
                {d.cast.map((c) => (
                  <button key={c.id} className="cast" onClick={() => openPerson({ id: c.id, name: c.name, profile: c.profile })} aria-label={`${c.name}, see their ${'movies and series'}`}>
                    <div className="cast-photo">{c.profile ? <img src={img(c.profile, 'w185')} alt="" loading="lazy" /> : <span>{c.name[0]}</span>}</div>
                    <span className="cast-name">{c.name}</span>
                    <span className="cast-role">{c.character}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {d && d.recommendations.length > 0 && (
            <section className="sheet-section">
              <h3>If you like this</h3>
              <div className="shelf-row">
                {d.recommendations.map((m) => (
                  <MovieCard key={titleKey(m)} movie={m} />
                ))}
              </div>
            </section>
          )}

          <p className="credit">
            {d?.imdbId && (
              <a href={`https://www.imdb.com/title/${d.imdbId}/`} target="_blank" rel="noreferrer">
                IMDb page <ExternalIcon size={12} />
              </a>
            )}
            <a href={`https://www.themoviedb.org/${movie.media}/${movie.id}`} target="_blank" rel="noreferrer">
              TMDB page <ExternalIcon size={12} />
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}

const fmtRuntime = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

function facts(d: MovieDetail | null, movie: MovieSummary | WatchItem, lang: string | null): string[] {
  const year = d?.year ?? movie.year;
  const s = d?.series;
  if (s) {
    const ongoing = s.status === 'Returning Series' || s.status === 'In Production';
    const years = year ? (ongoing ? `${year}–` : s.lastYear && s.lastYear !== year ? `${year}–${s.lastYear}` : String(year)) : null;
    return [
      years,
      s.seasons ? `${s.seasons} season${s.seasons === 1 ? '' : 's'}` : null,
      s.episodes ? `${s.episodes} episodes` : null,
      d.runtime ? `${fmtRuntime(d.runtime)} per episode` : null,
      d.certification,
      lang,
    ].filter((x): x is string => !!x);
  }
  return [year ? String(year) : null, d?.runtime ? fmtRuntime(d.runtime) : null, d?.certification ?? null, lang].filter((x): x is string => !!x);
}

const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** "Ended", or "Returning · S2 E5 on 12 Jan 2027", plus the networks it's on. */
function SeriesStatus({ s }: { s: SeriesInfo }) {
  const next = s.nextEpisode;
  const label =
    next !== null
      ? `Next: S${next.season} E${next.episode} on ${dateFmt.format(new Date(`${next.date}T12:00:00`))}`
      : s.status === 'Returning Series'
        ? 'Returning series'
        : s.status;
  if (!label && !s.networks.length) return null;
  return (
    <p className="series-status">
      {label && <span className={next || s.status === 'Returning Series' ? 'is-live' : ''}>{label}</span>}
      {s.networks.length > 0 && <span className="muted"> · {s.networks.join(', ')}</span>}
    </p>
  );
}

const VERDICT_ICON: Record<Ratings['verdict']['level'], string> = { must: '🔥', good: '👍', mixed: '🤔', skip: '👎', unknown: '❔' };

function RatingsPanel({ detail, loading, tmdb }: { detail: MovieDetail | null; loading: boolean; tmdb: { rating: number } }) {
  if (loading && !detail) {
    return (
      <div className="ratings">
        <div className="verdict skeleton" style={{ height: 64 }} />
      </div>
    );
  }
  if (!detail) return null;
  const r = detail.ratings;
  return (
    <div className="ratings">
      <div className={`verdict v-${r.verdict.level}`}>
        <span className="verdict-icon" aria-hidden>
          {VERDICT_ICON[r.verdict.level]}
        </span>
        <div>
          <strong>{r.verdict.label}</strong>
          <p>{r.verdict.reason}</p>
        </div>
        {r.verdict.score !== null && <span className="verdict-score">{r.verdict.score}</span>}
      </div>
      <div className="score-row">
        <Score
          label="IMDb"
          value={r.imdb ? r.imdb.rating.toFixed(1) : null}
          sub={r.imdb ? `${compact(r.imdb.votes)} votes` : undefined}
          href={detail.imdbId ? `https://www.imdb.com/title/${detail.imdbId}/` : undefined}
          className="imdb"
        />
        <Score label="Rotten Tomatoes" value={r.rottenTomatoes !== null ? `${r.rottenTomatoes}%` : null} sub="critics" className="rt" icon={r.rottenTomatoes !== null ? (r.rottenTomatoes >= 60 ? '🍅' : '🤢') : undefined} />
        <Score label="Metacritic" value={r.metacritic !== null ? String(r.metacritic) : null} className="mc" />
        <Score label="TMDB" value={(detail.rating || tmdb.rating) > 0 ? (detail.rating || tmdb.rating).toFixed(1) : null} sub={detail.votes ? `${compact(detail.votes)} votes` : undefined} className="tmdb" />
      </div>
      {r.unavailable && <p className="muted small">IMDb/RT scores unavailable: {r.unavailable}</p>}
    </div>
  );
}

function Score({ label, value, sub, href, className, icon }: { label: string; value: string | null; sub?: string; href?: string; className: string; icon?: string }) {
  const body = (
    <>
      <span className="score-label">{label}</span>
      <span className="score-value">
        {icon && <span aria-hidden>{icon} </span>}
        {value ?? '—'}
      </span>
      {sub && value && <span className="score-sub">{sub}</span>}
    </>
  );
  return href && value ? (
    <a className={`score ${className}`} href={href} target="_blank" rel="noreferrer">
      {body}
    </a>
  ) : (
    <div className={`score ${className}${value ? '' : ' is-empty'}`}>{body}</div>
  );
}

const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact' }).format(n);

const regionName = (code: string) => REGIONS.find((r) => r.code === code)?.name ?? code;

/** Google-style: a row per service with how you can watch it, linking straight to the service. One tab per country. */
function WhereToWatch({ d }: { d: MovieDetail }) {
  const byRegion = d.watch.map((w) => ({ ...w, rows: offers(w) }));
  // Open on the first country (chosen one first) that has it at all.
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const current = byRegion.find((w) => w.region === picked) ?? byRegion.find((w) => w.rows.length) ?? byRegion[0];
  if (!current) return null;
  const { rows } = current;
  const anywhere = byRegion.some((w) => w.rows.length);
  const shown = all ? rows : rows.slice(0, 4);
  return (
    <section className="watch" aria-label="Where to watch">
      <div className="watch-head">
        <h3>Where to watch</h3>
        {byRegion.length > 1 && anywhere && (
          <div className="segmented small" role="radiogroup" aria-label="Country">
            {byRegion.map((w) => (
              <button
                key={w.region}
                role="radio"
                aria-checked={w === current}
                className={w === current ? 'is-on' : ''}
                title={regionName(w.region)}
                onClick={() => (setPicked(w.region), setAll(false))}
              >
                {w.region === 'US' ? 'US' : regionName(w.region)}
                {!w.rows.length && <span className="watch-none"> · none</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {rows.length ? (
        <>
          <ul className="watch-list">
            {shown.map(({ provider, kinds }) => (
              <li key={provider.id}>
                <a className="watch-row" href={watchLink(provider.name, d.title, d.year)} target="_blank" rel="noreferrer">
                  <span className="watch-logo">{provider.logo ? <img src={img(provider.logo, 'w92')} alt="" loading="lazy" /> : provider.name[0]}</span>
                  <span className="watch-name">
                    <strong>{provider.name}</strong>
                    <span className={kinds.includes('free') && !kinds.includes('stream') ? 'is-free' : ''}>{offerLabel(kinds)}</span>
                  </span>
                  <span className="watch-go">
                    {kinds.includes('stream') || kinds.includes('free') ? 'Watch' : 'View'} <ExternalIcon size={12} />
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p className="muted small watch-foot">
            {rows.length > 4 && (
              <button className="link" onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : `${rows.length - 4} more`}
              </button>
            )}
            <span>
              {regionName(current.region)} availability from{' '}
              <a href={current.link ?? 'https://www.justwatch.com'} target="_blank" rel="noreferrer">
                JustWatch
              </a>
              .
            </span>
          </p>
        </>
      ) : (
        <p className="muted">
          Not streaming, renting or selling in {anywhere ? regionName(current.region) : byRegion.map((w) => regionName(w.region)).join(' or ')} right
          now.
        </p>
      )}
    </section>
  );
}

function CategoryPicker({
  value,
  suggested,
  genres,
  existing,
  onChange,
}: {
  value: string;
  suggested: string;
  genres: string[];
  existing: string[];
  onChange: (c: string) => void;
}) {
  const [custom, setCustom] = useState(false);
  const [text, setText] = useState('');
  const options = [...new Set([suggested, ...genres, ...existing, value])];
  return (
    <div className="category-picker">
      <span className="label">Shelf</span>
      <div className="chips wrap">
        {options.map((c) => (
          <button key={c} className={`chip cat${c === value ? ' is-on' : ''}`} style={{ '--hue': categoryHue(c) } as CSSProperties} onClick={() => onChange(c)}>
            <span className="dot" />
            {c}
          </button>
        ))}
        {custom ? (
          <form
            className="chip-form"
            onSubmit={(e) => {
              e.preventDefault();
              const t = text.trim().slice(0, 40);
              if (t) onChange(t);
              setCustom(false);
              setText('');
            }}
          >
            <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="New shelf…" onBlur={() => !text && setCustom(false)} />
          </form>
        ) : (
          <button className="chip" onClick={() => setCustom(true)}>
            <PlusIcon size={14} /> New shelf
          </button>
        )}
      </div>
    </div>
  );
}
