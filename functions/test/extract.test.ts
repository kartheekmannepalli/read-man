import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extract, rewriteImages } from '../src/lib/extract';

const html = readFileSync(new URL('./fixtures/article.html', import.meta.url), 'utf8');
const paywalled = readFileSync(new URL('./fixtures/article-paywalled.html', import.meta.url), 'utf8');

describe('extract', () => {
  const ex = extract(html, 'https://example.com/news/library-funding?utm_source=x')!;

  it('pulls the article and metadata', () => {
    expect(ex.title).toMatch(/City weighs library funding/);
    expect(ex.canonicalUrl).toBe('https://example.com/news/library-funding');
    expect(ex.publishedAt).toBe('2026-12-01T15:00:00.000Z');
    expect(ex.markedPaywalled).toBe(false);
    expect(ex.textLength).toBeGreaterThan(800);
    expect(ex.minutes).toBeGreaterThanOrEqual(1);
  });

  it('sanitizes scripts, handlers, iframes and styles', () => {
    expect(ex.html).not.toMatch(/<script|onclick|<iframe|<style|srcset/i);
    expect(ex.html).not.toMatch(/Copyright/);
  });

  it('collects absolute image URLs including lazy ones', () => {
    expect(ex.images).toEqual(['https://example.com/img/lead.jpg', 'https://cdn.example.com/chart.png']);
    expect(ex.html).toMatch(/href="https:\/\/example.com\/related"/);
  });

  it('rewrites stored images to tokens and drops the rest', () => {
    const out = rewriteImages(ex.html, new Map([['https://example.com/img/lead.jpg', 0]]));
    expect(out).toMatch(/src="mr-img:0"/);
    expect(out).not.toMatch(/chart\.png/);
  });

  it('detects JSON-LD paywall markup', () => {
    expect(extract(paywalled, 'https://example.com/a')!.markedPaywalled).toBe(true);
  });
});
