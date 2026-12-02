import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { flushOutbox } from './data';
import { useSaved, type Loadable, type SavedEntry } from './hooks';
import { useOfflineSync } from './offline';

interface SavedState {
  saved: Loadable<SavedEntry[]>;
  /** Ids whose body and images are in IndexedDB. */
  offline: Set<string>;
}

const Ctx = createContext<SavedState>({ saved: { status: 'loading' }, offline: new Set() });

/** One listener on users/{uid}/saved for the whole app, plus the offline sync that follows it. */
export function SavedProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const saved = useSaved(uid);
  const offline = useOfflineSync(saved.status === 'ready' ? saved.data : null);
  // Send links saved or shared while offline, now and whenever the connection returns.
  useEffect(() => {
    const go = () => void flushOutbox().catch(() => {});
    go();
    addEventListener('online', go);
    return () => removeEventListener('online', go);
  }, [uid]);
  return <Ctx.Provider value={{ saved, offline }}>{children}</Ctx.Provider>;
}

export const useSavedState = () => useContext(Ctx);
