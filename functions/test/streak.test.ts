import { describe, expect, it } from 'vitest';
import { addDays, applyRead, EMPTY_STREAK, undoRead } from '../src/lib/streak';
import { isDue, pacificTime } from '../src/lib/push';
import { ema, normalize, dot } from '../src/lib/vectors';

describe('streak', () => {
  it('counts consecutive days and the daily goal', () => {
    let s = applyRead(EMPTY_STREAK, '2026-12-01');
    s = applyRead(s, '2026-12-01');
    expect(s).toMatchObject({ current: 1, todayCount: 2 });
    s = applyRead(s, '2026-12-02');
    expect(s).toMatchObject({ current: 2, best: 2, todayCount: 1, lastReadDate: '2026-12-02' });
    s = applyRead(s, '2026-12-05');
    expect(s).toMatchObject({ current: 1, best: 2 });
  });
  it('undoes today only', () => {
    let s = applyRead(applyRead(EMPTY_STREAK, '2026-12-01'), '2026-12-02');
    s = undoRead(s, '2026-12-02');
    expect(s).toMatchObject({ current: 1, todayCount: 0, lastReadDate: '2026-12-01' });
    expect(undoRead(s, '2026-11-01')).toEqual(s);
  });
  it('handles month and year edges', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('push timing', () => {
  it('uses Pacific time', () => {
    expect(pacificTime(new Date('2026-12-02T14:30:00Z'))).toBe('06:30');
    expect(isDue('06:30', new Date('2026-12-02T14:29:00Z'))).toBe(false);
    expect(isDue('06:30', new Date('2026-12-02T14:30:00Z'))).toBe(true);
  });
});

describe('vectors', () => {
  it('ema moves toward the new vector and stays normalised', () => {
    const a = normalize([1, 0]);
    const b = normalize([0, 1]);
    const m = ema(a, b, 0.25);
    expect(dot(m, m)).toBeCloseTo(1);
    expect(dot(m, a)).toBeGreaterThan(dot(m, b));
    expect(ema(null, b, 0.25)).toEqual(b);
  });
});
