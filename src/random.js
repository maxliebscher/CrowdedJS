// Stateless noise: the same inputs give the same number, in any order.

function stir(h, key) {
  h = Math.imul(h ^ (key | 0), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

/** Uniform number in [0, 1) from a seed and up to three integer keys. */
export function hash(seed, a = 0, b = 0, c = 0) {
  let h = stir(stir(stir(Math.imul(seed | 0, 0x9e3779b1) ^ 0x5bf03635, a), b), c);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** A sequential generator with the same quality, for building layouts. */
export function createRandom(seed, stream = 0) {
  let n = 0;
  const next = () => hash(seed, stream, n++);
  next.range = (min, max) => min + (max - min) * next();
  next.signed = () => next() * 2 - 1;
  /** Bell-shaped in (-1, 1). */
  next.bell = () => (next() + next() + next()) / 1.5 - 1;
  next.int = (count) => Math.floor(next() * count);
  return next;
}

/** Smooth value noise in [-1, 1]. */
export function noise2(seed, x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(seed, ix, iy);
  const b = hash(seed, ix + 1, iy);
  const c = hash(seed, ix, iy + 1);
  const d = hash(seed, ix + 1, iy + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

/** Index drawn from a list of weights with a number in [0, 1). */
export function pickWeighted(weights, u) {
  let sum = 0;
  for (const w of weights) sum += w;
  let rest = u * sum;
  for (let i = 0; i < weights.length; i++) {
    rest -= weights[i];
    if (rest < 0) return i;
  }
  return weights.length - 1;
}

export const smoothstep = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Remainder that is never negative. */
export const wrap = (x, length) => {
  const r = x - Math.floor(x / length) * length;
  return r < length ? r : 0;
};
