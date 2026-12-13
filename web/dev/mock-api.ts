// Dev-only stand-in for /api when running `npm run mock` (no TMDB/OMDb keys, no Firebase).
// Titles and people are real; images are left empty so the fallback art shows. Scores and credits are made up.
import type { Plugin } from 'vite';
import type { Credit, MediaType, MovieDetail, MovieSummary, Page, PersonDetail, PersonSummary } from '../../functions/src/types';
import { titleKey } from '../../functions/src/types';
import { verdictFor } from '../../functions/src/verdict';
import { isKidFriendly, parseSeeds, parseTaste, rankPicks } from '../../functions/src/foryou';
import { MOVIE_TO_TV } from '../../functions/src/genres';

type Row = [media: MediaType, id: number, title: string, year: number, lang: string, genres: number[], tmdb: number, imdb: number | null, rt: number | null];
const ROWS: Row[] = [
  ['movie', 579974, 'RRR', 2022, 'te', [28, 18], 7.7, 7.8, 95],
  ['movie', 256040, 'Baahubali: The Beginning', 2015, 'te', [28, 12, 14], 7.5, 8.0, 88],
  ['movie', 360814, 'Dangal', 2016, 'hi', [18, 36], 8.0, 8.3, 88],
  ['movie', 20453, '3 Idiots', 2009, 'hi', [35, 18], 8.0, 8.4, 100],
  ['movie', 614917, 'King Richard', 2021, 'en', [18, 36], 7.6, 7.5, 90],
  ['movie', 872585, 'Oppenheimer', 2023, 'en', [18, 36], 8.1, 8.3, 93],
  ['movie', 693134, 'Dune: Part Two', 2024, 'en', [878, 12], 8.1, 8.5, 92],
  ['movie', 361743, 'Top Gun: Maverick', 2022, 'en', [28, 18], 8.2, 8.2, 96],
  ['movie', 618588, 'Vikram', 2022, 'ta', [28, 53, 80], 7.6, 8.3, null],
  ['movie', 774752, 'Manjummel Boys', 2024, 'ml', [53, 12, 18], 7.4, 8.2, null],
  ['movie', 530915, 'Kantara', 2022, 'kn', [28, 53, 18], 7.7, 8.2, null],
  ['movie', 597208, 'Pushpa: The Rise', 2021, 'te', [28, 80, 53], 7.0, 7.6, null],
  ['movie', 12345678, 'Some Forgettable Thriller', 2019, 'en', [53], 5.1, 5.0, 14],
  ['movie', 508947, 'Turning Red', 2022, 'en', [16, 10751, 35], 7.4, 7.0, 95],
  ['movie', 640146, 'Ant-Man and the Wasp: Quantumania', 2023, 'en', [28, 12, 35], 6.2, 6.1, 46],
  ['movie', 637649, 'Jawan', 2023, 'hi', [28, 53], 7.1, 7.0, null],
  ['movie', 1016084, 'Laapataa Ladies', 2024, 'hi', [35, 18], 7.9, 8.4, null],
  ['movie', 502356, 'The Super Mario Bros. Movie', 2023, 'en', [16, 10751, 12], 7.6, 7.0, 59],
  ['movie', 354912, 'Coco', 2017, 'en', [16, 10751, 12], 8.2, 8.4, 97],
  ['movie', 1022789, 'Inside Out 2', 2024, 'en', [16, 10751, 12, 35], 7.6, 7.6, 91],
  ['movie', 346648, 'Paddington 2', 2017, 'en', [10751, 35, 12], 7.6, 7.8, 99],
  ['movie', 7508, 'Taare Zameen Par', 2007, 'hi', [18, 10751], 8.0, 8.3, null],
  ['movie', 125935, 'Chhota Bheem and the Throne of Bali', 2013, 'hi', [16, 10751], 6.4, 6.0, null],
  // Series (genres already in the app's movie genre space).
  ['tv', 67744, 'Mirzapur', 2018, 'hi', [28, 80, 18], 8.0, 8.4, null],
  ['tv', 93405, 'Panchayat', 2020, 'hi', [35, 18], 8.6, 9.0, null],
  ['tv', 96456, 'The Family Man', 2019, 'hi', [28, 18, 53], 8.1, 8.7, null],
  ['tv', 111110, 'Scam 1992', 2020, 'hi', [80, 18], 8.9, 9.2, null],
  ['tv', 1396, 'Breaking Bad', 2008, 'en', [18, 80], 8.9, 9.5, 96],
  ['tv', 66732, 'Stranger Things', 2016, 'en', [878, 9648, 18], 8.6, 8.7, 91],
  ['tv', 100088, 'The Last of Us', 2023, 'en', [18, 878], 8.6, 8.7, 96],
  ['tv', 82856, 'Bluey', 2018, 'en', [16, 10751, 35], 8.8, 9.3, 100],
];
const ONGOING = new Set([67744, 93405, 96456, 66732, 100088, 82856]);

type PersonRow = [id: number, name: string, dept: string, credits: [key: string, role: string][]];
const PEOPLE: PersonRow[] = [
  [148360, 'S. S. Rajamouli', 'Directing', [['579974', 'Director'], ['256040', 'Director']]],
  [1137323, 'Ram Charan', 'Acting', [['579974', 'as Ram']]],
  [148037, 'N. T. Rama Rao Jr.', 'Acting', [['579974', 'as Bheem']]],
  [148362, 'Prabhas', 'Acting', [['256040', 'as Baahubali']]],
  [52763, 'Aamir Khan', 'Acting', [['360814', 'as Mahavir Singh Phogat'], ['20453', 'as Rancho'], ['7508', 'as Ram Shankar Nikumbh'], ['7508', 'Director'], ['1016084', 'Producer']]],
  [35742, 'Shah Rukh Khan', 'Acting', [['637649', 'as Vikram Rathore / Azad']]],
  [1366069, 'Pankaj Tripathi', 'Acting', [['tv-67744', 'as Kaleen Bhaiya'], ['tv-111110', 'as narrator']]],
  [85034, 'Manoj Bajpayee', 'Acting', [['tv-96456', 'as Srikant Tiwari']]],
  [2037, 'Cillian Murphy', 'Acting', [['872585', 'as J. Robert Oppenheimer']]],
  [525, 'Christopher Nolan', 'Directing', [['872585', 'Director'], ['872585', 'Writer']]],
  [17419, 'Bryan Cranston', 'Acting', [['tv-1396', 'as Walter White']]],
  [1100, 'Kamal Haasan', 'Acting', [['618588', 'as Agent Vikram']]],
  [1376082, 'Allu Arjun', 'Acting', [['597208', 'as Pushpa Raj']]],
  [1269488, 'Jitendra Kumar', 'Acting', [['tv-93405', 'as Abhishek Tripathi']]],
];

const byKey = (key: string) => ROWS.find((r) => titleKey({ media: r[0], id: r[1] }) === key);

const personSummary = ([id, name, department, credits]: PersonRow): PersonSummary => ({
  id,
  name,
  profile: null,
  department,
  knownFor: credits.map(([k]) => byKey(k)?.[2]).filter((t): t is string => !!t).slice(0, 3),
});

const summary = ([media, id, title, year, language, genreIds, rating]: Row): MovieSummary => ({
  media,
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
const similar = (row: Row) => ROWS.filter((r) => r[0] === row[0] && r[1] !== row[1] && r[5].some((g) => row[5].includes(g))).map(summary);

function page<T>(results: T[], p: number): Page<T> {
  const per = 8;
  return { page: p, totalPages: Math.max(1, Math.ceil(results.length / per)), totalResults: results.length, results: results.slice((p - 1) * per, p * per) };
}

function detail(row: Row, region: string, watchRegions: string[]): MovieDetail {
  const s = summary(row);
  const key = titleKey(s);
  const tv = s.media === 'tv';
  const scores = { imdb: row[7] === null ? null : { rating: row[7], votes: 80000 }, rottenTomatoes: row[8], metacritic: null };
  const people = PEOPLE.filter((p) => p[3].some(([k]) => k === key));
  const cast = people.flatMap((p) =>
    p[3].filter(([k, role]) => k === key && role.startsWith('as ')).map(([, role]) => ({ id: p[0], name: p[1], character: role.slice(3), profile: null })),
  );
  const crew = people.filter((p) => p[3].some(([k, role]) => k === key && role === 'Director')).map((p) => ({ id: p[0], name: p[1] }));
  const ongoing = ONGOING.has(row[1]);
  return {
    ...s,
    tagline: 'A mock tagline.',
    runtime: tv ? 45 : 142,
    genres: row[5].map((id) => ({ id, name: String(id) })),
    certification: region === 'IN' ? 'UA' : 'PG-13',
    imdbId: 'tt0000001',
    homepage: null,
    trailer: { key: 'dQw4w9WgXcQ', name: 'Trailer' },
    directors: crew.length ? crew : [{ id: 999, name: tv ? 'Some Creator' : 'Some Director' }],
    cast: cast.length ? cast : ['Lead Actor', 'Second Lead', 'Supporting'].map((name, i) => ({ id: 900 + i, name, character: `Role ${i + 1}`, profile: null })),
    // India has everything; the US has the English titles only, so both tabs get exercised.
    watch: watchRegions.map((r) =>
      r === 'IN' || row[4] === 'en'
        ? {
            region: r,
            link: 'https://www.themoviedb.org',
            stream: r === 'IN' ? [{ id: 8, name: 'Netflix', logo: null }, { id: 2336, name: 'JioHotstar', logo: null }] : [{ id: 8, name: 'Netflix', logo: null }, { id: 15, name: 'Hulu', logo: null }],
            free: r === 'IN' ? [{ id: 232, name: 'Zee5', logo: null }] : [],
            rent: tv ? [] : [{ id: 3, name: 'Google Play Movies', logo: null }],
            buy: tv ? [] : [{ id: 2, name: 'Apple TV', logo: null }],
          }
        : { region: r, link: null, stream: [], free: [], rent: [], buy: [] },
    ),
    region,
    recommendations: similar(row),
    series: tv
      ? {
          seasons: 3,
          episodes: 24,
          status: ongoing ? 'Returning Series' : 'Ended',
          lastYear: ongoing ? 2026 : row[3] + 4,
          nextEpisode: ongoing ? { date: '2027-01-15', season: 4, episode: 1, name: 'Premiere' } : null,
          networks: [row[4] === 'en' ? 'Netflix' : 'Prime Video'],
        }
      : null,
    ratings: { ...scores, verdict: verdictFor(scores, s), unavailable: row[7] === null ? 'OMDb has no ratings for this title.' : null },
  };
}

function person(row: PersonRow): PersonDetail {
  const credits = new Map<string, Credit>();
  for (const [key, role] of row[3]) {
    const t = byKey(key);
    if (!t) continue;
    const c = credits.get(key) ?? { ...summary(t), roles: [], departments: [], popularity: t[6] * 10 };
    c.roles.push(role);
    const dept = role.startsWith('as ') ? 'Acting' : role === 'Director' ? 'Directing' : role === 'Writer' ? 'Writing' : 'Production';
    if (!c.departments.includes(dept)) c.departments.push(dept);
    credits.set(key, c);
  }
  return {
    ...personSummary(row),
    biography: `${row[1]} — a mock biography so the person page has text to show. The real app shows TMDB's biography, which can run to several paragraphs; it's trimmed with a More button until you open it, so the filmography stays close to the top of the page.`,
    birthday: '1975-03-14',
    deathday: null,
    placeOfBirth: 'Mumbai, India',
    imdbId: 'nm0000001',
    credits: [...credits.values()].sort((a, b) => b.popularity - a.popularity),
  };
}

export function mockApi(): Plugin {
  return {
    name: 'reelist-mock-api',
    configureServer(server) {
      server.middlewares.use('/api', (req, res) => {
        const url = new URL(req.url ?? '/', 'http://x');
        const q = url.searchParams;
        const p = Number(q.get('page') || 1);
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader('Content-Type', 'application/json');
          // A little latency so skeletons and transitions are visible.
          setTimeout(() => res.end(JSON.stringify(body)), 250 + Math.random() * 250);
        };
        const ofMedia = (m: string | null) => ROWS.filter((r) => !m || m === 'all' || r[0] === m);
        let m: RegExpExecArray | null;
        if (url.pathname === '/search') {
          const text = (q.get('q') || '').toLowerCase();
          const media = q.get('media') || 'all';
          const titles = page(
            ofMedia(media)
              .filter((r) => r[2].toLowerCase().includes(text))
              .map(summary),
            p,
          );
          const people = media === 'all' && p === 1 ? PEOPLE.filter((r) => r[1].toLowerCase().includes(text)).map(personSummary) : [];
          return send(200, { ...titles, people });
        }
        if (url.pathname === '/discover') {
          const media = (q.get('media') || 'movie') as MediaType;
          const langs = (q.get('lang') || '').split(',').filter(Boolean);
          const genre = Number(q.get('genre')) || null;
          if (media === 'tv' && genre && MOVIE_TO_TV[genre] === undefined) return send(200, page([], 1));
          const sort = q.get('sort');
          const kids = q.get('kids') === '1';
          let rows = ofMedia(media).filter(
            (r) => (!langs.length || langs.includes(r[4])) && (!genre || r[5].includes(genre)) && (!kids || isKidFriendly({ genreIds: r[5] })),
          );
          if (sort === 'top_rated') rows = [...rows].sort((a, b) => b[6] - a[6]);
          if (sort === 'new') rows = [...rows].sort((a, b) => b[3] - a[3]);
          return send(200, page(rows.map(summary), p));
        }
        if (url.pathname === '/foryou') {
          const seeds = parseSeeds(q.get('seeds') || '');
          const taste = parseTaste(q.get('taste') || '');
          if (!seeds || !taste) return send(400, { error: 'Bad seeds or taste.' });
          const recs = new Map(
            seeds.flatMap((s) => {
              const row = byKey(titleKey(s));
              return row ? [[titleKey(s), similar(row)] as const] : [];
            }),
          );
          return send(200, { results: rankPicks(seeds, recs, taste, { kids: q.get('kids') === '1' }) });
        }
        if (/^\/list\/\w+$/.test(url.pathname)) {
          return send(200, page([...ofMedia(q.get('media') || 'movie')].reverse().map(summary), p));
        }
        if ((m = /^\/(movie|tv)\/(\d+)$/.exec(url.pathname))) {
          const row = byKey(titleKey({ media: m[1] as MediaType, id: Number(m[2]) }));
          return row ? send(200, detail(row, q.get('region') || 'US', (q.get('watch') || q.get('region') || 'US').split(','))) : send(404, { error: 'TMDB has no such title or person.' });
        }
        if ((m = /^\/person\/(\d+)$/.exec(url.pathname))) {
          const row = PEOPLE.find((r) => r[0] === Number(m![1]));
          return row ? send(200, person(row)) : send(404, { error: 'TMDB has no such title or person.' });
        }
        send(404, { error: 'Not found.' });
      });
    },
  };
}
