import { hash } from '../random.js';

const { abs, max, min, sqrt, sin, cos } = Math;

/** A point from `[x, y, z]` or anything with x, y and z. */
export function point(p, name) {
  const out = [p?.x ?? p?.[0], p?.y ?? p?.[1], p?.z ?? p?.[2]];
  if (!out.every(Number.isFinite)) throw new TypeError(`swarm: ${name} needs three finite numbers`);
  return out;
}

/** Spheres and boxes as plain numbers, the same for both engines: x y z, half sizes or radius, sine and cosine, kind. */
export const WIDE = 10;
export function readObstacles(list = []) {
  const data = new Float64Array(list.length * WIDE);
  list.forEach((o, i) => {
    const at = i * WIDE;
    if (o.sphere) {
      if (!(o.radius > 0)) throw new RangeError('swarm: a sphere needs a radius');
      data.set([...point(o.sphere, 'sphere'), o.radius, o.radius, o.radius, 0, 1, 0, o.radius], at);
    } else if (o.box) {
      const half = point(o.size, 'size').map((v) => v / 2);
      if (half.some((v) => !(v > 0))) throw new RangeError('swarm: a box needs a size above 0');
      const turn = o.turn ?? 0;
      data.set([...point(o.box, 'box'), ...half, sin(turn), cos(turn), 1, Math.hypot(...half)], at);
    } else throw new TypeError('swarm: an obstacle is { sphere, radius } or { box, size, turn }');
  });
  return data;
}

/**
 * Everything solid: spheres, boxes turned about the vertical, ground, an upper
 * limit such as the surface of the water, and a distance function of the host.
 * Results are left in `out`, so nothing is allocated.
 */
export function createWorld({ obstacles = [], ground = null, distance = null, ceiling = Infinity } = {}) {
  const solid = readObstacles(obstacles);
  const count = solid.length / WIDE;
  const out = new Float64Array(3); // place or push
  const normal = new Float64Array(3);

  /** Signed distance to one obstacle; leaves the way out in `normal`. */
  function from(o, x, y, z) {
    const dx = x - solid[o];
    const dy = y - solid[o + 1];
    const dz = z - solid[o + 2];
    if (!solid[o + 8]) {
      const l = sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
      normal[0] = dx / l; normal[1] = dy / l; normal[2] = dz / l;
      return l - solid[o + 3];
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
    return d;
  }

  /** Slope of the host's distance function. */
  function slope(x, y, z) {
    const e = 0.02;
    const nx = distance(x + e, y, z) - distance(x - e, y, z);
    const ny = distance(x, y + e, z) - distance(x, y - e, z);
    const nz = distance(x, y, z + e) - distance(x, y, z - e);
    const l = sqrt(nx * nx + ny * ny + nz * nz) || 1;
    normal[0] = nx / l; normal[1] = ny / l; normal[2] = nz / l;
  }

  /** Free room around a place. Ground counts as its height difference. */
  function room(x, y, z) {
    let d = ceiling - y;
    for (let i = 0; i < count; i++) d = min(d, from(i * WIDE, x, y, z));
    if (distance) d = min(d, distance(x, y, z));
    if (ground) d = min(d, y - ground(x, z));
    return d;
  }

  /** Moves a place out of everything solid, `margin` away from it. `flat` keeps the height. */
  function free(x, y, z, margin, flat = false) {
    let moved = false;
    for (let pass = 0; pass < 4; pass++) {
      let again = false;
      for (let i = 0; i < count; i++) {
        const o = i * WIDE;
        const r = solid[o + 9] + margin;
        if (abs(x - solid[o]) >= r || abs(y - solid[o + 1]) >= r || abs(z - solid[o + 2]) >= r) continue;
        const d = from(o, x, y, z);
        if (d >= margin) continue;
        let push = margin - d + 1e-6;
        if (flat) {
          const l = sqrt(normal[0] * normal[0] + normal[2] * normal[2]);
          if (l < 1e-3) { normal[0] = 1; normal[2] = 0; } else push /= l;
          normal[1] = 0;
        }
        x += normal[0] * push; y += normal[1] * push; z += normal[2] * push;
        again = true;
      }
      if (distance) {
        const d = distance(x, y, z);
        if (d < margin) {
          slope(x, y, z);
          if (flat) normal[1] = 0;
          const push = margin - d + 1e-4;
          x += normal[0] * push; y += normal[1] * push; z += normal[2] * push;
          again = true;
        }
      }
      if (!flat) {
        if (ground) {
          const low = ground(x, z) + margin;
          if (y < low) { y = low; again = moved = true; break; }
        }
        if (y > ceiling - margin) { y = ceiling - margin; moved = true; }
      }
      if (!again) break;
      moved = true;
    }
    out[0] = x; out[1] = y; out[2] = z;
    return moved;
  }

  /** Did the way from a to b cut through something thinner than one step? Leaves the place before it. */
  function crossed(ax, ay, az, bx, by, bz, margin) {
    for (let i = 0; i < count; i++) {
      const o = i * WIDE;
      const r = solid[o + 9] + margin;
      if (min(ax, bx) - solid[o] > r || solid[o] - max(ax, bx) > r || min(az, bz) - solid[o + 2] > r || solid[o + 2] - max(az, bz) > r) continue;
      const t = enters(o, ax, ay, az, bx - ax, by - ay, bz - az, margin);
      if (!(t > 1e-6 && t < 1)) continue;
      const k = max(0, t - 1e-3);
      out[0] = ax + (bx - ax) * k; out[1] = ay + (by - ay) * k; out[2] = az + (bz - az) * k;
      return true;
    }
    return false;
  }

  let leaves = 0;
  /** When a place moving with v meets the grown obstacle, or -1. `leaves` is when it comes out again. */
  function enters(o, x, y, z, vx, vy, vz, margin) {
    const dx = x - solid[o];
    const dy = y - solid[o + 1];
    const dz = z - solid[o + 2];
    if (!solid[o + 8]) {
      const r = solid[o + 3] + margin;
      const a = vx * vx + vy * vy + vz * vz;
      const b = dx * vx + dy * vy + dz * vz;
      const c = dx * dx + dy * dy + dz * dz - r * r;
      const q = b * b - a * c;
      if (q <= 0 || a === 0) return -1;
      const root = sqrt(q);
      leaves = (root - b) / a;
      return leaves < 0 ? -1 : max(0, (-b - root) / a);
    }
    const s = solid[o + 6];
    const c = solid[o + 7];
    let near = 0;
    let far = Infinity;
    const pu = c * dx - s * dz;
    const pw = s * dx + c * dz;
    const vu = c * vx - s * vz;
    const vw = s * vx + c * vz;
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? pu : k === 1 ? dy : pw;
      const v = k === 0 ? vu : k === 1 ? vy : vw;
      const h = solid[o + 3 + k] + margin;
      if (abs(v) < 1e-9) { if (abs(p) >= h) return -1; continue; }
      const t = (-p - (v > 0 ? h : -h)) / v;
      const u = (-p + (v > 0 ? h : -h)) / v;
      if (t > near) near = t;
      if (u < far) far = u;
    }
    leaves = far;
    return far <= near || far < 0 ? -1 : near;
  }

  /**
   * Sideways acceleration that clears what lies ahead within `look` seconds.
   * Returns how pressing it is, 0 to 1; the acceleration is in `out`.
   */
  function avoid(x, y, z, vx, vy, vz, speed, margin, look, flat, id) {
    out[0] = out[1] = out[2] = 0;
    let first = look;
    let beside = 0;
    const far = speed * look;
    const ux = vx / speed;
    const uy = vy / speed;
    const uz = vz / speed;
    const across = sqrt(ux * ux + uz * uz) || 1;
    // To the left of the way, and upwards square to it.
    const lx = uz / across;
    const lz = -ux / across;
    for (let i = 0; i < count; i++) {
      const o = i * WIDE;
      const r = solid[o + 9] + margin;
      if (abs(x - solid[o]) > r + far || abs(z - solid[o + 2]) > r + far || abs(y - solid[o + 1]) > r + far) continue;
      const t = enters(o, x, y, z, vx, vy, vz, margin);
      if (t < 0 || t >= first) continue;
      if (t === 0) {
        // Already beside it: only what still closes in is taken away.
        const d = from(o, x, y, z);
        const closing = -(vx * normal[0] + vy * normal[1] + vz * normal[2]);
        if (closing <= 0) continue;
        const a = min((closing * closing) / max(2 * d, 0.05), closing * 20) + closing;
        out[0] += normal[0] * a; out[1] += flat ? 0 : normal[1] * a; out[2] += normal[2] * a;
        beside = max(beside, 0.5);
        continue;
      }
      first = t;
      const mid = (t + min(leaves, t + look)) / 2;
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
        const wide = abs(lx * c - lz * s) * solid[o + 3] + abs(lx * s + lz * c) * solid[o + 5] + margin;
        const at = qx * lx + qz * lz;
        const side = at > 0 ? 1 : -1;
        need = wide - side * at;
        nx = lx * side; nz = lz * side;
        const over = solid[o + 4] + margin - qy;
        if (!flat && over * 1.6 < need) { need = over; nx = -ux * uy; ny = across * across; nz = -uz * uy; const l = sqrt(nx * nx + ny * ny + nz * nz); nx /= l; ny /= l; nz /= l; }
      }
      const a = (3 * max(need, 0.1 * margin)) / max(t * t, 0.04);
      out[0] = nx * a; out[1] = ny * a; out[2] = nz * a;
    }
    if (distance) {
      // Feel the way ahead in steps as long as the free room.
      let t = 0;
      for (let k = 0; k < 6 && t < first; k++) {
        const px = x + vx * t;
        const py = y + vy * t;
        const pz = z + vz * t;
        const d = distance(px, py, pz);
        if (d < margin) {
          first = t;
          slope(px, py, pz);
          const along = normal[0] * ux + normal[1] * uy + normal[2] * uz;
          let nx = normal[0] - along * ux;
          let ny = flat ? 0 : normal[1] - along * uy;
          let nz = normal[2] - along * uz;
          let l = sqrt(nx * nx + ny * ny + nz * nz);
          if (l < 0.05) { const side = hash(7, id) < 0.5 ? -1 : 1; nx = lx * side; ny = 0; nz = lz * side; l = 1; }
          const a = (3 * margin) / max(t * t, 0.04) / l;
          out[0] = nx * a; out[1] = ny * a; out[2] = nz * a;
          break;
        }
        t += max(d - margin * 0.5, 0.1) / speed;
      }
    }
    return max(beside, 1 - first / look);
  }

  return { solid, count, ground, distance, ceiling, out, normal, from, room, free, crossed, avoid, any: count > 0 || Boolean(distance) };
}
