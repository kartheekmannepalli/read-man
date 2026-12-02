import { useEffect, useState } from 'react';

/**
 * Full-screen sheet that shows the article's own page inside Read Man.
 * It runs in your browser with the site's normal rules (its meter, its login);
 * nothing is copied. The sandbox keeps the page from navigating Read Man away.
 */
export function SiteViewer({
  url,
  title,
  outlet,
  finished,
  onToggleFinished,
  onClose,
}: {
  url: string;
  title: string;
  outlet: string;
  finished: boolean;
  onToggleFinished: () => void;
  onClose: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    document.documentElement.style.overflow = 'hidden';
    return () => {
      removeEventListener('keydown', esc);
      document.documentElement.style.overflow = '';
    };
  }, [onClose]);

  return (
    <div className="site-viewer" role="dialog" aria-modal="true" aria-label={title}>
      <header className="site-bar">
        <button className="tool" onClick={onClose} aria-label="Close and go back to your list">
          ✕
        </button>
        <div className="site-title">
          <strong>{title}</strong>
          <span>{outlet}</span>
        </div>
        <button className={`btn-text${finished ? ' muted-btn' : ''}`} onClick={onToggleFinished}>
          {finished ? 'Finished ✓' : 'Mark finished'}
        </button>
        <a className="tool" href={url} target="_blank" rel="noopener noreferrer" aria-label="Open in your browser" title="Open in your browser">
          ↗
        </a>
      </header>
      {!loaded && <div className="site-loading">Loading {outlet}…</div>}
      <iframe
        src={url}
        title={title}
        onLoad={() => setLoaded(true)}
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
      />
      <p className="site-hint">Page blank? Some sites won’t show inside other apps. Use ↗ to open it in your browser.</p>
    </div>
  );
}
