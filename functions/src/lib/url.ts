import { createHash } from 'node:crypto';

const TRACKING_PARAMS = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|cmpid$|ref$|ref_src$|smid$|smtyp$|ito$|taid$|at_medium$|at_campaign$|cid$|src$|partner$|ns_|sr_share$|guccounter$)/i;

/**
 * Canonical form of an article URL: https, lowercase host without www.,
 * no fragment, no tracking params, sorted remaining params, no trailing slash.
 */
export function canonicalizeUrl(raw: string): string {
  const u = new URL(raw.trim());
  u.protocol = 'https:';
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
  u.hash = '';
  u.port = '';
  const keep = [...u.searchParams.entries()]
    .filter(([k]) => !TRACKING_PARAMS.test(k))
    .sort(([a], [b]) => a.localeCompare(b));
  u.search = '';
  for (const [k, v] of keep) u.searchParams.append(k, v);
  let s = u.toString();
  if (u.pathname.length > 1 && s.endsWith('/') && !u.search) s = s.slice(0, -1);
  return s;
}

/** articleId = sha1(canonical URL). */
export function articleId(canonicalUrl: string): string {
  return createHash('sha1').update(canonicalUrl).digest('hex');
}

/** Registrable-ish domain without www. Good enough for matching outlets.json. */
export function domainOf(url: string): string {
  return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
}

/**
 * Find the outlet domain a hostname belongs to, e.g. "feeds.bbci.co.uk" has no
 * match but "edition.cnn.com" matches "cnn.com". Returns null when unknown.
 */
export function matchOutletDomain(host: string, known: Set<string>): string | null {
  const parts = host.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const candidate = parts.slice(i).join('.');
    if (known.has(candidate)) return candidate;
  }
  return null;
}
