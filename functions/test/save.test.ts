import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Outlet } from '@shared';
import { processSave } from '../src/lib/save';

const html = readFileSync(new URL('./fixtures/article.html', import.meta.url), 'utf8');
const paywalled = readFileSync(new URL('./fixtures/article-paywalled.html', import.meta.url), 'utf8');

const outlets = new Map<string, Outlet>([
  ['example.com', { domain: 'example.com', name: 'Example News', bias: 'Center', paywall: 'none', region: 'US', feeds: [] }],
  ['wsj.com', { domain: 'wsj.com', name: 'WSJ', bias: 'Lean Right', paywall: 'hard', region: 'US', feeds: [] }],
]);

function fakeBucket() {
  const files = new Map<string, { data: unknown; contentType?: string }>();
  return {
    files,
    file: (path: string) => ({
      save: async (data: unknown, opts: { contentType?: string }) => {
        files.set(path, { data, contentType: opts.contentType });
      },
    }),
  };
}
const fakeDb = { doc: () => ({ get: async () => ({ data: () => undefined }) }) };

function mockFetch(routes: Record<string, () => Response>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const u = input.toString();
      const hit = Object.keys(routes).find((k) => u === k);
      return hit ? routes[hit]() : new Response('not found', { status: 404 });
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('processSave', () => {
  it('stores the body and images and returns article fields', async () => {
    mockFetch({
      'https://example.com/robots.txt': () => new Response('User-agent: *\nDisallow: /admin'),
      'https://example.com/news/story': () => new Response(html, { headers: { 'content-type': 'text/html' } }),
      'https://example.com/img/lead.jpg': () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } }),
      'https://cdn.example.com/chart.png': () => new Response('nope', { status: 500 }),
    });
    const bucket = fakeBucket();
    const r = await processSave(fakeDb as never, bucket as never, 'abc', { url: 'https://example.com/news/story' }, outlets);
    expect(r.outcome.status).toBe('ready');
    expect(r.article?.outlet).toBe('Example News');
    expect(r.article?.bias).toBe('Center');
    expect(r.article?.imagePaths).toEqual(['articles/abc/img-0.jpg']);
    const body = String(bucket.files.get('articles/abc/content.html')?.data);
    expect(body).toMatch(/mr-img:0/);
    expect(body).not.toMatch(/chart\.png/);
  });

  it('labels hard-paywalled outlets without fetching', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const r = await processSave(fakeDb as never, fakeBucket() as never, 'x', { url: 'https://www.wsj.com/a' }, outlets);
    expect(r.outcome.status).toBe('paywalled');
    expect(f).not.toHaveBeenCalled();
  });

  it('labels pages marked not free', async () => {
    mockFetch({ 'https://example.com/p': () => new Response(paywalled, { headers: { 'content-type': 'text/html' } }) });
    const r = await processSave(fakeDb as never, fakeBucket() as never, 'x', { url: 'https://example.com/p' }, outlets);
    expect(r.outcome.status).toBe('paywalled');
  });

  it('respects robots.txt', async () => {
    mockFetch({ 'https://example.com/robots.txt': () => new Response('User-agent: *\nDisallow: /') });
    const r = await processSave(fakeDb as never, fakeBucket() as never, 'x', { url: 'https://example.com/p' }, outlets);
    expect(r.outcome).toEqual({ status: 'failed', error: expect.stringMatching(/automated/) });
  });
});
