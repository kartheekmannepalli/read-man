import { describe, expect, it } from 'vitest';
import { classifyRegion, DEFAULT_PREFS, type Candidate, type Outlet, type Prefs } from '@shared';
import { rank } from '../src/lib/rank';

describe('classifyRegion', () => {
  it('prefers the feed region', () => {
    expect(classifyRegion('Senate passes bill', 'US', 'World')).toBe('World');
  });
  it('spots India stories from any outlet', () => {
    expect(classifyRegion('Modi meets chief ministers in New Delhi', 'World')).toBe('India');
    expect(classifyRegion('Monsoon floods hit Kerala', 'US')).toBe('India');
  });
  it('separates US domestic from world stories', () => {
    expect(classifyRegion('Senate Republicans unveil a tax plan', 'World')).toBe('US');
    expect(classifyRegion('Ceasefire talks resume in Gaza', 'US')).toBe('World');
    expect(classifyRegion('Ceasefire talks resume in Gaza', 'India')).toBe('World');
  });
  it('does not treat the word "us" as the US', () => {
    expect(classifyRegion('Join us for a look at new telescopes', 'World')).toBe('World');
  });
  it('falls back to the outlet home region', () => {
    expect(classifyRegion('Local council approves new park', 'India')).toBe('India');
  });
});

const now = new Date('2026-12-02T13:30:00Z');
const outlets = new Map<string, Outlet>(
  (
    [
      ['us1.com', 'Center', 'US'],
      ['us2.com', 'Lean Left', 'US'],
      ['us3.com', 'Right', 'US'],
      ['in1.in', 'Center', 'India'],
      ['in2.in', 'Left', 'India'],
      ['in3.in', 'Right', 'India'],
      ['wd.com', 'Center', 'World'],
    ] as const
  ).map(([domain, bias, region]) => [domain, { domain, name: domain, bias, paywall: 'none', region, feeds: [] } as Outlet]),
);

const WORDS = 'amber basil cedar dahlia ember fennel ginger hazel iris juniper kale lotus maple nutmeg olive pepper quince rose sage thyme'.split(' ');
let n = 0;
function cand(outletDomain: string, feedRegion: Candidate['feedRegion'], hoursAgo = 2): Candidate {
  n++;
  return {
    id: `r${n}`,
    url: `https://${outletDomain}/${n}`,
    canonicalUrl: `https://${outletDomain}/${n}`,
    title: `${WORDS[n % 20]} ${WORDS[(n * 3) % 20]} ${WORDS[(n * 7) % 20]} item${n} brief${n}`,
    dek: '',
    outletDomain,
    feedTopic: 'Politics',
    feedRegion,
    publishedAt: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(),
    words: null,
    source: 'rss',
  };
}

const prefs: Prefs = {
  ...DEFAULT_PREFS,
  topics: ['Politics'],
  regions: { US: 2, India: 2, World: 1 },
  picksPerDay: 5,
  challenge: 1,
  leaning: 'Lean Left',
  leaningIndia: 'Lean Left',
};

describe('region quotas', () => {
  it('fills 2 US, 2 India, 1 World even when one region is fresher', () => {
    const cands = [
      cand('us1.com', 'US', 0.5),
      cand('us2.com', 'US', 0.6),
      cand('us1.com', 'US', 0.7),
      cand('us2.com', 'US', 0.8),
      cand('in1.in', 'India', 5),
      cand('in2.in', 'India', 6),
      cand('in1.in', 'India', 7),
      cand('wd.com', 'World', 9),
    ];
    const r = rank(cands, outlets, prefs, now);
    expect(r.picks.map((p) => p.article.region)).toEqual(['US', 'US', 'India', 'India', 'World']);
  });

  it('tops up from other regions when one runs short', () => {
    const cands = [cand('us1.com', 'US'), cand('us2.com', 'US'), cand('us1.com', 'US'), cand('in1.in', 'India'), cand('wd.com', 'World')];
    const r = rank(cands, outlets, prefs, now);
    expect(r.picks).toHaveLength(5);
    expect(r.picks.filter((p) => p.article.region === 'India')).toHaveLength(1);
  });

  it('judges Indian outlets against the India leaning', () => {
    const cands = [cand('us1.com', 'US'), cand('in1.in', 'India'), cand('wd.com', 'World'), cand('in3.in', 'India', 8)];
    // US-right outlet absent; India-right outlet is outside a Lean Left India bubble.
    const r = rank(cands, outlets, { ...prefs, regions: { US: 1, India: 1, World: 1 } }, now);
    expect(r.challenge.map((c) => c.article.outletDomain)).toEqual(['in3.in']);
    // A Right-leaning India reader gets nothing from the India right as a challenge.
    const r2 = rank(cands, outlets, { ...prefs, leaningIndia: 'Right', regions: { US: 1, India: 1, World: 1 } }, now);
    expect(r2.challenge.map((c) => c.article.outletDomain)).not.toContain('in3.in');
  });
});
