import { createRandom } from '../random.js';
import { positive } from './options.js';
import { point } from './world.js';

/**
 * Places along a line, such as a ridge, a wire or a branch:
 * `perchLine([0, 8, 0], [12, 8, 0], { spacing: 0.3 })`. They look to one side
 * of the line or, with `sides: 2`, to either.
 */
export function perchLine(from, to, { spacing = 0.3, jitter = 0.25, sides = 2, vacant = 0, seed = 0 } = {}) {
  const a = point(from, 'from');
  const b = point(to, 'to');
  positive(spacing, 'spacing');
  const random = createRandom(seed, 61);
  if (sides !== 1 && sides !== 2) throw new RangeError('swarm: sides is 1 or 2');
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const count = Math.floor(length / spacing);
  const across = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
  const perches = [];
  for (let i = 0; i < count; i++) {
    const t = ((i + 0.5 + Math.min(0.9, jitter) * 0.5 * random.signed()) * spacing) / length;
    const side = sides > 1 && random() < 0.5 ? Math.PI : 0;
    const turn = across + side + 0.35 * random.signed();
    if (random() < vacant) continue;
    perches.push({ position: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], heading: turn });
  }
  return perches;
}

/**
 * Places spread over a surface: `height(x, z)` gives it and `accept(x, z)`
 * keeps some of it free. None are closer together than `spacing`.
 */
export function perchArea({ center = [0, 0], size = [10, 10], count = 100, spacing = 0.35, height = () => 0, accept = null, heading = null, seed = 0 } = {}) {
  if (!Number.isInteger(count) || count < 0 || count > 100000) throw new RangeError('swarm: count is a whole number up to 100,000');
  positive(spacing, 'spacing');
  const random = createRandom(seed, 62);
  const taken = new Map();
  const perches = [];
  for (let tries = 0; tries < count * 30 && perches.length < count; tries++) {
    const x = center[0] + (random() - 0.5) * size[0];
    const z = center[1] + (random() - 0.5) * size[1];
    if (accept && !accept(x, z)) continue;
    const i = Math.floor(x / spacing);
    const j = Math.floor(z / spacing);
    let free = true;
    for (let u = i - 1; u <= i + 1 && free; u++) {
      for (let v = j - 1; v <= j + 1 && free; v++) {
        for (const p of taken.get(`${u},${v}`) ?? []) if (Math.hypot(p.position[0] - x, p.position[2] - z) < spacing) free = false;
      }
    }
    if (!free) continue;
    const perch = { position: [x, height(x, z), z], heading: heading === null ? random() * 2 * Math.PI : heading + 0.3 * random.signed() };
    perches.push(perch);
    const cell = taken.get(`${i},${j}`);
    if (cell) cell.push(perch); else taken.set(`${i},${j}`, [perch]);
  }
  return perches;
}
