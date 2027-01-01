import { createRandom, hash, noise2 } from './random.js';
import { createLane } from './path.js';

const TURN = Math.PI * 2;

function finite(values) {
  for (const [name, value] of Object.entries(values)) {
    if (!(Array.isArray(value) ? value.length === 2 && value.every(Number.isFinite) : Number.isFinite(value))) {
      throw new RangeError(`crowd: ${name} needs finite numbers`);
    }
  }
}

function countOf(name, n, max = 100000) {
  if (!Number.isInteger(n) || n < 0 || n > max) throw new RangeError(`crowd: ${name} must be an integer from 0 to ${max}`);
}

function lanes(path, count) {
  if (!path) throw new TypeError('crowd: give a path from createPath');
  if (count * path.count > 2000000) throw new RangeError('crowd: count times path segments must be at most 2000000');
}

/** Keeps figures apart, also between several formations that share it. */
export function createOccupancy(distance = 0.55) {
  if (!Number.isFinite(distance) || distance <= 0) throw new RangeError('crowd: occupancy distance must be finite and above 0');
  const cells = new Map();
  const key = (x, z) => `${Math.floor(x / distance)},${Math.floor(z / distance)}`;
  return {
    free(x, z, gap = distance) {
      const reach = Math.ceil(gap / distance);
      if (!(reach >= 0 && reach <= 128)) throw new RangeError('crowd: gap must be between 0 and 128 times the occupancy distance');
      for (let i = -reach; i <= reach; i++) {
        for (let j = -reach; j <= reach; j++) {
          for (const p of cells.get(key(x + i * distance, z + j * distance)) ?? []) {
            if ((p[0] - x) ** 2 + (p[1] - z) ** 2 < gap * gap) return false;
          }
        }
      }
      return true;
    },
    add(x, z) {
      const k = key(x, z);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push([x, z]);
    },
  };
}

/** What all standing formations share: ground, forbidden places, distance between figures. */
function ground({ height = () => 0, accept = null, maxSlope = 0.7, minDistance = 0.55, occupancy }) {
  if (!Number.isFinite(minDistance) || minDistance < 0) throw new RangeError('crowd: minDistance must be finite and non-negative');
  occupancy ??= createOccupancy(minDistance || 0.55);
  const spots = [];
  const slope = (x, z) => {
    const e = 0.4;
    return Math.hypot(height(x + e, z) - height(x - e, z), height(x, z + e) - height(x, z - e)) / (2 * e);
  };
  const allowed = (x, z) => (!accept || accept(x, z)) && slope(x, z) <= maxSlope;
  return {
    spots, height, allowed,
    put(x, z, heading, extra) {
      if (!allowed(x, z) || !occupancy.free(x, z, minDistance)) return false;
      occupancy.add(x, z);
      spots.push({ x, y: height(x, z), z, heading, ...extra });
      return true;
    },
  };
}

/** Local to world: +z looks along the heading, +x to its left. */
const turned = ([cx, cz], heading) => {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  return (x, z) => [cx + x * c + z * s, cz - x * s + z * c];
};

/**
 * Ranks and files that have stood for a while: lines bend, people are missing
 * in patches, the rim is ragged.
 */
export function block({ center = [0, 0], heading = 0, rows = 8, files = 12, spacing = [0.95, 1.25], jitter = 0.16, bend = 0.5, gaps = 0.08, ragged = 0.35, turn = 0.16, seed = 0, ...rest } = {}) {
  const area = ground(rest);
  countOf('rows', rows);
  countOf('files', files);
  countOf('rows times files', rows * files);
  finite({ center, heading, spacing, jitter, bend, gaps, ragged, turn });
  const random = createRandom(seed, 1);
  const place = turned(center, heading);
  for (let r = 0; r < rows; r++) {
    for (let f = 0; f < files; f++) {
      const dx = random.bell() * jitter * 2;
      const dz = random.bell() * jitter * 2;
      const dh = random.bell() * turn * 2;
      const chance = random();
      const hole = noise2(seed + 3, f * 0.31, r * 0.43) * 0.5 + 0.5;
      const rim = Math.min(r, rows - 1 - r, f, files - 1 - f) === 0 ? ragged : 0;
      if (chance < (gaps * 2 + rim) * hole) continue;
      const x = (f - (files - 1) / 2) * spacing[0] + dx + noise2(seed + 1, f * 0.12, r * 0.37) * bend * 0.5;
      const z = ((rows - 1) / 2 - r) * spacing[1] + dz + noise2(seed + 2, f * 0.17, r * 0.21) * bend;
      area.put(...place(x, z), heading + dh, { role: 'rank', row: r, file: f });
    }
  }
  return { spots: area.spots, places: [] };
}

/**
 * Small circles of people around places such as fires, with some who stand
 * between them. `places` are the centres of the circles.
 */
export function camp({ center = [0, 0], radius = 18, groups = 14, perGroup = [2, 7], ring = [0.9, 1.7], gap = 4.2, strays = 0.15, seed = 0, ...rest } = {}) {
  const area = ground(rest);
  countOf('groups', groups, 1000);
  finite({ center, radius, perGroup, ring, gap, strays });
  countOf('perGroup minimum', perGroup[0]);
  countOf('perGroup maximum', perGroup[1]);
  if (perGroup[0] > perGroup[1] || groups * perGroup[1] > 100000) throw new RangeError('crowd: perGroup must be ordered and allow at most 100000 people across groups');
  const random = createRandom(seed, 2);
  const places = [];
  for (let tries = 0; tries < groups * 60 && places.length < groups; tries++) {
    const a = random() * TURN;
    const d = Math.sqrt(random()) * radius;
    const x = center[0] + Math.cos(a) * d;
    const z = center[1] + Math.sin(a) * d;
    // Thicker and thinner quarters instead of an even carpet.
    if (random() > 0.55 + 0.45 * noise2(seed + 5, x / 9, z / 9)) continue;
    const room = gap * (0.8 + 0.5 * hash(seed, places.length, 5));
    if (!area.allowed(x, z) || places.some((p) => Math.hypot(p.x - x, p.z - z) < room)) continue;
    places.push({ x, y: area.height(x, z), z, heading: random() * TURN });
  }
  places.forEach((p, group) => {
    const count = perGroup[0] + random.int(perGroup[1] - perGroup[0] + 1);
    const wide = random.range(ring[0], ring[1]);
    const from = random() * TURN;
    const arc = random.range(0.55, 1) * TURN;
    for (let i = 0; i < count; i++) {
      const a = from + (arc * (i + 0.5 + random.bell() * 0.35)) / count;
      const r = wide * random.range(0.85, 1.25);
      area.put(p.x + Math.sin(a) * r, p.z + Math.cos(a) * r, a + Math.PI + random.bell() * 0.4, { role: 'circle', group });
    }
  });
  const wanted = Math.round(area.spots.length * strays);
  countOf('number of strays', wanted);
  for (let tries = 0, n = 0; tries < wanted * 20 && n < wanted; tries++) {
    const a = random() * TURN;
    const d = Math.sqrt(random()) * radius * 1.1;
    if (area.put(center[0] + Math.cos(a) * d, center[1] + Math.sin(a) * d, random() * TURN, { role: 'stray' })) n++;
  }
  return { spots: area.spots, places };
}

/**
 * Rows of stalls with sellers behind and customers in front, knots of people
 * talking in the aisles. `places` are the stalls; `aisles` are point lists for
 * `createPath`, for people who walk through.
 */
export function market({ center = [0, 0], heading = 0, aisles = 3, length = 34, aisleWidth = 6, stall = 3.4, vacant = 0.18, customers = [0, 5], talkers = 0.5, seed = 0, ...rest } = {}) {
  const area = ground(rest);
  countOf('aisles', aisles);
  finite({ center, heading, length, aisleWidth, stall, vacant, customers, talkers });
  countOf('customers minimum', customers[0]);
  countOf('customers maximum', customers[1]);
  if (customers[0] > customers[1]) throw new RangeError('crowd: customers minimum must not exceed the maximum');
  if (stall <= 0 || length < 0 || talkers < 0 || aisles * length * (1 / 5 + 2 * (1 + customers[1]) / stall + talkers) > 200000) {
    throw new RangeError('crowd: stall must be positive, length and talkers non-negative, and aisles must fit 200000 samples');
  }
  const random = createRandom(seed, 3);
  const place = turned(center, heading);
  const places = [];
  const lines = [];
  const pitch = aisleWidth + 2.6;
  const bow = (z, a) => noise2(seed + 9, z * 0.06, a * 3.1) * 1.3;
  for (let a = 0; a < aisles; a++) {
    const middle = (a - (aisles - 1) / 2) * pitch;
    const line = [];
    for (let z = -length / 2 - 3; z <= length / 2 + 3; z += 5) line.push(place(middle + bow(z, a), z));
    lines.push(line);
    for (const side of [-1, 1]) {
      for (let z = -length / 2 + random() * stall; z < length / 2; z += stall * random.range(1, 1.25)) {
        if (random() < vacant) continue;
        // Every stall faces its aisle.
        const look = heading - side * (Math.PI / 2) + random.bell() * 0.12;
        const [sx, sz] = place(middle + bow(z, a) + side * (aisleWidth / 2 + random.bell() * 0.25), z);
        if (!area.allowed(sx, sz)) continue;
        const group = places.length;
        places.push({ x: sx, y: area.height(sx, sz), z: sz, heading: look });
        const at = turned([sx, sz], look);
        area.put(...at(random.bell() * 0.6, -0.75), look + random.bell() * 0.3, { role: 'seller', group });
        const count = customers[0] + Math.floor(random() ** 1.6 * (customers[1] - customers[0] + 1));
        for (let i = 0; i < count; i++) {
          const x = random.signed() * 1.3;
          const back = random.range(0.85, 1.9);
          area.put(...at(x, back), look + Math.PI + Math.atan2(x, back) * 0.7 + random.bell() * 0.35, { role: 'customer', group });
        }
      }
    }
    for (let i = 0; i < (length / 6) * talkers; i++) {
      const z = random.signed() * (length / 2);
      const [gx, gz] = place(middle + bow(z, a) + random.bell() * aisleWidth * 0.22, z);
      const count = 2 + random.int(3);
      const from = random() * TURN;
      for (let k = 0; k < count; k++) {
        const angle = from + ((k + random.bell() * 0.2) / count) * TURN;
        area.put(gx + Math.sin(angle) * 0.6, gz + Math.cos(angle) * 0.6, angle + Math.PI + random.bell() * 0.3, { role: 'talker' });
      }
    }
  }
  return { spots: area.spots, places, aisles: lines };
}

/** Loose people in a circle or wherever `accept` allows, thicker in some places. */
export function scatter({ center = [0, 0], radius = 15, count = 60, clumping = 0.6, heading = null, seed = 0, ...rest } = {}) {
  const area = ground(rest);
  countOf('count', count);
  finite({ center, radius, clumping });
  if (heading !== null && typeof heading !== 'function') finite({ heading });
  const random = createRandom(seed, 4);
  for (let tries = 0; tries < count * 40 && area.spots.length < count; tries++) {
    const a = random() * TURN;
    const d = Math.sqrt(random()) * radius;
    const x = center[0] + Math.cos(a) * d;
    const z = center[1] + Math.sin(a) * d;
    const turn = random();
    if (random() < clumping * (0.5 - noise2(seed + 6, x / 5, z / 5))) continue;
    const look = typeof heading === 'function' ? heading(x, z) : heading;
    area.put(x, z, look === null ? turn * TURN : look + (turn - 0.5) * 0.5, { role: 'loose' });
  }
  return { spots: area.spots, places: [] };
}

function onLane(path, options, start, extra) {
  const lane = createLane(path, options);
  const { x, y, z, heading } = lane.sample(start);
  return { x, y, z, heading, lane, start, offset: options.offset, ...extra };
}

/**
 * A column on a path. Every spot carries its own `lane` and `start` for
 * `follow`. `front` is the distance of the first rank at time zero.
 */
export function column({ path, ranks = 20, files = 4, spacing = [0.95, 1.5], jitter = 0.2, bend = 0.7, wander = 0.12, gaps = 0.06, front = null, seed = 0 } = {}) {
  countOf('ranks', ranks);
  countOf('files', files);
  countOf('ranks times files', ranks * files);
  lanes(path, ranks * files);
  finite({ spacing, jitter, bend, wander, gaps, front: front ?? 0 });
  const random = createRandom(seed, 5);
  const spots = [];
  const head = front ?? ranks * spacing[1];
  // Neighbours may come closer, but never swap places or touch.
  const limit = (value, room) => Math.min(value, room * 0.2);
  for (let r = 0; r < ranks; r++) {
    for (let f = 0; f < files; f++) {
      const offset = (f - (files - 1) / 2) * spacing[0] + random.bell() * limit(jitter, spacing[0]);
      // Ranks lean and bulge; files stay in order because the bulge changes slowly.
      const back = r * spacing[1] + random.bell() * limit(jitter * 1.6, spacing[1]) + noise2(seed + 7, f * 0.45, r * 0.23) * bend;
      if (random() < gaps) continue;
      spots.push(onLane(path, { offset, wander: limit(wander, spacing[0]), seed, id: r * files + f }, head - back, { role: 'column', row: r, file: f }));
    }
  }
  return { spots, places: [] };
}

/** Loose walkers spread over a whole path, `width` metres wide. */
export function stream({ path, count = 30, width = 2.4, gap = 0.9, wander = 0.1, seed = 0 } = {}) {
  countOf('count', count, 10000);
  lanes(path, count);
  finite({ width, gap, wander });
  const random = createRandom(seed, 6);
  const spots = [];
  for (let tries = 0; tries < count * 40 && spots.length < count; tries++) {
    const start = random() * path.length;
    const offset = random.signed() * width * 0.5;
    const clash = spots.some((s) => {
      let d = Math.abs(s.start - start);
      if (path.closed) d = Math.min(d, path.length - d);
      return d < gap * 1.4 && Math.abs(s.offset - offset) < gap;
    });
    if (clash) continue;
    spots.push(onLane(path, { offset, wander, seed, id: spots.length }, start, { role: 'walker' }));
  }
  return { spots, places: [] };
}
