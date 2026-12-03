import { useState } from 'react';
import type { Article } from '@shared';
import { BiasChip } from './BiasChip';
import { BookmarkIcon, CheckIcon, SparkIcon } from './Icons';
import { RateButtons } from './RateButtons';

interface Props {
  article: Article;
  why?: string;
  challenge?: boolean;
  saved: boolean;
  /** Set when a stored copy exists: the card opens the reader instead of the original site. */
  onOpen?: () => void;
  onToggleSave: (a: Article, save: boolean) => Promise<void>;
  read?: boolean;
  onToggleRead?: (a: Article, read: boolean) => Promise<void>;
}

export function ArticleCard({ article: a, why, challenge, saved, onOpen, onToggleSave, read, onToggleRead }: Props) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setErr(null);
    try {
      await onToggleSave(a, !saved);
    } catch (e) {
      setErr((e as Error).message || 'Couldn’t save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`card${challenge ? ' challenge' : ''}${read ? ' is-read' : ''}`}>
      <div className="card-meta">
        {a.topic && <span className="topic">{a.topic}</span>}
        {a.topic && <span className="dot" aria-hidden="true" />}
        <span>{a.outlet}</span>
        <BiasChip bias={a.bias} />
      </div>
      <a
        className="card-link"
        href={onOpen ? `/read/${a.id}` : a.url}
        target={onOpen ? undefined : '_blank'}
        rel="noopener noreferrer"
        onClick={(e) => {
          if (!onOpen) return;
          e.preventDefault();
          onOpen();
        }}
      >
        <h3 className="card-title">{a.title}</h3>
        {a.dek && <p className="card-dek">{a.dek}</p>}
      </a>
      <div className="card-why-row">
        {why ? (
          <div className="card-why">
            <SparkIcon />
            <span>{why}</span>
          </div>
        ) : (
          <span />
        )}
        <RateButtons article={a} />
      </div>
      <div className="card-foot">
        <div className="flags">
          {a.minutes ? <span>{a.minutes} min read</span> : <span>{timeAgo(a.publishedAt)}</span>}
          {a.paywalled ? (
            <span className="chip note">Paywalled</span>
          ) : a.paywall === 'metered' ? (
            <span className="chip note" title="This outlet limits free articles">Metered</span>
          ) : null}
        </div>
        <div className="card-actions">
        {onToggleRead && (
          <button
            className="save-btn read-btn"
            aria-pressed={!!read}
            onClick={() => onToggleRead(a, !read).catch((e: Error) => setErr(e.message))}
            title={read ? 'Mark as unread' : 'Count this toward today’s goal'}
          >
            <CheckIcon /> {read ? 'Read' : 'Mark read'}
          </button>
        )}
        {a.paywalled ? (
          <button className="save-btn" disabled title="Paywalled articles can’t be saved">
            <BookmarkIcon /> Can’t save
          </button>
        ) : (
          <button className="save-btn" aria-pressed={saved} onClick={toggle} disabled={busy}>
            <BookmarkIcon /> {saved ? 'Saved' : 'Save'}
          </button>
        )}
        </div>
      </div>
      {err && <p className="error">{err}</p>}
    </article>
  );
}

function timeAgo(iso: string): string {
  const h = (Date.now() - Date.parse(iso)) / 3_600_000;
  if (!Number.isFinite(h)) return '';
  if (h < 1) return 'Just now';
  if (h < 24) return `${Math.round(h)}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
