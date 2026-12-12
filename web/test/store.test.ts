import { describe, expect, it } from 'vitest';
import { newItem, parseItem } from '../src/store';

describe('saved movies', () => {
  it('puts movies saved before the Kids list on my list, and ignores bad star values', () => {
    const it1 = parseItem('42', { title: 'Old save', myRating: 7 })!;
    expect(it1.list).toBe('mine');
    expect(it1.myRating).toBeNull();
    expect(parseItem('43', { title: 'Kid pick', list: 'kids', myRating: 5 })).toMatchObject({ list: 'kids', myRating: 5 });
  });

  it('saves a rated, unsaved movie as watched', () => {
    const m = { id: 1, title: 'Coco', year: 2017, releaseDate: null, overview: '', poster: null, backdrop: null, genreIds: [16], language: 'en', rating: 8, votes: 10 };
    const item = newItem(m, { list: 'kids', status: 'watched', myRating: 5 });
    expect(item).toMatchObject({ list: 'kids', status: 'watched', myRating: 5, category: 'Animation' });
    expect(item.watchedAt).toBe(item.addedAt);
  });
});
