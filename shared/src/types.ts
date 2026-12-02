// Shared data model for Read Man. Mirrors the Firestore layout in CLAUDE.md.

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

/** Where a story is about. Outlets have a home region; feeds and keywords refine it per story. */
export const REGIONS = ['US', 'India', 'World'] as const;
export type Region = (typeof REGIONS)[number];
/** How many picks a day from each region. */
export type RegionMix = Record<Region, number>;
export type Theme = 'system' | 'light' | 'dark';
export type TextSize = 'sm' | 'md' | 'lg' | 'xl';
export type ChallengeCount = 0 | 1 | 2;
/** Total picks a day; equals the sum of the region mix when one is set. */
export type PicksPerDay = number;

/** users/{uid} */
export interface Prefs {
  /** Leaning on US politics; also used for World stories. */
  leaning: Leaning;
  /** Leaning on Indian politics (Indian outlets are rated on India's own spectrum). */
  leaningIndia: Leaning;
  topics: Topic[];
  /** Local time in America/Los_Angeles, "HH:mm". */
  deliverAt: string;
  picksPerDay: PicksPerDay;
  /** Daily picks per region. */
  regions?: RegionMix;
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
  leaningIndia: 'Center',
  topics: ['World', 'AI & Tech', 'Science'],
  deliverAt: '06:30',
  picksPerDay: 5,
  regions: { US: 2, India: 2, World: 1 },
  challenge: 2,
  theme: 'system',
  textSize: 'md',
};

/** One feed belonging to an outlet. `topic` is set for section feeds. */
export interface Feed {
  url: string;
  topic?: Topic;
  /** Set for feeds that are clearly about one region (e.g. a World section). */
  region?: Region;
}

/** outlets/{domain} and seed/outlets.json */
export interface Outlet {
  domain: string;
  name: string;
  /** Rated on the spectrum of the outlet's home region (US or India). */
  bias: Bias;
  paywall: Paywall;
  /** Home region: where the outlet is based and what it mostly covers. */
  region: Region;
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
  /** What the story is about (US, India or World). */
  region?: Region;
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
  /** Region from a section feed or a region-specific query, if any. */
  feedRegion?: Region | null;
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
/**
 * ready: full text stored for the reader. external: "Read on site" (metered or login-only
 * pages, or only a preview was readable), opens the original where the reader's own
 * meter or subscription applies. blocked: the site refuses automated readers.
 * paywalled: a hard-paywall outlet. failed: something went wrong (retryable).
 */
export type SavedStatus = 'pending' | 'ready' | 'external' | 'blocked' | 'paywalled' | 'failed';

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
  /** Kept but hidden from "To read" and "Finished". */
  archivedAt?: unknown;
  /** How far through the article the reader got, 0–1. */
  progress?: number;
  highlights?: Highlight[];
}

/** A passage the reader marked, with an optional note. Stored on the saved item. */
export interface Highlight {
  id: string;
  text: string;
  note?: string;
  /** ms since epoch */
  at: number;
}
