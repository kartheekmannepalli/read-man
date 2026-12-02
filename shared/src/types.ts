// Shared data model for Morning Read. Mirrors the Firestore layout in CLAUDE.md.

export const LEANINGS = ['Left', 'Lean Left', 'Center', 'Lean Right', 'Right'] as const;
export type Leaning = (typeof LEANINGS)[number];

/** Outlet-level bias rating. Same scale as a user's leaning. */
export type Bias = Leaning;

export const TOPICS = [
  'World',
  'Politics',
  'AI & Tech',
  'Science',
  'Business',
  'Health',
  'Space',
  'Sports',
  'Culture',
  'Long reads',
] as const;
export type Topic = (typeof TOPICS)[number];

export type Paywall = 'none' | 'metered' | 'hard';
export type Theme = 'system' | 'light' | 'dark';
export type TextSize = 'sm' | 'md' | 'lg' | 'xl';
export type ChallengeCount = 0 | 1 | 2;
export type PicksPerDay = 3 | 5 | 7;

/** users/{uid} */
export interface Prefs {
  leaning: Leaning;
  topics: Topic[];
  /** Local time in America/Los_Angeles, "HH:mm". */
  deliverAt: string;
  picksPerDay: PicksPerDay;
  challenge: ChallengeCount;
  theme: Theme;
  textSize: TextSize;
}

export interface UserDoc extends Partial<Prefs> {
  onboardedAt?: unknown;
  updatedAt?: unknown;
}

export const DEFAULT_PREFS: Prefs = {
  leaning: 'Center',
  topics: ['World', 'AI & Tech', 'Science'],
  deliverAt: '06:30',
  picksPerDay: 5,
  challenge: 2,
  theme: 'system',
  textSize: 'md',
};

/** One feed belonging to an outlet. `topic` is set for section feeds. */
export interface Feed {
  url: string;
  topic?: Topic;
}

/** outlets/{domain} and seed/outlets.json */
export interface Outlet {
  domain: string;
  name: string;
  bias: Bias;
  paywall: Paywall;
  feeds: Feed[];
}

/** articles/{articleId} */
export interface Article {
  id: string;
  url: string;
  canonicalUrl: string;
  title: string;
  dek: string;
  outlet: string;
  outletDomain: string;
  /** null for pasted links from outlets that aren't in outlets.json. */
  bias: Bias | null;
  topic: Topic | null;
  publishedAt: string; // ISO 8601
  byline?: string | null;
  minutes: number | null;
  paywalled: boolean;
  paywall: Paywall;
  clusterId: string;
  storagePath?: string;
  imagePaths?: string[];
}

/** candidates/{yyyy-mm-dd}/items/{articleId}: raw collected item. */
export interface Candidate {
  id: string;
  url: string;
  canonicalUrl: string;
  title: string;
  dek: string;
  outletDomain: string;
  /** Topic from a section feed, if any. */
  feedTopic: Topic | null;
  publishedAt: string; // ISO 8601
  /** Word count of the feed's own text, when it ships full content. */
  words: number | null;
  source: 'rss' | 'hn' | 'gdelt';
}

/** A ranked pick inside an edition. */
export interface EditionPick {
  articleId: string;
  why: string;
  score: number;
}

/** users/{uid}/editions/{yyyy-mm-dd} */
export interface Edition {
  date: string;
  picks: string[];
  challenge: string[];
  /** Why each article was picked, keyed by articleId. */
  why: Record<string, string>;
  createdAt: unknown;
  /** How many candidates the ranker saw, for debugging. */
  candidateCount?: number;
}

export type SavedSource = 'pick' | 'link' | 'share';
export type SavedStatus = 'pending' | 'ready' | 'paywalled' | 'failed';

/** users/{uid}/saved/{articleId} */
export interface SavedItem {
  url: string;
  title?: string;
  outlet?: string;
  excerpt?: string;
  minutes?: number | null;
  savedAt: unknown;
  source: SavedSource;
  status: SavedStatus;
  /** Human-readable reason when status is failed or paywalled. */
  error?: string;
  readyAt?: unknown;
  readAt?: unknown;
}
