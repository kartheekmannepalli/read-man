import { useState, type CSSProperties } from 'react';
import { titleKey, type MovieSummary, type WatchItem } from '../types';
import { img } from '../api';
import { languageName } from '../languages';
import { useListTarget, useWatchlist } from '../watchlist';
import { CheckIcon, EyeIcon, PlayIcon, PlusIcon, StarIcon } from './Icons';

export function PosterImage({ path, title, size = 'w342' }: { path: string | null; title: string; size?: 'w185' | 'w342' | 'w500' }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const src = img(path, size);
  if (!src || failed) {
    return (
      <div className="poster-fallback" aria-hidden>
        <span>{title}</span>
      </div>
    );
  }
  return (
    <img
      className={`poster-img${loaded ? ' is-loaded' : ''}`}
      src={src}
      srcSet={size === 'w342' ? `${img(path, 'w185')} 185w, ${src} 342w, ${img(path, 'w500')} 500w` : undefined}
      sizes="(max-width: 600px) 34vw, 180px"
      alt=""
      loading="lazy"
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
    />
  );
}

/** A poster tile for a search result or a saved movie. */
export function MovieCard({ movie, style, note }: { movie: MovieSummary | WatchItem; style?: CSSProperties; note?: string }) {
  const { find, add, open, toggleWatched } = useWatchlist();
  const target = useListTarget();
  const saved = find(movie);
  const lang = languageName(movie.language);
  return (
    <article className="card" style={style}>
      <button className="card-hit" onClick={() => open(movie, saved?.list ?? target)} aria-label={`${movie.title}${movie.year ? `, ${movie.year}` : ''}`}>
        <div className={`poster${saved?.status === 'watched' ? ' is-watched' : ''}`}>
          <PosterImage path={movie.poster} title={movie.title} />
          {movie.rating > 0 && (
            <span className="badge badge-rating">
              <StarIcon size={11} filled /> {movie.rating.toFixed(1)}
            </span>
          )}
          {lang && <span className="badge badge-lang">{lang}</span>}
          {movie.media === 'tv' && <span className="badge badge-series">Series</span>}
          {/* Once I've started or finished it, the verdict matters less than my status (and they'd collide on narrow cards). */}
          {saved?.status === 'want' && saved.ratings && saved.ratings.verdict !== 'unknown' && (
            <span className={`verdict-pill v-${saved.ratings.verdict}`} title={saved.ratings.verdictLabel}>
              {saved.ratings.verdictLabel}
            </span>
          )}
          {saved?.status === 'watching' && (
            <span className="watched-mark is-watching">
              <PlayIcon size={11} /> <span className="mark-text">Watching</span>
            </span>
          )}
          {saved?.status === 'watched' && (
            <span className="watched-mark">
              {saved.myRating ? (
                <>
                  <StarIcon size={12} filled /> {saved.myRating}/5
                </>
              ) : (
                <>
                  <EyeIcon size={14} /> <span className="mark-text">Watched</span>
                </>
              )}
            </span>
          )}
        </div>
        <div className="card-meta">
          <span className="card-title">{movie.title}</span>
          <span className="card-sub">
            {movie.year ?? 'TBA'}
            {saved?.ratings?.imdb != null && <span className="mini-score imdb">IMDb {saved.ratings.imdb.toFixed(1)}</span>}
            {saved?.ratings?.rottenTomatoes != null && <span className="mini-score rt">🍅 {saved.ratings.rottenTomatoes}%</span>}
          </span>
          {note && <span className="card-note">{note}</span>}
        </div>
      </button>
      <button
        className={`quick${saved ? ' is-saved' : ''}`}
        aria-label={saved ? (saved.status === 'watched' ? 'Mark unwatched' : 'Mark watched') : `Add ${movie.title} to ${target === 'kids' ? 'the Kids list' : 'watchlist'}`}
        title={saved ? (saved.status === 'watched' ? 'Watched' : 'In watchlist — tap to mark watched') : target === 'kids' ? 'Add to Kids list' : 'Add to watchlist'}
        onClick={(e) => {
          e.stopPropagation();
          if (saved) toggleWatched(titleKey(movie));
          else add(movie as MovieSummary, { list: target });
        }}
      >
        {saved ? <CheckIcon size={16} /> : <PlusIcon size={16} />}
      </button>
    </article>
  );
}

export function CardSkeleton() {
  return (
    <div className="card" aria-hidden>
      <div className="poster skeleton" />
      <div className="card-meta">
        <span className="skeleton skeleton-line" />
        <span className="skeleton skeleton-line short" />
      </div>
    </div>
  );
}

export function Shelf({
  title,
  hint,
  movies,
  loading,
  onMore,
  accent,
  noteFor,
  action,
}: {
  title: string;
  hint?: string;
  movies: (MovieSummary | WatchItem)[];
  loading?: boolean;
  onMore?: () => void;
  accent?: number;
  noteFor?: (m: MovieSummary | WatchItem) => string | undefined;
  /** An extra header button, e.g. "Rate more". */
  action?: { label: string; onClick: () => void };
}) {
  return (
    <section className="shelf" style={accent === undefined ? undefined : ({ '--hue': accent } as CSSProperties)}>
      <header className="shelf-head">
        <h2>
          {accent !== undefined && <span className="dot" />}
          {title}
          {hint && <span className="shelf-hint">{hint}</span>}
        </h2>
        <span className="shelf-actions">
          {action && (
            <button className="link" onClick={action.onClick}>
              {action.label}
            </button>
          )}
          {onMore && (
            <button className="link" onClick={onMore}>
              See all
            </button>
          )}
        </span>
      </header>
      <div className="shelf-row">
        {loading ? Array.from({ length: 8 }, (_, i) => <CardSkeleton key={i} />) : movies.map((m) => <MovieCard key={titleKey(m)} movie={m} note={noteFor?.(m)} />)}
      </div>
    </section>
  );
}
