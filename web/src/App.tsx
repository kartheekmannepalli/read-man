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

const PATHS: Record<Tab, string> = { today: '/', list: '/list', prefs: '/preferences' };
const tabFromPath = (p: string): Tab => (p.startsWith('/list') ? 'list' : p.startsWith('/preferences') ? 'prefs' : 'today');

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
  useApplyTheme(userDoc.status === 'ready' ? userDoc.data.prefs.theme : undefined);

  useEffect(() => {
    const onPop = () => setTab(tabFromPath(location.pathname));
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  const go = (t: Tab) => {
    if (t !== tab) history.pushState(null, '', PATHS[t]);
    setTab(t);
    scrollTo(0, 0);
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
  if (!onboarded) return <Onboarding uid={user.uid} initial={prefs} />;

  return (
    <>
      {tab === 'today' && <Today uid={user.uid} />}
      {tab === 'list' && <ReadingList uid={user.uid} />}
      {tab === 'prefs' && <Preferences user={user} prefs={prefs} />}
      <BottomNav tab={tab} onChange={go} />
    </>
  );
}
