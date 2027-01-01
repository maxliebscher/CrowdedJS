import { point } from './world.js';
import { readSpecies } from './species.js';

const positive = (v, name) => { if (!(v > 0) || !Number.isFinite(v)) throw new RangeError(`swarm: ${name} must be above 0`); return v; };

/** Checks what both engines take and fills in what is missing. */
export function readOptions({
  count = 500, species = 'bird', seed = 0, step = 1 / 60,
  center = null, spread = null, heading = null,
  home = null, attractors = [], flyways = [], roam = 1,
  obstacles = [], ground = null, distance = null, ceiling = Infinity,
} = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 200000) throw new RangeError('swarm: count is a whole number from 1 to 200,000');
  if (!(step > 0) || step > 0.1) throw new RangeError('swarm: step is above 0 and at most 0.1 seconds');
  const kind = readSpecies(species);
  for (const [name, f] of Object.entries({ ground, distance })) if (f !== null && typeof f !== 'function') throw new TypeError(`swarm: ${name} is a function`);
  const onGround = kind.medium === 'ground';
  const size = kind.spacing * (onGround ? Math.sqrt(count) * 1.2 : Math.cbrt(count) * 1.1);
  const at = center ? point(center, 'center') : home ? point(home.position, 'home') : [0, kind.medium === 'air' ? Math.max(4, size) : 0, 0];
  const area = {
    position: home ? point(home.position, 'home') : at,
    radius: positive(home?.radius ?? Math.max(size * 2, kind.cruise * 4), 'home.radius'),
    height: home?.height ?? null,
  };
  if (area.height && !(area.height[1] > area.height[0])) throw new RangeError('swarm: home.height is [lowest, highest]');
  const ways = flyways.map((f) => {
    const points = (f.points ?? []).map((p) => point(p, 'a point of a flyway'));
    if (points.length < 2) throw new Error('swarm: a flyway needs two points or more');
    return { points, radius: f.radius ?? kind.spacing * 4, closed: f.closed ?? false, strength: f.strength ?? 1 };
  });
  for (const a of attractors) {
    if (typeof a.position !== 'function') point(a.position, 'an attractor');
    positive(a.radius ?? 1, 'the radius of an attractor');
  }
  return {
    count, kind, seed, step, center: at, spread: positive(spread ?? size, 'spread'), heading,
    home: area, attractors, flyways: ways, roam, obstacles, ground, distance, ceiling, onGround,
  };
}
