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
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
function db() {
  dbp ??= openDB<Schema>('morning-read', 1, {
    upgrade(d) {
      d.createObjectStore('content');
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

/**
 * Keep IndexedDB in step with the saved list: download every ready item that
 * isn't cached yet, drop anything that was removed. Returns the cached ids.
 */
export function useOfflineSync(saved: SavedEntry[] | null): Set<string> {
  const [cached, setCached] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!saved) return;
    let cancelled = false;
    (async () => {
      const have = await cachedIds();
      if (!cancelled) setCached(new Set(have));
      const wanted = new Set(saved.filter((s) => s.status === 'ready').map((s) => s.id));
      for (const id of have) if (!wanted.has(id)) await remove(id).catch(() => {});
      if (!navigator.onLine) return;
      for (const id of wanted) {
        if (cancelled || have.has(id)) continue;
        try {
          await put(id, await downloadContent(id));
          have.add(id);
          if (!cancelled) setCached(new Set([...have].filter((x) => wanted.has(x))));
        } catch {
          /* try again on the next change */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [saved]);
  return cached;
}
