import { describe, expect, it } from 'vitest';
import { articleId, canonicalizeUrl, matchOutletDomain } from '../src/lib/url';

describe('canonicalizeUrl', () => {
  it('strips tracking, fragment, www and trailing slash; sorts params', () => {
    expect(canonicalizeUrl('http://WWW.Example.com/a/b/?utm_source=x&z=1&a=2&fbclid=9#frag')).toBe(
      'https://example.com/a/b/?a=2&z=1',
    );
    expect(canonicalizeUrl('https://example.com/a/b/')).toBe('https://example.com/a/b');
    expect(canonicalizeUrl('https://example.com/')).toBe('https://example.com/');
  });

  it('gives the same id for equivalent URLs', () => {
    const a = articleId(canonicalizeUrl('https://www.example.com/story?utm_medium=rss'));
    const b = articleId(canonicalizeUrl('http://example.com/story/'));
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe('matchOutletDomain', () => {
  const known = new Set(['bbc.co.uk', 'nytimes.com']);
  it('matches subdomains to the outlet domain', () => {
    expect(matchOutletDomain('feeds.bbci.co.uk', known)).toBeNull();
    expect(matchOutletDomain('www.bbc.co.uk', known)).toBe('bbc.co.uk');
    expect(matchOutletDomain('cooking.nytimes.com', known)).toBe('nytimes.com');
    expect(matchOutletDomain('example.com', known)).toBeNull();
  });
});
