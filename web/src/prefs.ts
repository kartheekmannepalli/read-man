// Device-local preferences (theme, poster size, streaming region). Small enough for localStorage.
import { useSyncExternalStore } from 'react';

export type Theme = 'system' | 'light' | 'dark';
export type CardSize = 'large' | 'medium' | 'small';
export const CARD_SIZES: CardSize[] = ['large', 'medium', 'small'];

export interface Prefs {
  theme: Theme;
  /** Poster size in grids and shelves. */
  cards: CardSize;
  /** Country for "where to watch" and regional lists. */
  region: string;
}

export const REGIONS: { code: string; name: string }[] = [
  { code: 'IN', name: 'India' },
  { code: 'US', name: 'United States' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'CA', name: 'Canada' },
  { code: 'AU', name: 'Australia' },
  { code: 'AE', name: 'UAE' },
  { code: 'SG', name: 'Singapore' },
];

const KEY = 'reelist-prefs';
/** "Where to watch" always covers India and the US, starting with the chosen country. */
const ALSO_WATCH_IN = ['IN', 'US'];
export const watchRegions = (region: string) => [...new Set([region, ...ALSO_WATCH_IN])];

const DEFAULTS: Prefs = { theme: 'system', cards: 'large', region: guessRegion() };

function guessRegion(): string {
  const tag = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
  const country = tag.split('-')[1]?.toUpperCase();
  return REGIONS.some((r) => r.code === country) ? country! : 'US';
}

let current: Prefs = load();
const listeners = new Set<() => void>();

function load(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Prefs>;
    return {
      theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system',
      cards: CARD_SIZES.includes(raw.cards as CardSize) ? (raw.cards as CardSize) : DEFAULTS.cards,
      region: typeof raw.region === 'string' && /^[A-Z]{2}$/.test(raw.region) ? raw.region : DEFAULTS.region,
    };
  } catch {
    return DEFAULTS;
  }
}

export function setPrefs(patch: Partial<Prefs>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  applyPrefs(current);
  listeners.forEach((l) => l());
}

/** Theme and poster size live on <html> so CSS applies them everywhere. */
export function applyPrefs({ theme, cards }: Prefs) {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  if (cards === 'large') delete root.dataset.cards;
  else root.dataset.cards = cards;
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/** Prefs for code outside React; reads the live value. */
export function currentPrefs(): Prefs {
  return current;
}
