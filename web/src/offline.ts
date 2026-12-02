import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { useEffect, useState } from 'react';
import { downloadContent, type ArticleContent } from './content';
import type { SavedEntry } from './hooks';

/**
 * Saved article bodies and images live in IndexedDB so the reader works offline.
 * Firestore's own offline cache covers prefs, editions and the saved list.
 */
interface Schema extends DBSchema {
  content: {
    key: string;
    value: ArticleContent & { cachedAt: number };
  };
  /** Links saved or shared while offline, sent when the connection returns. */
  outbox: {
    key: string;
    value: { url: string; source: 'link' | 'share'; at: number };
  };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
function db() {
  // Database name kept from the app's earlier name so cached articles and queued links survive.
  dbp ??= openDB<Schema>('morning-read', 2, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) d.createObjectStore('content');
      if (oldVersion < 2) d.createObjectStore('outbox');
    },
  });
  return dbp;
}

export async function getCached(id: string): Promise<ArticleContent | undefined> {
  try {
    return await (await db()).get('content', id);
  } catch {
    return undefined;
  }
}

export async function cachedIds(): Promise<Set<string>> {
  try {
    return new Set(await (await db()).getAllKeys('content'));
  } catch {
    return new Set();
  }
}

async function put(id: string, c: ArticleContent) {
  await (await db()).put('content', { ...c, cachedAt: Date.now() }, id);
}

async function remove(id: string) {
  await (await db()).delete('content', id);
}

/** Cached copy first, then network (and cache what we fetched). */
export async function loadContent(id: string): Promise<ArticleContent> {
  const hit = await getCached(id);
  if (hit) return hit;
  const c = await downloadContent(id);
  put(id, c).catch(() => {});
  return c;
}

// ---------------------------------------------------------------- background download

const inFlight = new Set<string>();
const failedAt = new Map<string, number>();
const listeners = new Set<(ids: Set<string>) => void>();
let known = new Set<string>();
const DOWNLOADS_AT_ONCE = 3;
const RETRY_AFTER_MS = 60_000;

function announce() {
  for (const l of listeners) l(new Set(known));
}

/** Ask the browser not to clear our storage under pressure (Android especially). */
let persistAsked = false;
function askPersist() {
  if (persistAsked) return;
  persistAsked = true;
  navigator.storage?.persist?.().catch(() => {});
}

/**
 * Download every ready saved article that isn't on this device yet, a few at a time,
 * and drop copies of articles that were deleted. Safe to call often: work already in
 * progress is never started twice, and recent failures wait a minute before retrying.
 */
export async function syncOffline(readyIds: string[]): Promise<void> {
  const have = await cachedIds();
  const wanted = new Set(readyIds);
  for (const id of have) if (!wanted.has(id)) await remove(id).catch(() => {});
  known = new Set([...have].filter((id) => wanted.has(id)));
  announce();
  if (!navigator.onLine) return;
  const todo = readyIds.filter(
    (id) => !known.has(id) && !inFlight.has(id) && Date.now() - (failedAt.get(id) ?? 0) > RETRY_AFTER_MS,
  );
  if (todo.length) askPersist();
  const next = async (): Promise<void> => {
    const id = todo.shift();
    if (!id) return;
    inFlight.add(id);
    try {
      await put(id, await downloadContent(id));
      known.add(id);
      failedAt.delete(id);
      announce();
    } catch {
      failedAt.set(id, Date.now());
    } finally {
      inFlight.delete(id);
    }
    return next();
  };
  await Promise.all(Array.from({ length: DOWNLOADS_AT_ONCE }, next));
}

/**
 * Keep this device's offline copies in step with the saved list. Runs whenever the set
 * of ready articles changes (a save finishing downloads it right away), when the app
 * comes back online, and when it returns to the foreground. Returns the cached ids.
 */
export function useOfflineSync(saved: SavedEntry[] | null): Set<string> {
  const [cached, setCached] = useState<Set<string>>(new Set());
  const readyKey = saved
    ? saved
        .filter((s) => s.status === 'ready')
        .map((s) => s.id)
        .join(',')
    : null;
  useEffect(() => {
    listeners.add(setCached);
    return () => void listeners.delete(setCached);
  }, []);
  useEffect(() => {
    if (readyKey === null) return;
    const ids = readyKey ? readyKey.split(',') : [];
    const run = () => void syncOffline(ids).catch(() => {});
    run();
    const onVisible = () => document.visibilityState === 'visible' && run();
    addEventListener('online', run);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [readyKey]);
  return cached;
}

export async function queueLink(url: string, source: 'link' | 'share') {
  await (await db()).put('outbox', { url, source, at: Date.now() }, url);
}

export async function queuedLinks(): Promise<{ url: string; source: 'link' | 'share' }[]> {
  try {
    return await (await db()).getAll('outbox');
  } catch {
    return [];
  }
}

export async function unqueueLink(url: string) {
  await (await db()).delete('outbox', url);
}
