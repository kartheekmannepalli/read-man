// The languages this app is tuned for. TMDB uses ISO 639-1 codes for a film's original language.
export const INDIAN_LANGUAGES = ['hi', 'te', 'ta', 'ml', 'kn', 'bn', 'mr', 'pa', 'gu'] as const;

export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  te: 'Telugu',
  ta: 'Tamil',
  ml: 'Malayalam',
  kn: 'Kannada',
  bn: 'Bengali',
  mr: 'Marathi',
  pa: 'Punjabi',
  gu: 'Gujarati',
};

/** A filter chip: which original languages it matches. */
export interface LanguageFilter {
  key: string;
  label: string;
  codes: readonly string[];
}

export const ALL_LANGUAGES: LanguageFilter = { key: 'all', label: 'All', codes: [] };
export const LANGUAGE_FILTERS: readonly LanguageFilter[] = [
  ALL_LANGUAGES,
  { key: 'indian', label: 'Indian', codes: INDIAN_LANGUAGES },
  { key: 'en', label: 'English', codes: ['en'] },
  { key: 'hi', label: 'Hindi', codes: ['hi'] },
  { key: 'te', label: 'Telugu', codes: ['te'] },
  { key: 'ta', label: 'Tamil', codes: ['ta'] },
  { key: 'ml', label: 'Malayalam', codes: ['ml'] },
  { key: 'kn', label: 'Kannada', codes: ['kn'] },
];

export function matchesLanguage(filter: LanguageFilter, language: string): boolean {
  return filter.codes.length === 0 || filter.codes.includes(language);
}

/** Short label for a card badge; unknown or empty codes show nothing rather than a guess. */
export function languageName(code: string): string | null {
  if (!code) return null;
  return LANGUAGE_NAMES[code] ?? code.toUpperCase();
}
