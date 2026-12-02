import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { Leaning, Topic } from '@shared';

export const LLM_MODEL = 'claude-haiku-5-5';
// Claude Haiku 5.5 list prices, USD per million tokens (prompts under 100K tokens).
const PRICE_IN = 0.1;
const PRICE_OUT = 0.5;

export interface LlmItem {
  id: string;
  title: string;
  dek: string;
  outlet: string;
  bias: string | null;
  /** What the story is about: US, India or World. Indian outlets' bias is on India's spectrum. */
  region?: string;
  /** Shortlisted for the "outside your bubble" pass. */
  challenge: boolean;
}

export interface LlmScore {
  q: number;
  why: string;
}

const SYSTEM = `You help pick a short, high-quality morning news edition for one reader.

You get a list of news items (headline, dek, outlet, outlet bias, region). The reader follows US, Indian and world news; an Indian outlet's bias is rated on India's political spectrum, not the US one. Rate each item's quality from 0 to 10:
- High: substantive original reporting, clear explainers, careful analysis, and well-argued opinion that engages the other side.
- Low: outrage or rage-bait framing, clickbait, thin rewrites of other outlets, live blogs, listicles, celebrity gossip, product promotions.
Judge quality and importance, not whether the reader would agree. Items marked "challenge": true come from the other side of the reader's politics; for those, reward pieces that make a reasoned case a thoughtful person could learn from.

For each item also write "why": a plain reason this is worth the reader's time, at most 12 words, no hype, no emoji, not repeating the headline.

Return every item exactly once, using the given id.`;

const Output = z.object({
  scores: z.array(
    z.object({
      id: z.string(),
      q: z.number(),
      why: z.string(),
    }),
  ),
});

export interface LlmResult {
  scores: Map<string, LlmScore>;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/**
 * ONE call per morning: titles, deks, outlets and bias only, never article text.
 * The fixed system prompt and the profile block sit before a cache breakpoint.
 */
export async function scoreWithHaiku(
  apiKey: string,
  items: LlmItem[],
  reader: { topics: Topic[]; leaning: Leaning; leaningIndia?: Leaning },
): Promise<LlmResult> {
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 2 });
  // Short ids keep the prompt and the output small.
  const byShort = new Map(items.map((x, i) => [String(i + 1), x.id]));
  const list = items.map((x, i) => ({
    id: String(i + 1),
    headline: x.title,
    dek: x.dek.slice(0, 240),
    outlet: x.outlet,
    bias: x.bias ?? 'unrated',
    ...(x.region ? { region: x.region } : {}),
    ...(x.challenge ? { challenge: true } : {}),
  }));

  const res = await client.messages.parse({
    model: LLM_MODEL,
    max_tokens: 6000,
    output_config: { effort: 'low', format: zodOutputFormat(Output) },
    system: [{ type: 'text', text: SYSTEM }],
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Reader profile\nTopics they follow: ${reader.topics.join(', ')}\nPolitical leaning on US politics: ${reader.leaning}\nPolitical leaning on Indian politics: ${reader.leaningIndia ?? 'Center'}`,
            cache_control: { type: 'ephemeral' },
          },
          { type: 'text', text: `Items:\n${JSON.stringify(list)}` },
        ],
      },
    ],
  });

  if (res.stop_reason === 'refusal') throw new Error(`LLM refused (${res.stop_details?.category ?? 'unknown'})`);
  if (res.stop_reason === 'max_tokens') throw new Error('LLM output was cut off');
  const parsed = res.parsed_output;
  if (!parsed) throw new Error('LLM output did not match the schema');

  const scores = new Map<string, LlmScore>();
  for (const s of parsed.scores) {
    const id = byShort.get(s.id);
    if (!id) continue;
    scores.set(id, { q: Math.max(0, Math.min(10, s.q)), why: s.why.trim().split(/\s+/).slice(0, 14).join(' ') });
  }
  const u = res.usage;
  const inputTokens = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  const outputTokens = u.output_tokens;
  // Conservative: cache reads/writes are priced as plain input.
  const costUsd = (inputTokens * PRICE_IN + outputTokens * PRICE_OUT) / 1e6;
  return { scores, inputTokens, outputTokens, costUsd };
}

export const monthKey = (date: string) => date.slice(0, 7);

/** stats/llm/months/{yyyy-mm} */
export async function monthSpend(db: Firestore, date: string): Promise<number> {
  return ((await db.doc(`stats/llm/months/${monthKey(date)}`).get()).get('costUsd') as number | undefined) ?? 0;
}

export async function recordSpend(db: Firestore, date: string, r: Pick<LlmResult, 'inputTokens' | 'outputTokens' | 'costUsd'>) {
  await db.doc(`stats/llm/months/${monthKey(date)}`).set(
    {
      calls: FieldValue.increment(1),
      inputTokens: FieldValue.increment(r.inputTokens),
      outputTokens: FieldValue.increment(r.outputTokens),
      costUsd: FieldValue.increment(r.costUsd),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}

/** llmScores/{articleId}: cached per article, never re-scored. */
export async function loadCachedScores(db: Firestore, ids: string[]): Promise<Map<string, LlmScore>> {
  const out = new Map<string, LlmScore>();
  for (let i = 0; i < ids.length; i += 300) {
    const refs = ids.slice(i, i + 300).map((id) => db.doc(`llmScores/${id}`));
    if (!refs.length) continue;
    for (const s of await db.getAll(...refs)) if (s.exists) out.set(s.id, s.data() as LlmScore);
  }
  return out;
}

export async function saveScores(db: Firestore, scores: Map<string, LlmScore>) {
  const batch = db.batch();
  for (const [id, s] of scores) batch.set(db.doc(`llmScores/${id}`), { ...s, model: LLM_MODEL, at: FieldValue.serverTimestamp() });
  await batch.commit();
}
