import { describe, expect, it } from 'vitest';
import { offerLabel, offers, watchLink } from '../src/watch';

const p = (id: number, name: string) => ({ id, name, logo: null });

describe('where to watch', () => {
  it('gives each service one row, subscriptions first', () => {
    const rows = offers({ link: null, stream: [p(8, 'Netflix')], free: [p(232, 'Zee5')], rent: [p(3, 'Google Play Movies'), p(8, 'Netflix')], buy: [p(3, 'Google Play Movies')] });
    expect(rows.map((r) => [r.provider.name, offerLabel(r.kinds)])).toEqual([
      ['Netflix', 'Subscription · also rent'],
      ['Zee5', 'Free'],
      ['Google Play Movies', 'Rent or buy'],
    ]);
    expect(offers(null)).toEqual([]);
  });

  it("links to the service's own search, or a Google search for the rest", () => {
    expect(watchLink('Netflix', 'RRR', 2022)).toBe('https://www.netflix.com/search?q=RRR');
    expect(watchLink('Amazon Prime Video', '3 Idiots', 2009)).toBe('https://www.primevideo.com/search?phrase=3%20Idiots');
    expect(watchLink('Zee5', 'Kantara', 2022)).toBe('https://www.google.com/search?q=watch%20Kantara%202022%20on%20Zee5');
  });
});
