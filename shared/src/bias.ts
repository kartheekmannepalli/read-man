import type { Bias, Leaning } from './types';

const SIDE: Record<Bias, -1 | 0 | 1> = {
  Left: -1,
  'Lean Left': -1,
  Center: 0,
  'Lean Right': 1,
  Right: 1,
};

export function biasSide(b: Bias): -1 | 0 | 1 {
  return SIDE[b];
}

/**
 * Which sides count as "outside your bubble" for a given leaning.
 * Left-leaning readers get right-side outlets and vice versa; Center readers get both.
 */
export function oppositeSides(leaning: Leaning): (-1 | 1)[] {
  const s = SIDE[leaning];
  if (s < 0) return [1];
  if (s > 0) return [-1];
  return [-1, 1];
}
