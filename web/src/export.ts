import type { SavedEntry } from './hooks';

function tsDate(v: unknown): string {
  const d = v && typeof (v as { toDate?: () => Date }).toDate === 'function' ? (v as { toDate: () => Date }).toDate() : null;
  return d ? d.toISOString().slice(0, 10) : '';
}

/** One article's highlights as Markdown (also used by the reader's "Copy"). */
export function highlightsMarkdown(s: Pick<SavedEntry, 'title' | 'url' | 'outlet' | 'highlights'>): string {
  const lines = [`## [${s.title || s.url}](${s.url})`];
  if (s.outlet) lines.push(`*${s.outlet}*`);
  for (const h of s.highlights ?? []) {
    lines.push('', `> ${h.text.replace(/\s*\n\s*/g, ' ')}`);
    if (h.note) lines.push('', h.note);
  }
  return lines.join('\n');
}

/** Download the whole reading list (with highlights and notes) as a Markdown file. */
export function exportMarkdown(items: SavedEntry[]) {
  const parts = ['# Morning Read: reading list', '', `Exported ${new Date().toISOString().slice(0, 10)}`, ''];
  for (const s of items) {
    parts.push(highlightsMarkdown(s));
    const meta = [s.readAt ? `finished ${tsDate(s.readAt)}` : 'unread', s.archivedAt ? 'archived' : '', `saved ${tsDate(s.savedAt)}`]
      .filter(Boolean)
      .join(' · ');
    parts.push('', `<sub>${meta}</sub>`, '');
  }
  const blob = new Blob([parts.join('\n')], { type: 'text/markdown' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `morning-read-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
