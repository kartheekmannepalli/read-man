import {
  biasSide,
  classifyRegion,
  classifyTopic,
  REGIONS,
  totalPicks,
  type Region,
  oppositeSides,
  type Article,
  type Candidate,
  type Outlet,
  type Prefs,
  type Topic,
} from '@shared';

/**
 * Week 1 ranker: rules + recency + topic match. No embeddings or LLM yet.
 * Pure function so it can be unit tested and reused by week 4's funnel as step 1.
 */

const MAX_AGE_H = 24;
const RECENCY_HALF_LIFE_H = 8;
const MAX_PER_OUTLET = 2;
/** One pick per story: the same news from two outlets reads as a duplicate. */
const MAX_PER_CLUSTER = 1;
/** Also cluster when most of the shorter headline's words appear in the longer one. */
const CLUSTER_OVERLAP = 0.75;
const MAX_PER_TOPIC = 2;
const CLUSTER_JACCARD = 0.5;
const WORDS_PER_MINUTE = 230;

/** Headlines that tend to be outrage, filler, or commerce. Matched case-insensitively. */
export const BLOCKED_PATTERNS: RegExp[] = [
  /\b(slams?|blasts?|rips|destroys|eviscerates|melts? down|goes off on|torches)\b/i,
  /\byou won'?t believe\b/i,
  /\b(horoscope|quiz|crossword|wordle|sudoku|connections hints?)\b/i,
  /\b(deals?|coupons?|promo codes?|best .* to buy|on sale|discount)\b/i,
  /\b(sponsored|advertisement|paid content)\b/i,
  /\blive( updates| blog)?:/i,
  /^(watch|video|photos|podcast):/i,
];

export interface Scored {
  candidate: Candidate;
  outlet: Outlet;
  topic: Topic | null;
  /** What the story is about. */
  region: Region;
  topicMatch: boolean;
  ageHours: number;
  clusterId: string;
  clusterSize: number;
  score: number;
  /** Overrides the rule-based "why picked" (e.g. from the LLM pass). */
  why?: string;
}

export interface RankResult {
  picks: { article: Article; why: string; score: number }[];
  challenge: { article: Article; why: string; score: number }[];
  considered: number;
}

const STOPWORDS = new Set(
  'a an and are as at be by for from has have he her his how in is it its of on or says said she that the their they this to was were what when who why will with after over into new more about than amid could would just'.split(
    ' ',
  ),
);

export function titleTokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[‘’']s\b/g, '')
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOPWORDS.has(w)),
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Share of the smaller set found in the larger; needs at least 3 shared words to count. */
export function overlap(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  if (inter < 3) return 0;
  return inter / Math.min(a.size, b.size);
}

/** Greedy single-pass clustering on headline token overlap. Returns clusterId per candidate id. */
export function clusterByTitle(cands: Candidate[]): Map<string, string> {
  const reps: { id: string; tokens: Set<string> }[] = [];
  const out = new Map<string, string>();
  for (const c of cands) {
    const tokens = titleTokens(c.title);
    const hit = reps.find((r) => jaccard(r.tokens, tokens) >= CLUSTER_JACCARD || overlap(r.tokens, tokens) >= CLUSTER_OVERLAP);
    if (hit) out.set(c.id, hit.id);
    else {
      reps.push({ id: c.id, tokens });
      out.set(c.id, c.id);
    }
  }
  return out;
}

function sourcePriority(s: Candidate['source']): number {
  return s === 'rss' ? 0 : s === 'hn' ? 1 : 2;
}

/** Rules pass: freshness, known outlet, no hard paywall, no blocked headline, dedupe by id. */
export function applyRules(cands: Candidate[], outlets: Map<string, Outlet>, now: Date): Candidate[] {
  const byId = new Map<string, Candidate>();
  for (const c of cands) {
    const outlet = outlets.get(c.outletDomain);
    if (!outlet || outlet.paywall === 'hard') continue;
    const age = (now.getTime() - Date.parse(c.publishedAt)) / 3_600_000;
    if (!(age <= MAX_AGE_H && age >= -1)) continue;
    const text = `${c.title} ${c.dek}`;
    if (BLOCKED_PATTERNS.some((p) => p.test(text))) continue;
    const prev = byId.get(c.id);
    // Prefer the outlet's own RSS item (it has a dek and a section topic).
    if (!prev || sourcePriority(c.source) < sourcePriority(prev.source) || (!prev.feedTopic && c.feedTopic)) {
      byId.set(c.id, prev && !c.dek && prev.dek ? { ...c, dek: prev.dek } : c);
    }
  }
  return [...byId.values()];
}

/** Metered outlets rank lower so free-to-read articles fill most of the edition. */
export const METERED_PENALTY = 0.2;
export function meteredPenalty(o: Pick<Outlet, 'paywall'>): number {
  return o.paywall === 'metered' ? METERED_PENALTY : 0;
}

export function score(s: Omit<Scored, 'score'>): number {
  const recency = Math.pow(0.5, Math.max(0, s.ageHours) / RECENCY_HALF_LIFE_H);
  const coverage = Math.min(s.clusterSize - 1, 3) * 0.04; // a story several outlets ran
  const hasDek = s.candidate.dek.length >= 60 ? 0.03 : 0;
  return (s.topicMatch ? 0.6 : 0) + 0.35 * recency + coverage + hasDek - meteredPenalty(s.outlet);
}

function toArticle(s: Scored): Article {
  const c = s.candidate;
  const outletName = c.source === 'hn' ? `${s.outlet.name} via Hacker News` : s.outlet.name;
  return {
    id: c.id,
    url: c.url,
    canonicalUrl: c.canonicalUrl,
    title: c.title,
    dek: c.dek,
    outlet: outletName,
    outletDomain: s.outlet.domain,
    bias: s.outlet.bias,
    topic: s.topic,
    region: s.region,
    publishedAt: c.publishedAt,
    minutes: c.words ? Math.max(1, Math.round(c.words / WORDS_PER_MINUTE)) : null,
    paywalled: s.outlet.paywall === 'hard',
    paywall: s.outlet.paywall,
    clusterId: s.clusterId,
  };
}

function ageLabel(h: number): string {
  if (h < 1) return 'within the hour';
  return `${Math.round(h)}h ago`;
}

function whyMain(s: Scored): string {
  const parts: string[] = [];
  parts.push(s.topicMatch && s.topic ? `Matches your interest in ${s.topic}` : 'Top story this morning');
  if (s.clusterSize > 1) parts.push(`covered by ${s.clusterSize} outlets`);
  else parts.push(ageLabel(s.ageHours));
  return parts.join(' · ');
}

function whyChallenge(s: Scored): string {
  const subject = s.topic ? ` on ${s.topic}` : '';
  return `A ${s.outlet.bias.toLowerCase()} view${subject}, outside your usual mix`;
}

interface Caps {
  outlet: Map<string, number>;
  cluster: Map<string, number>;
  topic: Map<string, number>;
}

function bump(m: Map<string, number>, k: string) {
  m.set(k, (m.get(k) ?? 0) + 1);
}

function select(pool: Scored[], n: number, caps: Caps, topicCap: number): Scored[] {
  const chosen: Scored[] = [];
  for (const s of pool) {
    if (chosen.length >= n) break;
    if ((caps.outlet.get(s.outlet.domain) ?? 0) >= MAX_PER_OUTLET) continue;
    if ((caps.cluster.get(s.clusterId) ?? 0) >= MAX_PER_CLUSTER) continue;
    const tk = s.topic ?? '-';
    if ((caps.topic.get(tk) ?? 0) >= topicCap) continue;
    chosen.push(s);
    bump(caps.outlet, s.outlet.domain);
    bump(caps.cluster, s.clusterId);
    bump(caps.topic, tk);
  }
  return chosen;
}

/** Rules, topic tagging, clustering and the rule-based score. Sorted best first. */
export function prepare(cands: Candidate[], outlets: Map<string, Outlet>, prefs: Prefs, now = new Date()): Scored[] {
  const kept = applyRules(cands, outlets, now);
  // Cluster newest-first so the representative is the freshest headline.
  kept.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const clusters = clusterByTitle(kept);
  const clusterSizes = new Map<string, number>();
  for (const cid of clusters.values()) bump(clusterSizes, cid);

  const wanted = new Set<Topic>(prefs.topics);
  const scored: Scored[] = kept.map((c) => {
    const text = `${c.title} ${c.dek}`;
    const topic = c.feedTopic ?? classifyTopic(text);
    const clusterId = clusters.get(c.id)!;
    const outlet = outlets.get(c.outletDomain)!;
    const base = {
      candidate: c,
      outlet,
      topic,
      region: classifyRegion(text, outlet.region ?? 'US', c.feedRegion),
      topicMatch: topic !== null && wanted.has(topic),
      ageHours: (now.getTime() - Date.parse(c.publishedAt)) / 3_600_000,
      clusterId,
      clusterSize: clusterSizes.get(clusterId) ?? 1,
    };
    return { ...base, score: score(base) };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

/** Items from the other side of the reader's leaning. */
export function isOpposite(s: Scored, prefs: Prefs): boolean {
  return oppositeSides(leaningFor(s, prefs)).includes(biasSide(s.outlet.bias) as -1 | 1);
}

/** Bias ratings are on the outlet's home spectrum, so compare with the reader's leaning for that country. */
function leaningFor(s: Scored, prefs: Prefs) {
  return s.outlet.region === 'India' ? (prefs.leaningIndia ?? 'Center') : prefs.leaning;
}

/** Side of the reader's bubble an item is "outside" on: -1 left, 1 right. */
function oppositeSideOf(s: Scored, prefs: Prefs): -1 | 1 | null {
  const side = biasSide(s.outlet.bias);
  return side !== 0 && oppositeSides(leaningFor(s, prefs)).includes(side as -1 | 1) ? (side as -1 | 1) : null;
}

/**
 * Pick the edition from scored items (best first): main picks with outlet/cluster/topic caps,
 * then the "outside your bubble" pass. `preferMatch` keeps topic matches ahead of the rest,
 * which the rule-based score needs; similarity scores already encode it.
 */
export function selectEdition(scored: Scored[], prefs: Prefs, opts: { preferMatch?: boolean } = {}): RankResult {
  const preferMatch = opts.preferMatch ?? true;
  const mix = prefs.regions;
  const n = mix ? totalPicks(mix) : prefs.picksPerDay;
  const caps: Caps = { outlet: new Map(), cluster: new Map(), topic: new Map() };
  const topicCap = prefs.topics.length >= 3 ? MAX_PER_TOPIC : Infinity;
  const ordered = preferMatch ? [...scored.filter((s) => s.topicMatch), ...scored.filter((s) => !s.topicMatch)] : scored;
  let picks: Scored[] = [];
  const taken = () => new Set(picks.map((p) => p.candidate.id));

  // Region quotas first (e.g. 2 US, 2 India, 1 World). Topic caps count per region.
  if (mix) {
    for (const region of REGIONS) {
      const want = mix[region] ?? 0;
      if (!want) continue;
      const pool = ordered.filter((s) => s.region === region);
      const regionCaps = { ...caps, topic: new Map<string, number>() };
      let got = select(pool, want, regionCaps, topicCap);
      if (got.length < want) {
        const t = new Set(got.map((p) => p.candidate.id));
        got = got.concat(select(pool.filter((s) => !t.has(s.candidate.id)), want - got.length, regionCaps, Infinity));
      }
      picks = picks.concat(got);
    }
  }

  // Fill any shortfall (or the whole edition, without a mix) by score.
  if (picks.length < n) {
    const first = preferMatch ? ordered.filter((s) => s.topicMatch) : ordered;
    for (const s of picks) bump(caps.topic, s.topic ?? '-');
    picks = picks.concat(select(first.filter((s) => !taken().has(s.candidate.id)), n - picks.length, caps, mix ? Infinity : topicCap));
  }
  if (picks.length < n) {
    const first = preferMatch ? ordered.filter((s) => s.topicMatch) : ordered;
    picks = picks.concat(select(first.filter((s) => !taken().has(s.candidate.id)), n - picks.length, caps, Infinity));
  }
  if (picks.length < n) {
    picks = picks.concat(select(scored.filter((s) => !taken().has(s.candidate.id)), n - picks.length, caps, Infinity));
  }

  // Challenge pass: best items from the other side of the user's leaning.
  // Stories already in the picks are skipped, so nothing shows up twice.
  const pickedIds = new Set(picks.map((p) => p.candidate.id));
  const pickedClusters = new Set(picks.map((p) => p.clusterId));
  const challenge: Scored[] = [];
  if (prefs.challenge > 0) {
    const seen = new Set<string>();
    const pool = scored.filter((s) => {
      if (pickedIds.has(s.candidate.id) || pickedClusters.has(s.clusterId) || oppositeSideOf(s, prefs) === null) return false;
      if (seen.has(s.clusterId)) return false;
      seen.add(s.clusterId);
      return true;
    });
    const sidesWanted = new Set(pool.map((s) => oppositeSideOf(s, prefs)));
    if (sidesWanted.size === 2 && prefs.challenge === 2) {
      // Center reader: one from each side.
      for (const side of [-1, 1] as const) {
        const best = pool.find((s) => oppositeSideOf(s, prefs) === side);
        if (best) challenge.push(best);
      }
    } else {
      const usedOutlets = new Set<string>();
      for (const s of pool) {
        if (challenge.length >= prefs.challenge) break;
        if (usedOutlets.has(s.outlet.domain)) continue;
        challenge.push(s);
        usedOutlets.add(s.outlet.domain);
      }
    }
  }

  // Present picks grouped by region (US, India, World), best first within each.
  const regionOrder = (r: Region) => REGIONS.indexOf(r);
  if (mix) picks.sort((a, b) => regionOrder(a.region) - regionOrder(b.region) || b.score - a.score);

  return {
    picks: picks.map((s) => ({ article: toArticle(s), why: s.why ?? whyMain(s), score: round(s.score) })),
    challenge: challenge.map((s) => ({ article: toArticle(s), why: s.why ?? whyChallenge(s), score: round(s.score) })),
    considered: scored.length,
  };
}

/** Week 1 ranker: rules + recency + topic match. */
export function rank(cands: Candidate[], outlets: Map<string, Outlet>, prefs: Prefs, now = new Date()): RankResult {
  return selectEdition(prepare(cands, outlets, prefs, now), prefs);
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}
