import { JSDOM, VirtualConsole } from 'jsdom';

/** Pages are full of CSS jsdom can't parse; its console noise isn't useful in our logs. */
const quiet = () => new VirtualConsole();
import { Readability } from '@mozilla/readability';
import createDOMPurify from 'dompurify';

export const MIN_TEXT_CHARS = 800;
export const MAX_IMAGES = 15;
const WORDS_PER_MINUTE = 230;

export interface Extracted {
  title: string;
  byline: string | null;
  siteName: string | null;
  excerpt: string;
  /** Sanitized article HTML. Image src values are absolute URLs at this point. */
  html: string;
  textLength: number;
  minutes: number;
  /** Absolute image URLs in document order, at most MAX_IMAGES. */
  images: string[];
  /** JSON-LD says isAccessibleForFree: false. */
  markedPaywalled: boolean;
  canonicalUrl: string | null;
  publishedAt: string | null;
}

function jsonLdBlocks(doc: Document): unknown[] {
  const out: unknown[] = [];
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(s.textContent || '');
      const stack = [data];
      while (stack.length) {
        const x = stack.pop();
        if (Array.isArray(x)) stack.push(...x);
        else if (x && typeof x === 'object') {
          out.push(x);
          const graph = (x as Record<string, unknown>)['@graph'];
          if (graph) stack.push(graph);
        }
      }
    } catch {
      /* ignore malformed JSON-LD */
    }
  }
  return out;
}

function isFalse(v: unknown): boolean {
  return v === false || (typeof v === 'string' && v.toLowerCase() === 'false');
}

export function detectPaywallMarkup(doc: Document): boolean {
  return jsonLdBlocks(doc).some((b) => isFalse((b as Record<string, unknown>).isAccessibleForFree));
}

function publishedFrom(doc: Document): string | null {
  for (const b of jsonLdBlocks(doc)) {
    const d = (b as Record<string, unknown>).datePublished;
    if (typeof d === 'string' && !Number.isNaN(Date.parse(d))) return new Date(d).toISOString();
  }
  const meta = doc.querySelector('meta[property="article:published_time"]')?.getAttribute('content');
  return meta && !Number.isNaN(Date.parse(meta)) ? new Date(meta).toISOString() : null;
}

/** Lazy-loading sites put the real URL in data-* attributes. Promote it before Readability runs. */
function promoteLazyImages(doc: Document) {
  for (const img of doc.querySelectorAll('img')) {
    const lazy = img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('data-lazy-src');
    const src = img.getAttribute('src') || '';
    if (lazy && (!src || src.startsWith('data:'))) img.setAttribute('src', lazy);
  }
}

export function extract(html: string, url: string): Extracted | null {
  const dom = new JSDOM(html, { url, virtualConsole: quiet() });
  const doc = dom.window.document;
  const markedPaywalled = detectPaywallMarkup(doc);
  const canonicalUrl = doc.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null;
  const publishedAt = publishedFrom(doc);
  promoteLazyImages(doc);

  const article = new Readability(doc, { keepClasses: false }).parse();
  if (!article || !article.content) return null;

  // Sanitize in a fresh window so nothing from the source page's DOM leaks through.
  const purifyWindow = new JSDOM('', { url, virtualConsole: quiet() }).window;
  const purify = createDOMPurify(purifyWindow as unknown as Parameters<typeof createDOMPurify>[0]);
  const clean = purify.sanitize(article.content, {
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed', 'video', 'audio', 'source'],
    FORBID_ATTR: ['style', 'class', 'id', 'srcset', 'sizes', 'loading'],
  }) as string;

  // Resolve image URLs and links to absolute, collect images.
  const out = new JSDOM(`<body>${clean}</body>`, { url, virtualConsole: quiet() }).window.document;
  const images: string[] = [];
  for (const img of out.querySelectorAll('img')) {
    const src = img.getAttribute('src');
    let abs: string | null = null;
    try {
      abs = src ? new URL(src, url).toString() : null;
    } catch {
      abs = null;
    }
    if (!abs || !/^https?:/.test(abs) || images.length >= MAX_IMAGES) {
      img.remove();
      continue;
    }
    img.setAttribute('src', abs);
    images.push(abs);
  }
  for (const a of out.querySelectorAll('a[href]')) {
    try {
      a.setAttribute('href', new URL(a.getAttribute('href')!, url).toString());
      a.setAttribute('rel', 'noopener noreferrer');
      a.setAttribute('target', '_blank');
    } catch {
      a.removeAttribute('href');
    }
  }

  const text = (article.textContent || '').replace(/\s+/g, ' ').trim();
  return {
    title: (article.title || doc.title || '').trim(),
    byline: article.byline?.trim() || null,
    siteName: article.siteName?.trim() || null,
    excerpt: (article.excerpt || '').trim(),
    html: out.body.innerHTML,
    textLength: text.length,
    minutes: Math.max(1, Math.round(text.split(' ').length / WORDS_PER_MINUTE)),
    images,
    markedPaywalled,
    canonicalUrl,
    publishedAt,
  };
}

/** Swap each stored image's absolute URL for an `mr-img:<n>` token the reader resolves from Storage. */
export function rewriteImages(html: string, stored: Map<string, number>): string {
  const doc = new JSDOM(`<body>${html}</body>`, { virtualConsole: quiet() }).window.document;
  for (const img of doc.querySelectorAll('img')) {
    const n = stored.get(img.getAttribute('src') || '');
    if (n === undefined) img.remove();
    else img.setAttribute('src', `mr-img:${n}`);
  }
  return doc.body.innerHTML;
}
