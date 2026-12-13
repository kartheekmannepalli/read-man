import { useEffect } from 'react';
import { MOCK } from '../api';
import { CARD_SIZES, REGIONS, setPrefs, usePrefs, type Theme } from '../prefs';
import { CloseIcon } from './Icons';

export function Settings({ user, onClose }: { user: { name: string | null; email: string | null }; onClose: () => void }) {
  const prefs = usePrefs();
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onClose]);

  return (
    <div className="sheet-layer" onClick={onClose}>
      <div className="sheet small" role="dialog" aria-modal="true" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn sheet-close" onClick={onClose} aria-label="Close">
          <CloseIcon />
        </button>
        <div className="sheet-body">
          <h2>Settings</h2>
          <p className="muted">{user.name ?? user.email ?? 'Signed in'}</p>

          <div className="setting">
            <span className="label">Theme</span>
            <div className="segmented">
              {(['system', 'dark', 'light'] as Theme[]).map((t) => (
                <button key={t} className={prefs.theme === t ? 'is-on' : ''} onClick={() => setPrefs({ theme: t })}>
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="setting">
            <span className="label">Poster size</span>
            <div className="segmented">
              {CARD_SIZES.map((c) => (
                <button key={c} className={prefs.cards === c ? 'is-on' : ''} onClick={() => setPrefs({ cards: c })}>
                  {c[0].toUpperCase() + c.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <label className="setting">
            <span className="label">Where to watch — country</span>
            <select className="select" value={prefs.region} onChange={(e) => setPrefs({ region: e.target.value })}>
              {REGIONS.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>

          {!MOCK && (
            <button
              className="btn ghost wide"
              onClick={async () => {
                const { signOut } = await import('../firebase');
                await signOut();
                onClose();
              }}
            >
              Sign out
            </button>
          )}

          <p className="credit small">
            Movie data from <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">TMDB</a>. This product uses the TMDB API but is not
            endorsed or certified by TMDB. IMDb, Rotten Tomatoes and Metacritic scores via{' '}
            <a href="https://www.omdbapi.com" target="_blank" rel="noreferrer">OMDb</a>. Streaming availability by JustWatch.
          </p>
        </div>
      </div>
    </div>
  );
}
