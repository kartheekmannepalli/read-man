import type { Topic } from './types';

/**
 * Keyword hints used to tag items from general feeds (front pages, HN, GDELT)
 * with a topic. Matching is on whole words in title + dek, case-insensitive.
 * Week 4 replaces this with embeddings; this is the free, rule-based pass.
 */
export const TOPIC_KEYWORDS: Record<Topic, string[]> = {
  World: [
    'ukraine', 'russia', 'china', 'gaza', 'israel', 'iran', 'india', 'europe', 'eu', 'un',
    'nato', 'africa', 'ceasefire', 'refugees', 'diplomat', 'diplomacy', 'foreign', 'prime minister',
    'election abroad', 'summit', 'war', 'sanctions', 'taiwan', 'korea', 'japan', 'mexico', 'brazil',
  ],
  Politics: [
    'congress', 'senate', 'house', 'white house', 'president', 'trump', 'democrats', 'republicans',
    'gop', 'election', 'campaign', 'supreme court', 'governor', 'legislation', 'bill', 'vote',
    'voters', 'poll', 'policy', 'administration', 'lawmakers', 'impeachment', 'midterms',
  ],
  'AI & Tech': [
    'ai', 'artificial intelligence', 'openai', 'anthropic', 'claude', 'chatgpt', 'gemini', 'llm',
    'machine learning', 'model', 'chip', 'chips', 'nvidia', 'apple', 'google', 'microsoft', 'meta',
    'software', 'startup', 'cybersecurity', 'hack', 'hackers', 'robot', 'robotics', 'semiconductor',
    'iphone', 'android', 'app', 'tech', 'technology', 'programming', 'open source', 'quantum computing',
  ],
  Science: [
    'science', 'scientists', 'study', 'research', 'researchers', 'physics', 'biology', 'chemistry',
    'climate', 'evolution', 'fossil', 'species', 'genome', 'dna', 'ocean', 'quantum', 'experiment',
    'archaeology', 'ecology', 'geology', 'earthquake',
  ],
  Business: [
    'economy', 'economic', 'markets', 'stocks', 'stock market', 'fed', 'federal reserve', 'inflation',
    'interest rates', 'jobs report', 'earnings', 'merger', 'acquisition', 'ipo', 'tariffs', 'trade',
    'company', 'ceo', 'investors', 'recession', 'gdp', 'bank', 'banks', 'retail',
  ],
  Health: [
    'health', 'medicine', 'medical', 'doctors', 'hospital', 'vaccine', 'vaccines', 'virus', 'covid',
    'cancer', 'disease', 'fda', 'cdc', 'drug', 'drugs', 'mental health', 'nutrition', 'obesity',
    'alzheimer', 'outbreak', 'patients', 'therapy',
  ],
  Space: [
    'space', 'nasa', 'spacex', 'rocket', 'launch', 'mars', 'moon', 'lunar', 'astronaut', 'astronauts',
    'telescope', 'webb', 'galaxy', 'planet', 'exoplanet', 'asteroid', 'orbit', 'satellite', 'starship',
    'black hole', 'esa',
  ],
  Sports: [
    'nfl', 'nba', 'mlb', 'nhl', 'soccer', 'football', 'basketball', 'baseball', 'tennis', 'golf',
    'olympics', 'world cup', 'premier league', 'championship', 'playoffs', 'coach', 'quarterback',
    'cricket', 'f1', 'formula 1', 'super bowl',
  ],
  Culture: [
    'film', 'movie', 'movies', 'music', 'album', 'book', 'books', 'novel', 'art', 'artist', 'museum',
    'television', 'tv', 'series', 'streaming', 'netflix', 'theater', 'theatre', 'culture', 'review',
    'oscars', 'grammys', 'fashion', 'food',
  ],
  'Long reads': ['essay', 'longread', 'long read', 'the long read', 'feature', 'profile', 'investigation'],
};

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const TOPIC_PATTERNS: [Topic, RegExp[]][] = (Object.keys(TOPIC_KEYWORDS) as Topic[]).map((t) => [
  t,
  TOPIC_KEYWORDS[t].map((k) => new RegExp(`\\b${escapeRegex(k)}\\b`, 'i')),
]);

/** Count keyword hits per topic. Returns the best topic, or null if nothing hit. */
export function classifyTopic(text: string): Topic | null {
  let best: Topic | null = null;
  let bestHits = 0;
  for (const [topic, patterns] of TOPIC_PATTERNS) {
    let hits = 0;
    for (const p of patterns) if (p.test(text)) hits++;
    if (hits > bestHits) {
      best = topic;
      bestHits = hits;
    }
  }
  return best;
}
