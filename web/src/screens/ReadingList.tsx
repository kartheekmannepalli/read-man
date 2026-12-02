import { useState, type FormEvent } from 'react';
import type { SavedEntry } from '../hooks';
import { useSavedState } from '../saved-context';
import { retrySave, saveLink, unsaveArticle } from '../data';

const STATUS_LABEL: Record<SavedEntry['status'], string> = {
  pending: 'Saving…',
  ready: 'Ready',
  paywalled: 'Paywalled',
  failed: 'Couldn’t save',
};

interface Props {
  uid: string;
  onOpen: (articleId: string) => void;
}

export function ReadingList({ uid, onOpen }: Props) {
  const { saved, offline } = useSavedState();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const url = link.trim();
    if (!url) return;
    setBusy(true);
    setErr(null);
    try {
      await saveLink(/^https?:\/\//i.test(url) ? url : `https://${url}`);
      setLink('');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const items = saved.status === 'ready' ? saved.data : [];
  const unread = items.filter((s) => !s.readAt);
  const finished = items.filter((s) => s.readAt);

  return (
    <main className="app list">
      <header className="screen-header">
        <p className="eyebrow">Saved for later</p>
        <h1 className="screen-title">Reading list</h1>
      </header>

      <form className="paste" onSubmit={submit}>
        <label htmlFor="paste" className="visually-hidden">
          Paste a link to save
        </label>
        <input
          id="paste"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="Paste a link to save"
          value={link}
          onChange={(e) => setLink(e.target.value)}
        />
        <button className="btn primary" disabled={busy || !link.trim()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </form>
      {err && <p className="error">{err}</p>}

      {saved.status === 'loading' && <div className="skeleton" style={{ marginTop: 16 }} />}
      {saved.status === 'error' && <p className="error">{saved.error.message}</p>}
      {saved.status === 'ready' && items.length === 0 && (
        <div className="empty">
          <h2>Nothing saved yet</h2>
          <p>Tap Save on a pick in Today, or paste a link above.</p>
        </div>
      )}

      {unread.length > 0 && (
        <div className="section-label">
          <span>To read</span>
          <small>{unread.length}</small>
        </div>
      )}
      {unread.map((s) => (
        <Row key={s.id} s={s} uid={uid} onOpen={onOpen} offline={offline.has(s.id)} />
      ))}

      {finished.length > 0 && (
        <div className="section-label">
          <span>Finished</span>
          <small>{finished.length}</small>
        </div>
      )}
      {finished.map((s) => (
        <Row key={s.id} s={s} uid={uid} onOpen={onOpen} offline={offline.has(s.id)} />
      ))}
    </main>
  );
}

function Row({ s, uid, onOpen, offline }: { s: SavedEntry; uid: string; onOpen: (id: string) => void; offline: boolean }) {
  const title = s.title || hostOf(s.url);
  const ready = s.status === 'ready';
  const meta = [s.outlet || hostOf(s.url), s.minutes ? `${s.minutes} min` : null].filter(Boolean).join(' · ');
  return (
    <div className={`list-item${s.readAt ? ' done' : ''}`}>
      <div className="list-main">
        {ready ? (
          <button className="list-open" onClick={() => onOpen(s.id)}>
            <h3>{title}</h3>
          </button>
        ) : (
          <a href={s.url} target="_blank" rel="noopener noreferrer">
            <h3>{title}</h3>
          </a>
        )}
        <div className="list-meta">
          <span>{meta}</span>
          {ready && offline && <span className="offline-dot" title="Available offline">Offline</span>}
          {!ready && <span className={`chip ${s.status === 'pending' ? 'center' : 'note'}`}>{STATUS_LABEL[s.status]}</span>}
        </div>
        {s.error && s.status !== 'ready' && <p className="list-error">{s.error}</p>}
      </div>
      <div className="list-actions">
        {s.status === 'failed' && (
          <button className="btn-text" onClick={() => retrySave(uid, s.id)}>
            Retry
          </button>
        )}
        <button className="btn-text muted-btn" onClick={() => unsaveArticle(uid, s.id)} aria-label={`Remove ${title}`}>
          Remove
        </button>
      </div>
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
