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

/**
 * One fixed step of a swarm after the other. Nothing is allocated while it runs:
 * numbers that change live in typed arrays, also single ones.
 */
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
  const [sway, effort, rests] = Array.from({ length: 3 }, f64); // what the body makes of a step
  const mode = new Uint8Array(n);
  const perch = new Int32Array(n);
  const leg = new Int32Array(n);
  const aim = new Int32Array(n);
  const back = new Uint8Array(n); // stays where it was this time
  const tight = new Uint8Array(n); // left its perch and has no full room yet
  const planner = onGround ? createPlanner(kind.gap * 1.06, 2.2, max(dt, 0.1)) : null;

  const [slowest, fastest] = kind.speed;
  const K = kind.neighbours;
  const reach = fastest * dt; // longest way in one step
  const touch = kind.gap + 3 * reach;
  const thin = reach >= 2 * kind.body; // a step might skip a thin wall
  const grid = createGrid(n, max(kind.spacing * 1.5, touch, onGround ? 1.2 : 0), onGround);
  grid.marks = mode;
  const smooth = min(1, dt / kind.reaction);
  const whim = sqrt((2 * dt) / 1.2) * kind.wander * sqrt(3);
  const extent = kind.spacing * Math.cbrt(n) * 1.1;
  const state = { x, y, z, heading, pitch, bank, beat, glide, walked, speed, mode, perch, directionX: ux, directionY: uy, directionZ: uz };
  const stats = { time: 0, flying: n, landing: 0, perched: 0, alarmed: 0, corrected: 0 };

  const clock = new Float64Array(1);
  const between = new Float64Array(1); // where `sample` looks between the last two steps, 0 to 1
  const random = new Int32Array(n); // a stream for each, so that nobody's whims depend on others
  let ticks = 0;
  let alarmUntil = -1;
  const middle = new Float64Array(3); // of all that fly
  const focus = new Float64Array(3);
  const pull = new Float64Array(3);
  const posed = new Float64Array(7);
  const other = new Float64Array(7);
  const drawn = new Float64Array(attractors.length * 5); // x y z, radius, strength
  const loose = attractors.some((a) => typeof a.position === 'function');

  // Perches of the present landing, and the curves of those on their way.
  let places = new Float64Array(0); // x y z heading, 4 numbers each
  let owner = new Int32Array(0);
  let seats = 0; // those to land on; behind them come older perches still in use
  let wanted = 0;
  let given = 0;
  let searching = 0;
  let calling = false;
  const over = new Float64Array(4); // middle of the perches and their reach
  const curves = new Float64Array(LANDERS * CURVE);
  const boxes = new Float64Array(LANDERS * 6); // lowest and highest place of each curve
  const pilot = new Int32Array(LANDERS);
  const shares = new Float64Array(1024); // what differs from one to the next
  for (let i = 0; i < 1024; i++) shares[i] = hash(seed, i, 77);
  let close = new Int32Array(0); // perches in use near a curve

  const next = (i) => {
    let r = random[i];
    r ^= r << 13; r ^= r >>> 17; r ^= r << 5;
    random[i] = r;
    return (r >>> 0) / 4294967296;
  };

  function reset() {
    ticks = 0;
    clock[0] = 0;
    alarmUntil = -1;
    places = new Float64Array(0);
    owner = new Int32Array(0);
    wanted = given = searching = seats = 0;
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
    draws();
    const play = (grow * s - kind.gap * 1.05) * 0.5;
    for (let i = 0; i < n; i++) {
      const jitter = (c) => (hash(seed, i, c, 5) - 0.5) * play;
      const qx = o.center[0] + spots[i][0] * s * grow + jitter(1);
      const qz = o.center[2] + spots[i][2] * s * grow + jitter(3);
      world.p[0] = qx; world.p[2] = qz;
      world.p[1] = onGround ? ground?.(qx, qz) ?? 0 : o.center[1] + spots[i][1] * s * grow + jitter(2);
      world.margin[0] = kind.body;
      world.free(onGround);
      x[i] = world.out[0]; z[i] = world.out[2];
      y[i] = onGround ? ground?.(x[i], z[i]) ?? 0 : world.out[1];
      const a = onGround ? hash(seed, i, 6) * TURN : main + (o.heading === null ? (hash(seed, i, 6) - 0.5) * 0.5 : 0);
      heading[i] = near(a);
      ux[i] = sin(a); uy[i] = 0; uz[i] = cos(a);
      speed[i] = onGround ? 0 : clamp(kind.cruise * (0.9 + 0.2 * hash(seed, i, 7)), slowest, fastest);
      beat[i] = hash(seed, i, 8);
      walked[i] = hash(seed, i, 8) * 10;
      low[i] = -Infinity;
      random[i] = (floor(hash(seed, i, 2, 3) * 4294967295) | 0) || 1;
    }
    for (const a of [pitch, bank, glide, sx, sy, sz, ax, ay, az, wx, wy, wz, force, rest, stay, back, tight]) a.fill(0);
    wake.fill(Infinity);
    leave.fill(Infinity);
    since.fill(-100);
    mode.fill(FLYING);
    perch.fill(-1);
    leg.fill(-1);
    aim.fill(-1);
    if (onGround) for (let i = 0; i < n; i++) choose(i);
    // Walls may have pushed several to one place.
    for (let round = 0; round < 200; round++) {
      keep();
      grid.skip = -1;
      grid.build(x, y, z);
      for (let k = 0; k < n; k++) grid.nearest(k, K, kind.sight, touch * touch);
      if (settle(true)) { keep(); count(); return; }
    }
    throw new Error(`swarm: no room for ${n} members between the obstacles around center; raise spread, move center or lower count`);
  }

  function keep() {
    x0.set(x); y0.set(y); z0.set(z); h0.set(heading); t0.set(pitch); b0.set(bank); p0.set(beat); g0.set(glide); w0.set(walked);
  }

  function count() {
    let flying = 0;
    let landing = 0;
    let perched = 0;
    let alarmed = 0;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    const now = clock[0];
    for (let i = 0; i < n; i++) {
      if (now >= wake[i] && now - wake[i] < kind.flash) alarmed++;
      if (mode[i] === LANDING) landing++;
      else if (mode[i] === PERCHED) perched++;
      else { flying++; cx += x[i]; cy += y[i]; cz += z[i]; }
    }
    if (flying) { middle[0] = cx / flying; middle[1] = cy / flying; middle[2] = cz / flying; }
    stats.time = now; stats.flying = flying; stats.landing = landing; stats.perched = perched; stats.alarmed = alarmed;
  }

  /** Where the attractors are now. */
  function draws() {
    for (let a = 0; a < attractors.length; a++) {
      const it = attractors[a];
      const p = typeof it.position === 'function' ? it.position(clock[0]) : it.position;
      const o = a * 5;
      drawn[o] = p.x ?? p[0]; drawn[o + 1] = p.y ?? p[1]; drawn[o + 2] = p.z ?? p[2];
      drawn[o + 3] = it.radius ?? 1; drawn[o + 4] = it.strength ?? 1;
      if (!Number.isFinite(drawn[o] + drawn[o + 1] + drawn[o + 2])) throw new TypeError('swarm: position() of an attractor must give three finite numbers');
    }
  }

  // ---------------------------------------------------------------- requests

  function startle({ position: p, radius, strength }) {
    const now = clock[0];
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
    const now = clock[0];
    const was = places;
    const key = (a, b, c) => `${a},${b},${c}`;
    const known = new Map(list.map((p, i) => [key(...p.position), i]));
    let extra = 0;
    for (let i = 0; i < n; i++) if (perch[i] >= 0) extra++;
    seats = list.length;
    places = new Float64Array((seats + extra) * 4);
    owner = new Int32Array(seats + extra).fill(-1);
    close = new Int32Array(seats + extra);
    over.fill(0);
    list.forEach((p, i) => {
      places.set(p.position, i * 4);
      places[i * 4 + 3] = p.heading ?? NaN;
      for (let k = 0; k < 3; k++) over[k] += p.position[k] / seats;
    });
    for (const p of list) over[3] = max(over[3], Math.hypot(p.position[0] - over[0], p.position[2] - over[2]));
    given = 0;
    wanted = min(seats, Math.round(n * part));
    calling = true;
    // Whoever has one of these perches already keeps it, the others leave theirs.
    extra = seats;
    for (let i = 0; i < n; i++) {
      if (perch[i] < 0) continue;
      const from = perch[i] * 4;
      const same = known.get(key(was[from], was[from + 1], was[from + 2]));
      if (same !== undefined && owner[same] < 0 && given < wanted && !(leave[i] < Infinity)) { owner[same] = i; perch[i] = same; given++; continue; }
      places.set(was.subarray(from, from + 4), extra * 4);
      owner[extra] = i;
      perch[i] = extra++;
      leave[i] = min(leave[i], now + hash(seed, i, ticks, 31));
    }
  }

  function takeOff({ from, speed: pace, over: spread }) {
    const now = clock[0];
    calling = false;
    for (let i = 0; i < n; i++) {
      if (perch[i] < 0) continue; // those on their way down sit for a moment and follow
      const d = from ? sqrt((x[i] - from[0]) ** 2 + (y[i] - from[1]) ** 2 + (z[i] - from[2]) ** 2) / pace : hash(seed, i, ticks, 32) * spread;
      leave[i] = min(leave[i], now + d + 0.12 * hash(seed, i, ticks, 33));
    }
  }

  // ---------------------------------------------------------------- landing

  function search() {
    if (!calling || given >= wanted) return;
    const now = clock[0];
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
    const total = seats;
    const stride = total % 7919 ? 7919 : 1;
    const first = floor(next(i) * total);
    let best = -1;
    let cost = Infinity;
    const least = kind.cruise * 0.55;
    const wide = kind.cruise * 2.6;
    for (let k = 0, seen = 0; k < min(total, 150) && seen < 14; k++) {
      const j = (first + k * stride) % total;
      if (owner[j] >= 0) continue;
      seen++;
      const dx = places[j * 4] - x[i];
      const dy = places[j * 4 + 1] - y[i];
      const dz = places[j * 4 + 2] - z[i];
      const d = sqrt(dx * dx + dy * dy + dz * dz);
      if (d < least || d > wide || dy > 0.2 * d || dy < -0.75 * d) continue;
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
    curves[c + 13] = clock[0];
    const d = sqrt((qx - x[i]) ** 2 + (qy - y[i]) ** 2 + (qz - z[i]) ** 2);
    for (let k = 0; k < 3; k++) {
      curves[c + 12] = (d / (0.56 * (v + end))) * (1 + 0.2 * k);
      if (!flyable(c, slot, best)) continue;
      pilot[slot] = i;
      owner[best] = i;
      perch[i] = best;
      mode[i] = LANDING;
      since[i] = clock[0];
      return true;
    }
    return false;
  }

  /** Looks along a curve first in long strides and then at every single step it will be flown in. */
  function flyable(c, slot, target) {
    const T = curves[c + 12];
    const N = 20;
    const b = slot * 6;
    let vx = curves[c + 3];
    let vy = curves[c + 4];
    let vz = curves[c + 5];
    let vl = sqrt(vx * vx + vy * vy + vz * vz);
    let limit = cos(min(3, kind.turn * 0.72 * (T / N)));
    for (let k = 0; k < 3; k++) { boxes[b + k] = min(curves[c + k], curves[c + 6 + k]); boxes[b + 3 + k] = max(curves[c + k], curves[c + 6 + k]); }
    world.margin[0] = 0;
    for (let k = 1; k < N; k++) {
      const s = k / N;
      posed[6] = s;
      curveAt(curves, c, posed);
      const l = sqrt(posed[3] ** 2 + posed[4] ** 2 + posed[5] ** 2);
      if (l > fastest || l < 1e-3) return false;
      if ((posed[3] * vx + posed[4] * vy + posed[5] * vz) / (l * vl) < limit) return false;
      if (!roomy(min(1.5, 12 * (1 - s) ** 2))) return false;
      vx = posed[3]; vy = posed[4]; vz = posed[5]; vl = l;
      for (let q = 0; q < 3; q++) { boxes[b + q] = min(boxes[b + q], posed[q]); boxes[b + 3 + q] = max(boxes[b + 3 + q], posed[q]); }
    }
    // Strides of the curve bend out of the box a little.
    const m = kind.gap + (fastest * T) / N / 4;
    for (let q = 0; q < 3; q++) { boxes[b + q] -= m; boxes[b + 3 + q] += m; }
    let taken = 0;
    for (let j = 0; j < owner.length; j++) {
      if (j === target || owner[j] < 0) continue;
      const o = j * 4;
      if (places[o] > boxes[b] && places[o] < boxes[b + 3] && places[o + 1] > boxes[b + 1] && places[o + 1] < boxes[b + 4] && places[o + 2] > boxes[b + 2] && places[o + 2] < boxes[b + 5]) close[taken++] = j;
    }
    const sits = (kind.perchGap * 0.95) ** 2;
    const flies = kind.gap ** 2;
    limit = cos(min(3, kind.turn * 0.999 * dt));
    vx = curves[c + 3]; vy = curves[c + 4]; vz = curves[c + 5]; vl = sqrt(vx * vx + vy * vy + vz * vz);
    let px = curves[c];
    let py = curves[c + 1];
    let pz = curves[c + 2];
    for (let k = 1; ; k++) {
      const t = (ticks + k) * dt;
      const s = (t - curves[c + 13]) / T;
      if (s >= 1) return undisturbed(c, slot, k);
      posed[6] = s;
      curveAt(curves, c, posed);
      const l = sqrt(posed[3] ** 2 + posed[4] ** 2 + posed[5] ** 2);
      if (l > fastest || l < 1e-6) return false;
      if ((posed[3] * vx + posed[4] * vy + posed[5] * vz) / (l * vl) < limit) return false;
      if (!roomy(min(1, 8 * (1 - s) ** 2))) return false;
      if (world.count) {
        world.margin[0] = 0;
        world.p[0] = px; world.p[1] = py; world.p[2] = pz;
        world.v[0] = posed[0] - px; world.v[1] = posed[1] - py; world.v[2] = posed[2] - pz;
        if (world.crossed(false)) return false;
      }
      vx = posed[3]; vy = posed[4]; vz = posed[5]; vl = l;
      px = posed[0]; py = posed[1]; pz = posed[2];
      for (let e = 0; e < taken; e++) {
        const o = close[e] * 4;
        const dx = places[o] - px;
        const dy = places[o + 1] - py;
        const dz = places[o + 2] - pz;
        if (dx * dx + dy * dy + dz * dz < sits) return false;
      }
      // Others on their way down at the same moment.
      for (let e = 0; e < LANDERS; e++) {
        if (e === slot || pilot[e] < 0) continue;
        const a = e * 6;
        if (px < boxes[a] || px > boxes[a + 3] || py < boxes[a + 1] || py > boxes[a + 4] || pz < boxes[a + 2] || pz > boxes[a + 5]) continue;
        const q = (t - curves[e * CURVE + 13]) / curves[e * CURVE + 12];
        if (q >= 1) continue; // sits by then, and counts as such
        other[6] = q;
        curveAt(curves, e * CURVE, other);
        if ((px - other[0]) ** 2 + (py - other[1]) ** 2 + (pz - other[2]) ** 2 < (s > 0.85 || q > 0.85 ? sits : flies)) return false;
      }
    }
  }
  /** Is there room for this share of a body around the place in `posed`? */
  function roomy(share) {
    world.p[0] = posed[0]; world.p[1] = posed[1]; world.p[2] = posed[2];
    world.margin[0] = kind.body * share;
    return world.clear(false);
  }

  /** Does nobody still on the way down pass too close to the end of this curve once the member sits there? */
  function undisturbed(c, slot, first) {
    const qx = curves[c + 6];
    const qy = curves[c + 7];
    const qz = curves[c + 8];
    const sits = (kind.perchGap * 0.95) ** 2;
    for (let e = 0; e < LANDERS; e++) {
      if (e === slot || pilot[e] < 0) continue;
      const a = e * 6;
      if (qx < boxes[a] || qx > boxes[a + 3] || qy < boxes[a + 1] || qy > boxes[a + 4] || qz < boxes[a + 2] || qz > boxes[a + 5]) continue;
      for (let k = first; ; k++) {
        const q = ((ticks + k) * dt - curves[e * CURVE + 13]) / curves[e * CURVE + 12];
        if (q >= 1) break;
        other[6] = q;
        curveAt(curves, e * CURVE, other);
        if ((qx - other[0]) ** 2 + (qy - other[1]) ** 2 + (qz - other[2]) ** 2 < sits) return false;
      }
    }
    return true;
  }

  /** Gives up on a landing: from here on it flies on as if it had just left a perch. */
  function abort(i) {
    for (let m = 0; m < LANDERS; m++) if (pilot[m] === i) pilot[m] = -1;
    free(i);
    rest[i] = clock[0] + 2 + 3 * shares[(i + 5) & 1023];
  }
  /** Off the perch, or off the way to it. */
  function free(i) {
    const j = perch[i];
    if (j < seats) given--;
    owner[j] = -1;
    perch[i] = -1;
    leave[i] = Infinity;
    mode[i] = LEAVING;
    since[i] = clock[0];
    sx[i] = sy[i] = sz[i] = ax[i] = ay[i] = az[i] = 0;
  }

  function descend() {
    const now = clock[0];
    for (let m = 0; m < LANDERS; m++) {
      const i = pilot[m];
      if (i < 0) continue;
      const c = m * CURVE;
      const s = (now - curves[c + 13]) / curves[c + 12];
      if (s >= 1) {
        x[i] = curves[c + 6]; y[i] = curves[c + 7]; z[i] = curves[c + 8];
        mode[i] = PERCHED;
        since[i] = now;
        speed[i] = 0;
        pilot[m] = -1;
        continue;
      }
      posed[6] = s;
      curveAt(curves, c, posed);
      const l = sqrt(posed[3] ** 2 + posed[4] ** 2 + posed[5] ** 2) || 1e-9;
      const turned = near(atan2(posed[3], posed[5]) - heading[i]);
      x[i] = posed[0]; y[i] = posed[1]; z[i] = posed[2];
      ux[i] = posed[3] / l; uy[i] = posed[4] / l; uz[i] = posed[5] / l;
      speed[i] = l;
      heading[i] = near(heading[i] + turned);
      // Braking, the body comes up and the wings beat faster.
      const flare = ease((s - 0.45) / 0.4);
      pitch[i] = asin(clamp(uy[i], -1, 1)) * (1 - flare) + 0.75 * flare * (1 - ease((s - 0.9) / 0.1));
      sway[i] = (turned / dt) * l;
      effort[i] = 0.55 + 0.9 * flare;
      rests[i] = flare > 0.02 ? 0 : 0.6 * (1 - flare);
    }
  }

  // ---------------------------------------------------------------- body

  /** Leaning and wing beat of everybody in the air. */
  function move() {
    for (let i = 0; i < n; i++) {
      if (mode[i] === PERCHED) continue;
      const lean = clamp(atan(sway[i] / 9.81), -kind.bank, kind.bank);
      bank[i] += clamp((lean - bank[i]) * min(1, 9 * dt), -kind.roll * dt, kind.roll * dt);
      glide[i] += (rests[i] - glide[i]) * min(1, 6 * dt);
      beat[i] += kind.beat * (0.55 + 0.45 * effort[i]) * (1 - 0.85 * glide[i]) * dt;
    }
  }

  // ---------------------------------------------------------------- steering

  /** The pull of home, flyways and attractors on a member, in `pull`. */
  function draw(i) {
    const px = x[i];
    const py = y[i];
    const pz = z[i];
    pull[0] = pull[1] = pull[2] = 0;
    const cruise = kind.cruise;
    const strong = cruise * 0.62;
    const landing = calling && given < wanted && rest[i] <= clock[0];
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
      const lowest = home.height[0];
      const highest = home.height[1];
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
      const o = a * 5;
      const gx = drawn[o] - px;
      const gy = drawn[o + 1] - py;
      const gz = drawn[o + 2] - pz;
      const l = sqrt(gx * gx + gy * gy + gz * gz) || 1;
      const r = drawn[o + 3];
      const s = drawn[o + 4];
      // Above 0 it draws from outside its radius, below 0 it drives away from inside.
      const k = s > 0 ? (l > r ? s * strong * 0.5 * min(1, (l - r) / r) : 0) : l < r ? s * strong * 1.6 * (1 - l / r) : 0;
      pull[0] += (gx / l) * k; pull[1] += (gy / l) * k; pull[2] += (gz / l) * k;
    }
    if (flyways.length && !landing) follow(i);
  }

  function follow(i) {
    const px = x[i];
    const py = y[i];
    const pz = z[i];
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
    const r = way.radius * 0.8 * sqrt(shares[i & 1023]);
    const q = shares[(i * 7 + 511) & 1023] * TURN;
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
    const now = clock[0];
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
      const mx = middle[0] - px;
      const my = middle[1] - py;
      const mz = middle[2] - pz;
      const ml = sqrt(mx * mx + my * my + mz * mz) || 1;
      const mk = (kind.reunite * clamp(ml / extent - 0.5, 0, 2)) / ml;
      draw(i);
      wx[i] += -wx[i] * dt / 1.2 + whim * (2 * next(i) - 1);
      wy[i] += -wy[i] * dt / 1.2 + whim * (2 * next(i) - 1) * 0.6;
      wz[i] += -wz[i] * dt / 1.2 + whim * (2 * next(i) - 1);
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
        world.p[0] = px; world.p[1] = py; world.p[2] = pz;
        world.v[0] = vx; world.v[1] = vy; world.v[2] = vz;
        world.margin[0] = kind.body * 2.5 + kind.gap;
        world.look[0] = kind.look;
        world.avoid(false, i);
        const p = world.look[1];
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
    const now = clock[0];
    if (wake[i] < Infinity && now - wake[i] < 2.5) return;
    let best = Infinity;
    let from = -1;
    let way = 0;
    for (let k = 0; k < found; k++) {
      const j = grid.order[grid.near[k]];
      if (!(wake[j] <= now) || now - wake[j] > 0.6 || !(force[j] > 0.12)) continue;
      const d = sqrt(grid.far[k]);
      if (wake[j] + d / kind.wave < best) { best = wake[j] + d / kind.wave; way = d; from = j; }
    }
    if (from < 0) return;
    wake[i] = best;
    force[i] = force[from] * exp(-way / kind.carry);
    fromX[i] = fromX[from]; fromY[i] = fromY[from]; fromZ[i] = fromZ[from];
  }

  function fly() {
    const now = clock[0];
    for (let i = 0; i < n; i++) {
      if (mode[i] === LANDING && wake[i] <= now && now - wake[i] < dt * 2 && force[i] > 0.2) abort(i);
      const m = mode[i];
      if (m === LANDING) continue;
      if (m === PERCHED) { sit(i); continue; }
      const age = now - since[i];
      const fresh = m === LEAVING ? clamp(age / LEAP, 0, 1) : 1;
      if (m === LEAVING && fresh === 1 && !tight[i] && speed[i] >= slowest) { mode[i] = FLYING; since[i] = now; }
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
      v = clamp(v, min(slow, speed[i] + kind.accel * dt), fastest);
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
      sway[i] = sideways;
      // Flapping takes turns with gliding; climbing and speeding up need the wings.
      const swing = sin(now * (1.1 + 1.3 * shares[i & 1023]) + TURN * shares[(i + 777) & 1023]);
      const work = clamp(0.5 + 2.2 * uy[i] + gained * 0.08 + scared, 0, 1.6);
      effort[i] = kind.medium === 'water' ? 2.2 * (v / kind.cruise) - 1.2 : work + (1 - fresh);
      rests[i] = fresh < 1 ? 0 : ease((swing - 1 + 2 * kind.glide - 1.4 * (work - 0.5)) * 2.5);
    }
  }
  function sit(i) {
    const now = clock[0];
    const j = perch[i];
    if (wake[i] <= now && now - wake[i] < dt * 2 && force[i] > 0.2 && !(leave[i] < Infinity)) leave[i] = now + 0.08 * shares[i & 1023];
    if (now >= leave[i]) {
      // The leap itself begins with the next step, from standing and the way the member looks.
      free(i);
      rest[i] = now + 7 + 6 * shares[(i + 5) & 1023];
      return;
    }
    // Settle: level out and hop round to the way the perch looks.
    pitch[i] += (0 - pitch[i]) * min(1, 7 * dt);
    bank[i] += (0 - bank[i]) * min(1, 7 * dt);
    glide[i] += (0 - glide[i]) * min(1, 6 * dt);
    const face = places[j * 4 + 3];
    const most = kind.turn * 0.7 * dt;
    if (face === face && now - since[i] > 0.4 + 1.5 * shares[(i + 3) & 1023]) heading[i] = near(heading[i] + clamp(near(face - heading[i]) * 5 * dt, -most, most));
    const up = asin(clamp(uy[i], -1, 1));
    const level = up - clamp(up, -most, most);
    ux[i] = sin(heading[i]) * cos(level); uy[i] = sin(level); uz[i] = cos(heading[i]) * cos(level);
  }

  const still = (i) => mode[i] === PERCHED || mode[i] === LANDING;

  /**
   * Puts the distance that members i and j need now into `need`, squared. Those
   * on perches sit closer, and get their room back while they leave.
   */
  const need = new Float64Array(1);
  function least(i, j) {
    let r = kind.gap;
    if (still(i) && still(j)) r = 0; // their ways are planned apart
    else if (mode[i] === LEAVING || mode[j] === LEAVING) {
      const now = clock[0];
      let t = 1;
      if (mode[i] === LEAVING) t = min(t, (now - since[i]) / LEAP);
      if (mode[j] === LEAVING) t = min(t, (now - since[j]) / LEAP);
      const sits = min(kind.gap, kind.perchGap * 0.9);
      r = sits + (kind.gap - sits) * ease(t);
    }
    need[0] = r * r;
  }
  /** Hands a member to the world, with the room its body needs. */
  function ask(i) {
    world.p[0] = x[i]; world.p[1] = y[i]; world.p[2] = z[i];
    world.margin[0] = mode[i] === LEAVING ? kind.body * min(1, (clock[0] - since[i]) / (0.8 * LEAP)) : kind.body;
  }
  /** The same for the way since the last step. */
  function askWay(i) {
    ask(i);
    world.v[0] = x[i] - x0[i]; world.v[1] = y[i] - y0[i]; world.v[2] = z[i] - z0[i];
    world.p[0] = x0[i]; world.p[1] = y0[i]; world.p[2] = z0[i];
  }

  /**
   * Last word on places: out of everything solid and out of each other, and
   * nobody further than the longest way of one step. What cannot be solved by
   * moving apart is solved by staying where one was, since that place was free.
   */
  function settle(start = false) {
    const { pairs } = grid;
    let corrected = 0;
    let done = false;
    for (let pass = 0; pass < 12 && !done; pass++) {
      done = true;
      for (let p = 0; p < grid.pairCount; p++) {
        const i = pairs[2 * p];
        const j = pairs[2 * p + 1];
        const dx = x[i] - x[j];
        const dy = onGround ? 0 : y[i] - y[j];
        const dz = z[i] - z[j];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= kind.gap * kind.gap) continue;
        least(i, j);
        if (d2 >= need[0]) continue;
        const d = sqrt(d2) || 1e-9;
        const a = still(i) ? 0 : 1;
        const b = still(j) ? 0 : 1;
        const k = ((sqrt(need[0]) - d) * 1.001 + 1e-7) / d / (a + b);
        // Two at the same place part along x.
        const ex = d2 > 0 ? dx * k : 1e-9 * k;
        x[i] += ex * a; y[i] += dy * k * a; z[i] += dz * k * a;
        x[j] -= ex * b; y[j] -= dy * k * b; z[j] -= dz * k * b;
        corrected++;
        done = false;
      }
      for (let i = 0; i < n; i++) {
        if (still(i)) continue;
        if (!start) {
          const dx = x[i] - x0[i];
          const dy = onGround ? 0 : y[i] - y0[i];
          const dz = z[i] - z0[i];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > reach * reach * (1 + 1e-9)) {
            const k = reach / sqrt(d2);
            x[i] = x0[i] + dx * k; z[i] = z0[i] + dz * k;
            if (!onGround) y[i] = y0[i] + dy * k;
            done = false;
          }
          if (world.count && (thin || mode[i] === LEAVING)) {
            askWay(i);
            if (world.crossed(onGround)) { x[i] = world.out[0]; z[i] = world.out[2]; if (!onGround) y[i] = world.out[1]; }
          }
        }
        ask(i);
        if (world.free(onGround)) { x[i] = world.out[0]; z[i] = world.out[2]; if (!onGround) y[i] = world.out[1]; done = false; }
      }
    }
    if (!done && !start) hold();
    if (onGround && ground) for (let i = 0; i < n; i++) y[i] = ground(x[i], z[i]);
    stats.corrected = corrected;
    return done;
  }

  /** Whoever still is where nobody may be goes back to its last place, and so does everybody now in the way. */
  function hold() {
    const { pairs } = grid;
    let again = false;
    for (let i = 0; i < n; i++) {
      back[i] = tight[i] = 0;
      if (still(i)) continue;
      const dx = x[i] - x0[i];
      const dy = onGround ? 0 : y[i] - y0[i];
      const dz = z[i] - z0[i];
      let bad = dx * dx + dy * dy + dz * dz > reach * reach * (1 + 1e-6);
      if (!bad) { ask(i); bad = !world.clear(onGround); }
      if (!bad && world.count && (thin || mode[i] === LEAVING)) { askWay(i); bad = world.crossed(onGround); }
      if (bad) retreat(i);
    }
    do {
      again = false;
      for (let p = 0; p < grid.pairCount; p++) {
        const i = pairs[2 * p];
        const j = pairs[2 * p + 1];
        const dx = x[i] - x[j];
        const dy = onGround ? 0 : y[i] - y[j];
        const dz = z[i] - z[j];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= kind.gap * kind.gap) continue;
        least(i, j);
        if (d2 >= need[0] - 1e-9) continue;
        let helped = false;
        if (!back[i] && !still(i)) { retreat(i); helped = true; }
        if (!back[j] && !still(j)) { retreat(j); helped = true; }
        // Only somebody on the way down is left to give way.
        if (!helped && mode[i] === LANDING) { abort(i); retreat(i); helped = true; }
        if (!helped && mode[j] === LANDING) { abort(j); retreat(j); helped = true; }
        if (helped) again = true;
        else { tight[i] = mode[i] === LEAVING ? 1 : 0; tight[j] = mode[j] === LEAVING ? 1 : 0; }
      }
    } while (again);
  }
  function retreat(i) {
    back[i] = 1;
    x[i] = x0[i]; y[i] = y0[i]; z[i] = z0[i];
  }

  // ---------------------------------------------------------------- on foot

  /** The next place to walk to: one of the attractors, or somewhere at home. */
  function choose(i) {
    const turn = aim[i] = aim[i] + 1;
    const k = attractors.length ? floor(hash(seed, i, turn, 51) * attractors.length) * 5 : -1;
    const px = k < 0 ? home.position[0] : drawn[k];
    const pz = k < 0 ? home.position[2] : drawn[k + 2];
    const r = (k < 0 ? home.radius : drawn[k + 3]) * sqrt(hash(seed, i, turn, 52));
    const a = hash(seed, i, turn, 53) * TURN;
    world.p[0] = px + r * sin(a); world.p[2] = pz + r * cos(a);
    world.p[1] = ground?.(world.p[0], world.p[2]) ?? 0;
    world.margin[0] = kind.body * 2;
    world.free(true);
    aimX[i] = world.out[0]; aimZ[i] = world.out[2];
  }

  function walk() {
    const { order, X, Z, near: who, far } = grid;
    const { wish, who: one, wall: edge, out: plan } = planner;
    const now = clock[0];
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
      let pace = kind.cruise * (0.82 + 0.36 * shares[i & 1023]);
      if (flyways.length) {
        pull[0] = pull[1] = pull[2] = 0;
        ux[i] = uz[i] = 0;
        follow(i);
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
      // Company: a little of the pace and direction of those who go the same way, and closer to them.
      let mates = 0;
      let meanX = 0; let meanZ = 0; let toX = 0; let toZ = 0;
      for (let k = 0; k < found; k++) {
        const j = order[who[k]];
        if (ax[j] * wantX + az[j] * wantZ <= 0.5 * speed[j] * sqrt(wantX * wantX + wantZ * wantZ) || speed[j] < 0.3) continue;
        mates++;
        meanX += ax[j]; meanZ += az[j];
        const e = sqrt(far[k]);
        if (e > kind.spacing) { toX += (X[who[k]] - px) / e; toZ += (Z[who[k]] - pz) / e; }
      }
      if (mates) {
        wantX += (meanX / mates - wantX) * kind.align + (toX / mates) * kind.cohere;
        wantZ += (meanZ / mates - wantZ) * kind.align + (toZ / mates) * kind.cohere;
      }
      if (world.any && pace > 0) {
        const l = sqrt(wantX * wantX + wantZ * wantZ) || 1e-9;
        world.p[0] = px; world.p[1] = y[i]; world.p[2] = pz;
        world.v[0] = wantX; world.v[1] = 0; world.v[2] = wantZ;
        world.margin[0] = kind.body * 1.6;
        world.look[0] = kind.look * 2;
        world.avoid(true, i);
        const p = world.look[1];
        if (p > 0) {
          const q = min(1, (1.4 * l * p) / (sqrt(world.out[0] ** 2 + world.out[2] ** 2) || 1));
          wantX += world.out[0] * q; wantZ += world.out[2] * q;
          const r = l / (sqrt(wantX * wantX + wantZ * wantZ) || 1);
          wantX *= r; wantZ *= r;
        }
      }
      planner.begin();
      world.p[0] = px; world.p[1] = y[i]; world.p[2] = pz;
      for (let k = 0; k < world.count; k++) {
        world.from(k, true);
        const wall = world.gap[0] - kind.body;
        if (wall > 2.5 || abs(world.normal[1]) > 0.7) continue;
        const l = sqrt(world.normal[0] ** 2 + world.normal[2] ** 2) || 1;
        edge[0] = world.normal[0] / l; edge[1] = world.normal[2] / l; edge[2] = wall; edge[3] = 0.5;
        planner.addWall();
      }
      for (let k = 0; k < found; k++) {
        const q = who[k];
        const j = order[q];
        one[0] = X[q] - px; one[1] = Z[q] - pz;
        one[2] = vx - ax[j]; one[3] = vz - az[j];
        one[4] = vx; one[5] = vz;
        planner.addOther();
      }
      wish[0] = wantX; wish[1] = wantZ; wish[2] = fastest;
      planner.solve();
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
    const now = clock[0] = ++ticks * dt;
    if (loose) draws();
    focus[0] = home.position[0] + 0.55 * home.radius * sin(0.19 * now + TURN * shares[1]) * cos(0.071 * now + TURN * shares[2]);
    focus[2] = home.position[2] + 0.55 * home.radius * cos(0.17 * now + TURN * shares[3]);
    const range = home.height ? (home.height[1] - home.height[0]) * 0.5 : home.radius * 0.3;
    focus[1] = (home.height ? (home.height[0] + home.height[1]) / 2 : home.position[1]) + 0.8 * range * sin(0.27 * now + TURN * shares[4]);
    grid.skip = now < alarmUntil ? -1 : PERCHED;
    grid.build(x, y, z);
    if (onGround) walk();
    else {
      steer();
      fly();
      descend();
      move();
      search();
    }
    settle();
    count();
  }

  function sample(i, out) {
    const t = between[0];
    const a = 1 - t;
    const now = clock[0];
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
  return { state, stats, between, reset, step, sample, startle, land, takeOff };
}
