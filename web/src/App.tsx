import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { MOCK, setTokenSource } from './api';
import { firestoreStore, localStore, type Store } from './store';
import { titleKey, type ListId, type MovieSummary, type PersonSummary, type WatchItem } from './types';
import { ListTarget, WatchlistProvider, useWatchlist } from './watchlist';
import { Discover } from './screens/Discover';
import { Watchlist } from './screens/Watchlist';
import { MovieSheet } from './components/MovieSheet';
import { PersonSheet } from './components/PersonSheet';
import { Settings } from './components/Settings';
import { CARD_SIZES, setPrefs, usePrefs, type CardSize } from './prefs';
import { CardSizeIcon, CompassIcon, ListIcon, SearchIcon, SettingsIcon } from './components/Icons';

type Tab = 'list' | 'discover';
interface User {
  uid: string;
  name: string | null;
  email: string | null;
  photo: string | null;
}
type Session = { state: 'loading' } | { state: 'signedOut' } | { state: 'ready'; user: User; store: Store };

type Page = { kind: 'title'; movie: MovieSummary | WatchItem; list: ListId } | { kind: 'person'; person: Pick<PersonSummary, 'id' | 'name' | 'profile'> };
/** Deeper hops replace the top page instead of growing history without end. */
const MAX_PAGES = 30;

const tabFromPath = (): Tab => (location.pathname.startsWith('/discover') ? 'discover' : 'list');

function useSession(): Session {
  const [s, setS] = useState<Session>(() => (MOCK ? { state: 'ready', user: { uid: 'mock', name: 'Demo', email: null, photo: null }, store: localStore() } : { state: 'loading' }));
  useEffect(() => {
    if (MOCK) return;
    let cancelled = false;
    let unsub = () => {};
    void import('./firebase').then(async ({ firebase }) => {
      const { onAuthStateChanged } = await import('firebase/auth');
      const { auth } = firebase();
      setTokenSource(async () => (auth.currentUser ? auth.currentUser.getIdToken() : null));
      unsub = onAuthStateChanged(auth, async (u) => {
        if (cancelled) return;
        if (!u) return setS({ state: 'signedOut' });
        const store = await firestoreStore(u.uid);
        if (!cancelled) setS({ state: 'ready', user: { uid: u.uid, name: u.displayName, email: u.email, photo: u.photoURL }, store });
      });
    });
    return () => ((cancelled = true), unsub());
  }, []);
  return s;
}

export function App() {
  const session = useSession();
  // Open pages (a movie or series, or a person), newest last. Each is a history entry, so Android's
  // back button (and browser back) returns to the previous page: from a movie to the actor you came from.
  const [stack, setStack] = useState<Page[]>([]);
  const depth = useRef(0);
  const push = useCallback((page: Page) => {
    if (depth.current >= MAX_PAGES) {
      history.replaceState({ ...history.state, sheet: depth.current }, '');
      setStack((s) => [...s.slice(0, -1), page]);
      return;
    }
    depth.current += 1;
    history.pushState({ ...history.state, sheet: depth.current }, '');
    setStack((s) => [...s.slice(0, depth.current - 1), page]);
  }, []);
  const open = useCallback((m: MovieSummary | WatchItem, list: ListId = 'mine') => push({ kind: 'title', movie: m, list }), [push]);
  const openPerson = useCallback((p: Pick<PersonSummary, 'id' | 'name' | 'profile'>) => push({ kind: 'person', person: p }), [push]);
  /** Back one page. */
  const back = useCallback(() => {
    if (depth.current > 0 && history.state?.sheet) history.back();
    else (depth.current = 0), setStack([]);
  }, []);
  /** Close every page at once. */
  const closeAll = useCallback(() => {
    if (depth.current > 0 && history.state?.sheet) history.go(-depth.current);
    else (depth.current = 0), setStack([]);
  }, []);
  useEffect(() => {
    // history.state survives reloads; a fresh page never starts with a sheet open.
    if (history.state?.sheet) history.replaceState({ ...history.state, sheet: undefined }, '');
    const on = (e: PopStateEvent) => {
      const d = typeof e.state?.sheet === 'number' ? e.state.sheet : 0;
      depth.current = d;
      setStack((s) => s.slice(0, d));
    };
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const top = stack[stack.length - 1];

  if (session.state === 'loading') return <div className="boot" aria-busy />;
  if (session.state === 'signedOut') return <SignIn />;

  return (
    <WatchlistProvider store={session.store} onOpen={open} onOpenPerson={openPerson}>
      <Shell user={session.user} />
      {top?.kind === 'title' && (
        // Adds from the sheet go to the list it was opened from.
        <ListTarget value={top.list}>
          <MovieSheet key={`${stack.length}:${titleKey(top.movie)}`} movie={top.movie} onBack={back} onClose={closeAll} canGoBack={stack.length > 1} />
        </ListTarget>
      )}
      {top?.kind === 'person' && <PersonSheet key={`${stack.length}:p${top.person.id}`} person={top.person} onBack={back} onClose={closeAll} canGoBack={stack.length > 1} />}
    </WatchlistProvider>
  );
}

function Shell({ user }: { user: User }) {
  const [tab, setTab] = useState<Tab>(tabFromPath);
  const [focusSearch, setFocusSearch] = useState(0);
  const [settings, setSettings] = useState(false);
  const { items, error, toasts } = useWatchlist();

  useEffect(() => {
    const on = () => setTab(tabFromPath());
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);

  const go = useCallback((t: Tab, focus = false) => {
    const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
    const apply = () => {
      if (tabFromPath() !== t) history.pushState(null, '', t === 'discover' ? '/discover' : '/');
      setTab(t);
      if (focus) setFocusSearch((n) => n + 1);
      window.scrollTo({ top: 0 });
    };
    if (doc.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(apply);
    else apply();
  }, []);

  const locked = error && /permission|insufficient/i.test(error.message);
  const want = items?.filter((i) => i.status === 'want').length ?? 0;

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => go('list')} aria-label="Reelist home">
          <span className="brand-mark" aria-hidden>
            ▶
          </span>
          Reelist
        </button>
        <nav className="tabs" aria-label="Main">
          <button className={tab === 'list' ? 'is-on' : ''} onClick={() => go('list')} aria-current={tab === 'list' ? 'page' : undefined}>
            <ListIcon size={18} /> Watchlist {want > 0 && <span className="count">{want}</span>}
          </button>
          <button className={tab === 'discover' ? 'is-on' : ''} onClick={() => go('discover')} aria-current={tab === 'discover' ? 'page' : undefined}>
            <CompassIcon size={18} /> Discover
          </button>
        </nav>
        <div className="topbar-actions">
          <CardSizeButton />
          {tab === 'list' && (
            <button className="icon-btn" onClick={() => go('discover', true)} aria-label="Search movies">
              <SearchIcon />
            </button>
          )}
          <button className="avatar" onClick={() => setSettings(true)} aria-label="Settings">
            {user.photo ? <img src={user.photo} alt="" referrerPolicy="no-referrer" /> : <SettingsIcon size={18} />}
          </button>
        </div>
      </header>

      <main>
        {locked ? (
          <div className="screen">
            <div className="empty big">
              <p>This app is private.</p>
              <p className="muted">
                Signed in as {user.email ?? user.uid}. To use this account, set its UID with <code>npm run configure -- --owner {user.uid}</code> and redeploy the rules.
              </p>
            </div>
          </div>
        ) : tab === 'list' ? (
          <Watchlist onDiscover={() => go('discover', true)} />
        ) : (
          <Discover focusSignal={focusSearch} />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Main">
        <button className={tab === 'list' ? 'is-on' : ''} onClick={() => go('list')}>
          <ListIcon />
          <span>Watchlist</span>
        </button>
        <button className="fab" onClick={() => go('discover', true)} aria-label="Search movies">
          <SearchIcon size={22} />
        </button>
        <button className={tab === 'discover' ? 'is-on' : ''} onClick={() => go('discover')}>
          <CompassIcon />
          <span>Discover</span>
        </button>
      </nav>

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <span>{t.text}</span>
            {t.undo && (
              <button className="link" onClick={t.undo}>
                Undo
              </button>
            )}
          </div>
        ))}
      </div>

      {settings && <Settings user={user} onClose={() => setSettings(false)} />}
    </div>
  );
}

function SignIn() {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A failed sign-in redirect comes back to this screen: say why instead of offering the same loop.
  useEffect(() => {
    let live = true;
    void import('./firebase').then(({ redirectError }) => redirectError()).then((m) => live && m && setErr(m));
    return () => void (live = false);
  }, []);
  return (
    <div className="signin">
      <div className="signin-posters" aria-hidden>
        {Array.from({ length: 18 }, (_, i) => (
          <span key={i} style={{ '--i': i } as CSSProperties} />
        ))}
      </div>
      <div className="signin-card">
        <span className="brand-mark big" aria-hidden>
          ▶
        </span>
        <h1>Reelist</h1>
        <p>Your watchlist for Indian and English cinema, sorted by genre and rated before you press play.</p>
        <button
          className="btn primary wide"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            try {
              const { signInWithGoogle } = await import('./firebase');
              await signInWithGoogle();
            } catch (e) {
              const { describeAuthError } = await import('./firebase');
              setErr(describeAuthError(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Signing in…' : 'Continue with Google'}
        </button>
        {err && <p className="error-note">{err}</p>}
      </div>
    </div>
  );
}

const SIZE_LABEL: Record<CardSize, string> = { large: 'Large', medium: 'Medium', small: 'Small' };
const SIZE_CELLS: Record<CardSize, number> = { large: 2, medium: 3, small: 4 };

/** Cycles poster size: large → medium → small. The icon shows the current size. */
function CardSizeButton() {
  const { cards } = usePrefs();
  const next = CARD_SIZES[(CARD_SIZES.indexOf(cards) + 1) % CARD_SIZES.length];
  return (
    <button
      className="icon-btn"
      onClick={() => setPrefs({ cards: next })}
      aria-label={`Poster size: ${SIZE_LABEL[cards]}. Switch to ${SIZE_LABEL[next]}`}
      title={`Poster size: ${SIZE_LABEL[cards]}`}
    >
      <CardSizeIcon cells={SIZE_CELLS[cards]} />
    </button>
  );
}
