import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { api, img } from '../api';
import { useAsync } from '../hooks';
import { categoryHue, defaultCategory, GENRES, genreNames } from '../genres';
import { languageName } from '../languages';
import { usePrefs, REGIONS } from '../prefs';
import { LIST_NAMES, toSavedRatings, type ListId, type MovieDetail, type MovieSummary, type Ratings, type WatchItem } from '../types';
import { useListTarget, useWatchlist } from '../watchlist';
import { offerLabel, offers, watchLink } from '../watch';
import { Stars } from './Stars';
import { MovieCard, PosterImage } from './MovieCard';
import { CheckIcon, CloseIcon, ExternalIcon, EyeIcon, PlayIcon, PlusIcon, TrashIcon } from './Icons';

export function MovieSheet({ movie, onClose }: { movie: MovieSummary | WatchItem; onClose: () => void }) {
  const { region } = usePrefs();
  const { byId, add, remove, update, toggleWatched, rate, moveTo, categories } = useWatchlist();
  const target = useListTarget();
  const saved = byId.get(movie.id);
  const list: ListId = saved?.list ?? target;
  const other: ListId = list === 'kids' ? 'mine' : 'kids';
  const detail = useAsync(() => api.movie(movie.id, region), [movie.id, region]);
  const d = detail.status === 'ok' ? detail.value : null;
  const panel = useRef<HTMLDivElement>(null);

  // Scroll back to the top when hopping to a recommendation.
  useEffect(() => {
    panel.current?.scrollTo({ top: 0 });
  }, [movie.id]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    document.body.classList.add('no-scroll');
    return () => (window.removeEventListener('keydown', on), document.body.classList.remove('no-scroll'));
  }, [onClose]);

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
      update(saved.id, { ratings: next, language: d.language || saved.language });
    }
  }, [d, saved, update]);

  const genres = d?.genres.map((g) => GENRES[g.id] ?? g.name) ?? genreNames(movie.genreIds);
  const lang = languageName(d?.language ?? movie.language);
  const year = d?.year ?? movie.year;
  const backdrop = img(d?.backdrop ?? movie.backdrop, 'w1280');

  return (
    <div className="sheet-layer" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={movie.title} ref={panel} onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn sheet-close" onClick={onClose} aria-label="Close">
          <CloseIcon />
        </button>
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
              <p className="facts">
                {[year, d?.runtime ? `${Math.floor(d.runtime / 60)}h ${d.runtime % 60}m` : null, d?.certification, lang].filter(Boolean).join(' · ')}
              </p>
              {d?.directors.length ? <p className="muted">Directed by {d.directors.join(', ')}</p> : null}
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
                <button className={`btn ${saved.status === 'watched' ? 'is-watched' : 'primary'}`} onClick={() => toggleWatched(saved.id)}>
                  {saved.status === 'watched' ? <CheckIcon size={18} /> : <EyeIcon size={18} />}
                  {saved.status === 'watched' ? 'Watched' : 'Mark watched'}
                </button>
                <button className="btn ghost" onClick={() => moveTo(saved.id, other)}>
                  Move to {LIST_NAMES[other]}
                </button>
                <button className="btn ghost" onClick={() => (remove(saved.id), onClose())} aria-label="Remove from watchlist">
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
                onChange={(category) => update(saved.id, { category })}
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
                  <div key={c.id} className="cast">
                    <div className="cast-photo">{c.profile ? <img src={img(c.profile, 'w185')} alt="" loading="lazy" /> : <span>{c.name[0]}</span>}</div>
                    <span className="cast-name">{c.name}</span>
                    <span className="cast-role">{c.character}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {d && d.recommendations.length > 0 && (
            <section className="sheet-section">
              <h3>If you like this</h3>
              <div className="shelf-row">
                {d.recommendations.map((m) => (
                  <MovieCard key={m.id} movie={m} />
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
            <a href={`https://www.themoviedb.org/movie/${movie.id}`} target="_blank" rel="noreferrer">
              TMDB page <ExternalIcon size={12} />
            </a>
          </p>
        </div>
      </div>
    </div>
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

/** Google-style: a row per service with how you can watch it, linking straight to the service. */
function WhereToWatch({ d }: { d: MovieDetail }) {
  const [all, setAll] = useState(false);
  const regionName = REGIONS.find((r) => r.code === d.region)?.name ?? d.region;
  const rows = offers(d.providers);
  const shown = all ? rows : rows.slice(0, 4);
  return (
    <section className="watch" aria-label="Where to watch">
      <h3>
        Where to watch <span className="muted">in {regionName}</span>
      </h3>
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
              Availability from{' '}
              <a href={d.providers?.link ?? 'https://www.justwatch.com'} target="_blank" rel="noreferrer">
                JustWatch
              </a>
              .
            </span>
          </p>
        </>
      ) : (
        <p className="muted">Not streaming, renting or selling in {regionName} right now. You can change the region in Settings.</p>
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
