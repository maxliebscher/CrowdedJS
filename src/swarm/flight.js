import { hash } from '../random.js';
import { createGrid } from './grid.js';
import { createPlanner } from './ground.js';
import { createWorld } from './world.js';
import { curveAt, CURVE } from './curve.js';

const { sqrt, min, max, abs, sin, cos, atan, atan2, asin, exp, floor, PI } = Math;
const TURN = 2 * PI;
const near = (a) => a - Math.round(a / TURN) * TURN;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ease = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

const FLYING = 0;
const LANDING = 1;
const PERCHED = 2;
const LEAVING = 3;
const LEAP = 1.3; // seconds from the perch until a member flies like the others
const LANDERS = 96; // curves at the same time

/** One fixed step of a swarm after the other. No allocations while it runs. */
export function createFlight(o) {
  const { count: n, kind, step: dt, seed, home, flyways, attractors, onGround } = o;
  const world = createWorld(o);
  const { ground } = world;
  const f64 = () => new Float64Array(n);
  const [x, y, z, ux, uy, uz, speed, heading, pitch, bank, beat, glide, walked] = Array.from({ length: 13 }, f64);
  const [x0, y0, z0, h0, t0, b0, p0, g0, w0] = Array.from({ length: 9 }, f64); // one step earlier
  const [sx, sy, sz] = Array.from({ length: 3 }, f64); // wanted acceleration, smoothed
  const [ax, ay, az] = Array.from({ length: 3 }, f64);
  const [wx, wy, wz] = Array.from({ length: 3 }, f64); // whim
  const [wake, force, fromX, fromY, fromZ, leave, since, rest, low] = Array.from({ length: 9 }, f64);
  const [aimX, aimZ, stay] = Array.from({ length: 3 }, f64);
  const mode = new Uint8Array(n);
  const perch = new Int32Array(n);
  const leg = new Int32Array(n);
  const aim = new Int32Array(n);
  const planner = onGround ? createPlanner() : null;

  const [slowest, fastest] = kind.speed;
  const K = kind.neighbours;
  const touch = kind.gap + 2 * fastest * dt * 1.5;
  const grid = createGrid(n, max(kind.spacing * 1.5, touch, onGround ? 1.2 : 0), onGround);
  const smooth = min(1, dt / kind.reaction);
  const whim = sqrt((2 * dt) / 1.2) * kind.wander * sqrt(3);
  const extent = kind.spacing * Math.cbrt(n) * 1.1;
  const state = { x, y, z, heading, pitch, bank, beat, glide, walked, speed, mode, perch, directionX: ux, directionY: uy, directionZ: uz };
  const stats = { time: 0, flying: n, landing: 0, perched: 0, alarmed: 0, corrected: 0 };

  let random = 1;
  let ticks = 0;
  let now = 0;
  let alarmUntil = -1;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  const focus = new Float64Array(3);
  const pull = new Float64Array(3);
  const posed = new Float64Array(6);
  const other = new Float64Array(6);

  // Perches of the present landing, and the curves of those on their way.
  let places = null; // x y z heading, 4 numbers each
  let owner = null;
  let wanted = 0;
  let given = 0;
  let searching = 0;
  let calling = false;
  const over = new Float64Array(4); // middle of the perches and their reach
  const curves = new Float64Array(LANDERS * CURVE);
  const pilot = new Int32Array(LANDERS);

  const next = () => {
    random ^= random << 13; random ^= random >>> 17; random ^= random << 5;
    return (random >>> 0) / 4294967296;
  };

  function reset() {
    random = (Math.floor(hash(seed, 1, 2, 3) * 4294967295) | 0) || 1;
    ticks = 0;
    now = 0;
    alarmUntil = -1;
    places = owner = null;
    wanted = given = searching = 0;
    calling = false;
    pilot.fill(-1);
    const main = o.heading ?? hash(seed, 9) * TURN;
    // A loose lattice: nobody starts inside somebody else.
    const s = max(kind.gap * 1.3, onGround ? kind.spacing : kind.spacing * 0.8);
    const wide = Math.ceil(onGround ? sqrt(n) : Math.cbrt(n / 0.5));
    const grow = max(1, (2 * o.spread) / (wide * s));
    const spots = [];
    const half = (wide - 1) / 2;
    for (let reach = half + 0.5; spots.length < n; reach += 0.5) {
      spots.length = 0;
      const m = Math.ceil(reach);
      for (let i = -m; i <= m; i++) for (let j = onGround ? 0 : -m; j <= (onGround ? 0 : m); j++) for (let k = -m; k <= m; k++) {
        if (i * i + j * j * 2.2 + k * k <= reach * reach) spots.push([i, j, k, hash(seed, i * 131 + j, k, 4)]);
      }
    }
    spots.sort((a, b) => a[3] - b[3]);
    const play = (grow * s - kind.gap * 1.05) * 0.5;
    for (let i = 0; i < n; i++) {
      const jitter = (c) => (hash(seed, i, c, 5) - 0.5) * play;
      const qx = o.center[0] + spots[i][0] * s * grow + jitter(1);
      const qz = o.center[2] + spots[i][2] * s * grow + jitter(3);
      world.free(qx, onGround ? (ground?.(qx, qz) ?? 0) + 0.9 : o.center[1] + spots[i][1] * s * grow + jitter(2), qz, kind.body, onGround);
      x[i] = world.out[0]; z[i] = world.out[2];
      y[i] = onGround ? ground?.(x[i], z[i]) ?? 0 : world.out[1];
      const a = onGround ? hash(seed, i, 6) * TURN : main + (hash(seed, i, 6) - 0.5) * 0.5;
      heading[i] = near(a);
      ux[i] = sin(a); uy[i] = 0; uz[i] = cos(a);
      speed[i] = onGround ? 0 : kind.cruise * (0.9 + 0.2 * hash(seed, i, 7));
      beat[i] = hash(seed, i, 8);
      walked[i] = hash(seed, i, 8) * 10;
      low[i] = -Infinity;
    }
    for (const a of [pitch, bank, glide, sx, sy, sz, ax, ay, az, wx, wy, wz, force, rest, stay]) a.fill(0);
    wake.fill(Infinity);
    leave.fill(Infinity);
    since.fill(-100);
    mode.fill(FLYING);
    perch.fill(-1);
    leg.fill(-1);
    aim.fill(-1);
    if (onGround) for (let i = 0; i < n; i++) choose(i);
    // Walls may have pushed several to one place.
    for (let round = 0; round < 30; round++) {
      grid.build(x, y, z);
      for (let k = 0; k < n; k++) grid.nearest(k, K, kind.sight, touch * touch);
      settle();
      if (!stats.corrected) break;
    }
    keep();
    count();
  }

  function keep() {
    x0.set(x); y0.set(y); z0.set(z); h0.set(heading); t0.set(pitch); b0.set(bank); p0.set(beat); g0.set(glide); w0.set(walked);
  }

  function count() {
    let flying = 0;
    let landing = 0;
    let perched = 0;
    let alarmed = 0;
    cx = cy = cz = 0;
    for (let i = 0; i < n; i++) {
      if (now >= wake[i] && now - wake[i] < kind.flash) alarmed++;
      if (mode[i] === LANDING) landing++;
      else if (mode[i] === PERCHED) perched++;
      else { flying++; cx += x[i]; cy += y[i]; cz += z[i]; }
    }
    if (flying) { cx /= flying; cy /= flying; cz /= flying; }
    stats.time = now; stats.flying = flying; stats.landing = landing; stats.perched = perched; stats.alarmed = alarmed;
  }

  // ---------------------------------------------------------------- requests

  function startle({ position: p, radius, strength }) {
    alarmUntil = now + 20;
    for (let i = 0; i < n; i++) {
      const d = sqrt((x[i] - p[0]) ** 2 + (y[i] - p[1]) ** 2 + (z[i] - p[2]) ** 2);
      if (d > radius) continue;
      alarm(i, now + d / kind.wave, strength, x[i] - p[0], y[i] - p[1], z[i] - p[2]);
    }
  }
  function alarm(i, at, strength, dx, dy, dz) {
    wake[i] = at;
    force[i] = strength;
    const l = sqrt(dx * dx + dy * dy + dz * dz) || 1;
    fromX[i] = dx / l; fromY[i] = dy / l; fromZ[i] = dz / l;
  }

  function land({ places: list, part }) {
    places = new Float64Array(list.length * 4);
    owner = new Int32Array(list.length).fill(-1);
    over.fill(0);
    list.forEach((p, i) => {
      places.set([...p.position, p.heading ?? NaN], i * 4);
      for (let k = 0; k < 3; k++) over[k] += p.position[k] / list.length;
    });
    for (const p of list) over[3] = max(over[3], Math.hypot(p.position[0] - over[0], p.position[2] - over[2]));
    for (let i = 0; i < n; i++) if (mode[i] === PERCHED && !(leave[i] < Infinity)) leave[i] = now + hash(seed, i, ticks, 31); // from older perches
    given = 0;
    wanted = min(list.length, Math.round(n * part));
    calling = true;
  }

  function takeOff({ from, speed: pace, over: spread }) {
    calling = false;
    for (let i = 0; i < n; i++) {
      if (mode[i] !== PERCHED) continue;
      const d = from ? sqrt((x[i] - from[0]) ** 2 + (y[i] - from[1]) ** 2 + (z[i] - from[2]) ** 2) / pace : hash(seed, i, ticks, 32) * spread;
      leave[i] = min(leave[i], now + d + 0.12 * hash(seed, i, ticks, 33));
    }
  }

  // ---------------------------------------------------------------- landing

  function search() {
    if (!calling || given >= wanted) return;
    let free = 0;
    while (free < LANDERS && pilot[free] >= 0) free++;
    const tries = min(10, n);
    for (let t = 0; t < tries && free < LANDERS; t++) {
      const i = searching = (searching + 1) % n;
      if (mode[i] !== FLYING || rest[i] > now || now - wake[i] < 2 && now >= wake[i]) continue;
      if (!approach(i, free)) continue;
      if (++given >= wanted) return;
      while (free < LANDERS && pilot[free] >= 0) free++;
    }
  }

  /** Plans a way from here onto a free perch ahead and takes it if every moment of it can be flown. */
  function approach(i, slot) {
    const total = owner.length;
    const first = floor(next() * total);
    let best = -1;
    let cost = Infinity;
    const close = kind.cruise * 0.55;
    const wide = kind.cruise * 2.6;
    for (let k = 0; k < 14; k++) {
      const j = (first + k * 7919) % total;
      if (owner[j] >= 0) continue;
      const dx = places[j * 4] - x[i];
      const dy = places[j * 4 + 1] - y[i];
      const dz = places[j * 4 + 2] - z[i];
      const d = sqrt(dx * dx + dy * dy + dz * dz);
      if (d < close || d > wide || dy > 0.2 * d || dy < -0.75 * d) continue;
      const ahead = (dx * ux[i] + dy * uy[i] + dz * uz[i]) / d;
      if (ahead < 0.35) continue;
      const c = d * (1.6 - ahead);
      if (c < cost) { cost = c; best = j; }
    }
    if (best < 0) return false;
    const c = slot * CURVE;
    const qx = places[best * 4];
    const qy = places[best * 4 + 1];
    const qz = places[best * 4 + 2];
    const face = places[best * 4 + 3];
    let gx = qx - x[i];
    let gz = qz - z[i];
    const flat = sqrt(gx * gx + gz * gz) || 1;
    gx /= flat; gz /= flat;
    if (face === face) {
      // Come in the way the perch looks, as far as it is not behind.
      const along = sin(face) * gx + cos(face) * gz;
      const k = 0.55 * max(0, along);
      gx += k * sin(face); gz += k * cos(face);
      const l = sqrt(gx * gx + gz * gz);
      gx /= l; gz /= l;
    }
    const v = speed[i];
    const end = kind.cruise * 0.13;
    curves[c] = x[i]; curves[c + 1] = y[i]; curves[c + 2] = z[i];
    curves[c + 3] = ux[i] * v; curves[c + 4] = uy[i] * v; curves[c + 5] = uz[i] * v;
    curves[c + 6] = qx; curves[c + 7] = qy; curves[c + 8] = qz;
    curves[c + 9] = gx * end; curves[c + 10] = -0.35 * end; curves[c + 11] = gz * end;
    curves[c + 13] = now;
    const d = sqrt((qx - x[i]) ** 2 + (qy - y[i]) ** 2 + (qz - z[i]) ** 2);
    for (let k = 0; k < 3; k++) {
      curves[c + 12] = (d / (0.56 * (v + end))) * (1 + 0.2 * k);
      if (!flyable(c, slot, best)) continue;
      pilot[slot] = i;
      owner[best] = i;
      perch[i] = best;
      mode[i] = LANDING;
      since[i] = now;
      return true;
    }
    return false;
  }

  function flyable(c, slot, target) {
    const T = curves[c + 12];
    const N = 20;
    let vx = curves[c + 3];
    let vy = curves[c + 4];
    let vz = curves[c + 5];
    let vl = sqrt(vx * vx + vy * vy + vz * vz);
    const limit = cos(min(3, kind.turn * 0.72 * (T / N)));
    for (let k = 1; k < N; k++) {
      const s = k / N;
      curveAt(curves, c, s, posed);
      const l = sqrt(posed[3] ** 2 + posed[4] ** 2 + posed[5] ** 2);
      if (l > fastest || l < 1e-3) return false;
      if ((posed[3] * vx + posed[4] * vy + posed[5] * vz) / (l * vl) < limit) return false;
      if (world.room(posed[0], posed[1], posed[2]) < 1.5 * kind.body * min(1, 2.5 * (1 - s))) return false;
      vx = posed[3]; vy = posed[4]; vz = posed[5]; vl = l;
      if (s > 0.55) {
        for (let j = 0; j < owner.length; j++) {
          if (j === target || owner[j] < 0) continue;
          const dx = places[j * 4] - posed[0];
          const dy = places[j * 4 + 1] - posed[1];
          const dz = places[j * 4 + 2] - posed[2];
          if (dx * dx + dy * dy + dz * dz < (kind.perchGap * 0.95) ** 2) return false;
        }
      }
      // Others on their way down at the same moment.
      const t = now + s * T;
      for (let m = 0; m < LANDERS; m++) {
        if (m === slot || pilot[m] < 0) continue;
        const e = m * CURVE;
        const q = (t - curves[e + 13]) / curves[e + 12];
        if (q >= 1) continue;
        curveAt(curves, e, q, other);
        const keepOff = s > 0.85 || q > 0.85 ? kind.perchGap : kind.gap;
        if ((posed[0] - other[0]) ** 2 + (posed[1] - other[1]) ** 2 + (posed[2] - other[2]) ** 2 < keepOff * keepOff) return false;
      }
    }
    return true;
  }

  function descend() {
    for (let m = 0; m < LANDERS; m++) {
      const i = pilot[m];
      if (i < 0) continue;
      const c = m * CURVE;
      const s = (now - curves[c + 13]) / curves[c + 12];
      const j = perch[i];
      if (s >= 1) {
        x[i] = places[j * 4]; y[i] = places[j * 4 + 1]; z[i] = places[j * 4 + 2];
        mode[i] = PERCHED;
        since[i] = now;
        speed[i] = 0;
        pilot[m] = -1;
        continue;
      }
      curveAt(curves, c, s, posed);
      const l = sqrt(posed[3] ** 2 + posed[4] ** 2 + posed[5] ** 2) || 1e-9;
      const turned = near(atan2(posed[3], posed[5]) - heading[i]);
      x[i] = posed[0]; y[i] = posed[1]; z[i] = posed[2];
      ux[i] = posed[3] / l; uy[i] = posed[4] / l; uz[i] = posed[5] / l;
      speed[i] = l;
      heading[i] = near(heading[i] + turned);
      // Braking, the body comes up and the wings beat faster.
      const flare = ease((s - 0.45) / 0.4);
      pitch[i] = asin(clamp(uy[i], -1, 1)) * (1 - flare) + 0.75 * flare * (1 - ease((s - 0.9) / 0.1));
      roll(i, (turned / dt) * l);
      flap(i, 0.55 + 0.9 * flare, flare > 0.02 ? 0 : 0.6 * (1 - flare));
    }
  }

  // ---------------------------------------------------------------- body

  function roll(i, sideways) {
    const target = clamp(atan(sideways / 9.81), -kind.bank, kind.bank);
    bank[i] += clamp((target - bank[i]) * min(1, 9 * dt), -kind.roll * dt, kind.roll * dt);
  }
  function flap(i, effort, rests) {
    glide[i] += (rests - glide[i]) * min(1, 6 * dt);
    beat[i] += kind.beat * (0.55 + 0.45 * effort) * (1 - 0.85 * glide[i]) * dt;
  }

  // ---------------------------------------------------------------- steering

  /** Adds the pull of home, flyways and attractors for a place to `pull`. */
  function draw(i, px, py, pz) {
    pull[0] = pull[1] = pull[2] = 0;
    const cruise = kind.cruise;
    const strong = cruise * 0.62;
    const landing = calling && given < wanted && rest[i] <= now;
    const hx = landing ? over[0] : home.position[0];
    const hz = landing ? over[2] : home.position[2];
    const radius = landing ? over[3] + cruise * 1.1 : home.radius;
    let dx = hx - px;
    let dz = hz - pz;
    const d = sqrt(dx * dx + dz * dz) || 1;
    dx /= d; dz /= d;
    if (d > radius) {
      const out = 0.5 - 0.5 * (ux[i] * dx + uz[i] * dz);
      const k = strong * min(1, (d - radius) / (0.25 * radius)) * (0.25 + 0.75 * out);
      pull[0] += dx * k; pull[2] += dz * k;
    }
    if (landing) {
      const aimY = over[1] + cruise * 0.45;
      pull[1] += clamp((aimY - py) * 0.5, -3, 3);
    } else if (home.height) {
      const [lowest, highest] = home.height;
      const middle = (lowest + highest) / 2;
      pull[1] += clamp((middle - py) * 0.06, -0.4, 0.4) * min(1, cruise);
      if (py < lowest) pull[1] += min(strong, (lowest - py) * 0.9);
      else if (py > highest) pull[1] -= min(strong, (py - highest) * 0.9);
    } else pull[1] += clamp((home.position[1] - py) / home.radius, -1, 1) * 0.3 * cruise;
    if (!landing && o.roam && !flyways.length) {
      const fx = focus[0] - px;
      const fy = focus[1] - py;
      const fz = focus[2] - pz;
      const l = sqrt(fx * fx + fy * fy + fz * fz) || 1;
      const k = (0.16 * cruise * o.roam * min(1, l / (0.3 * home.radius))) / l;
      pull[0] += fx * k; pull[1] += 0.5 * fy * k; pull[2] += fz * k;
    }
    for (let a = 0; a < attractors.length; a++) {
      const it = attractors[a];
      const p = typeof it.position === 'function' ? it.position(now) : it.position;
      const gx = (p.x ?? p[0]) - px;
      const gy = (p.y ?? p[1]) - py;
      const gz = (p.z ?? p[2]) - pz;
      const l = sqrt(gx * gx + gy * gy + gz * gz) || 1;
      const s = it.strength ?? 1;
      const r = it.radius ?? 1;
      // Above 0 it draws from outside its radius, below 0 it drives away from inside.
      const k = s > 0 ? (l > r ? s * strong * 0.5 * min(1, (l - r) / r) : 0) : l < r ? s * strong * 1.6 * (1 - l / r) : 0;
      pull[0] += (gx / l) * k; pull[1] += (gy / l) * k; pull[2] += (gz / l) * k;
    }
    if (flyways.length && !landing) follow(i, px, py, pz);
  }

  function follow(i, px, py, pz) {
    const way = flyways[i % flyways.length];
    const { points } = way;
    const last = way.closed ? points.length : points.length - 1;
    if (leg[i] === last && !way.closed) return; // past the end: home again
    if (leg[i] < 0) {
      // Join where it is nearest.
      let best = Infinity;
      leg[i] = 0;
      for (let k = 0; k < last; k++) {
        const a = points[k];
        const b = points[(k + 1) % points.length];
        const d = ((a[0] + b[0]) / 2 - px) ** 2 + ((a[1] + b[1]) / 2 - py) ** 2 + ((a[2] + b[2]) / 2 - pz) ** 2;
        if (d < best) { best = d; leg[i] = k; }
      }
    }
    const a = points[leg[i] % points.length];
    const b = points[(leg[i] + 1) % points.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const ez = b[2] - a[2];
    const l = sqrt(ex * ex + ey * ey + ez * ez) || 1;
    const along = ((px - a[0]) * ex + (py - a[1]) * ey + (pz - a[2]) * ez) / l;
    const ahead = kind.cruise * 1.3;
    if (along > l - ahead * 0.5) leg[i] = way.closed ? (leg[i] + 1) % last : leg[i] + 1;
    const t = min(1, max(0, along + ahead) / l);
    // Each keeps its own place across the way, so the stream stays as wide as it is meant to be.
    const r = way.radius * 0.8 * sqrt(hash(seed, i, 41));
    const q = hash(seed, i, 42) * TURN;
    const side = r * cos(q) / (sqrt(ex * ex + ez * ez) || 1);
    const gx = a[0] + ex * t + ez * side - px;
    const gy = a[1] + ey * t + r * 0.6 * sin(q) - py;
    const gz = a[2] + ez * t - ex * side - pz;
    const g = sqrt(gx * gx + gy * gy + gz * gz) || 1;
    const v = kind.cruise;
    const k = 1.1 * way.strength;
    pull[0] += ((gx / g) * v - ux[i] * speed[i]) * k;
    pull[1] += ((gy / g) * v - uy[i] * speed[i]) * k;
    pull[2] += ((gz / g) * v - uz[i] * speed[i]) * k;
  }

  function steer() {
    const { order, X, Y, Z, near: who, far } = grid;
    const waves = now < alarmUntil;
    for (let s = 0; s < n; s++) {
      const i = order[s];
      const m = mode[i];
      if (m === PERCHED && !waves) continue;
      const found = grid.nearest(s, K, kind.sight, touch * touch);
      if (waves) relay(i, found);
      if (m === PERCHED || m === LANDING) continue;
      const px = X[s];
      const py = Y[s];
      const pz = Z[s];
      let sepX = 0; let sepY = 0; let sepZ = 0;
      let cohX = 0; let cohY = 0; let cohZ = 0;
      let velX = 0; let velY = 0; let velZ = 0;
      let turnX = 0; let turnY = 0; let turnZ = 0;
      let mates = 0;
      for (let k = 0; k < found; k++) {
        const q = who[k];
        const j = order[q];
        const d = sqrt(far[k]) || 1e-9;
        const dx = (X[q] - px) / d;
        const dy = (Y[q] - py) / d;
        const dz = (Z[q] - pz) / d;
        if (d < kind.spacing) {
          const g = d < kind.gap ? 1 : 1 - (d - kind.gap) / (kind.spacing - kind.gap + 1e-9);
          const w = g * g;
          sepX -= dx * w; sepY -= dy * w; sepZ -= dz * w;
        }
        if (mode[j] === PERCHED || mode[j] === LANDING) continue;
        mates++;
        const out = d > kind.spacing ? 1 : 0.35;
        cohX += dx * out; cohY += dy * out; cohZ += dz * out;
        velX += ux[j] * speed[j]; velY += uy[j] * speed[j]; velZ += uz[j] * speed[j];
        turnX += sx[j]; turnY += sy[j]; turnZ += sz[j];
      }
      const v = speed[i];
      const vx = ux[i] * v;
      const vy = uy[i] * v;
      const vz = uz[i] * v;
      let gx = sepX * kind.separate;
      let gy = sepY * kind.separate;
      let gz = sepZ * kind.separate;
      if (mates) {
        // Members at the border are drawn in more than those amid the others.
        const c = (kind.cohere * min(1, 0.35 + (1.3 * sqrt(cohX * cohX + cohY * cohY + cohZ * cohZ)) / mates)) / mates;
        gx += cohX * c + (velX / mates - vx) * kind.align + (turnX / mates) * kind.relay;
        gy += cohY * c + (velY / mates - vy) * kind.align + (turnY / mates) * kind.relay;
        gz += cohZ * c + (velZ / mates - vz) * kind.align + (turnZ / mates) * kind.relay;
      }
      // Parts of a swarm that lost each other find together again.
      const mx = cx - px;
      const my = cy - py;
      const mz = cz - pz;
      const ml = sqrt(mx * mx + my * my + mz * mz) || 1;
      const mk = (kind.reunite * clamp(ml / extent - 0.5, 0, 2)) / ml;
      draw(i, px, py, pz);
      wx[i] += -wx[i] * dt / 1.2 + whim * (2 * next() - 1);
      wy[i] += -wy[i] * dt / 1.2 + whim * (2 * next() - 1) * 0.6;
      wz[i] += -wz[i] * dt / 1.2 + whim * (2 * next() - 1);
      gx += mx * mk + pull[0] + wx[i];
      gy += my * mk + pull[1] + wy[i] - kind.level * vy;
      gz += mz * mk + pull[2] + wz[i];

      if (now >= wake[i] && now - wake[i] < kind.flash * 1.5) {
        const k = kind.dodge * force[i] * sin((PI * (now - wake[i])) / (kind.flash * 1.5));
        gx += fromX[i] * k; gy += fromY[i] * k * 0.5; gz += fromZ[i] * k;
      }

      // Ground and surface, looked at a little ahead and not every step.
      if (ground && (low[i] === -Infinity || ((i + ticks) & 3) === 0)) low[i] = max(ground(px, pz), ground(px + vx * 0.8, pz + vz * 0.8));
      const floorAt = low[i] + kind.body * 5 + v * 0.12;
      const foresee = py + vy * 0.8;
      if (foresee < floorAt) gy += min(kind.cruise * 2.2, (floorAt - foresee) * 5);
      if (foresee > world.ceiling - kind.body * 3) gy -= min(kind.cruise * 2.2, (foresee - world.ceiling + kind.body * 3) * 5);
      if (uy[i] > kind.climb && gy > 0) gy = 0;
      else if (uy[i] < -kind.climb && gy < 0) gy = 0;

      let kx = 0; let ky = 0; let kz = 0;
      if (world.any) {
        const p = world.avoid(px, py, pz, vx, vy, vz, v || 1e-6, kind.body * 2.5 + kind.gap, kind.look, false, i);
        if (p > 0) {
          kx = world.out[0]; ky = world.out[1]; kz = world.out[2];
          const calm = 1 - 0.8 * p;
          gx *= calm; gy *= calm; gz *= calm;
        }
      }
      sx[i] += (gx - sx[i]) * smooth;
      sy[i] += (gy - sy[i]) * smooth;
      sz[i] += (gz - sz[i]) * smooth;
      ax[i] = sx[i] + kx; ay[i] = sy[i] + ky; az[i] = sz[i] + kz;
    }
  }

  /** Who sees a neighbour start, starts as well, later by the distance. */
  function relay(i, found) {
    if (wake[i] < Infinity && now - wake[i] < 2.5) return;
    let best = Infinity;
    let from = -1;
    for (let k = 0; k < found; k++) {
      const j = grid.order[grid.near[k]];
      if (!(wake[j] <= now) || now - wake[j] > 0.6) continue;
      const at = wake[j] + sqrt(grid.far[k]) / kind.wave;
      if (at < best && force[j] > 0.12) { best = at; from = j; }
    }
    if (from < 0) return;
    const d = (best - wake[from]) * kind.wave;
    alarm(i, max(best, now - dt), force[from] * exp(-d / kind.carry), fromX[from], fromY[from], fromZ[from]);
    wake[i] = best;
  }

  function fly() {
    for (let i = 0; i < n; i++) {
      const m = mode[i];
      if (m === LANDING) continue;
      if (m === PERCHED) { sit(i); continue; }
      const age = now - since[i];
      const fresh = m === LEAVING ? clamp(age / LEAP, 0, 1) : 1;
      if (m === LEAVING && fresh === 1) mode[i] = FLYING;
      let gx = ax[i];
      let gy = ay[i];
      let gz = az[i];
      if (fresh < 1) {
        // The leap: forwards and up, then more and more like the others.
        const k = (1 - fresh) * kind.cruise;
        gx = gx * fresh + ux[i] * k; gy = gy * fresh + 0.7 * k; gz = gz * fresh + uz[i] * k;
      }
      let v = speed[i];
      const along = gx * ux[i] + gy * uy[i] + gz * uz[i];
      const lx = gx - along * ux[i];
      const ly = gy - along * uy[i];
      const lz = gz - along * uz[i];
      const side = sqrt(lx * lx + ly * ly + lz * lz);
      const angle = min(side / max(v, 0.3 * kind.cruise), kind.turn) * dt;
      let gained = clamp(along * 0.6 + (kind.cruise - v) * 0.9 - 3 * uy[i] * min(1, kind.cruise / 10), -kind.accel, kind.accel);
      v += gained * dt;
      const slow = slowest * fresh;
      v = clamp(v, min(slow, v + kind.accel * dt), fastest);
      const before = heading[i];
      if (side > 1e-9) {
        const c = cos(angle);
        const s = sin(angle) / side;
        let a = ux[i] * c + lx * s;
        let b = uy[i] * c + ly * s;
        let d = uz[i] * c + lz * s;
        const l = sqrt(a * a + b * b + d * d);
        a /= l; b /= l; d /= l;
        ux[i] = a; uy[i] = b; uz[i] = d;
      }
      speed[i] = v;
      heading[i] = atan2(ux[i], uz[i]);
      pitch[i] = asin(clamp(uy[i], -1, 1));
      x[i] += ux[i] * v * dt; y[i] += uy[i] * v * dt; z[i] += uz[i] * v * dt;
      const t = now - wake[i];
      const scared = t >= 0 && t < kind.flash ? force[i] * sin((PI * t) / kind.flash) : 0;
      let sideways = (near(heading[i] - before) / dt) * v;
      if (scared > 0) {
        // The wings turn up to the side that leads away: the dark band that runs through a flock.
        const way = fromX[i] * uz[i] - fromZ[i] * ux[i] >= 0 ? 1 : -1;
        sideways += way * scared * 60;
      }
      roll(i, sideways);
      // Flapping takes turns with gliding; climbing and speeding up need the wings.
      const swing = sin(now * (1.1 + 1.3 * hash3(i)) + TURN * hash3(i + 7777));
      const effort = clamp(0.5 + 2.2 * uy[i] + gained * 0.08 + scared, 0, 1.6);
      flap(i, kind.medium === 'water' ? 2.2 * (v / kind.cruise) - 1.2 : effort + (1 - fresh), fresh < 1 ? 0 : ease((swing - 1 + 2 * kind.glide - 1.4 * (effort - 0.5)) * 2.5));
    }
  }
  const shares = new Float64Array(1024);
  for (let i = 0; i < 1024; i++) shares[i] = hash(seed, i, 77);
  const hash3 = (i) => shares[i & 1023];

  function sit(i) {
    const j = perch[i];
    if (wake[i] <= now && now - wake[i] < dt * 2 && force[i] > 0.2 && !(leave[i] < Infinity)) leave[i] = now + 0.08 * hash3(i);
    if (now >= leave[i]) {
      if (owner && owner[j] === i) { owner[j] = -1; given = max(0, given - 1); }
      leave[i] = Infinity;
      perch[i] = -1;
      mode[i] = LEAVING;
      since[i] = now;
      rest[i] = now + 7 + 6 * hash3(i + 5);
      speed[i] = kind.cruise * 0.22;
      const up = 0.62;
      ux[i] = sin(heading[i]) * cos(up); uy[i] = sin(up); uz[i] = cos(heading[i]) * cos(up);
      sx[i] = sy[i] = sz[i] = 0;
      ax[i] = ay[i] = az[i] = 0;
      return;
    }
    // Settle: level out and hop round to the way the perch looks.
    pitch[i] += (0 - pitch[i]) * min(1, 7 * dt);
    bank[i] += (0 - bank[i]) * min(1, 7 * dt);
    glide[i] += (0 - glide[i]) * min(1, 6 * dt);
    if (places && owner[j] === i) {
      const face = places[j * 4 + 3];
      if (face === face && now - since[i] > 0.4 + 1.5 * hash3(i + 3)) heading[i] = near(heading[i] + clamp(near(face - heading[i]) * 5 * dt, -kind.turn * 0.9 * dt, kind.turn * 0.9 * dt));
    }
  }

  /** How far two members must be apart now. Those on perches sit closer. */
  function least(i, j) {
    const a = mode[i];
    const b = mode[j];
    const still = a === PERCHED || a === LANDING;
    if (still && (b === PERCHED || b === LANDING)) return 0;
    let t = 1;
    if (a === LEAVING) t = min(t, (now - since[i]) / LEAP);
    if (b === LEAVING) t = min(t, (now - since[j]) / LEAP);
    return t >= 1 ? kind.gap : kind.perchGap * 0.9 * min(1, 4 * t) + max(0, kind.gap - kind.perchGap * 0.9) * ease(t);
  }
  const room = (i) => (mode[i] === LEAVING ? kind.body * min(1, (now - since[i]) / (0.8 * LEAP)) : kind.body);

  /** Last word on places: out of everything solid and out of each other. */
  function settle() {
    stats.corrected = 0;
    const { pairs } = grid;
    for (let pass = 0; pass < 12; pass++) {
      let moved = false;
      for (let p = 0; p < grid.pairCount; p++) {
        const i = pairs[2 * p];
        const j = pairs[2 * p + 1];
        const dx = x[i] - x[j];
        const dy = onGround ? 0 : y[i] - y[j];
        const dz = z[i] - z[j];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= kind.gap * kind.gap) continue;
        const r = least(i, j);
        if (d2 >= r * r) continue;
        const d = sqrt(d2) || 1e-9;
        const a = mode[i] === PERCHED || mode[i] === LANDING ? 0 : 1;
        const b = mode[j] === PERCHED || mode[j] === LANDING ? 0 : 1;
        const k = ((r - d) * 1.001 + 1e-7) / d / (a + b);
        x[i] += dx * k * a; y[i] += dy * k * a; z[i] += dz * k * a;
        x[j] -= dx * k * b; y[j] -= dy * k * b; z[j] -= dz * k * b;
        stats.corrected++;
        moved = true;
      }
      if (pass && !moved) break;
      for (let i = 0; i < n; i++) {
        const m = mode[i];
        if (m === PERCHED || m === LANDING) continue;
        if (!pass && world.count && world.crossed(x0[i], y0[i], z0[i], x[i], y[i], z[i], room(i))) { x[i] = world.out[0]; y[i] = world.out[1]; z[i] = world.out[2]; }
        const lift = onGround ? 0.9 : 0;
        if (world.free(x[i], y[i] + lift, z[i], room(i), onGround)) { x[i] = world.out[0]; z[i] = world.out[2]; if (!onGround) y[i] = world.out[1]; moved = true; }
      }
      if (!moved) break;
    }
    if (onGround && ground) for (let i = 0; i < n; i++) y[i] = ground(x[i], z[i]);
  }

  // ---------------------------------------------------------------- on foot

  /** The next place to walk to: one of the attractors, or somewhere at home. */
  function choose(i) {
    const turn = aim[i] = aim[i] + 1;
    const k = attractors.length ? floor(hash(seed, i, turn, 51) * attractors.length) : -1;
    const at = k < 0 ? null : attractors[k];
    const p = at ? (typeof at.position === 'function' ? at.position(now) : at.position) : home.position;
    const r = (at ? at.radius ?? 1 : home.radius) * sqrt(hash(seed, i, turn, 52));
    const a = hash(seed, i, turn, 53) * TURN;
    world.free((p.x ?? p[0]) + r * sin(a), 0.9 + (ground?.(p.x ?? p[0], p.z ?? p[2]) ?? 0), (p.z ?? p[2]) + r * cos(a), kind.body * 2, true);
    aimX[i] = world.out[0]; aimZ[i] = world.out[2];
  }

  function walk() {
    const { order, X, Z, near: who, far } = grid;
    const waves = now < alarmUntil;
    for (let s = 0; s < n; s++) {
      const i = order[s];
      const found = grid.nearest(s, K, kind.sight, touch * touch);
      if (waves) relay(i, found);
      const px = X[s];
      const pz = Z[s];
      const vx = ax[i]; // velocity on the ground, kept apart from the heading
      const vz = az[i];
      let gx = aimX[i] - px;
      let gz = aimZ[i] - pz;
      let d = sqrt(gx * gx + gz * gz) || 1e-9;
      let pace = kind.cruise * (0.82 + 0.36 * hash3(i));
      if (flyways.length) {
        pull[0] = pull[1] = pull[2] = 0;
        ux[i] = uz[i] = 0;
        follow(i, px, y[i], pz);
        const l = sqrt(pull[0] * pull[0] + pull[2] * pull[2]);
        if (l > 0) { gx = pull[0]; gz = pull[2]; d = l; }
      } else if (d < 0.7) {
        if (stay[i] === 0) stay[i] = now + 0.5 + 5 * hash(seed, i, aim[i], 54) ** 3;
        pace = 0;
        if (now > stay[i]) { stay[i] = 0; choose(i); }
      } else pace *= min(1, d / 1.2);
      let wantX = (gx / d) * pace;
      let wantZ = (gz / d) * pace;
      const t = now - wake[i];
      if (t >= 0 && t < 3) {
        const k = force[i] * (1 - t / 3);
        wantX += (fromX[i] * fastest - wantX) * k; wantZ += (fromZ[i] * fastest - wantZ) * k;
      }
      if (world.any && pace > 0) {
        const l = sqrt(wantX * wantX + wantZ * wantZ) || 1e-9;
        const p = world.avoid(px, y[i] + 0.9, pz, wantX, 0, wantZ, l, kind.body * 1.6, kind.look * 2, true, i);
        if (p > 0) { const q = min(1, (1.4 * l * p) / (sqrt(world.out[0] ** 2 + world.out[2] ** 2) || 1)); wantX += world.out[0] * q; wantZ += world.out[2] * q; const r = l / (sqrt(wantX * wantX + wantZ * wantZ) || 1); wantX *= r; wantZ *= r; }
      }
      planner.begin();
      for (let k = 0; k < world.count; k++) {
        const wall = world.from(k * 10, px, y[i] + 0.9, pz) - kind.body;
        if (wall > 2.5 || abs(world.normal[1]) > 0.7) continue;
        const l = sqrt(world.normal[0] ** 2 + world.normal[2] ** 2) || 1;
        planner.wall(world.normal[0] / l, world.normal[2] / l, wall, 0.5);
      }
      const r = kind.gap * 1.06;
      for (let k = 0; k < found; k++) {
        const q = who[k];
        if (far[k] > kind.sight * kind.sight) break;
        const j = order[q];
        planner.other(X[q] - px, Z[q] - pz, vx - ax[j], vz - az[j], r, vx, vz, 2.2, max(dt, 0.1));
      }
      const plan = planner.solve(wantX, wantZ, fastest);
      // Legs need a moment to change pace.
      const bx = plan[0] - vx;
      const bz = plan[1] - vz;
      const b = sqrt(bx * bx + bz * bz);
      const q = b > kind.accel * dt ? (kind.accel * dt) / b : 1;
      sx[i] = vx + bx * q;
      sz[i] = vz + bz * q;
    }
    for (let i = 0; i < n; i++) {
      let vx = sx[i];
      let vz = sz[i];
      let v = sqrt(vx * vx + vz * vz);
      if (v > 0.12) heading[i] = near(heading[i] + clamp(near(atan2(vx, vz) - heading[i]) * min(1, 8 * dt), -kind.turn * dt, kind.turn * dt));
      ux[i] = sin(heading[i]); uz[i] = cos(heading[i]); uy[i] = 0;
      // Nobody walks backwards: turn first, then go.
      const along = vx * ux[i] + vz * uz[i];
      if (along < 0) { vx -= along * ux[i]; vz -= along * uz[i]; v = sqrt(vx * vx + vz * vz); }
      ax[i] = vx; az[i] = vz;
      speed[i] = v;
      x[i] += vx * dt; z[i] += vz * dt;
      walked[i] += max(0, along) * dt;
      const moving = ease(v / (0.45 * kind.cruise));
      glide[i] += (1 - moving - glide[i]) * min(1, 5 * dt);
    }
  }

  function step() {
    keep();
    now = ++ticks * dt;
    focus[0] = home.position[0] + 0.55 * home.radius * sin(0.19 * now + TURN * shares[1]) * cos(0.071 * now + TURN * shares[2]);
    focus[2] = home.position[2] + 0.55 * home.radius * cos(0.17 * now + TURN * shares[3]);
    const range = home.height ? (home.height[1] - home.height[0]) * 0.5 : home.radius * 0.3;
    focus[1] = (home.height ? (home.height[0] + home.height[1]) / 2 : home.position[1]) + 0.8 * range * sin(0.27 * now + TURN * shares[4]);
    grid.build(x, y, z);
    if (onGround) walk();
    else {
      steer();
      fly();
      descend();
      search();
    }
    settle();
    count();
  }

  function sample(i, t, out) {
    const a = 1 - t;
    out.x = x0[i] * a + x[i] * t; out.y = y0[i] * a + y[i] * t; out.z = z0[i] * a + z[i] * t;
    out.heading = h0[i] + near(heading[i] - h0[i]) * t;
    out.pitch = t0[i] * a + pitch[i] * t;
    out.bank = b0[i] * a + bank[i] * t;
    out.beat = p0[i] * a + beat[i] * t;
    out.glide = g0[i] * a + glide[i] * t;
    out.walked = w0[i] * a + walked[i] * t;
    out.mode = mode[i];
    out.age = max(0, now - dt + t * dt - since[i]);
    return out;
  }

  reset();
  return { state, stats, reset, step, sample, startle, land, takeOff };
}
