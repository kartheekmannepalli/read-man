// TMDB's movie genre list. The ids are stable, so they live here instead of costing a request.
export const GENRES: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  // Series-only genres (other series genres are filed under their movie equivalents).
  10763: 'News',
  10764: 'Reality',
  10766: 'Soap',
  10767: 'Talk',
};

/** Genre ids in alphabetical order of their names. */
export const GENRE_IDS = Object.keys(GENRES)
  .map(Number)
  .sort((a, b) => GENRES[a].localeCompare(GENRES[b]));

/** Accent hue per category shelf, so each "type" reads at a glance. */
const HUES: Record<string, number> = {
  Action: 18,
  Adventure: 38,
  Animation: 290,
  Comedy: 50,
  Crime: 0,
  Documentary: 170,
  Drama: 220,
  Family: 140,
  Fantasy: 265,
  History: 30,
  Horror: 350,
  Music: 310,
  Mystery: 245,
  Romance: 335,
  'Sci-Fi': 195,
  'TV Movie': 205,
  Thriller: 8,
  War: 80,
  Western: 25,
};

export function categoryHue(name: string): number {
  if (name in HUES) return HUES[name];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export const UNCATEGORIZED = 'Other';

/**
 * The shelf a movie goes on when I add it. TMDB lists genres roughly by prominence,
 * but form-like genres (Animation, Documentary) describe the movie better than the
 * first story genre, so they win when present.
 */
export function defaultCategory(genreIds: readonly number[]): string {
  for (const formLike of [99, 16]) if (genreIds.includes(formLike)) return GENRES[formLike];
  const first = genreIds.find((g) => g in GENRES);
  return first === undefined ? UNCATEGORIZED : GENRES[first];
}

export function genreNames(ids: readonly number[]): string[] {
  return ids.filter((g) => g in GENRES).map((g) => GENRES[g]);
}
