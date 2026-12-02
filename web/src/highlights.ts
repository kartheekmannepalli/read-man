import type { Highlight } from '@shared';

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, figcaption, pre, td, th, div, figure';

/**
 * Wrap each highlight's text in <mark data-h="id"> inside the article HTML.
 * Matching is on whitespace-collapsed text, so a passage that spans several
 * inline elements (links, emphasis) still matches; it is wrapped piece by piece.
 * The first occurrence wins. Highlights that no longer match are left out.
 */
export function markHtml(html: string, highlights: Highlight[] | undefined): string {
  if (!html || !highlights?.length) return html;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  for (const h of highlights) wrap(doc, h);
  return doc.body.innerHTML;
}

function wrap(doc: Document, h: Highlight) {
  const want = norm(h.text);
  if (!want) return;
  // Flatten text nodes into one whitespace-collapsed string, remembering where each char came from.
  const nodes: Text[] = [];
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  let flat = '';
  const map: { node: number; offset: number }[] = [];
  let lastSpace = true;
  let lastBlock: Element | null = null;
  nodes.forEach((t, ni) => {
    const s = t.data;
    // A selection across paragraphs reads as "one.\n\nStart", but the text nodes touch: add a space between blocks.
    const block = t.parentElement?.closest(BLOCK) ?? null;
    if (block !== lastBlock && !lastSpace && map.length) {
      flat += ' ';
      map.push(map[map.length - 1]);
      lastSpace = true;
    }
    lastBlock = block;
    for (let i = 0; i < s.length; i++) {
      const ws = /\s/.test(s[i]);
      if (ws && lastSpace) continue;
      flat += ws ? ' ' : s[i];
      map.push({ node: ni, offset: i });
      lastSpace = ws;
    }
  });
  const at = flat.indexOf(want);
  if (at < 0) return;
  const start = map[at];
  const end = map[at + want.length - 1];
  // Wrap the matched slice of every text node from start to end (inclusive), last first so offsets stay valid.
  for (let ni = end.node; ni >= start.node; ni--) {
    const t = nodes[ni];
    const from = ni === start.node ? start.offset : 0;
    const to = ni === end.node ? end.offset + 1 : t.data.length;
    if (to <= from || !t.data.slice(from, to).trim()) continue;
    const mid = t.splitText(from);
    mid.splitText(to - from);
    const mark = doc.createElement('mark');
    mark.dataset.h = h.id;
    mid.parentNode!.replaceChild(mark, mid);
    mark.appendChild(mid);
  }
}

export function newHighlight(text: string, note?: string): Highlight {
  const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  return { id, text: norm(text).slice(0, 2000), ...(note?.trim() ? { note: note.trim() } : {}), at: Date.now() };
}
