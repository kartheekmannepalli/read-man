export const DAILY_GOAL = 3;

/** users/{uid}/stats/streak */
export interface Streak {
  current: number;
  best: number;
  lastReadDate: string | null; // yyyy-mm-dd, Pacific
  todayDate: string | null;
  todayCount: number;
}

export const EMPTY_STREAK: Streak = { current: 0, best: 0, lastReadDate: null, todayDate: null, todayCount: 0 };

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * A day counts toward the streak once you finish at least one article.
 * The daily goal (3) is tracked separately as todayCount.
 */
export function applyRead(s: Streak, today: string): Streak {
  const todayCount = s.todayDate === today ? s.todayCount + 1 : 1;
  let current = s.current;
  if (s.lastReadDate !== today) current = s.lastReadDate === addDays(today, -1) ? s.current + 1 : 1;
  return { current, best: Math.max(s.best, current), lastReadDate: today, todayDate: today, todayCount };
}

/** Undo a read marked today (un-finishing). Older days are left alone. */
export function undoRead(s: Streak, readDate: string): Streak {
  if (s.todayDate !== readDate || s.todayCount <= 0) return s;
  const todayCount = s.todayCount - 1;
  if (todayCount > 0) return { ...s, todayCount };
  // That was today's only read: today no longer counts.
  const current = Math.max(0, s.current - 1);
  return { ...s, todayCount, current, lastReadDate: current > 0 ? addDays(readDate, -1) : null };
}
