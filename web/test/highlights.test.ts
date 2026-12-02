// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { markHtml, newHighlight } from '../src/highlights';
import { sharedUrl } from '../src/screens/Share';

describe('markHtml', () => {
  it('wraps a passage that spans inline elements', () => {
    const html = '<p>The <a href="x">central bank</a> held rates   steady on Tuesday.</p>';
    const h = newHighlight('central bank held rates steady');
    const out = markHtml(html, [h]);
    expect(out.match(/<mark data-h=/g)).toHaveLength(2);
    const doc = new DOMParser().parseFromString(out, 'text/html');
    expect([...doc.querySelectorAll('mark')].map((m) => m.textContent).join('')).toBe('central bank held rates   steady');
    expect(doc.body.textContent).toBe('The central bank held rates   steady on Tuesday.');
  });

  it('leaves the html alone when the passage is gone', () => {
    const html = '<p>Hello world</p>';
    expect(markHtml(html, [newHighlight('not here')])).toBe(html);
  });

  it('matches across paragraphs', () => {
    const out = markHtml('<p>End of one.</p><p>Start of two.</p>', [newHighlight('one.\n\nStart')]);
    expect(out).toContain('<mark');
  });
});

describe('sharedUrl', () => {
  it('finds the link wherever Android puts it', () => {
    expect(sharedUrl(new URLSearchParams('url=https%3A%2F%2Fa.com%2Fx'))).toBe('https://a.com/x');
    expect(sharedUrl(new URLSearchParams('title=Hi&text=Read+this+https%3A%2F%2Fscroll.in%2Farticle%2F1'))).toBe('https://scroll.in/article/1');
    expect(sharedUrl(new URLSearchParams('text=no+link'))).toBeNull();
  });
});
