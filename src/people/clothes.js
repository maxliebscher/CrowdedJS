import { noise2 } from '../random.js';
import { bell, clamp, curve, lerp, mixWeights, shadeOf, smooth } from './skin.js';
import { SIDES } from './figure.js';

// Garments and loads. Each entry draws one piece on a figure from plain data;
// `f` is the figure, `o` the entry of the costume. Pieces are put on from the
// inside out: every layer lies on the surface left by the one before.

const TAU = Math.PI * 2;
const wrapped = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // -PI to PI, 0 in front
const rows = (n) => Array.from({ length: n }, (_, i) => i / (n - 1));

/** `{ paint, region }` for a colour name of the costume. */
function cloth(f, name, k = 1) {
  const { color, tint, region } = f.color(name);
  const c = shadeOf(color, k);
  return { paint: () => c, region: region ?? (tint ? 'tint' : 'plain') };
}

/** Hold of the left hand on something that stands in the palm and leans along `lean`: fingers around its front, thumb outside. */
function upright(f, point, lean) {
  const u = f.arms[2] / 0.186;
  const l = Math.hypot(...lean);
  const palm = lean.map((v) => v / l);
  const raw = [-0.5, 0, 0.87];
  const dot = raw.reduce((sum, v, i) => sum + v * palm[i], 0);
  const flat = raw.map((v, i) => v - palm[i] * dot);
  const along = flat.map((v) => v / Math.hypot(...flat));
  return { target: point.map((v, i) => v - along[i] * 0.073 * u - palm[i] * 0.0155 * u), pole: [0.35, -0.6, -1], hand: { along, palm }, curl: 0 };
}

/** A rounded lump: buttons, sacks, bows, pouches. `n` above 2 makes it squarer. */
function blob(f, { at, size, n = 2, cols = 8, rings = 5, turn = [0, 0, 0], weigh, name = 'lump', dent = null, ...look }) {
  const [ax, ay, az] = turn;
  const rotate = ([x, y, z]) => {
    [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
    [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
    [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
    return [x, y, z];
  };
  const sp = (v) => Math.sign(v) * Math.abs(v) ** (2 / n);
  f.skin.surface({
    name, rows: rows(rings), cols, closed: true, behind: () => at, weigh, ...look,
    at: (s, t) => {
      const a = s * TAU;
      const b = (t - 0.5) * Math.PI;
      let p = [size[0] * sp(Math.cos(b)) * sp(Math.sin(a)), size[1] * sp(Math.sin(b)), size[2] * sp(Math.cos(b)) * sp(Math.cos(a))];
      if (t === 0 || t === 1) p = [0, size[1] * sp(Math.sin(b)), 0];
      if (dent) p = dent(p, a, b);
      return rotate(p).map((v, i) => v + at[i]);
    },
  });
}

/** A round cord, pole or strap along points. `flat` presses it against `behind`. */
function cord(f, { points, radius, cols = 6, weigh, flat = 0, behind = null, name = 'cord', ...look }) {
  const n = points.length;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let side = null;
  const frames = points.map((p, i) => {
    const t = norm(sub(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]));
    if (behind) side = norm(cross(t, norm(sub(p, behind(p)))));
    else {
      const s = side ?? (Math.abs(t[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]);
      const d = s[0] * t[0] + s[1] * t[1] + s[2] * t[2];
      side = norm(s.map((v, k) => v - t[k] * d));
    }
    return [side, norm(cross(side, t))];
  });
  f.skin.surface({
    name, rows: rows(n), cols, closed: true, weigh, ...look,
    at: (s, t) => {
      const i = Math.round(t * (n - 1));
      const [u, v] = frames[i];
      const r = typeof radius === 'function' ? radius(t) : radius;
      const a = (s + 0.5 / cols) * TAU;
      const thick = flat || r;
      return points[i].map((p, k) => p + u[k] * Math.cos(a) * r + v[k] * Math.sin(a) * thick);
    },
  });
}

/** A strip that lies on the trunk along `path(t) = [angle, height]`. */
function band(f, { path, width, count, ease = 0.006, name = 'band', weigh, ...look }) {
  const n = f.n(count, 5);
  const on = (t) => { const [a, r] = path(t); return f.trunk(a, r, ease); };
  const face = (t) => {
    // Out of the body, from the slopes of the trunk around and up.
    const [a, r] = path(t);
    const d = (p, q) => p.map((v, i) => v - q[i]);
    const [u, v] = [d(f.trunk(a + 0.05, r, ease), f.trunk(a - 0.05, r, ease)), d(f.trunk(a, r + 0.006, ease), f.trunk(a, r - 0.006, ease))];
    const n = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]].map((x) => -x);
    const l = Math.hypot(...n) || 1;
    return n.map((x) => x / l);
  };
  f.skin.surface({
    name, rows: rows(n), cols: [0, 0.12, 0.88, 1], ...look, behind: (p) => [0, p[1], -0.01],
    at: (s, t) => {
      const p = on(t);
      const [a, b] = [on(Math.max(0, t - 0.01)), on(Math.min(1, t + 0.01))];
      const d = b.map((v, i) => v - a[i]);
      const l = Math.hypot(...d) || 1;
      const o = face(t);
      // Across the strip: at right angles to its way and to the body.
      const c = [d[1] * o[2] - d[2] * o[1], d[2] * o[0] - d[0] * o[2], d[0] * o[1] - d[1] * o[0]].map((v) => v / l);
      const lift = s === 0 || s === 1 ? -0.006 : 0;
      return p.map((v, i) => v + c[i] * (s - 0.5) * width * f.wide + o[i] * lift);
    },
    weigh: weigh ?? ((s, t) => f.torsoWeights(path(t)[1])),
  });
}

function buttons(f, { points, name = 'metal', size = 0.0085, weigh, out }) {
  if (f.level > 0) return;
  for (const [i, p] of points.entries()) {
    const d = out(p, i);
    const l = Math.hypot(...d);
    const { paint, region } = cloth(f, name);
    blob(f, {
      name: 'button', at: p.map((v, k) => v + (d[k] / l) * 0.002), size: [size, size * 0.5, size], cols: 6, rings: 3, paint, region, weigh: () => weigh(p, i),
      turn: [Math.PI / 2, Math.atan2(d[0], d[2]), 0],
    });
  }
}

/** Points and weights on the trunk for a list of [angle, height]. */
const studs = (f, list, extra) => buttons(f, {
  points: list.map(([a, r]) => f.trunk(a, r, 0.002)), out: (p) => [p[0], 0, p[2]], weigh: (p, i) => f.torsoWeights(list[i][1]), ...extra,
});

// ---------------------------------------------------------------- lower body

function legTube(f, { from, to, ease, count, name, color, cols = 16, wrinkle = 0, inset = 0 }) {
  const look = cloth(f, color);
  for (const [side, k] of SIDES) {
    const weigh = f.legWeights(side);
    const list = rows(f.n(count, 3));
    const hem = inset && f.level < 2 ? [...list, 1.001] : list;
    f.skin.surface({
      name: `${name}${side}`, rows: hem, cols: f.n(cols, 6), closed: true, ...look,
      at: (s, t) => {
        const r = lerp(from, to, Math.min(1, t));
        const a = s * TAU;
        const e = (typeof ease === 'function' ? ease(r, a) : ease) - (t > 1 ? inset : 0);
        const w = wrinkle * Math.sin(r * 95 + 1.7 * Math.sin(a * k + 0.6)) * bell(r - 0.5, 0.055);
        return f.legPoint(side, r + (t > 1 ? 0.012 : 0), a, (e + w) * f.wide);
      },
      weigh: (s, t) => weigh(lerp(from, to, Math.min(1, t))),
    });
  }
}

function seat(f, { color, ease = 0.006, from = 1.05 }) {
  f.skin.surface({
    name: 'seat', rows: rows(f.n(9, 4)), cols: f.n(22, 8), closed: true, ...cloth(f, color), behind: () => [0, f.y(0.92), 0],
    at: (s, t) => {
      const a = s * TAU;
      const r = lerp(from, 0.79, Math.min(1, t / 0.88));
      const p = f.trunk(a, r, ease);
      if (t <= 0.88) return p;
      const k = 1 - (t - 0.88) / 0.12;
      return [p[0] * k, p[1] - 0.012 * (1 - k * k), p[2] * k];
    },
    weigh: (s, t) => {
      const r = lerp(from, 0.79, Math.min(1, t / 0.88));
      const x = Math.sin(s * TAU);
      const leg = { [`${x > 0 ? 'Left' : 'Right'}UpLeg`]: 1 };
      return mixWeights(f.torsoWeights(r), leg, 0.55 * smooth(0.92, 0.80, r) * smooth(0.1, 0.7, Math.abs(x)));
    },
  });
  f.layer(ease, 0.8, 1.0);
}

const pieces = {
  breeches(f, { color = 'breeches' }) {
    seat(f, { color });
    legTube(f, { name: 'breeches', color, from: 0.94, to: 0.44, count: 15, cols: 18, wrinkle: 0.003, inset: 0.008, ease: (r) => lerp(f.level > 1 ? 0.012 : 0.005, 0.013, smooth(0.45, 0.53, r)) });
    if (f.level > 0) return;
    // Knee band with its buckle.
    legTube(f, { name: 'kneeband', color, from: 0.458, to: 0.434, count: 3, cols: 16, inset: 0.006, ease: 0.0085 });
  },

  stockings(f, { color = 'stockings', from = 0.46 }) {
    legTube(f, { name: 'stocking', color, from: f.level > 1 ? from - 0.015 : from, to: 0.06, count: 11, cols: 14, ease: 0.002 });
  },

  trousers(f, { color = 'trousers', hem = 0.15, wide = 0.05 }) {
    seat(f, { color, ease: 0.008 });
    legTube(f, {
      name: 'trousers', color, from: 0.95, to: hem, count: 18, cols: 22, inset: 0.008,
      ease: (r, a) => lerp(wide, 0.012, smooth(hem, 0.86, r)) + 0.006 * smooth(0.8, 0.3, r) * Math.sin(a * 5 + 1.5 * Math.sin(r * 11)) + 0.004 * Math.sin(r * 60 + a * 2) * smooth(0.6, 0.4, r),
    });
  },

  shoes(f, { color = 'shoes', buckle = 'metal' }) {
    const look = cloth(f, color);
    const k = f.foot;
    const last = curve([ // along the foot: half width, height of the upper, height of the sole
      [-0.066, 0.004, 0.052, 0], [-0.060, 0.021, 0.062, 0], [-0.040, 0.031, 0.074, 0], [-0.010, 0.034, 0.082, 0], [0.025, 0.036, 0.080, 0], [0.060, 0.040, 0.064, 0], [0.100, 0.0465, 0.047, 0], [0.135, 0.046, 0.039, 0],
      [0.165, 0.037, 0.034, 0], [0.183, 0.022, 0.028, 0], [0.192, 0.003, 0.017, 0],
    ]);
    const list = f.level > 2 ? [-0.066, 0.06, 0.192] : f.level > 1 ? [-0.066, -0.03, 0.06, 0.13, 0.192] : f.level ? [-0.066, -0.055, -0.01, 0.05, 0.1, 0.15, 0.18, 0.192] : [-0.066, -0.061, -0.046, -0.02, 0.01, 0.04, 0.07, 0.1, 0.125, 0.15, 0.17, 0.184, 0.192];
    list.unshift(-0.0661);
    list.push(0.1921);
    for (const [side, mirror] of SIDES) {
      const x0 = f.joints[`${side}Foot`][1][0];
      f.skin.surface({
        name: `shoe${side}`, rows: list, cols: f.n(14, 6), closed: true, ...look,
        paint: (s, t, p) => shadeOf(f.color(color).color, p[1] < 0.012 ? 0.6 : 1),
        at: (s, t) => {
          if (t < -0.066 || t > 0.192) return [x0 - (t > 0 ? mirror * 0.008 * k : 0), 0.008 * k, t * k];
          const [w, h] = last(t);
          const a = s * TAU;
          const c = Math.cos(a);
          const sn = Math.sin(a);
          const sq = 2 / (c < 0 ? 5 : 2.3);
          const x = Math.sign(sn) * Math.abs(sn) ** sq * w * (c < 0 ? 1.04 : 1);
          const y = h * 0.42 + Math.sign(c) * Math.abs(c) ** sq * h * (c < 0 ? 0.42 : 0.58);
          // A slight inward curve, as feet have.
          return [x0 + (x - mirror * 0.008 * smooth(0.02, 0.17, t)) * k, Math.max(0, y) * k, t * k];
        },
        weigh: (s, t) => mixWeights({ [`${side}Foot`]: 1 }, { [`${side}ToeBase`]: 1 }, smooth(0.09, 0.145, t)),
      });
      if (f.level > 0 || !buckle) continue;
      blob(f, { name: 'buckle', at: [x0, 0.0665 * k, 0.062 * k], size: [0.021 * k, 0.005, 0.016 * k], n: 4, cols: 8, rings: 4, turn: [0.42, 0, 0], ...cloth(f, buckle), weigh: () => ({ [`${side}Foot`]: 1 }) });
      blob(f, { name: 'strap', at: [x0, 0.0675 * k, 0.062 * k], size: [0.013 * k, 0.005, 0.0085 * k], n: 4, cols: 8, rings: 4, turn: [0.42, 0, 0], ...look, weigh: () => ({ [`${side}Foot`]: 1 }) });
    }
  },

  // -------------------------------------------------------------- upper body

  /** Shirt or bodice lining: the bare trunk in linen. */
  shirt(f, { color = 'linen', sleeves = true, ease = 0.006, hem = 1.0, flare = 0 }) {
    const look = cloth(f, color);
    f.skin.surface({
      name: 'shirt', rows: rows(f.n(16, 6)), cols: f.n(26, 8), closed: true, ...look,
      at: (s, t) => { const r = lerp(hem, 1.468, t); return f.trunk(s * TAU, r, ease + flare * smooth(1.08, 0.93, r) + 0.004 * Math.sin(s * TAU * 9 + r * 20) * smooth(1.4, 1.2, r)); },
      weigh: (s, t) => f.torsoWeights(lerp(hem, 1.468, t)),
    });
    f.layer(ease, hem);
    if (sleeves) pieces.sleeves(f, { color, ease: 0.017, cuff: null, gather: 0.004 });
  },

  waistcoat(f, { color = 'waistcoat', metal = 'metal', hem = 0.90, full = false }) {
    const look = cloth(f, color);
    const lower = (a) => hem + 0.035 * bell(a, 0.13) + 0.07 * smooth(0.9, 2, Math.abs(a));
    const ease = (r) => 0.009 + 0.022 * smooth(1.04, 0.9, r);
    // Little more than the part that shows, so that it cannot reach through the coat.
    const reach = full ? Math.PI : [1.1, 0.8, 0.62, 0.36][Math.min(3, f.level)];
    f.skin.surface({
      name: 'waistcoat', rows: [...rows(f.n(17, 5)), 1.001], cols: f.level > 1 ? 5 : f.n(full ? 26 : 17, 7), ...look, behind: (p) => [0, p[1], 0],
      at: (s, t) => {
        const a = (s - 0.5) * 2 * reach;
        const top = f.level > 0 ? 1.43 : lerp(1.43, 1.46, smooth(0.1, 1, Math.abs(a)));
        const r = lerp(top, lower(a), Math.min(1, t));
        return f.trunk(a, r, ease(r) - (t > 1 || (!full && (s === 0 || s === 1)) ? 0.012 : 0));
      },
      weigh: (s, t) => f.torsoWeights(lerp(1.45, lower((s - 0.5) * 2 * reach), Math.min(1, t))),
    });
    f.layers.push((a, r) => ease(r) * smooth(hem - 0.06, hem - 0.01, r) * smooth(1.48, 1.44, r));
    if (metal) studs(f, rows(11).map((t) => [0.012, lerp(1.41, hem + 0.065, t)]), { name: metal, size: 0.0075 });
  },

  sleeves(f, { color = 'coat', ease = 0.012, from = -0.17, to = 1.98, cuff = 'cuff', cuffColor = color, cuffSize = 0.13, cuffWide = 0.024, gather = 0, metal = null, frill = null }) {
    const look = cloth(f, color);
    for (const [side, k] of SIDES) {
      const weigh = f.armWeights(side);
      const wide = (l, a) => ease * (0.75 + 0.35 * smooth(0.0, 0.3, l)) + gather * Math.sin(a * 7) * smooth(0.1, 0.4, l) + 0.0045 * (bell(l - 1.04, 0.13) * Math.sin(l * 46 + Math.cos(a) * 1.8) + 0.5 * smooth(1.2, 1.9, l) * Math.sin(l * 38 + 2 * Math.sin(a + 1)));
      // Few rows far away: they go where the shoulder and the elbow bend.
      const list = f.level > 1 ? [from + 0.05, 0.05, ...(f.level > 2 ? [] : [0.5]), lerp(0, to, 0.52), to] : rows(f.n(20, 5)).map((t) => lerp(from, to, t));
      f.skin.surface({
        name: `sleeve${side}`, rows: [...list, to + 1e-3], cols: f.n(16, 6), closed: true, ...look,
        at: (s, l) => f.armPoint(side, Math.min(l, to), s * TAU * k, (wide(l, s * TAU) - (l > to ? 0.01 : 0)) * f.limb),
        weigh: (s, l) => weigh(Math.min(l, 1.9)), // the hand turns inside the sleeve
      });
      if (cuff && f.level < 3) {
        const start = to - cuffSize / f.base.arm[1] * 0.9;
        const shape = f.level > 1 ? [[start, 0.8], [to, 1]] : [[start + 0.05, 0.1], [start, 0.85], [start + 0.03, 1], [to - 0.06, 1.08], [to - 0.02, 1.02], [to - 0.02, 0.1]];
        f.skin.surface({
          name: `cuff${side}`, rows: rows(shape.length), cols: f.n(16, 6), closed: true, ...cloth(f, cuffColor),
          at: (s, t) => { const [l, e] = shape[Math.round(t * (shape.length - 1))]; return f.armPoint(side, l, s * TAU * k, (ease + cuffWide * e) * f.limb); },
          weigh: (s, t) => weigh(Math.min(1.9, shape[Math.round(t * (shape.length - 1))][0])),
        });
        if (metal) {
          const spots = [-0.5, 0, 0.5].map((a) => f.armPoint(side, start + 0.09, a, (ease + cuffWide) * f.limb));
          buttons(f, { name: metal, points: spots, size: 0.0085, out: () => f.axes[side].out, weigh: () => weigh(start + 0.1) });
        }
      }
      if (frill && f.level < 2) {
        const shape = [[to - 0.07, 0.001], [to + 0.02, 0.006], [to + 0.09, 0.011], [to + 0.16, 0.018]];
        f.skin.surface({
          name: `frill${side}`, rows: rows(4), cols: f.n(20, 8), closed: true, ...cloth(f, frill),
          at: (s, t) => { const [l, e] = shape[Math.round(t * 3)]; return f.armPoint(side, l, s * TAU * k, (e + 0.006 * t * Math.sin(s * TAU * 7)) * f.limb + 0.003); },
          weigh: (s, t) => mixWeights({ [`${side}ForeArm`]: 1 }, { [`${side}Hand`]: 1 }, 0.35 + 0.4 * t),
        });
      }
    }
  },

  /**
   * Coat or jacket: `hem` is the height of the lower edge on the reference
   * figure, `open` the half angle of the front opening from the top down.
   */
  coat(f, {
    color = 'coat', hem = 0.46, flare = 1, ease = 0.014, open = [[hem, 1.0], [0.75, 0.62], [1.0, 0.34], [1.15, 0.27], [1.3, 0.25], [1.42, 0.3], [1.47, 0.42]],
    pleats = 1, collar = 'fall', collarColor = color, cuff = 'cuff', cuffColor = color, cuffSize, facings = null, lining = null, metal = 'metal', pockets = true, frill = null, front = true, vent = true, sleeves = {}, closed = false,
  }) {
    const look = cloth(f, color);
    const long = hem < 0.8;
    const gap = (r) => curveOf(open)(r)[0];
    const flat = curve([ // the skirts, for the reference width
      [0.05, 0.272, 0.240, 0.282, -0.012, 2], [0.40, 0.236, 0.205, 0.244, -0.012, 2], [0.50, 0.226, 0.192, 0.230, -0.012, 2], [0.75, 0.202, 0.156, 0.186, -0.006, 2.05], [0.92, 0.184, 0.128, 0.152, -0.002, 2.1], [1.02, 0.152, 0.111, 0.110, 0.002, 2.2], [1.06, 0.142, 0.106, 0.096, 0.004, 2.2],
    ]);
    const surface = (a, r, extra = 0) => {
      const upper = f.trunk(a, Math.max(r, 0.88), ease + extra);
      if (r > 1.09) return upper;
      const [x, z1, z2, z0, n] = flat(r);
      const w = f.wide;
      const s = Math.sin(a);
      const c = Math.cos(a);
      const side = Math.abs(wrapped(a));
      // Deep folds behind the hips, shallow ones all around.
      const deep = pleats * smooth(1.02, 0.6, r) * (0.018 * bell(side - 2.0, 0.42) * Math.cos((side - 2.0) * 15) + 0.0055 * Math.sin(side * 7 + 1.3 * Math.sign(s) + r * 2));
      const e = (deep + extra) / w;
      const spread = 1 + (flare - 1) * smooth(1.05, hem, r);
      const lower = [Math.sign(s) * Math.abs(s) ** (2 / n) * (x * spread + e) * w, f.y(r), (Math.sign(c) * Math.abs(c) ** (2 / n) * ((c > 0 ? z1 : z2) * spread + e) + z0) * w];
      const t = smooth(1.09, 1.0, r);
      const mixed = lower.map((v, i) => (i === 1 ? v : lerp(upper[i], v, t)));
      // Never inside the waistcoat.
      const under = r > 0.82 ? f.trunk(a, r, ease * 0.6 + extra) : mixed;
      const k = Math.hypot(under[0], under[2]) / (Math.hypot(mixed[0], mixed[2]) || 1);
      return k > 1 ? [mixed[0] * k, mixed[1], mixed[2] * k] : mixed;
    };
    const swings = hem < 0.95;
    if (swings) f.addPanels(surface, hem);
    const weigh = (a, r) => (swings && r < 1.08 ? f.panelWeights(a, r) : f.torsoWeights(r));
    const count = f.n(long ? 27 : 16, long ? 7 : 5);
    const list = rows(count).map((t) => lerp(1.468, hem, t ** 0.92));
    const inner = f.level < 2;
    const middle = f.n(long ? 38 : 30, 9);
    const cols = closed ? middle : [...(inner ? [-1] : []), ...rows(middle), ...(inner ? [2] : [])];
    const angle = (s, r) => { if (closed) return s * TAU; const g = gap(r); return s < 0 ? g + 0.05 : s > 1 ? TAU - g - 0.05 : lerp(g, TAU - g, s); };
    f.skin.surface({
      name: 'coat', rows: inner ? [...list, hem - 1] : list, cols, closed, ...look, behind: (p) => [0, p[1], 0],
      texel: (s, r, p) => [1 - Math.abs(2 * clamp(s) - 1), (p[1] ?? 0) / 0.7],
      at: (s, t) => {
        const r = t < 0 ? hem + 0.012 : t;
        return surface(angle(s, r), r, s < 0 || s > 1 || t < 0 ? -0.009 : 0);
      },
      weigh: (s, t) => { const r = t < 0 ? hem : t; return weigh(angle(s, r), r); },
      paint: (s, r) => (lining && (s < 0 || s > 1) ? shadeOf(f.color(lining).color, 0.9) : look.paint()),
    });
    pieces.sleeves(f, { color, ease: ease * 0.9, cuff, cuffColor, cuffSize, metal: cuff === 'cuff' ? metal : null, frill, ...sleeves });
    const over = (extra) => (a, r) => surface(a, r, extra);
    /** A flat piece sewn onto the coat between two angles and two heights. */
    const patch = ({ name, a0, a1, top, low, n = 6, m = 4, ease: lift = 0.0075, ...rest }) => f.skin.surface({
      name, rows: rows(f.n(n, 3)), cols: rows(m), ...rest, behind: (p) => [0, p[1], 0],
      at: (s, t) => { const r = lerp(top, low, t); return over(s === 0 || s === 1 ? -0.002 : lift)(lerp(a0(r), a1(r), s), r); },
      weigh: (s, t) => { const r = lerp(top, low, t); return weigh(lerp(a0(r), a1(r), s), r); },
    });
    for (const [, k] of SIDES) {
      if (facings && f.level < 3) {
        const w = curve([[1.02, 0.12], [1.1, 0.26], [1.3, 0.42], [1.42, 0.4]]);
        patch({ name: 'lapel', a0: (r) => k * gap(r), a1: (r) => k * (gap(r) + w(r)[0]), top: 1.425, low: 1.04, n: 10, ...cloth(f, facings) });
        if (long) patch({ name: 'turnback', a0: (r) => k * gap(r), a1: (r) => k * (gap(r) + 0.55 * smooth(0.80, hem, r) + 0.01), top: 0.80, low: hem + 0.002, n: 8, ...cloth(f, lining ?? facings) });
      }
      if (front && metal && f.level === 0) {
        const lapel = facings ? 0.33 : 0.055;
        const spots = rows(facings ? 7 : 9).map((t) => lerp(1.40, long ? 0.93 : hem + 0.05, t * (facings ? 0.72 : 1)));
        buttons(f, { name: metal, points: spots.map((r) => surface(k * (gap(r) + lapel), r, 0.004)), out: (p) => [p[0], 0, p[2]], weigh: (p, i) => weigh(k * gap(spots[i]), spots[i]) });
      }
      if (pockets && long && f.level < 2) {
        patch({ name: 'pocket', a0: () => k * 1.0, a1: () => k * 1.62, top: 0.925, low: 0.852, n: 3, m: 6, ease: 0.0105, ...cloth(f, color, 0.86) });
        const spots = [1.1, 1.31, 1.52];
        buttons(f, { name: metal, points: spots.map((a) => surface(k * a, 0.842, 0.003)), out: (p) => [p[0], 0, p[2]], weigh: (p, i) => weigh(k * spots[i], 0.85) });
      }
      if (long && metal && f.level === 0) {
        buttons(f, { name: metal, points: [surface(k * 2.45, 1.04, 0.003)], out: (p) => [p[0], 0, p[2]], weigh: () => weigh(k * 2.45, 1.04) });
      }
    }
    if (vent && long && f.level < 2) patch({ name: 'vent', a0: () => Math.PI - 0.012, a1: () => Math.PI + 0.012, top: 1.0, low: hem + 0.004, n: 10, m: 3, ease: 0.002, ...cloth(f, color, 0.4) });
    f.layers.push((a, r) => (ease + 0.002) * smooth(0.86, 0.92, r) * smooth(1.48, 1.45, r) * (closed ? 1 : smooth(gap(r) - 0.12, gap(r) + 0.02, Math.abs(wrapped(a)))));
    if (!collar || f.level > 2) return;
    const shape = collar === 'stand'
      ? [[1.448, 0.012], [1.475, 0.012], [1.503, 0.013], [1.505, 0.006], [1.475, 0.004]]
      : [[1.452, 0.008], [1.482, 0.0075], [1.503, 0.0095], [1.504, 0.0135], [1.488, 0.0175], [1.465, 0.023], [1.444, 0.029], [1.436, 0.024]];
    const use = f.level > 1 ? shape.filter((_, i) => i % 2 === 0) : shape;
    f.skin.surface({
      name: 'collar', rows: rows(use.length), cols: f.n(22, 6), ...cloth(f, collarColor), behind: (p) => [0, p[1], -0.01],
      at: (s, t) => {
        const [r, e] = use[Math.round(t * (use.length - 1))];
        const g = (collar === 'stand' ? 0.42 : 0.5) - (collar === 'stand' ? 0 : 0.1 * smooth(1.5, 1.44, r));
        const a = lerp(g, TAU - g, s);
        const back = 0.5 - 0.5 * Math.cos(a);
        const p = collarRing(f, a, r - (1 - back) * 0.022 * smooth(1.46, 1.5, r), e);
        return p;
      },
      weigh: (s, t) => f.torsoWeights(lerp(1.455, use[Math.round(t * (use.length - 1))][0], 0.55)),
    });
  },

  /** Closed garment pulled over the head, from a short smock to a long robe, with a belt if it has one. */
  tunic(f, { color = 'tunic', hem = 0.5, flare = 1, ease = 0.014, belt = 'belt', sleeves = {}, pleats = 0.7 }) {
    pieces.coat(f, { color, hem, flare, ease, pleats, closed: true, collar: null, cuff: null, metal: null, pockets: false, front: false, vent: false, sleeves });
    if (!belt || f.level > 2) return;
    band(f, { name: 'belt', path: (t) => [t * TAU, 1.045 - 0.012 * Math.cos(t * TAU)], width: 0.034, count: 28, ease: 0.006, ...cloth(f, belt) });
    if (f.level > 0) return;
    band(f, { name: 'beltend', path: (t) => [0.09, lerp(1.04, 0.86, t)], width: 0.026, count: 7, ease: 0.014, ...cloth(f, belt), weigh: (s, t) => f.panelWeights(0.09, lerp(1.04, 0.86, t)) });
  },

  /** Turned-down linen collar; `wide` 1 reaches the shoulders. */
  fallingband(f, { color = 'linen', wide = 0.6 }) {
    if (f.level > 2) return;
    const shape = [[1.47, 0.004], [1.497, 0.008], [1.500, 0.014], [1.480, 0.020]];
    const n = f.n(8, 4);
    f.skin.surface({
      name: 'fallingband', rows: [...shape.map((_, i) => i), ...rows(n).slice(1).map((t) => 3 + t)], cols: f.n(34, 10), closed: true, ...cloth(f, color), behind: (p) => [0, Math.min(p[1], f.y(1.42)), -0.01],
      at: (s, t) => {
        const a = s * TAU;
        const front = 0.5 + 0.5 * Math.cos(a);
        if (t <= 3) { const [r, e] = shape[t]; return collarRing(f, a, r - 0.018 * front * smooth(1.46, 1.5, r), e); }
        const k = t - 3;
        const [r, e] = shape[3];
        const from = collarRing(f, a, r - 0.009 * front, e);
        const low = lerp(1.452, 1.352, wide) - 0.03 * wide * front;
        const ref = lerp(1.462, low, k);
        const to = f.trunk(a, ref, 0.012 + f.limb * 0.046 * wide * Math.abs(Math.sin(a)) ** 1.6 * smooth(1.468, 1.395, ref) + 0.0015 * Math.sin(a * 12) * k);
        const m = smooth(0, 0.35, k);
        return from.map((v, i) => lerp(v, to[i], m));
      },
      weigh: (s, t) => (t <= 3 ? f.torsoWeights(1.475) : f.torsoWeights(lerp(1.47, lerp(1.452, 1.352, wide), t - 3))),
    });
  },

  /** Boots over the calf; `top` is their height, `wide` how far the top falls open. */
  boots(f, { color = 'boots', top = 0.47, wide = 0.03 }) {
    pieces.shoes(f, { color, buckle: null });
    legTube(f, {
      name: 'boot', color, from: top, to: 0.05, count: 12, cols: 16, wrinkle: 0.002,
      ease: (r, a) => 0.009 + wide * smooth(top - 0.09, top - 0.015, r) + 0.0035 * smooth(0.17, 0.11, r) * Math.sin(r * 160 + a),
    });
  },

  /** Cloak thrown back over the shoulders, open in front and behind the arms. */
  cloak(f, { color = 'cloak', hem = 0.55, collar = true }) {
    const look = cloth(f, color);
    const gap = (r) => lerp(2.02, 1.2, smooth(1.33, 1.44, r));
    const fold = (a, r) => Math.sin(a * 11 + 1.5 * Math.sin(a * 2 + f.seed));
    const list = rows(f.n(20, 5)).map((t) => lerp(1.462, hem, t));
    const cols = f.level > 1 ? f.n(22, 7) : f.n(44, 14);
    const base = f.color(color).color;
    const angle = (s, r) => lerp(gap(r), TAU - gap(r), s);
    f.skin.surface({
      name: 'cloak', rows: list, cols, ...look, behind: (p) => [0, p[1], 0.05],
      paint: (s, r) => shadeOf(base, 1 + 0.1 * fold(angle(s, r), r) * smooth(1.4, 1.1, r)),
      at: (s, r) => {
        const a = angle(s, r);
        const p = f.trunk(a, Math.max(r, 1.12), 0.03 + 0.045 * Math.abs(Math.sin(a)) * bell(r - 1.38, 0.09));
        const drop = smooth(1.35, hem, r);
        const out = 1 + (0.32 * drop + 0.05 * drop * fold(a, r)) * (f.level > 2 ? 0.8 : 1);
        return [p[0] * out, f.y(r), p[2] * out - 0.05 * f.wide * smooth(1.2, 0.8, r)];
      },
      weigh: (s, r) => (f.skirt && r < 1.08 ? f.panelWeights(angle(s, r), Math.max(r, 0.6)) : f.torsoWeights(Math.max(r, 1.0))),
    });
    if (collar && f.level < 2) cord(f, { name: 'cloakcord', points: rows(9).map((t) => f.trunk(lerp(1.1, -1.1, t), 1.415 - 0.02 * Math.sin(Math.PI * t), 0.014)), radius: 0.005, cols: 4, ...cloth(f, color, 0.6), weigh: () => ({ Spine1: 1 }) });
  },

  /** Linen around the neck, with a frill or a loose knot on the chest. */
  cravat(f, { color = 'linen', knot = 'frill', width = 0.046 }) {
    if (f.level > 2) return;
    const look = cloth(f, color);
    const low = 1.462;
    const n = f.level > 0 ? 3 : 7;
    f.skin.surface({
      name: 'cravat', rows: rows(n), cols: f.n(20, 7), closed: true, ...look,
      at: (s, t) => {
        const a = s * TAU;
        const r = lerp(low - 0.004, low + width, t) - 0.012 * (0.5 + 0.5 * Math.cos(a)) * t;
        return collarRing(f, a, r, 0.0045 + 0.0035 * Math.sin(t * Math.PI) + 0.0014 * Math.sin(t * 16 + a));
      },
      weigh: (s, t) => mixWeights({ Spine1: 0.4, Neck: 0.6 }, { Neck: 1 }, t),
    });
    if (!knot || f.level > 1) return;
    const frill = knot === 'frill';
    f.skin.surface({
      name: 'knot', rows: rows(f.n(9, 4)), cols: f.n(13, 5), ...look, behind: (p) => [0, p[1], 0],
      at: (s, t) => {
        const r = lerp(1.468, frill ? 1.30 : 1.365, t);
        const w = frill ? lerp(0.10, 0.27, smooth(0, 0.6, t)) * (1 - 0.35 * smooth(0.7, 1, t)) : lerp(0.10, 0.2, t);
        const fold = (frill ? 0.0085 : 0.006) * smooth(0, 0.3, t) * Math.sin((s - 0.5) * (frill ? 26 : 14) + 2 * t);
        const p = f.trunk((s - 0.5) * 2 * w, r, 0.012 + fold - (Math.abs(s - 0.5) > 0.49 ? 0.012 : 0));
        return [p[0], p[1], p[2] + 0.004 * smooth(0.2, 0, t)];
      },
      weigh: (s, t) => f.torsoWeights(lerp(1.46, frill ? 1.30 : 1.365, t)),
    });
    if (!frill) blob(f, { name: 'knot', at: f.trunk(0, 1.452, 0.012), size: [0.021, 0.014, 0.012], cols: 8, rings: 5, ...look, weigh: () => ({ Spine1: 0.7, Neck: 0.3 }) });
  },

  // -------------------------------------------------------------- gowns

  gown(f, { color = 'gown', skirt = color, hem = 0.10, full = 1, sleeves = 'elbow', frill = 'linen', stomacher = null, folds = 15 }) {
    const look = cloth(f, color);
    const ease = 0.008;
    f.skin.surface({
      name: 'bodice', rows: rows(f.n(16, 5)), cols: f.n(26, 9), closed: true, ...look,
      at: (s, t) => { const a = s * TAU; const top = lerp(1.35, 1.44, smooth(0.3, 1.8, Math.abs(wrapped(a)))); return f.trunk(a, lerp(top, 1.035, t), ease); },
      weigh: (s, t) => { const top = lerp(1.35, 1.44, smooth(0.3, 1.8, Math.abs(wrapped(s * TAU)))); return f.torsoWeights(lerp(top, 1.035, t)); },
    });
    f.layer(ease, 1.03, 1.45);
    // Back seams of the bodice.
    if (f.level === 0) for (const k of [-1, 1]) band(f, { name: 'seam', path: (t) => [Math.PI + k * lerp(0.62, 0.17, t ** 0.7), lerp(1.40, 1.07, t)], width: 0.005, count: 8, ease: 0.001, ...cloth(f, color, 0.6) });
    if (stomacher) band(f, { name: 'stomacher', path: (t) => [0, lerp(1.35, 1.03, t)], width: 0.11, count: 8, ease: 0.003, ...cloth(f, stomacher) });
    pieces.skirt(f, { color: skirt, hem, full, folds });
    pieces.sleeves(f, sleeves === 'elbow'
      ? { color, ease: 0.010, to: 1.22, cuff: 'cuff', cuffSize: 0.05, cuffWide: 0.008, frill: null, metal: null }
      : { color, ease: 0.009, to: 1.96, cuff: null });
    if (sleeves !== 'elbow') return;
    pieces.forearms(f, { from: 1.1 });
    if (frill && f.level < 2) {
      for (const [side, k] of SIDES) {
        const shape = [[1.17, 0.006], [1.26, 0.014], [1.36, 0.020], [1.45, 0.028]];
        f.skin.surface({
          name: `frill${side}`, rows: rows(4), cols: f.n(26, 8), closed: true, ...cloth(f, frill), weigh: () => ({ [`${side}ForeArm`]: 1 }),
          at: (s, t) => { const [l, e] = shape[Math.round(t * 3)]; const a = s * TAU * k; return f.armPoint(side, l + 0.07 * t * Math.max(0, -Math.cos(a)), a, e + 0.007 * t * Math.sin(s * TAU * 9)); },
        });
      }
    }
  },

  forearms(f, { from = 1.1, color = null }) {
    const look = color ? cloth(f, color) : { paint: () => shadeOf(f.look.skin, 1), region: 'plain' };
    for (const [side, k] of SIDES) {
      const weigh = f.armWeights(side);
      f.skin.surface({
        name: `forearm${side}`, rows: rows(f.n(12, 3)), cols: f.n(14, 5), closed: true, ...look,
        at: (s, t) => {
          // Runs into the surface of the hand, so that no edge shows at the wrist.
          const l = lerp(from, 2.05, t);
          const hand = f.wristPoint(side, l, s * TAU * k, -0.0004);
          const mix = smooth(1.5, 1.95, l);
          return f.armPoint(side, l, s * TAU * k).map((v, i) => lerp(v, hand[i], mix));
        },
        weigh: (s, t) => { const l = lerp(from, 2.05, t); return mixWeights(weigh(Math.min(l, 1.8)), { [`${side}Hand`]: 1 }, smooth(1.82, 2, l)); },
      });
    }
  },

  skirt(f, { color = 'skirt', hem = 0.10, full = 1, folds = 15, name = 'skirt', ease = 0 }) {
    const look = cloth(f, color);
    const spread = f.body === 'child' ? 1.12 : 1;
    const shape = curve([ // over petticoats and a hip roll
      [0.05, 0.352, 0.318, 0.358, -0.012], [0.30, 0.322, 0.280, 0.318, -0.012], [0.60, 0.283, 0.232, 0.268, -0.012], [0.85, 0.238, 0.176, 0.215, -0.012], [0.96, 0.203, 0.140, 0.180, -0.010], [1.02, 0.157, 0.110, 0.134, -0.006], [1.065, 0.124, 0.098, 0.090, 0.002],
    ]);
    const seed = f.seed * 7 + 3;
    const wave = (a, r) => {
      const [s, c] = [Math.sin(a), Math.cos(a)];
      const run = a * folds + 1.6 * noise2(seed, 4 + 2.2 * c, 4 + 2.2 * s) + 0.8 * noise2(seed + 1, 3 * r + 2 * c, 2 * s);
      return (Math.sin(run) + 0.25 * Math.sin(2 * run + 1)) * (0.75 + 0.5 * noise2(seed + 2, 3 * c + 9, 3 * s + 9));
    };
    const surface = (a, r, extra = 0, smoothFolds = 1) => {
      const [x, z1, z2, z0] = shape(r);
      const w = f.wide * spread;
      const k = 1 + (full - 1) * smooth(1.05, 0.5, r);
      const s = Math.sin(a);
      const c = Math.cos(a);
      const deep = smoothFolds ? smoothFolds * (0.0045 + 0.0165 * smooth(1.03, 0.35, r)) * wave(a, r) : 0;
      const e = ease + extra + deep;
      return [s * (x * k * w + e), f.y(r), c * ((c > 0 ? z1 : z2) * k * w + e) + z0 * w];
    };
    f.addPanels((a, r) => surface(a, r, 0, 0), hem);
    f.gown = { surface, hem };
    const base = f.color(color).color;
    const list = rows(f.n(20, 5)).map((t) => lerp(1.066, hem, t ** 1.12));
    f.skin.surface({
      name, rows: f.level < 2 ? [...list, -1] : list, cols: f.level > 1 ? f.n(30, 10) : f.n(folds * 5, 20), closed: true, ...look,
      paint: (s, r) => shadeOf(base, 1 + 0.15 * wave(s * TAU, r < 0 ? hem : r) - 0.06),
      texel: (s, r, p) => [1 - Math.abs(2 * s - 1), p[1] / 0.7],
      at: (s, r) => (r < 0 ? surface(s * TAU, hem + 0.012, -0.01) : surface(s * TAU, r, 0, f.level > 1 ? 0.4 : 1)),
      weigh: (s, r) => f.panelWeights(s * TAU, r < 0 ? hem : r),
    });
    // Waistband, so that bodice and skirt meet in a clean line.
    if (f.level < 2) band(f, { name: 'waistband', path: (t) => [t * TAU, 1.058], width: 0.022, count: 26, ease: 0.0055, ...cloth(f, color, 0.8) });
  },

  apron(f, { color = 'apron', hem = 0.24, reach = 0.98 }) {
    const { surface } = f.gown;
    const look = cloth(f, color);
    const base = f.color(color).color;
    const angle = (s, r) => (s - 0.5) * 2 * reach * (1 - 0.18 * smooth(0.95, 1.06, r));
    f.skin.surface({
      name: 'apron', rows: [...rows(f.n(14, 5)).map((t) => lerp(1.058, hem, t)), -1], cols: f.n(40, 9), ...look, behind: (p) => [0, p[1], 0],
      paint: (s, r) => shadeOf(base, 0.96 + 0.07 * Math.sin(s * 46 + 2 * Math.sin(r * 5))),
      texel: (s, r, p) => [s, p[1] / 0.7],
      at: (s, t) => {
        const r = t < 0 ? hem : t;
        const a = angle(s, r);
        const edge = Math.abs(s - 0.5) > 0.499 ? -0.013 : 0;
        const e = 0.018 + 0.014 * smooth(0.95, 0.4, r) + 0.0045 * Math.sin(s * 46 + 2 * Math.sin(r * 5)) * smooth(1.05, 0.8, r);
        return surface(a, r, e + edge - (t < 0 ? 0.012 : 0), f.level > 1 ? 0.4 : 0.8);
      },
      weigh: (s, r) => f.panelWeights(angle(s, r < 0 ? hem : r), r < 0 ? hem : r),
    });
    if (f.level > 1) return;
    band(f, { name: 'apronband', path: (t) => [t * TAU, 1.062], width: 0.028, count: 26, ease: 0.0095, ...look });
    const at = f.trunk(Math.PI, 1.055, 0.014);
    const weigh = () => ({ Hips: 0.4, Spine: 0.6 });
    if (f.level === 0) for (const k of [-1, 1]) {
      blob(f, { name: 'bow', at: [at[0] + 0.030 * k, at[1] + 0.004, at[2]], size: [0.03, 0.017, 0.009], cols: 8, rings: 5, turn: [0, 0, 0.35 * k], ...look, weigh });
      cord(f, { name: 'ribbon', points: rows(5).map((t) => f.gown.surface(Math.PI + k * (0.05 + 0.09 * t), 1.05 - 0.26 * t, 0.012 + 0.006 * Math.sin(t * 3))), radius: 0.011, flat: 0.0025, cols: 4, ...look, behind: (p) => [0, p[1], 0], weigh: () => ({ PanelA4: 0.7, Hips: 0.3 }) });
    }
  },

  /** A folded cloth over shoulders and chest; `size` 1 is a neckerchief, larger ones become a shawl. */
  kerchief(f, { color = 'linen', size = 1, ease = 0.007, knot = true, name = 'kerchief' }) {
    const look = cloth(f, color);
    const cap = f.limb * 0.046 + 0.010;
    const edge = (a) => {
      const b = Math.abs(wrapped(a));
      if (size > 1.2) return lerp(1.12, 1.18, smooth(0, 0.9, b)) - 0.17 * smooth(2.0, Math.PI, b);
      return 1.352 - 0.13 * size * bell(b, 0.42) - 0.13 * size * bell(b - Math.PI, 0.75);
    };
    const top = (a) => lerp(1.432, 1.472, smooth(0.15, 1.3, Math.abs(wrapped(a))));
    const ts = rows(f.n(13, 5));
    const at = (a, t) => {
      const r = lerp(top(a), edge(a), t);
      const s = Math.sin(a);
      const cover = cap * Math.abs(s) ** 1.6 * smooth(1.468, 1.395, r) * (size > 1.2 ? 1.25 : 1);
      const fold = 0.0045 * Math.sin(t * 17 + 2.4 * Math.cos(a)) * Math.min(1, t * 4) + (size > 1.2 ? 0.005 * Math.sin(a * 9 + t * 4) * t : 0);
      const p = f.trunk(a, r, ease + cover + fold);
      // Shoulders slope: the cloth lies on them, not beside them.
      p[1] += 0.02 * Math.abs(s) ** 2 * bell(r - 1.43, 0.03) * f.size;
      return p;
    };
    // The inner edge lies against the neck.
    const tuck = (a, t) => {
      const outer = at(a, 0);
      const span = f.neckPoint(a, 1)[1] - f.neckPoint(a, 0)[1];
      const y = outer[1] + 0.012 * f.size;
      const inner = f.neckPoint(a, (y - f.neckPoint(a, 0)[1]) / span, -0.002);
      return inner.map((v, i) => lerp(outer[i], v, -t) + (i === 1 && t > -1 ? 0.004 : 0));
    };
    f.skin.surface({
      name, rows: f.level < 2 ? [-1, -0.5, ...ts, 1.001] : [-1, ...ts], cols: f.n(34, 9), closed: true, ...look, behind: (p) => [0, Math.min(p[1], f.y(1.36)), 0],
      paint: (s, t) => shadeOf(f.color(color).color, 0.95 + 0.075 * Math.sin(t * 17 + 2.4 * Math.cos(s * TAU)) * clamp(t * 4)),
      at: (s, t) => { if (t < 0) return tuck(s * TAU, t); const p = at(s * TAU, Math.min(1, t)); return t > 1 ? [p[0] * 0.95, p[1] + 0.006, p[2] * 0.95] : p; },
      weigh: (s, t) => {
        const a = s * TAU;
        if (t < 0) return mixWeights(f.torsoWeights(top(a)), f.neckWeights(0.2), -t);
        const r = lerp(top(a), edge(a), Math.min(1, t));
        const x = Math.sin(a);
        const arm = { [`${x > 0 ? 'Left' : 'Right'}Arm`]: 1 };
        return mixWeights(f.torsoWeights(r), arm, 0.55 * smooth(0.75, 1, Math.abs(x)) * smooth(1.43, 1.33, r) + (size > 1.2 ? 0.2 * smooth(0.8, 1, Math.abs(x)) * smooth(1.3, 1.2, r) : 0));
      },
    });
    const hem = edge(0);
    f.layers.push((a, r) => (ease + 0.004) * smooth(hem, hem + 0.03, r) * bell(wrapped(a), 0.6));
    if (!knot || f.level > 1) return;
    // The ends cross over the chest.
    for (const k of [1, -1]) band(f, { name: 'fold', path: (t) => [k * lerp(0.95, -0.12, t), lerp(1.415, hem + 0.012, t)], width: 0.05 * (size > 1.2 ? 1.3 : 1), count: 9, ease: k > 0 ? 0.007 : 0.004, ...cloth(f, color, 0.97) });
  },

  shawl(f, { color = 'shawl' }) {
    pieces.kerchief(f, { color, size: 2, ease: 0.014, name: 'shawl', knot: false });
  },

  // -------------------------------------------------------------- hair and hats

  hair(f, { color = 'hair', style = 'queue', volume = 1, ribbon = 'ribbon' }) {
    const base = f.color(color).color;
    const look = { region: 'hair', paint: (s, t) => shadeOf(base, 0.92 + 0.1 * Math.sin(s * 40)) };
    const shaven = style === 'tonsure'; // a ring of short hair round a bare crown
    const loose = style === 'loose' || style === 'short' || shaven;
    const up = style === 'up';
    const edge = (a) => {
      const b = Math.abs(wrapped(a));
      // Pinned up hair is parted in the middle and sweeps over the temples.
      const temple = up ? lerp(0.176, 0.112, smooth(-0.1, 1.15, b)) : lerp(shaven ? 0.160 : 0.178, 0.118, smooth(0.35, 1.05, b));
      const ear = lerp(temple, up ? 0.075 : loose ? 0.052 : 0.082, smooth(1.0, 1.45, b));
      return lerp(ear, style === 'loose' ? -0.028 : up ? 0.045 : 0.012, smooth(1.55, 2.2, b)) + 0.004 * Math.sin(b * 13);
    };
    const lift = (a, t, h) => {
      const b = Math.abs(wrapped(a));
      const body = (0.012 + (up ? 0.003 : 0.002) * smooth(2.4, 0.4, b)) * volume;
      const flat = f.covered ? lerp(1, 0.12, smooth(0.118, 0.142, h)) : 1;
      const strands = 0.0016 * Math.sin(a * 23 + 5 * t) + 0.0012 * Math.sin(a * 41 - 3 * t);
      const off = (body + strands + 0.004 * smooth(1.8, 2.8, b)) * flat * smooth(1.02, 0.86, t) - 0.0025 * smooth(0.95, 1, t) + (loose ? 0.008 * smooth(0.09, 0.02, h) : 0);
      return shaven ? lerp(off, -0.014, smooth(0.010, 0.022, h - Math.max(0.156, edge(a) + 0.018))) : off;
    };
    f.shell({ name: 'hair', edge, lift, rows: f.n(12, 4), cols: f.n(34, 8), ...look });
    if (f.level > 1) return;
    const head = () => ({ Head: 1 });
    if (style === 'wig') {
      for (const [, k] of SIDES) {
        for (const [y, r] of [[0.096, 0.0125], [0.069, 0.0115]]) {
          blob(f, { name: 'curl', at: f.fromHead([0.082 * k, y, -0.006]), size: [r, 0.034, r], n: 2.6, cols: 8, rings: 5, turn: [Math.PI / 2, 0.1 * k, 0], ...look, weigh: head });
        }
      }
    }
    if (style === 'queue' || style === 'wig') {
      const from = f.fromHead([0, 0.012, -0.066]);
      const nape = f.trunk(Math.PI, 1.44, 0.024);
      const end = f.trunk(Math.PI, 1.27, 0.022);
      const points = rows(7).map((t) => (t < 0.35 ? from.map((v, i) => lerp(v, nape[i], t / 0.35)) : nape.map((v, i) => lerp(v, end[i], (t - 0.35) / 0.65))));
      f.skin.surface({
        name: 'queue', rows: rows(7), cols: f.n(8, 5), closed: true, ...look,
        at: (s, t) => {
          const p = points[Math.round(t * 6)];
          const r = lerp(0.02, 0.011, t) * (t > 0.98 ? 0.2 : 1) * f.headScale;
          return [p[0] + Math.sin(s * TAU) * r, p[1], p[2] - 0.004 + Math.cos(s * TAU) * r];
        },
        weigh: (s, t) => mixWeights({ Head: 1 }, { Spine1: 1 }, smooth(0.05, 0.5, t)),
      });
      const bow = points[2];
      if (f.level === 0) for (const k of [-1, 1]) blob(f, { name: 'bow', at: [bow[0] + 0.026 * k, bow[1], bow[2] - 0.016], size: [0.026, 0.016, 0.007], cols: 8, rings: 5, turn: [0, 0, 0.25 * k], ...cloth(f, ribbon), weigh: () => ({ Neck: 0.4, Spine1: 0.6 }) });
    }
    if (up && !f.veiled) blob(f, { name: 'bun', at: f.fromHead([0, 0.15, -0.095]), size: [0.05, 0.045, 0.035], cols: 10, rings: 6, ...look, weigh: head });
  },

  beard(f, { color = 'hair' }) {
    const base = f.color(color).color;
    f.skin.surface({
      name: 'beard', rows: rows(f.n(7, 3)), cols: f.n(17, 5), region: 'hair', paint: () => shadeOf(base, 0.9), behind: () => f.fromHead([0, 0.05, 0]), weigh: () => ({ Head: 1 }),
      at: (s, t) => { const a = (s - 0.5) * 3; const h = lerp(lerp(0.037, 0.085, smooth(0.35, 1.2, Math.abs(a))), -0.012, t); return f.headPoint(a, h, 0.010 * Math.sin(Math.PI * lerp(0.05, 0.9, t)) - (s === 0 || s === 1 ? 0.004 : 0)); },
    });
  },

  /**
   * Hat with a brim. `turn` folds the brim up: `sides` of 3 makes a tricorne,
   * `up` is the angle of the folded sides, `flat` that of the points between them.
   */
  hat(f, { color = 'hat', crown = 0.085, top = 0.88, round = 0.5, brim = 0.07, sides = 0, up = 1.35, flat = 0.1, wave = 0, trim = null, tilt = [-0.06, 0], sit = 0.151, ribbon = null, ease = 0.014 }) {
    const look = cloth(f, color);
    const ring = (a, grow = 0) => {
      const p = [Math.sin(a) * (0.0755 + ease + grow), 0, (Math.cos(a) > 0 ? 0.0905 : 0.0985) * Math.cos(a) * (1 + (ease + grow) / 0.095)];
      return p;
    };
    const place = ([x, y, z]) => {
      const c = Math.cos(tilt[0]);
      const s = Math.sin(tilt[0]);
      const c2 = Math.cos(tilt[1]);
      const s2 = Math.sin(tilt[1]);
      [y, z] = [y * c - z * s, y * s + z * c];
      [x, y] = [x * c2 - y * s2, x * s2 + y * c2];
      return f.fromHead([x, y + sit, z]);
    };
    const weigh = () => ({ Head: 1 });
    const cols = f.n(sides ? 52 : 40, sides ? 12 : 10);
    const dome = f.level > 2 ? [0, 1, 2] : f.level > 1 ? [0, 0.7, 1.35, 2] : [0, 0.5, 0.85, 1, 1.18, 1.5, 2];
    f.skin.surface({
      name: 'crown', rows: dome, cols: Math.round(cols * 0.6), closed: true, ...look, weigh, behind: () => place([0, 0.02, 0]),
      at: (s, t) => {
        const a = s * TAU;
        // 0 to 1 up the wall, 1 to 2 over the top.
        const k = t <= 1 ? lerp(1, top, t) : top * (1 - (t - 1) ** 1.5);
        const h = t <= 1 ? crown * t * (1 - 0.35 * round) : crown * (1 - 0.35 * round * (1 - (t - 1)) ** 2 * 1);
        const p = ring(a);
        return place([p[0] * k, h - 0.006, p[2] * k]);
      },
    });
    if (brim) {
      const outRows = f.level > 1 ? [0, 0.5, 1] : [0, 0.18, 0.42, 0.75, 1];
      // Under side and upper side in one sheet, joined at the edge.
      const list = f.level > 1 ? outRows : [...outRows, 2];
      const point = (a, t) => {
        const p = ring(a);
        const l = Math.hypot(p[0], p[2]);
        const d = [p[0] / l, p[2] / l];
        const fold = sides ? 0.5 - 0.5 * Math.cos(sides * a) : 0;
        const width = brim * (1 + (sides ? 0.16 * (1 - fold) : 0) + 0.05 * wave * Math.sin(2 * a + 1));
        const angle = sides ? lerp(flat, up, smooth(0.05, 0.62, fold)) : flat + wave * (0.16 * Math.sin(2 * a + 0.6) + 0.1 * Math.sin(3 * a));
        // The brim bends up from the crown in a curve.
        let x = 0;
        let y = 0;
        const steps = 6;
        for (let i = 0; i < steps; i++) {
          const v = ((i + 0.5) / steps) * t;
          const b = angle * smooth(0, sides ? 0.42 : 0.7, v);
          x += Math.cos(b) * width * t / steps;
          y += Math.sin(b) * width * t / steps;
        }
        return place([p[0] + d[0] * x, y, p[2] + d[1] * x]);
      };
      f.skin.surface({
        name: 'brim', rows: list, cols, closed: true, ...look, weigh, behind: (p) => [p[0], p[1] + 1, p[2]],
        at: (s, t) => { if (t <= 1) return point(s * TAU, t); const p = point(s * TAU, 0.97); return [p[0], p[1] + 0.004, p[2]]; },
      });
      if (trim && f.level < 2) {
        f.skin.surface({
          name: 'lace', rows: [0, 0.4, 0.8, 1], cols, closed: true, ...cloth(f, trim), weigh, behind: (p) => [p[0], p[1] + 1, p[2]],
          at: (s, t) => {
            // A band wrapped around the edge.
            const a = s * TAU;
            const e = point(a, 1);
            const i = point(a, 0.86);
            const c = f.fromHead([0, sit + 0.03, 0]);
            const o = [e[0] - c[0], 0, e[2] - c[2]];
            const l = Math.hypot(...o);
            const edge = e.map((v, k) => v + (e[k] - i[k]) * 0.06);
            if (t === 0) return i.map((v, k) => v + (o[k] / l) * 0.0035 - (k === 1 ? 0.002 : 0));
            if (t === 1) return i.map((v, k) => v - (o[k] / l) * 0.0035 + (k === 1 ? 0.003 : 0));
            return edge.map((v, k) => v + (t < 0.5 ? 1 : -1) * (o[k] / l) * 0.002);
          },
        });
      }
    }
    if (ribbon && f.level < 2) {
      f.skin.surface({
        name: 'hatband', rows: [0, 0.2, 0.8, 1], cols: Math.round(cols * 0.6) + 2, closed: true, ...cloth(f, ribbon), weigh, behind: () => place([0, 0.02, 0]),
        at: (s, t) => { const p = ring(s * TAU, t === 0 || t === 1 ? 0 : 0.0025); const h = lerp(0.002, 0.024, t); const k = lerp(1, top, h / crown); return place([p[0] * k, h, p[2] * k]); },
      });
    }
  },

  /** Knitted or felt cap without a brim; `slouch` lets the top fall back. */
  cap(f, { color = 'hat', slouch = 0.034, roll = true }) {
    const look = cloth(f, color);
    const edge = (a) => lerp(0.158, 0.098, smooth(0.4, 2.4, Math.abs(wrapped(a))));
    f.shell({
      name: 'cap', edge, rows: f.n(11, 4), cols: f.n(26, 8), ...look,
      lift: (a, t) => 0.018 + slouch * (1 - t) ** 1.3 * (1 - 0.7 * Math.cos(a) * smooth(0, 0.5, t)) + 0.0015 * Math.sin(a * 11 + t * 9),
    });
    if (!roll || f.level > 1) return;
    f.skin.surface({
      name: 'roll', rows: rows(5), cols: f.n(26, 8), closed: true, ...cloth(f, color, 0.85), weigh: () => ({ Head: 1 }), behind: () => f.fromHead([0, 0.12, 0]),
      at: (s, t) => { const a = s * TAU; return f.headPoint(a, edge(a) - 0.006 + 0.03 * t, 0.017 + 0.0095 * Math.sin(Math.PI * t), false); },
    });
  },

  /** Hood with a cape over the shoulders. `up` false leaves it lying in the neck; `tail` is the length of its tip. */
  hood(f, { color = 'hood', up = true, tail = 0.28, size = 0.8, tight = false }) {
    pieces.kerchief(f, { color, size, knot: false, name: 'hoodcape', ease: 0.012 });
    const look = cloth(f, color);
    const head = (t) => mixWeights({ Head: 1 }, { Neck: 0.6, Spine1: 0.4 }, t);
    if (!up) {
      f.skin.surface({
        name: 'hoodroll', rows: rows(f.n(7, 3)), cols: f.n(22, 7), closed: true, ...look, weigh: () => ({ Neck: 0.5, Spine1: 0.5 }), behind: (p) => [0, p[1], -0.01],
        at: (s, t) => { const a = s * TAU; const back = 0.5 - 0.5 * Math.cos(a); return collarRing(f, a, 1.452 + (0.03 + 0.022 * back) * t, 0.012 + (0.016 + 0.03 * back) * Math.sin(Math.PI * t) + 0.002 * Math.sin(a * 7)); },
      });
      return;
    }
    const edge = (a) => { const b = Math.abs(wrapped(a)); return lerp(lerp(0.188, 0.045, smooth(0.35, 1.0, b)), -0.03, smooth(0.95, 1.5, b)); };
    f.shell({
      name: 'hood', edge, rows: f.n(16, 5), cols: f.n(32, 9), ...look,
      weigh: (s, t) => head(0.55 * smooth(0.75, 1, t) * smooth(0.5, -0.6, Math.cos(s * TAU))),
      lift: (a, t, h) => (tight ? lerp(0.021, 0.004, smooth(0.10, 0.15, h)) : 0.021 + 0.012 * smooth(0.6, 0.1, t) * (1 - Math.cos(a))) + 0.022 * smooth(0.06, -0.03, h) + 0.0018 * Math.sin(a * 9 + t * 8),
    });
    // The edge around the face turns outwards.
    if (f.level < 2) {
      f.skin.surface({
        name: 'hoodedge', rows: rows(4), cols: f.n(34, 10), closed: true, ...cloth(f, color, 0.82), weigh: () => ({ Head: 1 }), behind: () => f.fromHead([0, 0.1, 0]),
        at: (s, t) => { const a = s * TAU; return f.headPoint(a, edge(a) + 0.014 * t, (tight ? 0.004 + 0.016 * smooth(0.15, 0.10, edge(a)) : 0.020) + 0.010 * Math.sin(Math.PI * t) + 0.022 * smooth(0.06, -0.03, edge(a)), false); },
      });
    }
    if (!tail || f.level > 1) return;
    const from = f.fromHead([0, 0.185, -0.105]);
    const points = rows(7).map((t) => [from[0] + 0.012 * Math.sin(t * 4), from[1] - tail * t ** 1.4, from[2] - 0.035 * Math.sin(Math.min(1, t * 2.4) * Math.PI / 2) - 0.012 * t]);
    cord(f, { name: 'hoodtail', points, radius: (t) => lerp(0.024, 0.007, t), cols: 6, ...look, weigh: (s, t) => head(0.5 * t) });
  },

  /** Cloth over the head that falls on the shoulders behind; `length` is measured down from the chin. */
  veil(f, { color = 'linen', length = 0.10, brow = 0.178 }) {
    const look = cloth(f, color);
    const edge = (a) => { const b = Math.abs(wrapped(a)); return lerp(lerp(brow, 0.05, smooth(0.35, 1.15, b)), -length, smooth(0.95, 1.55, b)); };
    f.shell({
      name: 'veil', edge, rows: f.n(16, 5), cols: f.n(38, 9), ...look,
      weigh: (s, t) => mixWeights({ Head: 1 }, { Neck: 0.4, Spine1: 0.6 }, 0.5 * smooth(0.7, 1, t) * smooth(0.4, -0.5, Math.cos(s * TAU))),
      lift: (a, t, h) => 0.021 + 0.05 * smooth(0.07, -length, h) + (0.002 + 0.007 * smooth(0.08, -0.05, h)) * Math.sin(a * 13 + 1.2 * Math.sin(a * 3)),
    });
  },

  /** Plume on a hat, lying back over the brim on the left. */
  plume(f, { color = 'plume', length = 0.26, at = [0.075, 0.18, 0.03] }) {
    if (f.level > 2) return;
    const look = cloth(f, color);
    const n = f.n(12, 5);
    f.skin.surface({
      name: 'plume', rows: rows(n), cols: f.n(9, 5), closed: true, ...look, weigh: () => ({ Head: 1 }), behind: (p) => [p[0] * 0.9, p[1] - 0.02, p[2]],
      at: (s, t) => {
        const a = s * TAU;
        const wide = 0.034 * Math.sin(Math.PI * clamp(0.08 + 0.92 * t)) ** 0.6 * (1 - 0.3 * t) + 0.003 * Math.sin(t * 40);
        const curl = 0.05 * Math.sin(t * Math.PI * 0.9) - 0.05 * t * t;
        return f.fromHead([at[0] + 0.02 * t + Math.cos(a) * 0.010, at[1] + 0.012 + curl + Math.sin(a) * wide * 0.8, at[2] - length * t]);
      },
    });
  },

  /** White linen cap with a frill around the face. */
  mobcap(f, { color = 'linen', puff = 0.03, frill = 0.014, ribbon = null, ears = 0.076 }) {
    const look = cloth(f, color);
    const edge = (a) => { const b = Math.abs(wrapped(a)); return lerp(lerp(0.195, ears, smooth(0.3, 1.5, b)), 0.048, smooth(1.7, 2.5, b)); };
    f.shell({
      name: 'mobcap', edge, rows: f.n(12, 4), cols: f.n(40, 9), ...look,
      lift: (a, t) => 0.019 + puff * smooth(0.98, 0.45, t) * (1 - 0.5 * Math.cos(a) * smooth(0, 0.5, t)) + 0.0022 * Math.sin(a * 16) * smooth(0.2, 0.9, t),
    });
    if (f.level < 2) {
      f.skin.surface({
        name: 'capfrill', rows: rows(4), cols: f.n(56, 12), closed: true, ...look, weigh: () => ({ Head: 1 }), behind: () => f.fromHead([0, 0.12, -0.02]),
        at: (s, t) => {
          const a = s * TAU;
          const front = smooth(-0.55, 0.3, Math.cos(a));
          const e = edge(a);
          const wave = Math.sin(s * TAU * 11);
          const p = f.headPoint(a, e + 0.008 - 0.010 * t * front - 0.010 * t, 0.019 + (0.4 + 0.6 * front) * frill * t + 0.0045 * wave * t, false);
          return p;
        },
      });
    }
    if (ribbon && f.level < 2) {
      f.skin.surface({
        name: 'capribbon', rows: rows(4), cols: f.n(34, 9), closed: true, ...cloth(f, ribbon), weigh: () => ({ Head: 1 }), behind: () => f.fromHead([0, 0.12, 0]),
        at: (s, t) => { const a = s * TAU; return f.headPoint(a, edge(a) + (0.007 + 0.02 * t) * (1 - 0.45 * smooth(0.165, 0.195, edge(a))), 0.0195 + (t > 0.2 && t < 0.8 ? 0.006 : 0.001) + puff * 0.25 * t, false); },
      });
    }
  },

  // -------------------------------------------------------------- equipment and loads

  /** Two belts crossed over the chest with a cartridge pouch on the right hip and a short sword on the left. */
  crossbelts(f, { color = 'belt', pouch = 'pouch', plate = 'metal' }) {
    const look = cloth(f, color);
    const loop = (k) => (t) => {
      // Over one shoulder, across the chest to the other hip and back over the shoulder blades.
      const u = clamp((t - 0.1) / 0.8);
      const a = t < 0.1 ? lerp(1.55, 0.62, t / 0.1) : t > 0.9 ? lerp(-3.75, -4.73, (t - 0.9) / 0.1) : lerp(0.62, -3.75, u);
      const low = 1 - Math.abs(2 * u - 1);
      return [k * a, lerp(1.40, 1.0, smooth(0, 1, low)) + 0.028 * smooth(0.1, 0, Math.min(t, 1 - t))];
    };
    const list = { width: 0.052, count: 34 };
    band(f, { name: 'belt', path: loop(1), ease: 0.014, ...list, ...look });
    band(f, { name: 'belt', path: loop(-1), ease: 0.018, ...list, ...look });
    if (f.level > 2) return;
    const hip = f.trunk(-2.0, 0.99, 0.045);
    blob(f, { name: 'pouch', at: hip, size: [0.085, 0.062, 0.032], n: 5, cols: 14, rings: 6, turn: [0, -2.0, 0], ...cloth(f, pouch), weigh: () => ({ Hips: 0.7, Spine: 0.3 }) });
    if (f.level === 0) {
      blob(f, { name: 'plate', at: f.trunk(0, 1.245, 0.019), size: [0.02, 0.024, 0.005], n: 4, cols: 8, rings: 5, ...cloth(f, plate), weigh: () => f.torsoWeights(1.245) });
    }
  },

  /** Carried upright on the left shoulder, the butt in the hand. */
  musket(f, { wood = 'wood', iron = 'iron', bayonet = false }) {
    const w = f.wide;
    const s = f.size;
    const butt = [0.232 * w, f.y(0.99), 0.105 * w];
    const lean = [-0.035, 1, -0.13];
    const l = Math.hypot(...lean);
    const at = (d, x = 0, z = 0) => [butt[0] + lean[0] / l * d * s + x, butt[1] + d * s / l, butt[2] + lean[2] / l * d * s + z];
    const weigh = () => ({ Spine1: 1 });
    const stock = curve([[0, 0.026, 0], [0.02, 0.03, 0], [0.12, 0.024, 0.004], [0.24, 0.016, 0.012], [0.34, 0.021, 0.004], [0.5, 0.0165, 0], [1.14, 0.0125, 0]]);
    const steps = f.level > 1 ? [0, 0.24, 0.5, 1.14] : [0, 0.02, 0.07, 0.12, 0.18, 0.24, 0.29, 0.34, 0.42, 0.5, 0.8, 1.1, 1.14];
    f.skin.surface({
      name: 'stock', rows: steps, cols: f.n(8, 5), closed: true, ...cloth(f, wood), weigh,
      at: (a, d) => { const [r, z] = stock(d); return at(d, Math.sin(a * TAU) * Math.min(r, 0.017) * 0.85, Math.cos(a * TAU) * r + z); },
    });
    f.skin.surface({
      name: 'barrel', rows: [0.36, 1.42, 1.421], cols: f.n(7, 4), closed: true, ...cloth(f, iron), weigh, behind: (p) => at((p[1] - butt[1]) / s, 0, 0.016),
      at: (a, d) => at(Math.min(d, 1.42), Math.sin(a * TAU) * (d > 1.42 ? 0.004 : 0.009), 0.017 + Math.cos(a * TAU) * (d > 1.42 ? 0.004 : 0.009)),
    });
    if (f.level < 2) blob(f, { name: 'lock', at: at(0.33, 0.018, 0.012), size: [0.008, 0.045, 0.016], n: 3, cols: 7, rings: 5, ...cloth(f, iron), weigh });
    if (bayonet) cord(f, { name: 'bayonet', points: rows(4).map((t) => at(1.38 + 0.42 * t, 0.012, 0.017)), radius: (t) => lerp(0.008, 0.002, t), cols: 4, ...cloth(f, iron), weigh });
    f.hold.left = upright(f, butt, lean);
  },

  /** Shaft weapon carried upright on the left shoulder. `head` is spear, halberd or pike. */
  polearm(f, { wood = 'wood', iron = 'iron', head = 'halberd', length = 2.2 }) {
    const [w, s] = [f.wide, f.size];
    const hand = [0.232 * w, f.y(0.99), 0.105 * w];
    const lean = [-0.02, 1, -0.10];
    const l = Math.hypot(...lean);
    const low = -0.55;
    const high = low + length;
    const at = (d, x = 0, z = 0) => [hand[0] + (lean[0] / l) * d * s + x, hand[1] + (d * s) / l, hand[2] + (lean[2] / l) * d * s + z];
    const weigh = () => ({ Spine1: 1 });
    f.skin.surface({
      name: 'shaft', rows: f.level > 1 ? [low, high] : [low, low + 0.01, 0, high * 0.5, high], cols: f.n(7, 4), closed: true, ...cloth(f, wood), weigh, behind: (p) => at((p[1] - hand[1]) / s),
      at: (a, d) => at(d, Math.sin(a * TAU) * 0.0145, Math.cos(a * TAU) * 0.0145),
    });
    const look = cloth(f, iron);
    const tip = { spear: 0.22, halberd: 0.34, pike: 0.16 }[head] ?? 0.22;
    const blade = curve([[0, 0.016, 0.016], [0.25, 0.013, 0.013], [0.4, head === 'spear' ? 0.034 : 0.014, 0.006], [1, 0.001, 0.001]]);
    f.skin.surface({
      name: 'point', rows: f.level > 1 ? [-0.15, 0.4, 1] : [-0.3, 0, 0.25, 0.4, 0.7, 1], cols: f.n(8, 4), closed: true, ...look, weigh, behind: (p) => at((p[1] - hand[1]) / s),
      at: (a, t) => { const [z, x] = blade(clamp(t)); return at(high + t * tip, Math.sin(a * TAU) * x * 1.1, Math.cos(a * TAU) * z * 1.1); },
    });
    if (head === 'halberd' && f.level < 3) {
      const plate = (name, z0, z1, h0, h1) => f.skin.surface({
        name, rows: [0, 0.5, 1], cols: 8, closed: true, ...look, weigh, behind: () => at(high, 0, (z0 + z1) / 2),
        at: (a, t) => { const c = Math.cos(a * TAU); const k = c > 0 ? 1 : 0; const h = lerp(h0, h1, k); return at(high - 0.02 + (t - 0.5) * h * Math.max(0.12, Math.abs(c)) + 0.02 * k, Math.sin(a * TAU) * 0.006, lerp((z0 + z1) / 2, k ? z1 : z0, Math.abs(c))); },
      });
      plate('axe', 0.008, 0.15, 0.10, 0.24);
      plate('hook', -0.008, -0.12, 0.08, 0.015);
    }
    f.hold.left = upright(f, hand, lean);
  },

  /** Crossbow carried on the left shoulder, unspanned: the end of the stock in the hand, the bow upright beside the head. A quiver hangs at the right hip. */
  crossbow(f, { wood = 'wood', iron = 'iron', string = 'linen', pouch = 'pouch', quiver = true }) {
    const [w, s] = [f.wide, f.size];
    const butt = [0.232 * w, f.y(0.99), 0.105 * w];
    const lean = [0.05, 1, -0.24];
    const l = Math.hypot(...lean);
    // `d` along the stock, `z` along the bow, `x` away from the head.
    const at = (d, x = 0, z = 0) => [butt[0] + (lean[0] / l) * d * s + x * s, butt[1] + ((d + 0.24 * z) * s) / l, butt[2] + (lean[2] / l) * d * s + (z * s) / l];
    const weigh = () => ({ Spine1: 1 });
    const stock = curve([[0, 0.014, 0.020], [0.05, 0.014, 0.021], [0.3, 0.018, 0.026], [0.55, 0.019, 0.024], [0.8, 0.017, 0.022]]);
    f.skin.surface({
      name: 'tiller', rows: f.level > 1 ? [0, 0.4, 0.8] : [0, 0.05, 0.2, 0.3, 0.45, 0.6, 0.79, 0.8], cols: f.n(8, 4), closed: true, ...cloth(f, wood), weigh, behind: (p) => at((p[1] - butt[1]) / s),
      at: (a, d) => { const [x, z] = stock(d); return at(d, Math.sin(a * TAU) * z, Math.cos(a * TAU) * x); },
    });
    const bend = (t) => { const u = 2 * t - 1; return [0.755 - 0.10 * u * u, 0.026, 0.34 * u]; };
    cord(f, { name: 'prod', points: rows(f.n(13, 5)).map((t) => at(...bend(t))), radius: (t) => lerp(0.017, 0.009, Math.abs(2 * t - 1)), flat: 0.007, cols: f.n(6, 4), ...cloth(f, iron), weigh });
    if (f.level < 3) {
      cord(f, { name: 'bowstring', points: [at(...bend(0)), at(0.60, 0.03, 0), at(...bend(1))], radius: 0.0032, cols: 4, ...cloth(f, string), weigh });
      cord(f, { name: 'stirrup', points: rows(f.n(9, 5)).map((t) => at(0.78 + 0.13 * Math.sin(Math.PI * t), 0.01, -0.05 * Math.cos(Math.PI * t))), radius: 0.006, cols: f.n(6, 4), ...cloth(f, iron), weigh });
    }
    if (f.level < 2) {
      blob(f, { name: 'nut', at: at(0.46, 0.026, 0), size: [0.012, 0.014, 0.012], cols: 7, rings: 5, ...cloth(f, string), weigh });
      cord(f, { name: 'trigger', points: rows(5).map((t) => at(0.44 - 0.27 * t, -0.03 - 0.028 * Math.sin(Math.PI * Math.min(1, t * 1.2)), 0)), radius: 0.005, cols: 5, ...cloth(f, iron), weigh });
    }
    if (quiver && f.level < 3) {
      const hips = () => ({ Hips: 1 });
      const top = f.trunk(-1.75, 1.0, 0.055);
      const down = (d, x = 0, z = 0) => [top[0] + x - 0.05 * d * s, top[1] - 0.97 * d * s, top[2] + z - 0.24 * d * s];
      cord(f, { name: 'quiver', points: rows(f.n(6, 3)).map((t) => down(0.02 + 0.36 * t)), radius: (t) => lerp(0.036, 0.052, t) * s, cols: f.n(9, 5), flat: 0.03 * s, ...cloth(f, pouch), weigh: hips });
      if (f.level < 2) for (let i = 0; i < 7; i++) { const [x, z] = [0.014 * Math.cos(i * 2.4), 0.024 * Math.sin(i * 2.4)]; cord(f, { name: 'bolt', points: [down(0.05, x, z), down(-0.045 - 0.012 * (i % 3), x * 1.3, z * 1.3)], radius: 0.0045, cols: 4, ...cloth(f, wood, 1.25), weigh: hips }); }
    }
    f.hold.left = upright(f, butt, lean);
  },

  /** Straight sword on the left hip, hanging from a belt. */
  sword(f, { color = 'pouch', metal = 'metal', length = 0.86 }) {
    if (f.level > 2) return;
    const top = f.trunk(1.75, 1.0, 0.045);
    const weigh = () => ({ Hips: 1 });
    const way = [0.10, -0.80, -0.58];
    const at = (d) => top.map((v, i) => v + way[i] * d * f.size);
    cord(f, { name: 'scabbard', points: rows(f.n(6, 3)).map((t) => at(length * t)), radius: (t) => lerp(0.019, 0.010, t), flat: 0.008, cols: 6, ...cloth(f, color), weigh });
    cord(f, { name: 'hilt', points: rows(4).map((t) => at(-0.17 * t)), radius: 0.012, cols: 6, ...cloth(f, metal, 0.8), weigh });
    if (f.level > 0) return;
    cord(f, { name: 'guard', points: rows(4).map((t) => { const p = at(-0.02); return [p[0], p[1] + 0.05 * (t - 0.5), p[2] + 0.17 * (t - 0.5)]; }), radius: 0.008, cols: 5, ...cloth(f, metal), weigh });
    blob(f, { name: 'pommel', at: at(-0.18), size: [0.019, 0.019, 0.019], cols: 8, rings: 5, ...cloth(f, metal), weigh });
  },

  /** Rucksack with two straps. */
  backpack(f, { color = 'pack', size = 1 }) {
    const w = f.wide;
    const weigh = () => ({ Spine1: 1 });
    const back = f.trunk(Math.PI, 1.24, 0)[2];
    blob(f, { name: 'pack', at: [0, f.y(1.21), back - 0.075 * w * size], size: [0.15 * w * size, 0.22 * f.size * size, 0.085 * w * size], n: 3.6, cols: f.n(20, 7), rings: f.n(13, 5), ...cloth(f, color), weigh });
    if (f.level < 2) blob(f, { name: 'pocket', at: [0, f.y(1.13), back - 0.155 * w * size], size: [0.11 * w * size, 0.09 * f.size * size, 0.03 * w * size], n: 3.6, cols: f.n(14, 6), rings: f.n(8, 4), ...cloth(f, color, 0.8), weigh });
    if (f.level > 2) return;
    for (const [side, k] of SIDES) {
      const path = [[2.6, 1.40], [1.9, 1.448], [1.0, 1.44], [0.72, 1.39], [0.74, 1.28], [1.0, 1.17], [1.6, 1.10], [2.3, 1.06]];
      cord(f, { name: `strap${side}`, points: path.map(([a, r]) => f.trunk(a * k, r, 0.008)), radius: 0.019 * w, flat: 0.004, cols: 6, ...cloth(f, color, 0.7), behind: (p) => [p[0] * 0.55, Math.min(p[1], f.y(1.33)), 0], weigh });
    }
  },

  /** A full sack on the shoulder and upper back, held with the hand of that side. */
  sack(f, { color = 'sacking', size = 1 }) {
    const w = f.wide;
    const at = [0.135 * w, f.y(1.42), -0.205 * w];
    const seed = f.seed + 5;
    const [sx, sy, sz] = [0.175 * w * size, 0.31 * f.size * size, 0.16 * w * size];
    const turn = [0.42, 0, 0.42];
    blob(f, {
      name: 'sack', at, size: [sx, sy, sz], n: 2.6, cols: f.n(22, 7), rings: f.n(17, 5), turn, ...cloth(f, color), weigh: () => ({ Spine1: 1 }),
      dent: (p, a, b) => {
        const k = 1 + 0.09 * noise2(seed, 3 + 1.6 * Math.cos(a) + b, 3 + 1.6 * Math.sin(a)) + 0.025 * Math.sin(a * 9 + 3 * b) * Math.cos(b);
        const neck = 1 - 0.55 * smooth(0.85, 1.35, b);
        return [p[0] * k * neck, p[1] * (1 + 0.04 * Math.sin(a * 3)), p[2] * k * neck];
      },
    });
    f.hold.left = { target: [0.20 * w, f.y(1.52), 0.045 * w], pole: [1, -0.5, 0.6], curl: 0.6 };
    f.lean = 0.12;
  },

  /** Tall basket on the back with two straps. */
  backbasket(f, { color = 'wicker', content = 'sacking', strap = 'strap', size = 1 }) {
    const w = f.wide;
    const back = -0.120 * w;
    const weigh = () => ({ Spine1: 1 });
    const shape = curve([[0, 0.105, 0.070], [0.03, 0.112, 0.075], [0.9, 0.168, 0.118], [1, 0.172, 0.121]]);
    const low = f.y(0.96);
    const high = f.y(0.96) + 0.50 * f.size * size;
    const list = f.level > 1 ? [0, 0.5, 1] : [0, 0.03, 0.2, 0.4, 0.6, 0.8, 0.94, 0.97, 1, 1.01];
    const base = f.color(color).color;
    f.skin.surface({
      name: 'basket', rows: [-0.01, ...list], cols: f.n(24, 8), closed: true, region: 'wicker', paint: (s, t) => shadeOf(base, t < 0 || t > 1 ? 0.35 : 1), weigh,
      texel: (s, t) => [1 - Math.abs(2 * s - 1), clamp(t)],
      at: (s, t) => {
        const [x, z] = shape(clamp(t)).map((v) => v * w * size);
        const a = s * TAU;
        const rim = t > 0.92 && t <= 1 ? 0.008 : 0;
        const k = t < 0 ? 0 : t > 1 ? 0.95 : 1;
        const c = Math.cos(a);
        // Flatter towards the back of the carrier.
        return [Math.sin(a) * (x + rim) * k, lerp(low, high, clamp(t)) + (t > 1 ? -0.03 : 0), back - z * 0.92 + (c > 0 ? 0.8 : 1.1) * c * (z + rim) * k];
      },
    });
    blob(f, { name: 'content', at: [0, high - 0.02, back - 0.122 * w * size], size: [0.155 * w * size, 0.075 * w, 0.106 * w * size], n: 2.3, cols: f.n(16, 6), rings: f.n(8, 4), ...cloth(f, content), weigh, dent: (p, a, b) => { const k = 1 + 0.12 * noise2(f.seed + 9, 2 * Math.cos(a) + 5 + b, 2 * Math.sin(a) + 5); return [p[0] * k, p[1] * k, p[2] * k]; } });
    if (f.level > 2) return;
    for (const [side, k] of SIDES) {
      const path = [[2.75, 1.36], [2.5, 1.415], [1.9, 1.448], [1.0, 1.44], [0.72, 1.39], [0.72, 1.3], [0.86, 1.22], [1.15, 1.15], [1.7, 1.09], [2.3, 1.05]];
      const points = path.map(([a, r]) => f.trunk(a * k, r, 0.008));
      cord(f, { name: `strap${side}`, points: f.level > 0 ? points.filter((_, i) => i % 2 === 0 || i === 9) : points, radius: 0.017 * w, flat: 0.004, cols: 6, ...cloth(f, strap), behind: (p) => [p[0] * 0.55, Math.min(p[1], f.y(1.33)), 0], weigh });
      f.hold[side.toLowerCase()] ??= { target: f.trunk(0.74 * k, 1.27, 0.035), pole: [0.75 * k, -1, -0.35], curl: 0.85, only: 'carry' };
    }
    f.lean = 0.14;
  },

  /** Basket hanging from the bent left arm. It has a bone of its own and stays upright. */
  armbasket(f, { color = 'wicker', content = 'linen', size = 1 }) {
    const { down, shoulder } = f.axes.Left;
    const along = f.arms[0] + f.arms[1] * 0.55;
    const pivot = shoulder.map((v, i) => v + down[i] * along);
    f.joints.Basket ??= ['LeftForeArm', pivot];
    const weigh = () => ({ Basket: 1 });
    const k = size * (f.body === 'child' ? 0.8 : 1);
    const at = (x, y, z) => [pivot[0] + x * k, pivot[1] + (y - 0.02) * k, pivot[2] + z * k];
    const base = f.color(color).color;
    const rim = -0.17;
    const shape = curve([[0, 0.075, 0.115], [0.5, 0.100, 0.15], [1, 0.108, 0.160]]);
    f.skin.surface({
      name: 'basket', rows: f.level > 1 ? [-0.01, 0, 1] : [-0.01, 0, 0.12, 0.35, 0.6, 0.85, 0.92, 1, 1.01], cols: f.n(22, 7), closed: true, region: 'wicker', weigh,
      paint: (s, t) => shadeOf(base, t < 0 || t > 1 ? 0.35 : 1), texel: (s, t) => [1 - Math.abs(2 * s - 1), clamp(t) * 0.45], behind: () => at(0, rim - 0.07, 0),
      at: (s, t) => {
        const [x, z] = shape(clamp(t));
        const r = (t > 0.88 && t <= 1 ? 0.006 : 0);
        const q = t < 0 ? 0 : t > 1 ? 0.93 : 1;
        return at(Math.sin(s * TAU) * (x + r) * q, rim - 0.15 + 0.15 * clamp(t) - (t > 1 ? 0.015 : 0), Math.cos(s * TAU) * (z + r) * q);
      },
    });
    cord(f, { name: 'handle', points: rows(f.level > 0 ? 6 : 12).map((t) => { const a = Math.PI * t; return at(Math.cos(a) * 0.105 * (1 - 0.12 * Math.sin(a)), rim - 0.02 + 0.235 * Math.sin(a) ** 0.8, 0); }), radius: 0.009 * k, cols: f.n(6, 4), region: 'plain', paint: () => shadeOf(base, 0.75), weigh });
    blob(f, { name: 'content', at: at(0, rim - 0.008, 0), size: [0.096 * k, 0.045 * k, 0.145 * k], cols: f.n(16, 6), rings: f.n(8, 4), ...cloth(f, content), weigh, dent: (p, a, b) => { const q = 1 + 0.16 * noise2(f.seed + 4, 2.5 * Math.cos(a) + 5 + b, 2.5 * Math.sin(a) + 5); return [p[0], p[1] * q, p[2]]; } });
    const w = f.wide;
    const reach = f.gown ? 1 : 0.8;
    f.hold.left = { target: [0.215 * w * reach, f.y(1.075), 0.285 * w], pole: [1, -0.55, -0.25], curl: 0.55, palm: null };
  },
};

const curves = new WeakMap();
const curveOf = (data) => { if (!curves.has(data)) curves.set(data, curve(data)); return curves.get(data); };

function collarRing(f, angle, reference, ease) {
  // The neck leans forward a little; collars follow it.
  const k = (f.base.neck * (1 + f.build)) / 2 * f.wide / f.base.wide * (f.body === 'child' ? 0.8 : 1);
  const r = 0.0635 * k + 0.5 * (f.wide * 0.02) * smooth(1.475, 1.44, reference) + ease;
  const z = -0.016 * f.wide + (reference - 1.455) * 0.25 * f.size;
  return [Math.sin(angle) * r, f.y(1.455) + (reference - 1.455) * f.size * (f.body === 'child' ? 0.9 : 1), z + Math.cos(angle) * r * 1.05];
}

export const PIECES = pieces;
