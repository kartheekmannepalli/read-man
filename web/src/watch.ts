// "Where to watch": one row per service, the way Google shows it, from TMDB's JustWatch offers.
import type { Provider, WatchProviders } from './types';

export type OfferKind = 'stream' | 'free' | 'rent' | 'buy';

export interface Offer {
  provider: Provider;
  kinds: OfferKind[];
}

const ORDER: OfferKind[] = ['stream', 'free', 'rent', 'buy'];

/** Merges a service's offers into one row (Google Play's rent and buy are one row), subscriptions first. */
export function offers(p: WatchProviders | null): Offer[] {
  if (!p) return [];
  const byId = new Map<number, Offer>();
  for (const kind of ORDER) {
    for (const provider of p[kind]) {
      const o = byId.get(provider.id) ?? { provider, kinds: [] };
      if (!o.kinds.includes(kind)) o.kinds.push(kind);
      byId.set(provider.id, o);
    }
  }
  // Insertion order already ranks by best kind, then TMDB's display priority within it.
  return [...byId.values()];
}

export function offerLabel(kinds: OfferKind[]): string {
  const has = (k: OfferKind) => kinds.includes(k);
  const head = has('stream') ? 'Subscription' : has('free') ? 'Free' : null;
  const paid = has('rent') && has('buy') ? 'rent or buy' : has('rent') ? 'rent' : has('buy') ? 'buy' : null;
  if (head && paid) return `${head} · also ${paid}`;
  if (head) return head;
  return paid ? paid[0].toUpperCase() + paid.slice(1) : '';
}

/**
 * Search pages on the services whose URLs are stable. On Android they open the service's app when
 * it's installed. Matched by name because TMDB's provider ids differ between regions.
 */
const SEARCH: [RegExp, (q: string) => string][] = [
  [/^netflix/i, (q) => `https://www.netflix.com/search?q=${q}`],
  [/prime video|amazon video/i, (q) => `https://www.primevideo.com/search?phrase=${q}`],
  [/^youtube/i, (q) => `https://www.youtube.com/results?search_query=${q}`],
  [/google play/i, (q) => `https://play.google.com/store/search?q=${q}&c=movies`],
  [/^apple tv/i, (q) => `https://tv.apple.com/search?term=${q}`],
];

/**
 * Where the Watch button goes: the service's own search for the title when we know its URL, else a
 * Google search for the title on that service, whose top result is usually the service's own page.
 */
export function watchLink(service: string, title: string, year: number | null): string {
  const q = encodeURIComponent(title);
  const known = SEARCH.find(([re]) => re.test(service));
  if (known) return known[1](q);
  return `https://www.google.com/search?q=${encodeURIComponent(`watch ${title}${year ? ` ${year}` : ''} on ${service}`)}`;
}
