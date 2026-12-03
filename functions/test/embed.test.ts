import { describe, expect, it, vi } from 'vitest';

vi.mock('@huggingface/transformers', () => ({
  env: {},
  pipeline: async () => async (texts: string[]) => ({ tolist: () => texts.map((_, i) => [i + 0.123456789, 1, 0]) }),
}));

import { CACHE_BATCH, cacheVectors, ensureEmbeddings } from '../src/lib/embed';

function fakeDb(opts: { failCommit?: (n: number) => boolean } = {}) {
  const commits: number[] = [];
  let k = 0;
  return {
    commits,
    doc: (p: string) => ({ id: p.split('/')[1] }),
    getAll: async (...refs: { id: string }[]) => refs.map((r) => ({ id: r.id, get: () => undefined })),
    batch: () => {
      let size = 0;
      return {
        set: () => void size++,
        commit: async () => {
          const n = k++;
          commits.push(size);
          if (opts.failCommit?.(n)) throw new Error('Transaction too big');
        },
      };
    },
  };
}

describe('embeddings cache', () => {
  it('writes in small batches', async () => {
    const db = fakeDb();
    const entries = Array.from({ length: 95 }, (_, i) => [`a${i}`, [1, 2]] as [string, number[]]);
    expect(await cacheVectors(db as never, entries)).toBe(0);
    expect(Math.max(...db.commits)).toBeLessThanOrEqual(CACHE_BATCH);
    expect(db.commits.reduce((a, b) => a + b, 0)).toBe(95);
  });

  it('keeps computed vectors when a cache write fails', async () => {
    const db = fakeDb({ failCommit: (n) => n === 0 });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const items = Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, title: `t${i}`, dek: '' }));
    const out = await ensureEmbeddings(db as never, items);
    expect(out.size).toBe(30);
    expect(warn).toHaveBeenCalled();
  });
});

import { blendProfile } from '../src/lib/embed';
import { dot } from '../src/lib/vectors';

describe('blendProfile', () => {
  const seed = [Math.SQRT1_2, Math.SQRT1_2, 0];
  it('moves toward liked and away from disliked articles', () => {
    const liked = [1, 0, 0];
    const disliked = [0, 1, 0];
    const p = blendProfile(seed, { learned: liked, updates: 10, disliked, dislikes: 10 });
    expect(dot(p, liked)).toBeGreaterThan(dot(seed, liked));
    expect(dot(p, disliked)).toBeLessThan(dot(seed, disliked));
  });
  it('is the seed with no history', () => {
    expect(blendProfile(seed, undefined)).toEqual(seed);
  });
});
