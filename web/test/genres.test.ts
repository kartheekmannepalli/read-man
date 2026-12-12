import { describe, expect, it } from 'vitest';
import { defaultCategory, UNCATEGORIZED } from '../src/genres';
import { matchesLanguage, LANGUAGE_FILTERS } from '../src/languages';
import { parseItem } from '../src/store';

describe('defaultCategory', () => {
  it('prefers form-like genres, then the first known genre', () => {
    expect(defaultCategory([28, 18])).toBe('Action');
    expect(defaultCategory([35, 16, 10751])).toBe('Animation');
    expect(defaultCategory([36, 99])).toBe('Documentary');
    expect(defaultCategory([424242, 53])).toBe('Thriller');
    expect(defaultCategory([])).toBe(UNCATEGORIZED);
  });
});

describe('language filters', () => {
  const by = (k: string) => LANGUAGE_FILTERS.find((f) => f.key === k)!;
  it('groups Indian languages and leaves unknown language out of specific filters', () => {
    expect(matchesLanguage(by('indian'), 'te')).toBe(true);
    expect(matchesLanguage(by('indian'), 'en')).toBe(false);
    expect(matchesLanguage(by('en'), '')).toBe(false);
    expect(matchesLanguage(by('all'), '')).toBe(true);
  });
});

describe('parseItem', () => {
  it('fills defaults for older or partial documents and rejects junk', () => {
    const it = parseItem('949', { title: 'Heat', genreIds: [28, 'x'], status: 'weird', ratings: { verdict: 'nope' } })!;
    expect(it).toMatchObject({ id: 949, category: 'Action', status: 'want', language: '', ratings: null, genreIds: [28] });
    expect(parseItem('abc', { title: 'X' })).toBeNull();
    expect(parseItem('1', {})).toBeNull();
  });
});
