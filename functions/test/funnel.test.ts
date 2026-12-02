import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS, type Candidate, type Outlet, type Prefs } from '@shared';

// Fake "embeddings": x = tech-ness, y = politics-ness, plus a dimension of its own per headline
// so different stories aren't near-identical (which would merge them as one story).
// Titles starting with "SAME:" share one vector, to test same-story merging.
vi.mock('../src/lib/embed', () => ({
  ensureEmbeddings: vi.fn(async (_db: unknown, items: { id: string; title: string }[]) => {
    const m = new Map<string, number[]>();
    items.forEach((it, k) => {
      const v = new Array(2 + items.length).fill(0);
      v[/chip|AI|software/i.test(it.title) ? 0 : 1] = 0.5;
      v[/^SAME:/.test(it.title) ? 2 : 2 + k] = Math.sqrt(0.75);
      m.set(it.id, v);
    });
    return m;
  }),
  profileVector: vi.fn(async () => [1, 0]),
}));

const llm = vi.hoisted(() => ({
  scoreWithHaiku: vi.fn(),
  loadCachedScores: vi.fn(async (_db: unknown, _ids: string[]) => new Map<string, { q: number; why: string }>()),
  saveScores: vi.fn(async () => {}),
  recordSpend: vi.fn(async () => {}),
  monthSpend: vi.fn(async () => 0),
}));
vi.mock('../src/lib/llm', () => llm);

import { blend, runFunnel } from '../src/lib/edition';

const now = new Date();
const outlets = new Map<string, Outlet>(
  (['a.com', 'b.com', 'c.com', 'd.com'] as const).map((d, i) => [
    d,
    { domain: d, name: d, bias: (['Center', 'Center', 'Lean Right', 'Right'] as const)[i], paywall: 'none', region: 'US', feeds: [] },
  ]),
);
let n = 0;
const cand = (outletDomain: string, title: string): Candidate => ({
  id: `id${++n}`,
  url: `https://${outletDomain}/${n}`,
  canonicalUrl: `https://${outletDomain}/${n}`,
  title,
  dek: '',
  outletDomain,
  feedTopic: null,
  publishedAt: new Date(now.getTime() - 3_600_000).toISOString(),
  words: null,
  source: 'rss',
});
const cands = [
  cand('a.com', 'New AI chip design'),
  cand('b.com', 'Software update ships'),
  cand('a.com', 'Senate budget fight'),
  cand('c.com', 'Congress weighs a tax plan'),
  cand('d.com', 'Lawmakers debate immigration'),
];
const prefs: Prefs = { ...DEFAULT_PREFS, regions: undefined, leaning: 'Lean Left', topics: ['AI & Tech'], picksPerDay: 3, challenge: 1 };
const deps = { db: {} as never, apiKey: 'k', monthlyCapUsd: 5, date: '2026-12-02' };

beforeEach(() => {
  vi.clearAllMocks();
  llm.loadCachedScores.mockResolvedValue(new Map());
  llm.monthSpend.mockResolvedValue(0);
});

describe('runFunnel', () => {
  it('blends similarity with Haiku quality and uses its why', async () => {
    llm.scoreWithHaiku.mockImplementation(async (_k: string, items: { id: string; title: string }[]) => ({
      scores: new Map(items.map((it) => [it.id, { q: /Lawmakers/.test(it.title) ? 9 : 5, why: `why ${it.title}` }])),
      inputTokens: 1000,
      outputTokens: 200,
      costUsd: 0.0002,
    }));
    const { result, log } = await runFunnel(cands, outlets, prefs, deps);
    expect(log.stage).toBe('llm');
    expect(llm.scoreWithHaiku).toHaveBeenCalledTimes(1);
    expect(result.picks[0].article.title).toMatch(/AI chip|Software/);
    expect(result.picks[0].why).toMatch(/^why /);
    expect(result.picks[2].article.title).toBe('Lawmakers debate immigration'); // q=9 beats q=5
    expect(result.challenge[0].article.bias).toMatch(/Right/);
    expect(llm.recordSpend).toHaveBeenCalled();
  });

  it('skips the LLM over budget and still ships', async () => {
    llm.monthSpend.mockResolvedValue(5.01);
    const { result, log } = await runFunnel(cands, outlets, prefs, deps);
    expect(llm.scoreWithHaiku).not.toHaveBeenCalled();
    expect(log.fallbackReason).toMatch(/budget/);
    expect(result.picks.length).toBe(3);
  });

  it('never re-scores cached articles', async () => {
    llm.loadCachedScores.mockImplementation(async (_db: unknown, ids: string[]) => new Map(ids.map((id) => [id, { q: 6, why: 'cached' }])));
    const { result } = await runFunnel(cands, outlets, prefs, deps);
    expect(llm.scoreWithHaiku).not.toHaveBeenCalled();
    expect(result.picks[0].why).toBe('cached');
  });

  it('falls back to embeddings-only if the call fails', async () => {
    llm.scoreWithHaiku.mockRejectedValue(new Error('boom'));
    const { result, log } = await runFunnel(cands, outlets, prefs, deps);
    expect(log.fallbackReason).toMatch(/boom/);
    expect(result.picks.length).toBe(3);
  });

  it('blend weights similarity 0.6 and quality 0.4', () => {
    expect(blend(1, 10)).toBeCloseTo(1);
    expect(blend(0.5, undefined)).toBeCloseTo(0.5);
  });

  it('treats reworded headlines with near-identical embeddings as one story', async () => {
    llm.scoreWithHaiku.mockRejectedValueOnce(new Error('down'));
    const same = [cand('a.com', 'SAME: AI chip maker hit by export ban'), cand('b.com', 'SAME: Chipmaker faces new US export curbs on AI')];
    const { result } = await runFunnel([...same, ...cands], outlets, prefs, deps);
    const ids = [...result.picks, ...result.challenge].map((p) => p.article.id);
    expect(same.filter((c) => ids.includes(c.id))).toHaveLength(1);
  });
});
