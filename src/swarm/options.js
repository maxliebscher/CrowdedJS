import { point, readObstacles } from './world.js';
import { readSpecies } from './species.js';

const show = (v) => (typeof v === 'string' ? `"${v}"` : typeof v === 'function' ? 'a function' : Array.isArray(v) ? `[${v}]` : String(v));
export const positive = (v, name) => { if (!Number.isFinite(v) || !(v > 0)) throw new RangeError(`swarm: ${name} must be a number above 0, not ${show(v)}`); return v; };
export const number = (v, name) => { if (!Number.isFinite(v)) throw new TypeError(`swarm: ${name} must be a finite number, not ${show(v)}`); return v; };
export const atLeast0 = (v, name) => { if (!Number.isFinite(v) || v < 0) throw new RangeError(`swarm: ${name} must be a number from 0 on, not ${show(v)}`); return v; };
const list = (v, name) => { if (!Array.isArray(v)) throw new TypeError(`swarm: ${name} must be an array`); return v; };

/** Names nobody knows are mostly misspelt, so they are not passed over. */
export function known(given, names, what) {
  if (given === null || typeof given !== 'object') throw new TypeError(`swarm: ${what} must be an object`);
  for (const key of Object.keys(given)) if (!names.includes(key)) throw new TypeError(`swarm: unknown option "${key}" of ${what}; there are ${names.join(', ')}`);
  return given;
}
const OPTIONS = ['count', 'species', 'seed', 'step', 'center', 'spread', 'heading', 'home', 'attractors', 'flyways', 'roam', 'obstacles', 'ground', 'distance', 'ceiling'];

/** Checks the options of a swarm and fills in what is missing. */
export function readOptions(given = {}) {
  const {
    count = 500, species = 'bird', seed = 0, step = 1 / 60,
    center = null, spread = null, heading = null,
    home = null, attractors = [], flyways = [], roam = 1,
    obstacles = [], ground = null, distance = null, ceiling = Infinity,
  } = known(given, OPTIONS, 'createSwarm()');
  if (!Number.isInteger(count) || count < 1 || count > 200000) throw new RangeError(`swarm: count must be a whole number from 1 to 200,000, not ${show(count)}`);
  if (!Number.isFinite(step) || !(step > 0) || step > 0.1) throw new RangeError(`swarm: step must be above 0 and at most 0.1 seconds, not ${show(step)}`);
  number(seed, 'seed');
  if (heading !== null) number(heading, 'heading');
  if (!Number.isFinite(roam) || roam < 0 || roam > 1) throw new RangeError(`swarm: roam must be from 0 to 1, not ${show(roam)}`);
  if (typeof ceiling !== 'number' || Number.isNaN(ceiling)) throw new TypeError(`swarm: ceiling must be a height, not ${show(ceiling)}`);
  const kind = readSpecies(species);
  for (const [name, f] of Object.entries({ ground, distance })) if (f !== null && typeof f !== 'function') throw new TypeError(`swarm: ${name} must be a function, not ${show(f)}`);
  const onGround = kind.medium === 'ground';
  const size = kind.spacing * (onGround ? Math.sqrt(count) * 1.2 : Math.cbrt(count) * 1.1);
  if (home) known(home, ['position', 'radius', 'height'], 'home');
  const at = center ? point(center, 'center') : home ? point(home.position, 'home.position') : [0, kind.medium === 'air' ? Math.max(4, size) : 0, 0];
  const area = {
    position: home ? point(home.position, 'home.position') : at,
    radius: positive(home?.radius ?? Math.max(size * 2, kind.cruise * 4), 'home.radius'),
    height: home?.height ?? null,
  };
  if (area.height && !(area.height.length === 2 && area.height.every(Number.isFinite) && area.height[1] > area.height[0])) throw new RangeError('swarm: home.height must be [lowest, highest]');
  const ways = list(flyways, 'flyways').map((f) => {
    known(f, ['points', 'radius', 'closed', 'strength'], 'a flyway');
    const points = list(f.points, 'points of a flyway').map((p) => point(p, 'a point of a flyway'));
    if (points.length < 2) throw new RangeError('swarm: a flyway needs two points or more');
    return { points, radius: atLeast0(f.radius ?? kind.spacing * 4, 'radius of a flyway'), closed: f.closed ?? false, strength: positive(f.strength ?? 1, 'strength of a flyway') };
  });
  for (const a of list(attractors, 'attractors')) {
    known(a, ['position', 'radius', 'strength'], 'an attractor');
    if (typeof a.position !== 'function') point(a.position, 'position of an attractor');
    positive(a.radius ?? 1, 'radius of an attractor');
    number(a.strength ?? 1, 'strength of an attractor');
  }
  readObstacles(list(obstacles, 'obstacles')); // complains where one is wrong
  return {
    count, kind, seed, step, center: at, spread: positive(spread ?? size, 'spread'), heading,
    home: area, attractors, flyways: ways, roam, obstacles, ground, distance, ceiling, onGround,
  };
}
