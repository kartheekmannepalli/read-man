import type { Firestore } from 'firebase-admin/firestore';
import { REGIONS, totalPicks, type Candidate, type Outlet, type Prefs } from '@shared';
import { isOpposite, meteredPenalty, prepare, selectEdition, type RankResult, type Scored } from './rank';
import { ensureEmbeddings, profileVector, type Interest } from './embed';
import { loadCachedScores, monthSpend, recordSpend, saveScores, scoreWithHaiku, type LlmItem, type LlmScore } from './llm';
import { dot } from './vectors';

export const MAIN_SHORTLIST = 30;
export const CHALLENGE_SHORTLIST = 10;

export interface FunnelLog {
  stage: 'rules' | 'embeddings' | 'llm';
  considered: number;
  shortlisted?: number;
  llmScored?: number;
  llmCached?: number;
  llmCostUsd?: number;
  fallbackReason?: string;
}

export interface FunnelDeps {
  db: Firestore;
  apiKey?: string;
  monthlyCapUsd: number;
  date: string;
  log?: (msg: string, data: object) => void;
}

/** Final score for a shortlisted item: 0.6·similarity + 0.4·quality (neutral 5/10 when unscored). */
export function blend(sim: number, q: number | undefined): number {
  return 0.6 * sim + 0.4 * ((q ?? 5) / 10);
}

/** Main shortlist (top N by similarity) and a separate opposite-lean shortlist for the challenge pass. */
export function shortlist(scored: Scored[], sims: Map<string, number>, prefs: Prefs) {
  const bySim = [...scored].sort((a, b) => (sims.get(b.candidate.id) ?? -1) - (sims.get(a.candidate.id) ?? -1));
  let main: Scored[];
  if (prefs.regions) {
    // Each region with a quota gets its own slice, so a small region (e.g. India) isn't crowded out.
    const total = Math.max(1, totalPicks(prefs.regions));
    main = [];
    for (const region of REGIONS) {
      const want = prefs.regions[region] ?? 0;
      if (!want) continue;
      const k = Math.max(6, Math.round((MAIN_SHORTLIST * want) / total));
      main.push(...bySim.filter((s) => s.region === region).slice(0, k));
    }
    // Top up with the best of the rest so a thin region doesn't shrink the shortlist.
    const inMainSet = new Set(main.map((s) => s.candidate.id));
    main.push(...bySim.filter((s) => !inMainSet.has(s.candidate.id)).slice(0, Math.max(0, MAIN_SHORTLIST - main.length)));
  } else {
    main = bySim.slice(0, MAIN_SHORTLIST);
  }
  const inMain = new Set(main.map((s) => s.candidate.id));
  const challenge =
    prefs.challenge > 0 ? bySim.filter((s) => !inMain.has(s.candidate.id) && isOpposite(s, prefs)).slice(0, CHALLENGE_SHORTLIST) : [];
  return { main, challenge };
}

/** Headlines this close in meaning are the same story told differently (MiniLM vectors are unit length). */
export const SAME_STORY_COSINE = 0.8;

/** Join title clusters whose items embed nearly the same, so reworded headlines count as one story. */
export function mergeClustersByVector(scored: Scored[], vecs: Map<string, number[]>): void {
  const parent = new Map<string, string>();
  const find = (c: string): string => {
    while (parent.has(c) && parent.get(c) !== c) c = parent.get(c)!;
    return c;
  };
  const withVec = scored.filter((s) => vecs.has(s.candidate.id));
  for (let i = 0; i < withVec.length; i++) {
    const a = vecs.get(withVec[i].candidate.id)!;
    for (let j = 0; j < i; j++) {
      const ra = find(withVec[i].clusterId);
      const rb = find(withVec[j].clusterId);
      if (ra !== rb && dot(a, vecs.get(withVec[j].candidate.id)!) >= SAME_STORY_COSINE) parent.set(ra, rb);
    }
  }
  for (const s of scored) s.clusterId = find(s.clusterId);
}

/**
 * The tiered ranking funnel: rules → embeddings → one Claude Haiku call on ~40 items.
 * Each later stage is optional: if it fails, the edition ships with the stage before it.
 */
export async function runFunnel(
  cands: Candidate[],
  outlets: Map<string, Outlet>,
  prefs: Prefs & { interest?: Interest },
  deps: FunnelDeps,
): Promise<{ result: RankResult; log: FunnelLog }> {
  const scored = prepare(cands, outlets, prefs);

  // 2. Embeddings: similarity to the reader's interest profile.
  let sims: Map<string, number>;
  try {
    const vecs = await ensureEmbeddings(
      deps.db,
      scored.map((s) => ({ id: s.candidate.id, title: s.candidate.title, dek: s.candidate.dek })),
    );
    const profile = await profileVector(prefs.topics, prefs.interest);
    sims = new Map(scored.map((s) => [s.candidate.id, vecs.has(s.candidate.id) ? dot(profile, vecs.get(s.candidate.id)!) : -1]));
    mergeClustersByVector(scored, vecs);
  } catch (e) {
    return {
      result: selectEdition(scored, prefs),
      log: { stage: 'rules', considered: scored.length, fallbackReason: `embeddings: ${(e as Error).message}` },
    };
  }

  const { main, challenge } = shortlist(scored, sims, prefs);
  const short = [...main, ...challenge];
  const challengeIds = new Set(challenge.map((s) => s.candidate.id));

  // 3. Claude Haiku: quality + "why" for the shortlist, cached per article, under a monthly cap.
  let scores = new Map<string, LlmScore>();
  const log: FunnelLog = { stage: 'embeddings', considered: scored.length, shortlisted: short.length };
  try {
    scores = await loadCachedScores(deps.db, short.map((s) => s.candidate.id));
    log.llmCached = scores.size;
    const todo = short.filter((s) => !scores.has(s.candidate.id));
    if (todo.length && !deps.apiKey) log.fallbackReason = 'no ANTHROPIC_API_KEY';
    else if (todo.length && (await monthSpend(deps.db, deps.date)) >= deps.monthlyCapUsd) log.fallbackReason = 'monthly LLM budget reached';
    else if (todo.length) {
      const items: LlmItem[] = todo.map((s) => ({
        id: s.candidate.id,
        title: s.candidate.title,
        dek: s.candidate.dek,
        outlet: s.outlet.name,
        bias: s.outlet.bias,
        region: s.region,
        challenge: challengeIds.has(s.candidate.id),
      }));
      const r = await scoreWithHaiku(deps.apiKey!, items, prefs);
      await Promise.all([saveScores(deps.db, r.scores), recordSpend(deps.db, deps.date, r)]);
      for (const [id, s] of r.scores) scores.set(id, s);
      Object.assign(log, { llmScored: r.scores.size, llmCostUsd: r.costUsd });
    }
    if (scores.size) log.stage = 'llm';
  } catch (e) {
    log.fallbackReason = `llm: ${(e as Error).message}`;
  }

  const final: Scored[] = short
    .map((s) => {
      const sc = scores.get(s.candidate.id);
      return { ...s, score: blend(sims.get(s.candidate.id) ?? 0, sc?.q) - meteredPenalty(s.outlet) / 2, why: sc?.why || undefined };
    })
    .sort((a, b) => b.score - a.score);
  return { result: { ...selectEdition(final, prefs, { preferMatch: false }), considered: scored.length }, log };
}
