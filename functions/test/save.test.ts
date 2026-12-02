import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Outlet } from '@shared';
import { processSave } from '../src/lib/save';

const html = readFileSync(new URL('./fixtures/article.html', import.meta.url), 'utf8');
const paywalled = readFileSync(new URL('./fixtures/article-paywalled.html', import.meta.url), 'utf8');

const outlets = new Map<string, Outlet>([
  ['example.com', { domain: 'example.com', name: 'Example News', bias: 'Center', paywall: 'none', region: 'US', feeds: [] }],
  ['wsj.com', { domain: 'wsj.com', name: 'WSJ', bias: 'Lean Right', paywall: 'hard', region: 'US', feeds: [] }],
  ['thehindu.com', { domain: 'thehindu.com', name: 'The Hindu', bias: 'Lean Left', paywall: 'metered', region: 'India', feeds: [] }],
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

  it('links out (never stores) pages marked not free', async () => {
    mockFetch({ 'https://example.com/p': () => new Response(paywalled, { headers: { 'content-type': 'text/html' } }) });
    const bucket = fakeBucket();
    const r = await processSave(fakeDb as never, bucket as never, 'x', { url: 'https://example.com/p' }, outlets);
    expect(r.outcome.status).toBe('external');
    expect(r.article).toBeUndefined();
    expect(bucket.files.size).toBe(0);
    expect(r.outcome).toMatchObject({ meta: { outlet: 'Example News' } });
  });

  it('metered outlets: marked pages become "Read on site" with a meter note', async () => {
    mockFetch({ 'https://www.thehindu.com/a': () => new Response(paywalled, { headers: { 'content-type': 'text/html' } }) });
    const r = await processSave(fakeDb as never, fakeBucket() as never, 'x', { url: 'https://www.thehindu.com/a' }, outlets);
    expect(r.outcome).toMatchObject({ status: 'external', error: expect.stringMatching(/limits free articles/) });
  });

  it('metered outlets: a short unmarked article is still saved', async () => {
    const short = '<html><head><title>Brief</title></head><body><article><h1>Brief</h1><p>' + 'A short news brief sentence. '.repeat(12) + '</p></article></body></html>';
    mockFetch({ 'https://www.thehindu.com/b': () => new Response(short, { headers: { 'content-type': 'text/html' } }) });
    const r = await processSave(fakeDb as never, fakeBucket() as never, 'x', { url: 'https://www.thehindu.com/b' }, outlets);
    expect(r.outcome.status).toBe('ready');
  });

  it('free outlets: a short extract links out instead of saving a stub', async () => {
    const short = '<html><head><title>Brief</title></head><body><article><h1>Brief</h1><p>' + 'A short news brief sentence. '.repeat(12) + '</p></article></body></html>';
    mockFetch({ 'https://example.com/s': () => new Response(short, { headers: { 'content-type': 'text/html' } }) });
    const r = await processSave(fakeDb as never, fakeBucket() as never, 'x', { url: 'https://example.com/s' }, outlets);
    expect(r.outcome.status).toBe('external');
  });

  it('retries a 403 once with an honest user agent', async () => {
    const f = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const u = input.toString();
      if (u.endsWith('/robots.txt')) return new Response('', { status: 404 });
      const ua = new Headers(init?.headers).get('user-agent') || '';
      return /ReadMan/.test(ua) ? new Response(html, { headers: { 'content-type': 'text/html' } }) : new Response('no', { status: 403 });
    });
    vi.stubGlobal('fetch', f);
    const r = await processSave(fakeDb as never, fakeBucket() as never, 'x', { url: 'https://example.com/g' }, outlets);
    expect(r.outcome.status).toBe('ready');
  });

  it('marks sites that keep refusing as blocked, not paywalled', async () => {
    mockFetch({ 'https://example.com/b': () => new Response('no', { status: 403 }) });
    const r = await processSave(fakeDb as never, fakeBucket() as never, 'x', { url: 'https://example.com/b' }, outlets);
    expect(r.outcome).toMatchObject({ status: 'blocked', error: expect.stringMatching(/blocks automated readers/) });
  });

  it('respects robots.txt', async () => {
    mockFetch({ 'https://example.com/robots.txt': () => new Response('User-agent: *\nDisallow: /') });
    const r = await processSave(fakeDb as never, fakeBucket() as never, 'x', { url: 'https://example.com/p' }, outlets);
    expect(r.outcome).toEqual({ status: 'failed', error: expect.stringMatching(/automated/) });
  });
});
