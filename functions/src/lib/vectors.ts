/** Small vector helpers. All stored vectors are L2-normalised, so cosine = dot. */

export function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function normalize(v: number[]): number[] {
  const n = Math.sqrt(dot(v, v));
  return n ? v.map((x) => x / n) : v;
}

export function mean(vs: number[][]): number[] {
  if (!vs.length) return [];
  const out = new Array(vs[0].length).fill(0);
  for (const v of vs) for (let i = 0; i < v.length; i++) out[i] += v[i];
  return out.map((x) => x / vs.length);
}

/** Exponential moving average toward `v`: recent saves/finishes weigh more. */
export function ema(prev: number[] | null | undefined, v: number[], weight: number): number[] {
  if (!prev?.length) return normalize(v);
  return normalize(prev.map((x, i) => (1 - weight) * x + weight * v[i]));
}

/** Round for storage: 384 floats at 5 decimals keeps docs small. */
export function compact(v: number[]): number[] {
  return v.map((x) => Math.round(x * 1e5) / 1e5);
}
