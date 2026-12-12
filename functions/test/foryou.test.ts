import { describe, expect, it } from 'vitest';
import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import { handleApi } from '../src/api';
import { encodeSeeds, encodeTaste, parseSeeds, parseTaste, pickSeeds, rankPicks, tasteProfile, type Rated } from '../src/foryou';
import { Tmdb, type Fetch } from '../src/tmdb';
import { Omdb } from '../src/verdict';
import type { MovieSummary } from '../src/types';

const movie = (id: number, genreIds: number[], language = 'en', rating = 7, votes = 500, media: 'movie' | 'tv' = 'movie'): MovieSummary => ({
  media,
  id,
  title: `M${id}`,
  year: 2020,
  releaseDate: null,
  overview: '',
  poster: null,
  backdrop: null,
  genreIds,
  language,
  rating,
  votes,
});
const raw = (m: MovieSummary) => ({ id: m.id, title: m.title, genre_ids: m.genreIds, original_language: m.language, vote_average: m.rating, vote_count: m.votes });

describe('taste', () => {
  const rated: Rated[] = [
    { media: 'movie', id: 1, stars: 5, genreIds: [28], language: 'te', at: 3 },
    { media: 'movie', id: 2, stars: 4, genreIds: [28, 18], language: 'hi', at: 2 },
    { media: 'movie', id: 3, stars: 1, genreIds: [27], language: 'en', at: 1 },
    { media: 'movie', id: 4, stars: 3, genreIds: [35], language: 'en', at: 4 },
  ];

  it('seeds favourites first and a few dislikes, skipping neutral ratings', () => {
    expect(pickSeeds(rated)).toEqual([
      { media: 'movie' as const, id: 1, stars: 5 },
      { media: 'movie' as const, id: 2, stars: 4 },
      { media: 'movie' as const, id: 3, stars: 1 },
    ]);
  });

  it('learns genre and language leanings, shrunk for few ratings', () => {
    const t = tasteProfile(rated);
    expect(t.g28).toBeCloseTo(1.6 / 4);
    expect(t.g27).toBeCloseTo(-1 / 3);
    expect(t.g35).toBeUndefined(); // a 3-star says nothing
  });

  it('round-trips the query forms and rejects junk', () => {
    const seeds = pickSeeds(rated);
    expect(parseSeeds(encodeSeeds(seeds))).toEqual(seeds);
    const t = tasteProfile(rated);
    expect(parseTaste(encodeTaste(t))).toEqual(t);
    expect(parseSeeds('1:6')).toBeNull();
    expect(parseSeeds('x')).toBeNull();
    expect(parseTaste('g28:2')).toBeNull();
    expect(parseTaste('drop table:1')).toBeNull();
  });
});

describe('rankPicks', () => {
  const a = movie(10, [28]);
  const b = movie(11, [28, 18]);
  const scary = movie(12, [27]);
  const cartoon = movie(13, [16, 10751]);

  it('ranks what several favourites recommend highest and drops what only dislikes recommend', () => {
    const recs = new Map([
      ['1', [b, a, cartoon]],
      ['2', [b, scary]],
      ['3', [scary, movie(99, [27])]],
    ]);
    const picks = rankPicks(
      [
        { media: 'movie' as const, id: 1, stars: 5 },
        { media: 'movie' as const, id: 2, stars: 4 },
        { media: 'movie' as const, id: 3, stars: 1 },
      ],
      recs,
      {},
      { kids: false },
    );
    expect(picks[0].id).toBe(11);
    expect(picks[0].because).toEqual(['1', '2']);
    expect(picks.map((p) => p.id)).not.toContain(99);
    // Recommended by a 4-star but also by the 1-star: pushed out.
    expect(picks.map((p) => p.id)).not.toContain(12);
  });

  it('never suggests a seed, and the kids list keeps only family picks', () => {
    const recs = new Map([['1', [movie(2, [28]), a, cartoon, scary]]]);
    const seeds = [
      { media: 'movie' as const, id: 1, stars: 5 },
      { media: 'movie' as const, id: 2, stars: 4 },
    ];
    expect(rankPicks(seeds, recs, {}, { kids: false }).map((p) => p.id)).not.toContain(2);
    expect(rankPicks(seeds, recs, {}, { kids: true }).map((p) => p.id)).toEqual([13]);
  });

  it('keeps a series and a movie with the same id apart', () => {
    const show = movie(10, [18], 'hi', 8, 500, 'tv');
    const recs = new Map([
      ['tv-1', [show, a]],
      ['1', [movie(2, [35])]],
    ]);
    const picks = rankPicks(
      [
        { media: 'tv', id: 1, stars: 5 },
        { media: 'movie', id: 1, stars: 4 },
      ],
      recs,
      {},
      { kids: false },
    );
    expect(picks.map((p) => `${p.media}:${p.id}`)).toEqual(['tv:10', 'movie:10', 'movie:2']);
    expect(picks[0].because).toEqual(['tv-1']);
    expect(parseSeeds('tv-1:5,1:4')).toEqual([
      { media: 'tv', id: 1, stars: 5 },
      { media: 'movie', id: 1, stars: 4 },
    ]);
  });

  it('lets taste reorder close calls', () => {
    const recs = new Map([['1', [movie(20, [35]), movie(21, [28])]]]);
    const picks = rankPicks([{ media: 'movie' as const, id: 1, stars: 5 }], recs, { g28: 1, g35: -1 }, { kids: false });
    expect(picks.map((p) => p.id)).toEqual([21, 20]);
  });
});

describe('/api/foryou', () => {
  function call(query: Record<string, string>, routes: Record<string, unknown>) {
    const impl: Fetch = async (url) => {
      const body = routes[new URL(url).pathname.replace('/3', '')];
      return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => body };
    };
    const out: { status?: number; body?: unknown } = {};
    const res = {
      set() {
        return this;
      },
      status(c: number) {
        out.status = c;
        return this;
      },
      json(b: unknown) {
        out.body = b;
        return this;
      },
    } as unknown as Response;
    const req = { method: 'GET', path: '/api/foryou', query, get: () => 'Bearer good' } as unknown as Request;
    return handleApi(req, res, {
      tmdb: new Tmdb(() => 'tok', impl),
      omdb: new Omdb(() => '', impl),
      ownerUid: () => 'me',
      verifyIdToken: async () => 'me',
    }).then(() => out);
  }

  it('ranks recommendations of the seeds and survives one missing seed', async () => {
    const r = await call(
      { seeds: '1:5,404:4', taste: 'g28:0.5' },
      { '/movie/1/recommendations': { page: 1, total_pages: 1, total_results: 2, results: [raw(movie(10, [28])), raw(movie(11, [35]))] } },
    );
    expect(r.status).toBe(200);
    const picks = (r.body as { results: { id: number; because: number[] }[] }).results;
    expect(picks.map((p) => p.id)).toEqual([10, 11]);
    expect(picks[0].because).toEqual(['1']);
  });

  it('rejects malformed input', async () => {
    expect((await call({ seeds: '1:9' }, {})).status).toBe(400);
    expect((await call({ seeds: '1:5', taste: 'g1:5' }, {})).status).toBe(400);
  });

  it('answers an empty list when there are no ratings yet', async () => {
    const r = await call({}, {});
    expect(r).toEqual({ status: 200, body: { results: [] } });
  });
});
