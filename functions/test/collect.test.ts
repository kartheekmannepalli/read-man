import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFeedXml, parseGdelt } from '../src/lib/collect';

const now = new Date('2026-12-02T06:00:00Z');

describe('parseFeedXml', () => {
  it('keeps fresh items with links and cleans their text', async () => {
    const xml = readFileSync(new URL('./fixtures/feed.xml', import.meta.url), 'utf8');
    const items = await parseFeedXml(xml, { domain: 'example.com' }, { url: 'x', topic: 'AI & Tech' }, now);
    expect(items).toHaveLength(1);
    const [c] = items;
    expect(c.canonicalUrl).toBe('https://example.com/tech/ai-model/?id=7');
    expect(c.title).toBe('Researchers train a new AI model on "tiny" data');
    expect(c.dek).toBe('A surprising result from a small lab.');
    expect(c.feedTopic).toBe('AI & Tech');
    expect(c.words).toBe(460);
    expect(c.source).toBe('rss');
  });
});

describe('parseGdelt', () => {
  it('keeps only known outlets inside 24h', () => {
    const json = JSON.stringify({
      articles: [
        { url: 'https://www.bbc.co.uk/news/a', title: 'Known', seendate: '20261202T050000Z', domain: 'bbc.co.uk', language: 'English' },
        { url: 'https://random.example/a', title: 'Unknown', seendate: '20261202T050000Z', domain: 'random.example', language: 'English' },
        { url: 'https://www.bbc.co.uk/news/b', title: 'Stale', seendate: '20261128T050000Z', domain: 'bbc.co.uk', language: 'English' },
      ],
    });
    const out = parseGdelt(json, 'World', new Set(['bbc.co.uk']), now);
    expect(out.map((c) => c.title)).toEqual(['Known']);
    expect(out[0].feedTopic).toBe('World');
  });

  it('tolerates GDELT plain-text errors', () => {
    expect(parseGdelt('Your query was too short', 'World', new Set(), now)).toEqual([]);
  });
});
