import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { SiteViewer } from '../components/SiteViewer';
import { RateButtons } from '../components/RateButtons';
import { openOnSite, takePendingFinish } from '../onsite';
import type { SavedEntry } from '../hooks';
import { useSavedState } from '../saved-context';
import { markRead, retrySave, saveLink, setArchived, unsaveArticle } from '../data';
import { exportMarkdown } from '../export';

const STATUS_LABEL: Record<SavedEntry['status'], string> = {
  pending: 'Saving…',
  ready: 'Ready',
  external: 'Read on site',
  blocked: 'Read on site',
  paywalled: 'Paywalled',
  failed: 'Couldn’t save',
};
/** Saved, but read on the outlet's own site (meter, login, or the site blocks readers). */
const ON_SITE = new Set<SavedEntry['status']>(['external', 'blocked', 'paywalled']);

type View = 'unread' | 'finished' | 'archived';
const VIEWS: { id: View; label: string }[] = [
  { id: 'unread', label: 'To read' },
  { id: 'finished', label: 'Finished' },
  { id: 'archived', label: 'Archived' },
];

interface Props {
  uid: string;
  onOpen: (articleId: string) => void;
}

function viewOf(s: SavedEntry): View {
  if (s.archivedAt) return 'archived';
  return s.readAt ? 'finished' : 'unread';
}

/** Lower-case text a search can match: title, outlet, link, excerpt, highlights and notes. */
function haystack(s: SavedEntry): string {
  return [s.title, s.outlet, s.url, s.excerpt, ...(s.highlights ?? []).flatMap((h) => [h.text, h.note])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function ReadingList({ uid, onOpen }: Props) {
  const { saved, offline } = useSavedState();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [view, setView] = useState<View>('unread');
  const [q, setQ] = useState('');
  const [viewing, setViewing] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  // Back from reading an article in the app's browser view: offer to mark it finished.
  const [askFinish, setAskFinish] = useState<string | null>(() => takePendingFinish());
  useEffect(() => {
    const onShow = () => {
      const id = takePendingFinish();
      if (id) setAskFinish(id);
    };
    addEventListener('pageshow', onShow);
    return () => removeEventListener('pageshow', onShow);
  }, []);

  async function openSite(s: SavedEntry) {
    setOpening(s.id);
    try {
      await openOnSite(s.id, s.url, () => setViewing(s.id));
    } finally {
      setOpening(null);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const url = link.trim();
    if (!url) return;
    setBusy(true);
    setErr(null);
    setNote(null);
    try {
      const r = await saveLink(/^https?:\/\//i.test(url) ? url : `https://${url}`);
      setLink('');
      setView('unread');
      if (r.queued) setNote('You’re offline. The link is saved on this device and goes to your list when you’re back online.');
      else if (r.status === 'ready') setNote('That one’s already in your list.');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const items = useMemo(() => (saved.status === 'ready' ? saved.data : []), [saved]);
  const counts = useMemo(() => {
    const c: Record<View, number> = { unread: 0, finished: 0, archived: 0 };
    for (const s of items) c[viewOf(s)]++;
    return c;
  }, [items]);
  const query = q.trim().toLowerCase();
  // A search looks across all three views, so nothing hides behind the wrong tab.
  const shown = query
    ? items.filter((s) => query.split(/\s+/).every((w) => haystack(s).includes(w)))
    : items.filter((s) => viewOf(s) === view);
  const withHighlights = items.filter((s) => s.highlights?.length);
  const viewed = viewing ? items.find((s) => s.id === viewing) : undefined;
  const asked = askFinish ? items.find((s) => s.id === askFinish && !s.readAt) : undefined;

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
      {note && <p className="field-hint">{note}</p>}
      {asked && (
        <div className="finish-prompt" role="status">
          <span>Done with “{asked.title || hostOf(asked.url)}”?</span>
          <button
            className="btn-text"
            onClick={() => {
              markRead(uid, asked.id, true, { saved: true });
              setAskFinish(null);
            }}
          >
            Mark finished
          </button>
          <button className="btn-text muted-btn" onClick={() => setAskFinish(null)}>
            Not yet
          </button>
        </div>
      )}
      {viewed && (
        <SiteViewer
          url={viewed.url}
          title={viewed.title || hostOf(viewed.url)}
          outlet={viewed.outlet || hostOf(viewed.url)}
          finished={!!viewed.readAt}
          onToggleFinished={() => markRead(uid, viewed.id, !viewed.readAt, { saved: true })}
          onClose={() => setViewing(null)}
        />
      )}

      {saved.status === 'loading' && <div className="skeleton" style={{ marginTop: 16 }} />}
      {saved.status === 'error' && <p className="error">{saved.error.message}</p>}
      {saved.status === 'ready' && items.length === 0 && (
        <div className="empty">
          <h2>Nothing saved yet</h2>
          <p>Tap Save on a pick in Today, paste a link above, or share a page to Read Man from another app.</p>
        </div>
      )}

      {items.length > 0 && (
        <div className="list-tools">
          <label htmlFor="search" className="visually-hidden">
            Search your reading list
          </label>
          <input
            id="search"
            className="search"
            type="search"
            placeholder="Search titles, outlets, highlights"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {!query && (
            <div className="segmented" role="radiogroup" aria-label="Show">
              {VIEWS.map((v) => (
                <button key={v.id} role="radio" className="opt" aria-checked={view === v.id} onClick={() => setView(v.id)}>
                  {v.label} <span className="count">{counts[v.id]}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {query && <p className="field-hint">{shown.length === 1 ? '1 match' : `${shown.length} matches`}</p>}
      {items.length > 0 && !query && shown.length === 0 && (
        <p className="muted" style={{ marginTop: 20 }}>
          {view === 'unread' ? 'All caught up.' : view === 'finished' ? 'Nothing finished yet.' : 'Nothing archived.'}
        </p>
      )}
      <div className="list">
        {shown.map((s) => (
          <Row key={s.id} s={s} uid={uid} onOpen={onOpen} offline={offline.has(s.id)} onOpenSite={openSite} opening={opening === s.id} />
        ))}
      </div>

      {items.length > 0 && !query && (
        <div style={{ marginTop: 28 }}>
          <button className="btn-text" onClick={() => exportMarkdown(items)}>
            {withHighlights.length ? 'Export reading list and highlights' : 'Export reading list'} (Markdown)
          </button>
        </div>
      )}
    </main>
  );
}

function Row({
  s,
  uid,
  onOpen,
  offline,
  onOpenSite,
  opening,
}: {
  s: SavedEntry;
  uid: string;
  onOpen: (id: string) => void;
  offline: boolean;
  onOpenSite: (s: SavedEntry) => void;
  opening: boolean;
}) {
  const title = s.title || hostOf(s.url);
  const ready = s.status === 'ready';
  const progress = !s.readAt && s.progress && s.progress > 0.02 ? s.progress : 0;
  const left = progress && s.minutes ? Math.max(1, Math.round(s.minutes * (1 - progress))) : null;
  const meta = [s.outlet || hostOf(s.url), left ? `${left} min left` : s.minutes ? `${s.minutes} min` : null]
    .filter(Boolean)
    .join(' · ');
  const nHigh = s.highlights?.length ?? 0;
  const onSite = ON_SITE.has(s.status);
  return (
    <div className={`list-item${s.readAt ? ' done' : ''}`}>
      <div className="list-main">
        {ready ? (
          <button className="list-open" onClick={() => onOpen(s.id)}>
            <h3>{title}</h3>
          </button>
        ) : onSite ? (
          <button className="list-open" onClick={() => onOpenSite(s)}>
            <h3>{title}</h3>
          </button>
        ) : (
          <a href={s.url} target="_blank" rel="noopener noreferrer">
            <h3>{title}</h3>
          </a>
        )}
        <div className="list-meta">
          <span>{meta}</span>
          {nHigh > 0 && <span>{nHigh === 1 ? '1 highlight' : `${nHigh} highlights`}</span>}
          {ready && offline && <span className="offline-dot" title="Available offline">Offline</span>}
          {ready && !offline && <span className="muted">Saving for offline…</span>}
          {!ready && <span className={`chip ${s.status === 'pending' ? 'center' : 'note'}`}>{STATUS_LABEL[s.status]}</span>}
        </div>
        {onSite && s.excerpt && <p className="list-excerpt">{s.excerpt}</p>}
        {progress > 0 && (
          <div className="progress" role="progressbar" aria-label="Read so far" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
        {s.error && s.status !== 'ready' && <p className="list-error">{s.error}</p>}
        {s.status !== 'pending' && s.status !== 'failed' && <RateButtons article={{ id: s.id, title: s.title, dek: s.excerpt }} />}
        {onSite && (
          <div className="list-onsite">
            <button className="btn-text" onClick={() => onOpenSite(s)} disabled={opening}>
              {opening ? 'Opening…' : 'Read'}
            </button>
            <button className="btn-text muted-btn" onClick={() => markRead(uid, s.id, !s.readAt, { saved: true })}>
              {s.readAt ? 'Mark unread' : 'Mark finished'}
            </button>
          </div>
        )}
      </div>
      <div className="list-actions">
        {(s.status === 'failed' || s.status === 'blocked' || s.status === 'paywalled') && (
          <button className="btn-text" onClick={() => retrySave(uid, s.id)}>
            Retry
          </button>
        )}
        <button className="btn-text muted-btn" onClick={() => setArchived(uid, s.id, !s.archivedAt)} aria-label={`${s.archivedAt ? 'Unarchive' : 'Archive'} ${title}`}>
          {s.archivedAt ? 'Unarchive' : 'Archive'}
        </button>
        <button
          className="btn-text muted-btn"
          onClick={() => {
            if (nHigh === 0 || confirm(`Delete “${title}” and its ${nHigh === 1 ? 'highlight' : `${nHigh} highlights`}?`)) unsaveArticle(uid, s.id);
          }}
          aria-label={`Delete ${title}`}
        >
          Delete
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
