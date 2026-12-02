import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { useAuthUser, useUserDoc } from './hooks';
import { useApplyTheme } from './theme';
import { BottomNav, type Tab } from './components/BottomNav';
import { SignIn } from './screens/SignIn';
import { Locked } from './screens/Locked';
import { Onboarding } from './screens/Onboarding';
import { Today } from './screens/Today';
import { ReadingList } from './screens/ReadingList';
import { Preferences } from './screens/Preferences';
import { Reader } from './screens/Reader';
import { SavedProvider } from './saved-context';
import { Share } from './screens/Share';

const PATHS: Record<Tab, string> = { today: '/', list: '/list', prefs: '/preferences' };
const tabFromPath = (p: string): Tab =>
  p.startsWith('/list') || p.startsWith('/read/') ? 'list' : p.startsWith('/preferences') ? 'prefs' : 'today';
const readerFromPath = (p: string): string | null => /^\/read\/([0-9a-f]{40})$/.exec(p)?.[1] ?? null;

function Splash() {
  return (
    <main className="app">
      <div className="center-screen" aria-busy="true">
        <h1 className="wordmark">Morning Read</h1>
      </div>
    </main>
  );
}

export function App() {
  const auth = useAuthUser();
  if (auth.status === 'loading') return <Splash />;
  if (auth.status === 'error')
    return (
      <main className="app">
        <p className="error">{auth.error.message}</p>
      </main>
    );
  if (!auth.data) return <SignIn />;
  return <SignedIn user={auth.data} />;
}

function SignedIn({ user }: { user: User }) {
  const userDoc = useUserDoc(user.uid);
  const [tab, setTab] = useState<Tab>(() => tabFromPath(location.pathname));
  // Bumped after leaving /share so the component re-renders off the new path.
  const [, setShareDone] = useState(0);
  const [reading, setReading] = useState<string | null>(() => readerFromPath(location.pathname));
  useApplyTheme(userDoc.status === 'ready' ? userDoc.data.prefs.theme : undefined);

  useEffect(() => {
    const onPop = () => {
      setTab(tabFromPath(location.pathname));
      setReading(readerFromPath(location.pathname));
    };
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  const go = (t: Tab) => {
    if (t !== tab || reading) history.pushState(null, '', PATHS[t]);
    setTab(t);
    setReading(null);
    scrollTo(0, 0);
  };
  const openReader = (id: string) => {
    history.pushState({ reader: true }, '', `/read/${id}`);
    setReading(id);
    scrollTo(0, 0);
  };
  const closeReader = () => {
    // Opened from inside the app: go back so the list keeps its place. Deep link: swap the URL.
    if ((history.state as { reader?: boolean } | null)?.reader) history.back();
    else {
      history.replaceState(null, '', PATHS[tab]);
      setReading(null);
    }
  };

  if (userDoc.status === 'loading') return <Splash />;
  if (userDoc.status === 'error') {
    if ((userDoc.error as { code?: string }).code === 'permission-denied') return <Locked user={user} />;
    return (
      <main className="app">
        <p className="error">{userDoc.error.message}</p>
      </main>
    );
  }
  const { prefs, onboarded } = userDoc.data;
  if (location.pathname === '/share')
    return (
      <Share
        onDone={() => {
          history.replaceState(null, '', PATHS.list);
          setTab('list');
          setReading(null);
          setShareDone((n) => n + 1);
        }}
      />
    );
  if (!onboarded) return <Onboarding uid={user.uid} initial={prefs} />;

  return (
    <SavedProvider uid={user.uid}>
      {reading ? (
        <Reader uid={user.uid} articleId={reading} prefs={prefs} onBack={closeReader} />
      ) : (
        <div className="has-nav">
          {tab === 'today' && <Today uid={user.uid} onOpen={openReader} />}
          {tab === 'list' && <ReadingList uid={user.uid} onOpen={openReader} />}
          {tab === 'prefs' && <Preferences user={user} prefs={prefs} />}
          <BottomNav tab={tab} onChange={go} />
        </div>
      )}
    </SavedProvider>
  );
}
