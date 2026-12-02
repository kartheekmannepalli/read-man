import { useSaved } from '../hooks';
import { unsaveArticle } from '../data';

export function ReadingList({ uid }: { uid: string }) {
  const saved = useSaved(uid);
  return (
    <main className="app">
      <header className="screen-header">
        <p className="eyebrow">Saved for later</p>
        <h1 className="screen-title">Reading list</h1>
      </header>
      {saved.status === 'loading' && <div className="skeleton" />}
      {saved.status === 'error' && <p className="error">{saved.error.message}</p>}
      {saved.status === 'ready' && saved.data.length === 0 && (
        <div className="empty">
          <h2>Nothing saved yet</h2>
          <p>Tap Save on any pick in Today and it shows up here.</p>
        </div>
      )}
      {saved.status === 'ready' &&
        saved.data.map((s) => (
          <div className="list-item" key={s.id}>
            <a href={s.url} target="_blank" rel="noopener noreferrer">
              <h3>{s.title ?? s.url}</h3>
              <span className="muted" style={{ fontSize: 13 }}>
                {s.outlet}
              </span>
            </a>
            <button className="btn-text" onClick={() => unsaveArticle(uid, s.id)} aria-label={`Remove ${s.title ?? 'article'}`}>
              Remove
            </button>
          </div>
        ))}
    </main>
  );
}
