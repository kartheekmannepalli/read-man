import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, type Candidate, type Outlet, type Prefs } from '@shared';
import { clusterByTitle, rank } from '../src/lib/rank';

const now = new Date('2026-12-02T13:30:00Z');
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

const outlets = new Map<string, Outlet>(
  (
    [
      ['left.com', 'Left'],
      ['leanleft.com', 'Lean Left'],
      ['center.com', 'Center'],
      ['center2.com', 'Center'],
      ['leanright.com', 'Lean Right'],
      ['right.com', 'Right'],
    ] as const
  ).map(([domain, bias]) => [domain, { domain, name: domain, bias, paywall: 'none', region: 'US', feeds: [] } as Outlet]),
);
outlets.set('metered.com', { domain: 'metered.com', name: 'MT', bias: 'Center', paywall: 'metered', region: 'US', feeds: [] });
outlets.set('paywall.com', { domain: 'paywall.com', name: 'PW', bias: 'Center', paywall: 'hard', region: 'US', feeds: [] });

const WORDS = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu'.split(' ');
let n = 0;
function cand(p: Partial<Candidate> & { outletDomain: string }): Candidate {
  n++;
  return {
    id: `id${n}`,
    url: `https://${p.outletDomain}/${n}`,
    canonicalUrl: `https://${p.outletDomain}/${n}`,
    title: `${WORDS[n % 26]} ${WORDS[(n * 7) % 26]} ${WORDS[(n * 11) % 26]} report`,
    dek: '',
    feedTopic: null,
    publishedAt: hoursAgo(2),
    words: null,
    source: 'rss',
    ...p,
  };
}

// No region mix here: these cover the score-only path. Region quotas have their own tests.
const prefs: Prefs = { ...DEFAULT_PREFS, regions: undefined, leaning: 'Lean Left', topics: ['AI & Tech', 'Science'], picksPerDay: 3, challenge: 1 };

describe('rank', () => {
  it('drops stale, hard-paywalled, unknown-outlet and outrage items', () => {
    const r = rank(
      [
        cand({ outletDomain: 'center.com', publishedAt: hoursAgo(30), feedTopic: 'Science' }),
        cand({ outletDomain: 'paywall.com', feedTopic: 'Science' }),
        cand({ outletDomain: 'nobody.com', feedTopic: 'Science' }),
        cand({ outletDomain: 'center.com', title: 'Senator slams rival over budget', feedTopic: 'Science' }),
        cand({ outletDomain: 'center.com', feedTopic: 'Science' }),
      ],
      outlets,
      prefs,
      now,
    );
    expect(r.considered).toBe(1);
    expect(r.picks).toHaveLength(1);
  });

  it('prefers topic matches and newer items, max 2 per outlet', () => {
    const r = rank(
      [
        cand({ outletDomain: 'center.com', feedTopic: 'Science', publishedAt: hoursAgo(1) }),
        cand({ outletDomain: 'center.com', feedTopic: 'AI & Tech', publishedAt: hoursAgo(2) }),
        cand({ outletDomain: 'center.com', feedTopic: 'Science', publishedAt: hoursAgo(3) }),
        cand({ outletDomain: 'center2.com', feedTopic: 'Sports', publishedAt: hoursAgo(0.5) }),
        cand({ outletDomain: 'leanleft.com', feedTopic: 'AI & Tech', publishedAt: hoursAgo(10) }),
      ],
      outlets,
      prefs,
      now,
    );
    const domains = r.picks.map((p) => p.article.outletDomain);
    expect(domains.filter((d) => d === 'center.com')).toHaveLength(2);
    expect(domains).toContain('leanleft.com');
    expect(r.picks.every((p) => p.article.topic !== 'Sports')).toBe(true);
    expect(r.picks[0].why).toMatch(/Matches your interest/);
  });

  it('tags general-feed items by keyword', () => {
    const r = rank(
      [cand({ outletDomain: 'center.com', title: 'NASA telescope spots a new exoplanet' })],
      outlets,
      { ...prefs, topics: ['Space'] },
      now,
    );
    expect(r.picks[0].article.topic).toBe('Space');
  });

  it('picks challenge items from the opposite side only', () => {
    const r = rank(
      [
        cand({ outletDomain: 'left.com', feedTopic: 'Science' }),
        cand({ outletDomain: 'center.com', feedTopic: 'Science' }),
        cand({ outletDomain: 'center2.com', feedTopic: 'AI & Tech', publishedAt: hoursAgo(1) }),
        cand({ outletDomain: 'leanright.com', feedTopic: 'Science', publishedAt: hoursAgo(5) }),
        cand({ outletDomain: 'right.com', feedTopic: 'Politics', publishedAt: hoursAgo(6) }),
      ],
      outlets,
      prefs,
      now,
    );
    expect(r.challenge).toHaveLength(1);
    expect(r.challenge[0].article.outletDomain).toBe('leanright.com');
    expect(r.picks.map((p) => p.article.id)).not.toContain(r.challenge[0].article.id);
  });

  it('gives a Center reader one challenge pick from each side', () => {
    const r = rank(
      [
        cand({ outletDomain: 'center.com', feedTopic: 'Science', publishedAt: hoursAgo(1) }),
        cand({ outletDomain: 'center2.com', feedTopic: 'Science', publishedAt: hoursAgo(1) }),
        cand({ outletDomain: 'center.com', feedTopic: 'Science', publishedAt: hoursAgo(1) }),
        cand({ outletDomain: 'left.com', feedTopic: 'Science', publishedAt: hoursAgo(4) }),
        cand({ outletDomain: 'leanleft.com', feedTopic: 'Science', publishedAt: hoursAgo(5) }),
        cand({ outletDomain: 'right.com', feedTopic: 'Science', publishedAt: hoursAgo(6) }),
        cand({ outletDomain: 'leanright.com', feedTopic: 'Science', publishedAt: hoursAgo(7) }),
      ],
      outlets,
      { ...prefs, leaning: 'Center', challenge: 2, picksPerDay: 3 },
      now,
    );
    expect(r.challenge).toHaveLength(2);
    const sides = r.challenge.map((c) => c.article.bias);
    expect(sides).toEqual(['Left', 'Right']);
    expect(sides.some((b) => b!.includes('Left'))).toBe(true);
    expect(sides.some((b) => b!.includes('Right'))).toBe(true);
  });

  it('keeps one pick per story', () => {
    const title = 'Federal Reserve holds interest rates steady amid inflation worries';
    const r = rank(
      ['center.com', 'center2.com', 'leanleft.com', 'left.com'].map((d) =>
        cand({ outletDomain: d, title, feedTopic: 'Science' }),
      ),
      outlets,
      { ...prefs, picksPerDay: 5 },
      now,
    );
    expect(r.picks).toHaveLength(1);
    expect(r.picks[0].why).toMatch(/covered by 4 outlets/);
  });
});

describe('clusterByTitle', () => {
  it('groups near-identical headlines', () => {
    const a = cand({ outletDomain: 'x', title: 'SpaceX Starship completes first orbital flight' });
    const b = cand({ outletDomain: 'y', title: "SpaceX's Starship completes its first orbital flight" });
    const c = cand({ outletDomain: 'z', title: 'Apple announces new iPhone' });
    const m = clusterByTitle([a, b, c]);
    expect(m.get(b.id)).toBe(a.id);
    expect(m.get(c.id)).toBe(c.id);
  });

  it('groups a short headline with a longer rewrite of the same story', () => {
    const a = cand({ outletDomain: 'thehill.com', title: "Ayanna Pressley hospitalized with 'debilitating head pain'" });
    const b = cand({
      outletDomain: 'foxnews.com',
      title: "Rep. Ayanna Pressley hospitalized after suffering 'debilitating head pain' at Capitol, office says",
    });
    expect(clusterByTitle([a, b]).get(b.id)).toBe(a.id);
  });
});

describe('same story from two outlets', () => {
  it('shows up once, not in both picks and challenge', () => {
    const r = rank(
      [
        cand({ outletDomain: 'center.com', title: "Ayanna Pressley hospitalized with 'debilitating head pain'", feedTopic: 'Politics' }),
        cand({ outletDomain: 'right.com', title: "Rep. Ayanna Pressley hospitalized after suffering 'debilitating head pain'", feedTopic: 'Politics' }),
        cand({ outletDomain: 'leanleft.com', title: 'Senate passes farm bill after long standoff', feedTopic: 'Politics' }),
      ],
      outlets,
      { ...prefs, topics: ['Politics'], picksPerDay: 3, challenge: 1 },
      now,
    );
    const titles = [...r.picks, ...r.challenge].map((p) => p.article.title);
    expect(titles.filter((t) => t.includes('Pressley'))).toHaveLength(1);
  });
});

describe('metered outlets', () => {
  it('rank below an equally fresh, equally relevant free article', () => {
    const r = rank(
      [
        cand({ outletDomain: 'metered.com', feedTopic: 'Science', publishedAt: hoursAgo(1) }),
        cand({ outletDomain: 'center.com', feedTopic: 'Science', publishedAt: hoursAgo(3) }),
      ],
      outlets,
      { ...prefs, picksPerDay: 1 },
      now,
    );
    expect(r.picks[0].article.outletDomain).toBe('center.com');
  });
});
