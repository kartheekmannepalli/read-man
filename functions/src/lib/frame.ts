import { HONEST_UA } from './save';

/**
 * Can this page be shown inside Read Man's in-app viewer (an iframe)?
 * Only response headers are read; the body is discarded, nothing is stored.
 */
export function frameableFromHeaders(h: Headers, appOrigins: string[]): boolean {
  const xfo = (h.get('x-frame-options') || '').trim().toLowerCase();
  if (xfo === 'deny' || xfo === 'sameorigin' || xfo.startsWith('allow-from')) return false;
  for (const csp of (h.get('content-security-policy') || '').split(',')) {
    const dir = csp
      .split(';')
      .map((d) => d.trim())
      .find((d) => /^frame-ancestors\s/i.test(d) || d.toLowerCase() === 'frame-ancestors');
    if (!dir) continue;
    const sources = dir.split(/\s+/).slice(1).map((s) => s.toLowerCase());
    if (sources.includes('*')) continue;
    const ok = appOrigins.some((o) => {
      const host = new URL(o).host;
      return sources.some((s) => s === o || s === host || s === `https://${host}` || (s.startsWith('https://*.') && host.endsWith(s.slice(9))));
    });
    if (!ok) return false;
  }
  return true;
}

/** Refuse obvious internal targets: this endpoint fetches whatever URL it's given. */
export function isPublicHttpUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h === 'metadata.google.internal') return null;
  if (/^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return null; // IP literals
  return u;
}

export async function checkFrameable(raw: string, appOrigins: string[]): Promise<boolean> {
  const url = isPublicHttpUrl(raw);
  if (!url) return false;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': HONEST_UA, Accept: 'text/html' },
      redirect: 'follow',
      signal: AbortSignal.timeout(5000),
    });
    res.body?.cancel().catch(() => {});
    if (!res.ok) return false;
    return frameableFromHeaders(res.headers, appOrigins);
  } catch {
    return false;
  }
}
