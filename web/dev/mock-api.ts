// Dev-only stand-in for /api when running `npm run mock` (no TMDB/OMDb keys, no Firebase).
// Titles are real; posters are left empty so the fallback art shows. Scores are made up.
import type { Plugin } from 'vite';
import type { MovieDetail, MovieSummary, Page } from '../../functions/src/types';
import { verdictFor } from '../../functions/src/verdict';
import { isKidFriendly, parseSeeds, parseTaste, rankPicks } from '../../functions/src/foryou';

type Row = [id: number, title: string, year: number, lang: string, genres: number[], tmdb: number, imdb: number | null, rt: number | null];
const ROWS: Row[] = [
  [579974, 'RRR', 2022, 'te', [28, 18], 7.7, 7.8, 95],
  [256040, 'Baahubali: The Beginning', 2015, 'te', [28, 12, 14], 7.5, 8.0, 88],
  [360814, 'Dangal', 2016, 'hi', [18, 36], 8.0, 8.3, 88],
  [20453, '3 Idiots', 2009, 'hi', [35, 18], 8.0, 8.4, 100],
  [614917, 'King Richard', 2021, 'en', [18, 36], 7.6, 7.5, 90],
  [872585, 'Oppenheimer', 2023, 'en', [18, 36], 8.1, 8.3, 93],
  [693134, 'Dune: Part Two', 2024, 'en', [878, 12], 8.1, 8.5, 92],
  [361743, 'Top Gun: Maverick', 2022, 'en', [28, 18], 8.2, 8.2, 96],
  [618588, 'Vikram', 2022, 'ta', [28, 53, 80], 7.6, 8.3, null],
  [774752, 'Manjummel Boys', 2024, 'ml', [53, 12, 18], 7.4, 8.2, null],
  [530915, 'Kantara', 2022, 'kn', [28, 53, 18], 7.7, 8.2, null],
  [597208, 'Pushpa: The Rise', 2021, 'te', [28, 80, 53], 7.0, 7.6, null],
  [12345678, 'Some Forgettable Thriller', 2019, 'en', [53], 5.1, 5.0, 14],
  [508947, 'Turning Red', 2022, 'en', [16, 10751, 35], 7.4, 7.0, 95],
  [640146, 'Ant-Man and the Wasp: Quantumania', 2023, 'en', [28, 12, 35], 6.2, 6.1, 46],
  [637649, 'Jawan', 2023, 'hi', [28, 53], 7.1, 7.0, null],
  [1016084, 'Laapataa Ladies', 2024, 'hi', [35, 18], 7.9, 8.4, null],
  [502356, 'The Super Mario Bros. Movie', 2023, 'en', [16, 10751, 12], 7.6, 7.0, 59],
  [354912, 'Coco', 2017, 'en', [16, 10751, 12], 8.2, 8.4, 97],
  [1022789, 'Inside Out 2', 2024, 'en', [16, 10751, 12, 35], 7.6, 7.6, 91],
  [346648, 'Paddington 2', 2017, 'en', [10751, 35, 12], 7.6, 7.8, 99],
  [7508, 'Taare Zameen Par', 2007, 'hi', [18, 10751], 8.0, 8.3, null],
  [125935, 'Chhota Bheem and the Throne of Bali', 2013, 'hi', [16, 10751], 6.4, 6.0, null],
];
const similar = (row: Row) => ROWS.filter((r) => r[0] !== row[0] && r[4].some((g) => row[4].includes(g))).map(summary);

const summary = ([id, title, year, language, genreIds, rating]: Row): MovieSummary => ({
  id,
  title,
  year,
  releaseDate: `${year}-06-01`,
  overview: `${title} — a mock synopsis so the layout has real text to wrap. The real app shows TMDB's overview here.`,
  poster: null,
  backdrop: null,
  genreIds,
  language,
  rating,
  votes: 2500,
});

const page = (results: MovieSummary[], p: number): Page<MovieSummary> => {
  const per = 8;
  return { page: p, totalPages: Math.max(1, Math.ceil(results.length / per)), totalResults: results.length, results: results.slice((p - 1) * per, p * per) };
};

function detail(row: Row, region: string): MovieDetail {
  const s = summary(row);
  const scores = { imdb: row[6] === null ? null : { rating: row[6], votes: 80000 }, rottenTomatoes: row[7], metacritic: null };
  return {
    ...s,
    tagline: 'A mock tagline.',
    runtime: 142,
    genres: row[4].map((id) => ({ id, name: String(id) })),
    certification: region === 'IN' ? 'UA' : 'PG-13',
    imdbId: 'tt0000001',
    homepage: null,
    trailer: { key: 'dQw4w9WgXcQ', name: 'Trailer' },
    directors: ['Some Director'],
    cast: ['Lead Actor', 'Second Lead', 'Supporting', 'Villain', 'Comic Relief'].map((name, i) => ({ id: i, name, character: `Role ${i + 1}`, profile: null })),
    providers: { link: 'https://www.themoviedb.org', stream: [{ id: 8, name: 'Netflix', logo: null }, { id: 119, name: 'Prime Video', logo: null }], free: [{ id: 232, name: 'Zee5', logo: null }], rent: [{ id: 3, name: 'Google Play Movies', logo: null }], buy: [{ id: 3, name: 'Google Play Movies', logo: null }, { id: 2, name: 'Apple TV', logo: null }] },
    region,
    recommendations: similar(row),
    ratings: { ...scores, verdict: verdictFor(scores, s), unavailable: row[6] === null ? 'OMDb has no ratings for this title.' : null },
  };
}

export function mockApi(): Plugin {
  return {
    name: 'reelist-mock-api',
    configureServer(server) {
      server.middlewares.use('/api', (req, res) => {
        const url = new URL(req.url ?? '/', 'http://x');
        const p = Number(url.searchParams.get('page') || 1);
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader('Content-Type', 'application/json');
          // A little latency so skeletons and transitions are visible.
          setTimeout(() => res.end(JSON.stringify(body)), 250 + Math.random() * 250);
        };
        let m: RegExpExecArray | null;
        if (url.pathname === '/search') {
          const q = (url.searchParams.get('q') || '').toLowerCase();
          return send(200, page(ROWS.filter((r) => r[1].toLowerCase().includes(q)).map(summary), p));
        }
        if (url.pathname === '/discover') {
          const langs = (url.searchParams.get('lang') || '').split(',').filter(Boolean);
          const genre = Number(url.searchParams.get('genre')) || null;
          const sort = url.searchParams.get('sort');
          const kids = url.searchParams.get('kids') === '1';
          let rows = ROWS.filter((r) => (!langs.length || langs.includes(r[3])) && (!genre || r[4].includes(genre)) && (!kids || isKidFriendly({ genreIds: r[4] })));
          if (sort === 'top_rated') rows = [...rows].sort((a, b) => b[5] - a[5]);
          if (sort === 'new') rows = [...rows].sort((a, b) => b[2] - a[2]);
          return send(200, page(rows.map(summary), p));
        }
        if (url.pathname === '/foryou') {
          const seeds = parseSeeds(url.searchParams.get('seeds') || '');
          const taste = parseTaste(url.searchParams.get('taste') || '');
          if (!seeds || !taste) return send(400, { error: 'Bad seeds or taste.' });
          const recs = new Map(seeds.map((s) => [s.id, ROWS.find((r) => r[0] === s.id)] as const).filter((e): e is [number, Row] => !!e[1]).map(([id, row]) => [id, similar(row)]));
          return send(200, { results: rankPicks(seeds, recs, taste, { kids: url.searchParams.get('kids') === '1' }) });
        }
        if (url.pathname.startsWith('/list/')) return send(200, page([...ROWS].reverse().map(summary), p));
        if ((m = /^\/movie\/(\d+)$/.exec(url.pathname))) {
          const row = ROWS.find((r) => r[0] === Number(m![1]));
          return row ? send(200, detail(row, url.searchParams.get('region') || 'US')) : send(404, { error: 'TMDB has no such movie.' });
        }
        send(404, { error: 'Not found.' });
      });
    },
  };
}
