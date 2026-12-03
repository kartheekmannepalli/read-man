import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { firebase } from './firebase';
import type { Rating } from './data';
import { flushOutbox } from './data';
import { useSaved, type Loadable, type SavedEntry } from './hooks';
import { useOfflineSync } from './offline';

interface SavedState {
  saved: Loadable<SavedEntry[]>;
  /** Ids whose body and images are in IndexedDB. */
  offline: Set<string>;
  /** Your thumbs up / down by article id. */
  ratings: Map<string, Rating>;
  uid: string;
}

const Ctx = createContext<SavedState>({ saved: { status: 'loading' }, offline: new Set(), ratings: new Map(), uid: '' });

function useRatings(uid: string): Map<string, Rating> {
  const [m, setM] = useState<Map<string, Rating>>(new Map());
  useEffect(() => {
    let unsub = () => {};
    firebase().then(({ db }) => {
      unsub = onSnapshot(collection(db, 'users', uid, 'ratings'), (snap) =>
        setM(new Map(snap.docs.map((d) => [d.id, d.get('r') as Rating]))),
      );
    });
    return () => unsub();
  }, [uid]);
  return m;
}

/** One listener on users/{uid}/saved for the whole app, plus the offline sync that follows it. */
export function SavedProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const saved = useSaved(uid);
  const offline = useOfflineSync(saved.status === 'ready' ? saved.data : null);
  const ratings = useRatings(uid);
  // Send links saved or shared while offline, now and whenever the connection returns.
  useEffect(() => {
    const go = () => void flushOutbox().catch(() => {});
    go();
    addEventListener('online', go);
    return () => removeEventListener('online', go);
  }, [uid]);
  return <Ctx.Provider value={{ saved, offline, ratings, uid }}>{children}</Ctx.Provider>;
}

export const useSavedState = () => useContext(Ctx);
