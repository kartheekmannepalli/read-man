import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  type FirestoreError,
} from 'firebase/firestore';
import { DEFAULT_PREFS, type Article, type Edition, type Prefs, type SavedItem, type UserDoc } from '@shared';
import { firebase } from './firebase';

export type Loadable<T> = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T };

export function useAuthUser(): Loadable<User | null> {
  const [state, setState] = useState<Loadable<User | null>>({ status: 'loading' });
  useEffect(() => {
    let unsub = () => {};
    firebase()
      .then(({ auth }) => {
        unsub = onAuthStateChanged(auth, (u) => setState({ status: 'ready', data: u }));
      })
      .catch((error: Error) => setState({ status: 'error', error }));
    return () => unsub();
  }, []);
  return state;
}

export interface UserState {
  /** Prefs merged over defaults. */
  prefs: Prefs;
  onboarded: boolean;
}

/** users/{uid}. A permission-denied error means this account isn't the owner. */
export function useUserDoc(uid: string): Loadable<UserState> {
  const [state, setState] = useState<Loadable<UserState>>({ status: 'loading' });
  useEffect(() => {
    let unsub = () => {};
    firebase().then(({ db }) => {
      unsub = onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          const data = (snap.data() ?? {}) as UserDoc & Record<string, unknown>;
          // Only known pref keys: the doc also holds server-written fields (e.g. the interest profile).
          const prefs = { ...DEFAULT_PREFS };
          for (const k of Object.keys(DEFAULT_PREFS) as (keyof Prefs)[]) {
            if (data[k] !== undefined) (prefs as Record<string, unknown>)[k] = data[k];
          }
          setState({ status: 'ready', data: { prefs, onboarded: !!data.onboardedAt } });
        },
        (error: FirestoreError) => setState({ status: 'error', error }),
      );
    });
    return () => unsub();
  }, [uid]);
  return state;
}

export interface EditionView {
  edition: Edition;
  picks: Article[];
  challenge: Article[];
}

/** Latest edition plus its articles. `data` is null when no edition exists yet. */
export function useLatestEdition(uid: string): Loadable<EditionView | null> {
  const [state, setState] = useState<Loadable<EditionView | null>>({ status: 'loading' });
  useEffect(() => {
    let unsubEdition = () => {};
    let unsubArticles: (() => void)[] = [];
    const clearArticles = () => {
      unsubArticles.forEach((u) => u());
      unsubArticles = [];
    };
    firebase().then(({ db }) => {
      const q = query(collection(db, 'users', uid, 'editions'), orderBy('date', 'desc'), limit(1));
      unsubEdition = onSnapshot(
        q,
        (snap) => {
          clearArticles();
          if (snap.empty) return setState({ status: 'ready', data: null });
          const edition = snap.docs[0].data() as Edition;
          const ids = [...edition.picks, ...edition.challenge];
          const articles = new Map<string, Article>();
          const publish = () => {
            if (articles.size < ids.length) return;
            const get = (id: string) => articles.get(id)!;
            setState({
              status: 'ready',
              data: {
                edition,
                picks: edition.picks.filter((id) => articles.get(id)?.title).map(get),
                challenge: edition.challenge.filter((id) => articles.get(id)?.title).map(get),
              },
            });
          };
          if (!ids.length) return setState({ status: 'ready', data: { edition, picks: [], challenge: [] } });
          unsubArticles = ids.map((id) =>
            onSnapshot(
              doc(db, 'articles', id),
              (a) => {
                articles.set(id, { ...(a.data() as Article), id });
                publish();
              },
              (error) => setState({ status: 'error', error }),
            ),
          );
        },
        (error) => setState({ status: 'error', error }),
      );
    });
    return () => {
      unsubEdition();
      clearArticles();
    };
  }, [uid]);
  return state;
}

export type SavedEntry = SavedItem & { id: string };

export function useSaved(uid: string): Loadable<SavedEntry[]> {
  const [state, setState] = useState<Loadable<SavedEntry[]>>({ status: 'loading' });
  useEffect(() => {
    let unsub = () => {};
    firebase().then(({ db }) => {
      const q = query(collection(db, 'users', uid, 'saved'), orderBy('savedAt', 'desc'));
      unsub = onSnapshot(
        q,
        (snap) =>
          setState({
            status: 'ready',
            data: snap.docs.map((d) => ({ ...(d.data() as SavedItem), id: d.id })),
          }),
        (error) => setState({ status: 'error', error }),
      );
    });
    return () => unsub();
  }, [uid]);
  return state;
}

/** users/{uid}/stats/streak, written by the recordRead function. */
export interface StreakView {
  current: number;
  best: number;
  todayCount: number;
}

export function useStreak(uid: string, today: string): StreakView {
  const [v, setV] = useState<StreakView>({ current: 0, best: 0, todayCount: 0 });
  useEffect(() => {
    let unsub = () => {};
    firebase().then(({ db }) => {
      unsub = onSnapshot(
        doc(db, 'users', uid, 'stats', 'streak'),
        (snap) => {
          const d = snap.data() as { current?: number; best?: number; lastReadDate?: string; todayDate?: string; todayCount?: number } | undefined;
          const y = new Date(`${today}T12:00:00Z`);
          y.setUTCDate(y.getUTCDate() - 1);
          const yesterday = y.toISOString().slice(0, 10);
          // A streak is still alive if the last read was today or yesterday.
          const alive = d?.lastReadDate === today || d?.lastReadDate === yesterday;
          setV({
            current: alive ? (d?.current ?? 0) : 0,
            best: d?.best ?? 0,
            todayCount: d?.todayDate === today ? (d?.todayCount ?? 0) : 0,
          });
        },
        () => {},
      );
    });
    return () => unsub();
  }, [uid, today]);
  return v;
}

/** Ids finished today or earlier, from users/{uid}/reads. */
export function useReadIds(uid: string): Set<string> {
  const [ids, setIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    let unsub = () => {};
    firebase().then(({ db }) => {
      unsub = onSnapshot(
        query(collection(db, 'users', uid, 'reads'), orderBy('at', 'desc'), limit(200)),
        (snap) => setIds(new Set(snap.docs.map((d) => d.id))),
        () => {},
      );
    });
    return () => unsub();
  }, [uid]);
  return ids;
}
