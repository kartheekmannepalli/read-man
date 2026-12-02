import { TOPIC_KEYWORDS } from './topics';
import type { Region, RegionMix } from './types';

function patterns(words: string[]): RegExp[] {
  return words.map((k) => new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
}

const INDIA = patterns([
  'india', 'indian', 'indians', 'modi', 'narendra modi', 'rahul gandhi', 'bjp', 'lok sabha', 'rajya sabha', 'aap',
  'delhi', 'new delhi', 'mumbai', 'bengaluru', 'bangalore', 'kolkata', 'chennai', 'hyderabad', 'pune', 'ahmedabad',
  'kerala', 'tamil nadu', 'karnataka', 'maharashtra', 'uttar pradesh', 'bihar', 'gujarat', 'punjab', 'kashmir',
  'west bengal', 'telangana', 'andhra pradesh', 'assam', 'rajasthan', 'odisha', 'rupee', 'rbi', 'sensex', 'nifty',
  'isro', 'bcci', 'ipl', 'supreme court of india', 'election commission of india', 'niti aayog',
]);

const US = patterns([
  'usa', 'united states', 'america', 'american', 'americans', 'washington', 'white house', 'congress',
  'senate', 'senator', 'house republicans', 'house democrats', 'trump', 'biden', 'democrats', 'republicans', 'gop',
  'supreme court', 'federal reserve', 'pentagon', 'fbi', 'irs', 'medicare', 'medicaid', 'california', 'texas',
  'new york', 'florida', 'illinois', 'georgia', 'ohio', 'pennsylvania', 'arizona', 'michigan', 'nfl', 'nba', 'mlb',
]).concat([/\bU\.S\b/, /\bUS\b/]); // case-sensitive: not the word "us"

// World = international affairs vocabulary (shared with topic tagging).
const WORLD = patterns(TOPIC_KEYWORDS.World);

const hits = (ps: RegExp[], text: string) => ps.reduce((n, p) => n + (p.test(text) ? 1 : 0), 0);

/**
 * Region for one story. A section feed's region wins; then India keywords; then US vs world
 * vocabulary; then the outlet's home region.
 */
export function classifyRegion(text: string, outletRegion: Region, feedRegion?: Region | null): Region {
  if (feedRegion) return feedRegion;
  if (hits(INDIA, text) > 0) return 'India';
  const us = hits(US, text);
  const world = hits(WORLD, text);
  if (us > 0 && us >= world) return 'US';
  if (world > 0) return 'World';
  return outletRegion;
}

export function totalPicks(mix: RegionMix): number {
  return mix.US + mix.India + mix.World;
}
