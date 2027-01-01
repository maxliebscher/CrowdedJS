import { hash } from '../random.js';

const { abs, max, min, sqrt, sin, cos } = Math;

/** A point from `[x, y, z]` or anything with x, y and z. */
export function point(p, name) {
  const out = [p?.x ?? p?.[0], p?.y ?? p?.[1], p?.z ?? p?.[2]];
  if (!out.every(Number.isFinite)) throw new TypeError(`swarm: ${name} needs three finite numbers`);
  return out;
}

/** Spheres and boxes as plain numbers, x y z, half sizes or radius, sine and cosine, kind. */
export const WIDE = 10;
export function readObstacles(list = []) {
  const data = new Float64Array(list.length * WIDE);
  list.forEach((o, i) => {
    const at = i * WIDE;
    if (!o || (!o.sphere && !o.box)) throw new TypeError('swarm: an obstacle is { sphere, radius } or { box, size, turn }');
    if (o.sphere) {
      if (!Number.isFinite(o.radius) || !(o.radius > 0)) throw new RangeError('swarm: the radius of a sphere must be a number above 0');
      data.set([...point(o.sphere, 'sphere'), o.radius, o.radius, o.radius, 0, 1, 0, o.radius], at);
    } else {
      const half = point(o.size, 'size').map((v) => v / 2);
      if (half.some((v) => !(v > 0))) throw new RangeError('swarm: the size of a box must be above 0 on every axis');
      const turn = o.turn ?? 0;
      if (!Number.isFinite(turn)) throw new TypeError('swarm: the turn of a box must be an angle');
      data.set([...point(o.box, 'box'), ...half, sin(turn), cos(turn), 1, Math.hypot(...half)], at);
    }
  });
  return data;
}

/** Height of the part of a walker that meets obstacles, above the feet. */
const KNEE = 0.25;
const HEAD = 1.7;
const WAIST = 0.9;

/**
 * Everything solid: spheres, boxes turned about the vertical, ground, an upper
 * limit such as the surface of the water, and a distance function of the host.
 *
 * Places, velocities and results are handed over in `p`, `v`, `margin`, `out`,
 * `normal` and `gap` and not as arguments: numbers with a fraction that go in
 * and out of a function may cost memory every time.
 *
 * With `flat` the place is that of somebody's feet, who only moves sideways and
 * meets whatever is between knee and head.
 */
export function createWorld({ obstacles = [], ground = null, distance = null, ceiling = Infinity } = {}) {
  const solid = readObstacles(obstacles);
  const count = solid.length / WIDE;
  const p = new Float64Array(3); // place asked about
  const v = new Float64Array(3); // velocity, or the way to go
  const margin = new Float64Array(1);
  const out = new Float64Array(3); // place or push
  const normal = new Float64Array(3);
  const gap = new Float64Array(1); // last distance
  const span = new Float64Array(2); // when an obstacle is entered and left
  const local = new Float64Array(6); // place and way as the box sees them

  /** Signed distance from `p` to one obstacle in `gap`, the way out in `normal`. */
  function from(i, flat) {
    const o = i * WIDE;
    const dx = p[0] - solid[o];
    const dy = flat ? min(max(solid[o + 1], p[1] + KNEE), p[1] + HEAD) - solid[o + 1] : p[1] - solid[o + 1];
    const dz = p[2] - solid[o + 2];
    if (!solid[o + 8]) {
      const l = sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
      normal[0] = dx / l; normal[1] = dy / l; normal[2] = dz / l;
      gap[0] = l - solid[o + 3];
      return;
    }
    const s = solid[o + 6];
    const c = solid[o + 7];
    const u = c * dx - s * dz;
    const w = s * dx + c * dz;
    const qx = abs(u) - solid[o + 3];
    const qy = abs(dy) - solid[o + 4];
    const qz = abs(w) - solid[o + 5];
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let d;
    if (qx > 0 || qy > 0 || qz > 0) {
      nx = max(qx, 0); ny = max(qy, 0); nz = max(qz, 0);
      d = sqrt(nx * nx + ny * ny + nz * nz);
      nx /= d; ny /= d; nz /= d;
    } else if (flat) {
      d = max(qx, qz);
      if (d === qx) nx = 1; else nz = 1;
    } else {
      d = max(qx, qy, qz);
      if (d === qx) nx = 1; else if (d === qy) ny = 1; else nz = 1;
    }
    if (u < 0) nx = -nx;
    if (dy < 0) ny = -ny;
    if (w < 0) nz = -nz;
    normal[0] = c * nx + s * nz;
    normal[1] = ny;
    normal[2] = c * nz - s * nx;
    gap[0] = d;
  }

  /** Slope of the host's distance function at a place. */
  function slope(x, y, z) {
    const e = 0.02;
    const nx = distance(x + e, y, z) - distance(x - e, y, z);
    const ny = distance(x, y + e, z) - distance(x, y - e, z);
    const nz = distance(x, y, z + e) - distance(x, y, z - e);
    const l = sqrt(nx * nx + ny * ny + nz * nz) || 1;
    normal[0] = nx / l; normal[1] = ny / l; normal[2] = nz / l;
  }

  /** Is `p` at least `margin` away from everything solid? Ground counts as its height difference. */
  function clear(flat) {
    const m = margin[0] - 1e-7;
    for (let i = 0; i < count; i++) {
      const o = i * WIDE;
      const r = solid[o + 9] + margin[0];
      if (abs(p[0] - solid[o]) >= r || abs(p[2] - solid[o + 2]) >= r || (!flat && abs(p[1] - solid[o + 1]) >= r)) continue;
      from(i, flat);
      if (gap[0] < m) return false;
    }
    if (distance && distance(p[0], flat ? p[1] + WAIST : p[1], p[2]) < m) return false;
    return flat || (ceiling - p[1] >= m && !(ground && p[1] - ground(p[0], p[2]) < m));
  }

  /** Moves `p` to `out`, out of everything solid and `margin` away from it. `flat` keeps the height. */
  function free(flat) {
    const m = margin[0];
    let moved = false;
    for (let pass = 0; pass < 4; pass++) {
      let again = false;
      for (let i = 0; i < count; i++) {
        const o = i * WIDE;
        const r = solid[o + 9] + m;
        if (abs(p[0] - solid[o]) >= r || abs(p[2] - solid[o + 2]) >= r || (!flat && abs(p[1] - solid[o + 1]) >= r)) continue;
        from(i, flat);
        const d = gap[0];
        if (d >= m) continue;
        let push = m - d + 1e-6;
        if (flat) {
          const l = sqrt(normal[0] * normal[0] + normal[2] * normal[2]);
          if (l < 1e-3) { normal[0] = 1; normal[2] = 0; } else push /= l;
          normal[1] = 0;
        }
        p[0] += normal[0] * push; p[1] += normal[1] * push; p[2] += normal[2] * push;
        again = true;
      }
      if (distance) {
        const y = flat ? p[1] + WAIST : p[1];
        const d = distance(p[0], y, p[2]);
        if (d < m) {
          slope(p[0], y, p[2]);
          if (flat) normal[1] = 0;
          const push = m - d + 1e-4;
          p[0] += normal[0] * push; p[1] += normal[1] * push; p[2] += normal[2] * push;
          again = true;
        }
      }
      if (!flat) {
        if (ground) {
          const low = ground(p[0], p[2]) + m;
          if (p[1] < low) { p[1] = low; again = true; }
        }
        if (p[1] > ceiling - m) { p[1] = ceiling - m; moved = true; }
      }
      if (!again) break;
      moved = true;
    }
    out[0] = p[0]; out[1] = p[1]; out[2] = p[2];
    return moved;
  }

  /** Does the way `v` from `p` cut through an obstacle? Leaves the place before it in `out`. */
  function crossed(flat) {
    const keep = margin[0];
    margin[0] = 0;
    let hit = 2;
    for (let i = 0; i < count; i++) {
      const o = i * WIDE;
      const r = solid[o + 9];
      if (min(p[0], p[0] + v[0]) - solid[o] > r || solid[o] - max(p[0], p[0] + v[0]) > r) continue;
      if (min(p[2], p[2] + v[2]) - solid[o + 2] > r || solid[o + 2] - max(p[2], p[2] + v[2]) > r) continue;
      if (enters(i, flat) && span[0] > 1e-6 && span[0] < 1) hit = min(hit, span[0]);
    }
    margin[0] = keep;
    if (hit > 1) return false;
    const k = max(0, hit - 1e-3);
    out[0] = p[0] + v[0] * k; out[1] = p[1] + v[1] * k; out[2] = p[2] + v[2] * k;
    return true;
  }

  /** Does `p`, moving with `v`, meet the obstacle grown by `margin`? When, and when it comes out, is in `span`. */
  function enters(i, flat) {
    const o = i * WIDE;
    const m = margin[0];
    const dx = p[0] - solid[o];
    const dy = flat ? min(max(solid[o + 1], p[1] + KNEE), p[1] + HEAD) - solid[o + 1] : p[1] - solid[o + 1];
    const dz = p[2] - solid[o + 2];
    if (!solid[o + 8]) {
      const r = solid[o + 3] + m;
      const a = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
      const b = dx * v[0] + dy * v[1] + dz * v[2];
      const c = dx * dx + dy * dy + dz * dz - r * r;
      const q = b * b - a * c;
      if (q <= 0 || a === 0) return false;
      const root = sqrt(q);
      span[0] = max(0, (-b - root) / a);
      span[1] = (root - b) / a;
      return span[1] >= 0;
    }
    const s = solid[o + 6];
    const c = solid[o + 7];
    local[0] = c * dx - s * dz; local[1] = dy; local[2] = s * dx + c * dz;
    local[3] = c * v[0] - s * v[2]; local[4] = v[1]; local[5] = s * v[0] + c * v[2];
    let first = 0;
    let last = Infinity;
    for (let k = 0; k < 3; k++) {
      const at = local[k];
      const way = local[3 + k];
      const h = solid[o + 3 + k] + m;
      if (abs(way) < 1e-9) { if (abs(at) >= h) return false; continue; }
      const reach = way > 0 ? h : -h;
      first = max(first, (-at - reach) / way);
      last = min(last, (reach - at) / way);
    }
    span[0] = first; span[1] = last;
    return last > first;
  }

  const look = new Float64Array(2);
  /**
   * Sideways acceleration in `out` that clears what `p`, moving with `v`, meets
   * within `look[0]` seconds. How pressing it is, 0 to 1, is left in `look[1]`.
   */
  function avoid(flat, id) {
    const x = p[0];
    const y = p[1];
    const z = p[2];
    const vx = v[0];
    const vy = v[1];
    const vz = v[2];
    const m = margin[0];
    const speed = max(1e-6, sqrt(vx * vx + vy * vy + vz * vz));
    out[0] = out[1] = out[2] = 0;
    let first = look[0];
    let beside = 0;
    const far = speed * look[0];
    const ux = vx / speed;
    const uy = vy / speed;
    const uz = vz / speed;
    const across = sqrt(ux * ux + uz * uz) || 1;
    // To the left of the way, and upwards square to it.
    const lx = uz / across;
    const lz = -ux / across;
    for (let i = 0; i < count; i++) {
      const o = i * WIDE;
      const r = solid[o + 9] + m;
      if (abs(x - solid[o]) > r + far || abs(z - solid[o + 2]) > r + far || (!flat && abs(y - solid[o + 1]) > r + far)) continue;
      if (!enters(i, flat) || span[0] >= first) continue;
      const t = span[0];
      if (t === 0) {
        // Already beside it: only what still closes in is taken away.
        from(i, flat);
        const d = gap[0];
        const closing = -(vx * normal[0] + vy * normal[1] + vz * normal[2]);
        if (closing <= 0) continue;
        const a = min((closing * closing) / max(2 * d, 0.05), closing * 20) + closing;
        out[0] += normal[0] * a; out[1] += flat ? 0 : normal[1] * a; out[2] += normal[2] * a;
        beside = max(beside, 0.5);
        continue;
      }
      first = t;
      const mid = (t + min(span[1], t + look[0])) / 2;
      const qx = x + vx * mid - solid[o];
      const qy = y + vy * mid - solid[o + 1];
      const qz = z + vz * mid - solid[o + 2];
      let nx;
      let ny = 0;
      let nz;
      let need;
      if (!solid[o + 8]) {
        const along = qx * ux + qy * uy + qz * uz;
        nx = qx - along * ux; ny = flat ? 0 : qy - along * uy; nz = qz - along * uz;
        let l = sqrt(nx * nx + ny * ny + nz * nz);
        need = r - l;
        if (l < 0.05 * r) { const side = hash(7, id) < 0.5 ? -1 : 1; nx = lx * side; ny = 0; nz = lz * side; l = 1; }
        nx /= l; ny /= l; nz /= l;
      } else {
        const s = solid[o + 6];
        const c = solid[o + 7];
        const wide = abs(lx * c - lz * s) * solid[o + 3] + abs(lx * s + lz * c) * solid[o + 5] + m;
        const at = qx * lx + qz * lz;
        const side = at > 0 ? 1 : -1;
        need = wide - side * at;
        nx = lx * side; nz = lz * side;
        const over = solid[o + 4] + m - qy;
        if (!flat && over * 1.6 < need) { need = over; nx = -ux * uy; ny = across * across; nz = -uz * uy; const l = sqrt(nx * nx + ny * ny + nz * nz); nx /= l; ny /= l; nz /= l; }
      }
      const a = (3 * max(need, 0.1 * m)) / max(t * t, 0.04);
      out[0] = nx * a; out[1] = ny * a; out[2] = nz * a;
    }
    if (distance) {
      // Feel the way ahead in steps as long as the free room.
      let t = 0;
      for (let k = 0; k < 6 && t < first; k++) {
        const px = x + vx * t;
        const py = (flat ? y + WAIST : y) + vy * t;
        const pz = z + vz * t;
        const d = distance(px, py, pz);
        if (d < m) {
          first = t;
          slope(px, py, pz);
          const along = normal[0] * ux + normal[1] * uy + normal[2] * uz;
          let nx = normal[0] - along * ux;
          let ny = flat ? 0 : normal[1] - along * uy;
          let nz = normal[2] - along * uz;
          let l = sqrt(nx * nx + ny * ny + nz * nz);
          if (l < 0.05) { const side = hash(7, id) < 0.5 ? -1 : 1; nx = lx * side; ny = 0; nz = lz * side; l = 1; }
          const a = (3 * m) / max(t * t, 0.04) / l;
          out[0] = nx * a; out[1] = ny * a; out[2] = nz * a;
          break;
        }
        t += max(d - m * 0.5, 0.1) / speed;
      }
    }
    look[1] = max(beside, 1 - first / look[0]);
  }

  return { count, ground, ceiling, p, v, margin, out, normal, gap, look, from, clear, free, crossed, avoid, any: count > 0 || Boolean(distance) };
}
