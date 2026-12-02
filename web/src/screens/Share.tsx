import { useEffect, useRef, useState } from 'react';
import { saveLink } from '../data';

/** Pull the first http(s) URL out of share-target params (apps put it in url, text or title). */
export function sharedUrl(params: URLSearchParams): string | null {
  for (const key of ['url', 'text', 'title']) {
    const v = params.get(key);
    const m = v && /https?:\/\/[^\s<>"]+/i.exec(v);
    if (m) return m[0];
  }
  return null;
}

/** /share: landing page for the Android share target and the Mac bookmarklet. */
export function Share({ onDone }: { onDone: () => void }) {
  const [state, setState] = useState<'saving' | 'saved' | 'error'>('saving');
  const [msg, setMsg] = useState('');
  const started = useRef(false);
  const url = sharedUrl(new URLSearchParams(location.search));
  // Opened by the bookmarklet as a small popup: close it when done instead of navigating.
  const isPopup = !!window.opener;

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!url) {
      setState('error');
      setMsg('There was no link in what you shared.');
      return;
    }
    saveLink(url, 'share')
      .then(() => {
        setState('saved');
        setTimeout(() => (isPopup ? window.close() : onDone()), 1200);
      })
      .catch((e: Error) => {
        setState('error');
        setMsg(e.message);
      });
  }, [url, isPopup, onDone]);

  return (
    <main className="app">
      <div className="center-screen">
        <h1 className="wordmark" style={{ fontSize: 30 }}>
          {state === 'saving' && 'Saving…'}
          {state === 'saved' && 'Saved to your reading list'}
          {state === 'error' && 'Couldn’t save that'}
        </h1>
        {url && <p className="muted" style={{ wordBreak: 'break-all' }}>{url}</p>}
        {msg && <p className="error">{msg}</p>}
        {state !== 'saving' && (
          <button className="btn block" onClick={() => (isPopup ? window.close() : onDone())}>
            {isPopup ? 'Close' : 'Open reading list'}
          </button>
        )}
      </div>
    </main>
  );
}
