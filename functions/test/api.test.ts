import { describe, expect, it } from 'vitest';
import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import { handleApi } from '../src/api';
import { Tmdb, toDetail, type Fetch } from '../src/tmdb';
import { Omdb, parseOmdb, verdictFor } from '../src/verdict';

const OWNER = 'owner-uid';

function fakeFetch(routes: Record<string, unknown>, status = 200) {
  const calls: string[] = [];
  const impl: Fetch = async (url, init) => {
    calls.push(url);
    expect(init.headers.Authorization).toBe('Bearer tok');
    const path = new URL(url).pathname.replace('/3', '');
    const body = routes[path];
    return { ok: status === 200 && body !== undefined, status: body === undefined ? 404 : status, json: async () => body };
  };
  return { impl, calls };
}

function call(path: string, query: Record<string, string>, opts: { auth?: string; routes?: Record<string, unknown>; status?: number } = {}) {
  const { impl, calls } = fakeFetch(opts.routes ?? {}, opts.status);
  const req = {
    method: 'GET',
    path,
    query,
    get: (h: string) => (h.toLowerCase() === 'authorization' ? (opts.auth ?? 'Bearer good') : undefined),
  } as unknown as Request;
  const out: { status?: number; body?: unknown; headers: Record<string, string> } = { headers: {} };
  const res = {
    set(k: string, v: string) {
      out.headers[k] = v;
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
  const done = handleApi(req, res, {
    tmdb: new Tmdb(() => 'tok', impl),
    omdb: new Omdb(() => '', impl),
    ownerUid: () => OWNER,
    verifyIdToken: async (t) => {
      if (t === 'good') return OWNER;
      if (t === 'other') return 'someone-else';
      throw new Error('bad token');
    },
  });
  return done.then(() => ({ ...out, calls }));
}

describe('api', () => {
  it('searches and trims results', async () => {
    const r = await call('/api/search', { q: 'heat', page: '2', media: 'movie' }, {
      routes: {
        '/search/movie': {
          page: 2,
          total_pages: 900,
          total_results: 3,
          results: [{ id: 949, title: 'Heat', release_date: '1995-12-15', poster_path: '/p.jpg', genre_ids: [28, 80], vote_average: 7.94, vote_count: 7000 }],
        },
      },
    });
    expect(r.status).toBe(200);
    expect(r.headers['Cache-Control']).toBe('private, max-age=600');
    expect(r.body).toEqual({
      page: 2,
      totalPages: 500,
      totalResults: 3,
      results: [
        { media: 'movie', id: 949, title: 'Heat', year: 1995, releaseDate: '1995-12-15', overview: '', poster: '/p.jpg', backdrop: null, genreIds: [28, 80], language: '', rating: 7.9, votes: 7000 },
      ],
      people: [],
    });
    const url = new URL(r.calls[0]);
    expect(url.searchParams.get('query')).toBe('heat');
    expect(url.searchParams.get('include_adult')).toBe('false');
  });

  it('requires the owner', async () => {
    expect((await call('/api/search', { q: 'x' }, { auth: '' })).status).toBe(401);
    expect((await call('/api/search', { q: 'x' }, { auth: 'Bearer nope' })).status).toBe(401);
    expect((await call('/api/search', { q: 'x' }, { auth: 'Bearer other' })).status).toBe(403);
  });

  it('rejects bad input before calling TMDB', async () => {
    for (const [path, q] of [
      ['/api/search', {}],
      ['/api/search', { q: 'a', page: '0' }],
      ['/api/list/nope', {}],
      ['/api/movie/abc', {}],
      ['/api/movie/1', { region: 'USA' }],
      ['/api/movie/1', { watch: 'US,IN,GB,CA,AU' }],
      ['/api/movie/1', { watch: 'US;IN' }],
      ['/api/discover', { lang: 'hindi' }],
      ['/api/discover', { sort: 'random' }],
      ['/api/discover', { media: 'all' }],
      ['/api/list/popular', { media: 'all' }],
      ['/api/search', { q: 'a', media: 'books' }],
      ['/api/person/x', {}],
    ] as const) {
      const r = await call(path, q);
      expect(r.status, path).toBeGreaterThanOrEqual(400);
      expect(r.calls).toEqual([]);
    }
  });

  it('maps TMDB failures to clear errors', async () => {
    const r = await call('/api/search', { q: 'x' }, { routes: { '/search/multi': {} }, status: 401 });
    expect(r.status).toBe(502);
    expect(r.headers['Cache-Control']).toBe('no-store');
    expect((r.body as { error: string }).error).toMatch(/TMDB_READ_TOKEN/);
  });

  it('routes lists, using region only where TMDB supports it', async () => {
    const page = { page: 1, total_pages: 1, total_results: 0, results: [] };
    const t = await call('/api/list/trending', { region: 'in' }, { routes: { '/trending/movie/week': page } });
    expect(t.status).toBe(200);
    expect(new URL(t.calls[0]).searchParams.has('region')).toBe(false);
    const u = await call('/api/list/upcoming', { region: 'in' }, { routes: { '/movie/upcoming': page } });
    expect(new URL(u.calls[0]).searchParams.get('region')).toBe('IN');
  });
});

describe('discover', () => {
  it('ORs languages and keeps top rated to well-voted films', async () => {
    const page = { page: 1, total_pages: 1, total_results: 0, results: [{ id: 1, title: 'RRR', original_language: 'te' }] };
    const r = await call('/api/discover', { lang: 'hi,te,ta', sort: 'top_rated', genre: '28' }, { routes: { '/discover/movie': page } });
    expect(r.status).toBe(200);
    expect((r.body as { results: { language: string }[] }).results[0].language).toBe('te');
    const p = new URL(r.calls[0]).searchParams;
    expect(p.get('with_original_language')).toBe('hi|te|ta');
    expect(p.get('with_genres')).toBe('28');
    expect(p.get('sort_by')).toBe('vote_average.desc');
    expect(p.get('vote_count.gte')).toBe('200');
  });
});

describe('toDetail', () => {
  it('picks the official trailer, regional certification and providers', () => {
    const d = toDetail(
      {
        id: 1,
        title: 'X',
        release_date: '',
        genres: [{ id: 18, name: 'Drama' }],
        runtime: 0,
        videos: {
          results: [
            { key: 'teaser', name: 'Teaser', site: 'YouTube', type: 'Teaser' },
            { key: 'fan', name: 'Fan', site: 'YouTube', type: 'Trailer', official: false },
            { key: 'off', name: 'Official', site: 'YouTube', type: 'Trailer', official: true },
          ],
        },
        credits: { cast: [{ id: 2, name: 'B', order: 1 }, { id: 1, name: 'A', order: 0 }], crew: [{ id: 5, name: 'D', job: 'Director' }, { id: 6, name: 'W', job: 'Writer' }] },
        release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ certification: '', type: 1 }, { certification: 'R', type: 3 }] }] },
        'watch/providers': {
          results: { US: { link: 'https://tmdb/x', flatrate: [{ provider_id: 8, provider_name: 'N', logo_path: '/n.png', display_priority: 2 }, { provider_id: 9, provider_name: 'P', display_priority: 1 }] } },
        },
      },
      'movie',
      'US',
    );
    expect(d.year).toBeNull();
    expect(d.runtime).toBeNull();
    expect(d.genreIds).toEqual([18]);
    expect(d.trailer?.key).toBe('off');
    expect(d.certification).toBe('R');
    expect(d.directors).toEqual([{ id: 5, name: 'D' }]);
    expect(d.series).toBeNull();
    expect(d.cast.map((c) => c.name)).toEqual(['A', 'B']);
    expect(d.watch.map((w) => [w.region, w.stream.map((p) => p.name)])).toEqual([['US', ['P', 'N']]]);
    // Countries without offers are still listed, so the page can say so.
    const both = toDetail({ id: 1, 'watch/providers': { results: { US: { flatrate: [{ provider_id: 8, provider_name: 'N' }] } } } }, 'movie', 'US', ['IN', 'US']);
    expect(both.watch.map((w) => [w.region, w.stream.length, w.link])).toEqual([['IN', 0, null], ['US', 1, null]]);
  });
});

describe('series and people', () => {
  it('searches movies, series and people together, dropping other results', async () => {
    const r = await call('/api/search', { q: 'mirzapur' }, {
      routes: {
        '/search/multi': {
          page: 1,
          total_pages: 1,
          total_results: 4,
          results: [
            { media_type: 'tv', id: 67744, name: 'Mirzapur', first_air_date: '2018-11-16', genre_ids: [10759, 80], original_language: 'hi' },
            { media_type: 'movie', id: 1, title: 'A film', release_date: '2020-01-01' },
            { media_type: 'person', id: 9, name: 'Pankaj Tripathi', profile_path: '/p.jpg', known_for_department: 'Acting', known_for: [{ name: 'Mirzapur' }] },
            { media_type: 'person', id: 10, name: 'No Photo' },
          ],
        },
      },
    });
    const body = r.body as { results: { media: string; title: string; year: number; genreIds: number[] }[]; people: { name: string; knownFor: string[] }[] };
    expect(body.results.map((t) => [t.media, t.title, t.year])).toEqual([
      ['tv', 'Mirzapur', 2018],
      ['movie', 'A film', 2020],
    ]);
    // Series genres land in the app's one genre space: Action & Adventure files under Action.
    expect(body.results[0].genreIds).toEqual([28, 80]);
    expect(body.people).toEqual([{ id: 9, name: 'Pankaj Tripathi', profile: '/p.jpg', department: 'Acting', knownFor: ['Mirzapur'] }]);
  });

  it('discovers series in TV genres, leaving out soaps and talk shows unless asked', async () => {
    const page = { page: 1, total_pages: 1, total_results: 0, results: [] };
    const plain = await call('/api/discover', { media: 'tv', lang: 'hi' }, { routes: { '/discover/tv': page } });
    expect(new URL(plain.calls[0]).searchParams.get('without_genres')).toBe('10766,10767,10763');
    const action = await call('/api/discover', { media: 'tv', genre: '28', sort: 'new' }, { routes: { '/discover/tv': page } });
    const p = new URL(action.calls[0]).searchParams;
    expect(p.get('with_genres')).toBe('10759');
    expect(p.get('sort_by')).toBe('first_air_date.desc');
    expect(p.has('first_air_date.lte')).toBe(true);
    // Series have no Horror genre: answer empty without asking TMDB.
    const horror = await call('/api/discover', { media: 'tv', genre: '27' }, { routes: {} });
    expect(horror.calls).toEqual([]);
    expect((horror.body as { results: unknown[] }).results).toEqual([]);
  });

  it('maps a series with creators, seasons and the next episode', async () => {
    const r = await call('/api/tv/1399', { region: 'IN' }, {
      routes: {
        '/tv/1399': {
          id: 1399,
          name: 'GoT',
          first_air_date: '2011-04-17',
          last_air_date: '2019-05-19',
          episode_run_time: [60],
          number_of_seasons: 8,
          number_of_episodes: 73,
          status: 'Ended',
          next_episode_to_air: null,
          networks: [{ name: 'HBO' }],
          created_by: [{ id: 7, name: 'D. B. Weiss' }],
          genres: [{ id: 10765, name: 'Sci-Fi & Fantasy' }],
          aggregate_credits: { cast: [{ id: 1, name: 'Emilia', roles: [{ character: 'Daenerys' }], order: 0 }] },
          content_ratings: { results: [{ iso_3166_1: 'IN', rating: 'A' }] },
          external_ids: { imdb_id: 'tt0944947' },
        },
      },
    });
    expect(r.status).toBe(200);
    const d = r.body as Record<string, unknown>;
    expect(d).toMatchObject({
      media: 'tv',
      title: 'GoT',
      year: 2011,
      runtime: 60,
      certification: 'A',
      imdbId: 'tt0944947',
      directors: [{ id: 7, name: 'D. B. Weiss' }],
      cast: [{ id: 1, name: 'Emilia', character: 'Daenerys', profile: null }],
      genres: [{ id: 878, name: 'Sci-Fi & Fantasy' }],
      series: { seasons: 8, episodes: 73, status: 'Ended', lastYear: 2019, nextEpisode: null, networks: ['HBO'] },
    });
    expect(new URL(r.calls[0]).searchParams.get('append_to_response')).toContain('aggregate_credits');
  });

  it("merges a person's credits per title, skipping talk-show appearances", async () => {
    const r = await call('/api/person/5', {}, {
      routes: {
        '/person/5': {
          id: 5,
          name: 'S. S. Rajamouli',
          known_for_department: 'Directing',
          biography: 'Director.',
          birthday: '1973-10-10',
          combined_credits: {
            cast: [
              { media_type: 'movie', id: 579974, title: 'RRR', character: 'Himself (cameo)', popularity: 40 },
              { media_type: 'tv', id: 3, name: 'Koffee with Karan', character: 'Self', genre_ids: [10767], popularity: 90 },
            ],
            crew: [
              { media_type: 'movie', id: 579974, title: 'RRR', job: 'Director', department: 'Directing', popularity: 40 },
              { media_type: 'movie', id: 579974, title: 'RRR', job: 'Writer', department: 'Writing', popularity: 40 },
              { media_type: 'movie', id: 256040, title: 'Baahubali', job: 'Director', department: 'Directing', popularity: 60 },
            ],
          },
        },
      },
    });
    expect(r.headers['Cache-Control']).toBe('private, max-age=86400');
    const p = r.body as { birthday: string; credits: { title: string; roles: string[]; departments: string[] }[] };
    expect(p.birthday).toBe('1973-10-10');
    expect(p.credits.map((c) => [c.title, c.roles, c.departments])).toEqual([
      ['Baahubali', ['Director'], ['Directing']],
      ['RRR', ['as Himself (cameo)', 'Director', 'Writer'], ['Acting', 'Directing', 'Writing']],
    ]);
  });
});

describe('ratings and verdict', () => {
  const omdbRaw = {
    Response: 'True',
    imdbRating: '8.0',
    imdbVotes: '1,234,567',
    Metascore: 'N/A',
    Ratings: [
      { Source: 'Internet Movie Database', Value: '8.0/10' },
      { Source: 'Rotten Tomatoes', Value: '94%' },
      { Source: 'Metacritic', Value: '90/100' },
    ],
  };

  it('parses OMDb strings, treating N/A as missing', () => {
    expect(parseOmdb(omdbRaw)).toEqual({ imdb: { rating: 8, votes: 1234567 }, rottenTomatoes: 94, metacritic: 90 });
    expect(parseOmdb({ imdbRating: 'N/A', imdbVotes: 'N/A', Metascore: 'N/A' })).toEqual({ imdb: null, rottenTomatoes: null, metacritic: null });
  });

  it('grades by blended score and explains the basis', () => {
    const must = verdictFor(parseOmdb(omdbRaw), { rating: 8, votes: 9000 });
    expect(must.level).toBe('must');
    expect(must.reason).toContain('RT 94%');
    expect(verdictFor({ imdb: { rating: 7.1, votes: 40000 }, rottenTomatoes: null, metacritic: null }, { rating: 7, votes: 300 })).toMatchObject({
      level: 'good',
      reason: expect.stringContaining('based on audiences'),
    });
    expect(verdictFor({ imdb: { rating: 5.2, votes: 40000 }, rottenTomatoes: 18, metacritic: 30 }, { rating: 5, votes: 900 }).level).toBe('skip');
    expect(verdictFor({ imdb: { rating: 9.5, votes: 12 }, rottenTomatoes: null, metacritic: null }, { rating: 10, votes: 3 })).toMatchObject({
      level: 'unknown',
      score: null,
    });
  });

  it('calls out critic/audience splits', () => {
    expect(verdictFor({ imdb: { rating: 5.5, votes: 90000 }, rottenTomatoes: 88, metacritic: null }, { rating: 5.6, votes: 900 }).reason).toContain(
      'Critics liked it more',
    );
  });

  it('never fails the movie page when OMDb is missing or down', async () => {
    const down: Fetch = async () => {
      throw new Error('ECONNRESET');
    };
    const r = await new Omdb(() => 'k', down).ratings('tt0113277', { rating: 7.2, votes: 7000 });
    expect(r.unavailable).toBe('OMDb did not answer.');
    expect(r.verdict.level).toBe('good');
    expect((await new Omdb(() => '', down).ratings('tt1', { rating: 0, votes: 0 })).unavailable).toBe('OMDb key not configured.');
    expect((await new Omdb(() => 'k', down).ratings(null, { rating: 0, votes: 0 })).unavailable).toMatch(/No IMDb/);
  });

  it('adds ratings to the movie endpoint', async () => {
    const r = await call('/api/movie/949', {}, { routes: { '/movie/949': { id: 949, title: 'Heat', imdb_id: 'tt0113277', vote_average: 7.9, vote_count: 7000 } } });
    expect(r.status).toBe(200);
    expect((r.body as { ratings: { unavailable: string } }).ratings.unavailable).toBe('OMDb key not configured.');
  });
});
