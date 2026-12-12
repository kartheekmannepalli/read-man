// TMDB uses different genre ids for series. Series genres are normalized to movie genre ids when
// read, so the app has one genre space; discover/tv translates back.

/** TV genre → the movie genre the app files it under. Shared ids (Animation 16, Comedy 35, …) map to themselves. */
export const TV_TO_MOVIE: Record<number, number> = {
  10759: 28, // Action & Adventure → Action
  10765: 878, // Sci-Fi & Fantasy → Science Fiction
  10768: 10752, // War & Politics → War
  10762: 10751, // Kids → Family
};

/** The app's genre → TMDB TV genre for discover/tv; absent when series have no such genre (e.g. Horror). */
export const MOVIE_TO_TV: Record<number, number> = {
  28: 10759,
  12: 10759,
  878: 10765,
  14: 10765,
  10752: 10768,
  16: 16,
  35: 35,
  80: 80,
  99: 99,
  18: 18,
  10751: 10751,
  9648: 9648,
  37: 37,
  // Series-only genres keep their TV ids.
  10763: 10763,
  10764: 10764,
  10766: 10766,
  10767: 10767,
};

export const normalizeTvGenres = (ids: number[]) => [...new Set(ids.map((g) => TV_TO_MOVIE[g] ?? g))];
