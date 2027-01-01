import { BufferAttribute, BufferGeometry, Color } from 'three';
import { REGIONS } from './cloth.js';

// Collects surfaces into one skinned geometry. A surface is a grid of points
// with bone weights and a colour; normals are smooth within one surface.

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const bell = (x, width) => Math.exp(-0.5 * (x / width) ** 2);

/** Smooth curve through `[x, ...values]` rows without overshoot (monotone cubic). */
export function curve(rows) {
  const size = rows[0].length - 1;
  const n = rows.length;
  const slopes = [];
  for (let k = 1; k <= size; k++) {
    const d = rows.slice(1).map((r, i) => (r[k] - rows[i][k]) / (r[0] - rows[i][0]));
    slopes.push(rows.map((_, i) => {
      if (i === 0) return d[0];
      if (i === n - 1) return d[n - 2];
      return d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
    }));
  }
  return (x) => {
    const u = clamp(x, rows[0][0], rows[n - 1][0]);
    let i = 0;
    while (i < n - 2 && u > rows[i + 1][0]) i++;
    const h = rows[i + 1][0] - rows[i][0];
    const t = (u - rows[i][0]) / h;
    const out = new Array(size);
    for (let k = 0; k < size; k++) {
      const a = rows[i][k + 1];
      const b = rows[i + 1][k + 1];
      const s = slopes[k];
      out[k] = a * (1 + 2 * t) * (1 - t) ** 2 + b * t * t * (3 - 2 * t) + h * (s[i] * t * (1 - t) ** 2 + s[i + 1] * t * t * (t - 1));
    }
    return out;
  };
}

/** Bone weights along a line: `[[place, { Bone: 1 }], …]`, blended in between. */
export function weightsAlong(stops) {
  return (x) => {
    if (x <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      if (x > stops[i][0]) continue;
      return mixWeights(stops[i - 1][1], stops[i][1], smooth(stops[i - 1][0], stops[i][0], x));
    }
    return stops[stops.length - 1][1];
  };
}

export function mixWeights(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = {};
  for (const [k, w] of Object.entries(a)) out[k] = w * (1 - t);
  for (const [k, w] of Object.entries(b)) out[k] = (out[k] ?? 0) + w * t;
  return out;
}

const list = (value) => (Array.isArray(value) ? value : Array.from({ length: value }, (_, i) => i / (value - 1)));

export class Skin {
  /** `joints` is a map whose order is the order of the bones; pieces may add to it while they are drawn. */
  constructor(joints) {
    this.joints = joints;
    this.ids = new Map();
    Object.assign(this, { position: [], normal: [], color: [], uv: [], skinIndex: [], skinWeight: [], index: [], parts: [] });
  }

  /**
   * `at(s, t)` gives a point, `s` across and `t` along; both run from 0 to 1.
   * `rows` and `cols` are counts or lists of values. `closed` joins the last
   * column to the first. `behind(point)` is a point behind the surface and
   * decides which side is out; by default the middle of the row.
   * `soft` weakens the baked shading.
   */
  surface({ name = 'part', rows, cols, closed = false, at, weigh, paint, region = 'plain', texel = null, behind = null, weld = true, soft = 1 }) {
    const ts = list(rows);
    const ss = closed && !Array.isArray(cols) ? Array.from({ length: cols }, (_, i) => i / cols) : list(cols);
    const first = this.position.length / 3;
    const n = ss.length;
    const points = [];
    const middles = [];
    let along = 0;
    const area = REGIONS[region];
    ts.forEach((t, i) => {
      const row = ss.map((s) => at(s, t));
      const middle = [0, 1, 2].map((k) => row.reduce((sum, p) => sum + p[k], 0) / n);
      if (i) along += Math.max(...[0, n >> 1].map((j) => Math.hypot(...row[j].map((v, k) => v - points[points.length - n + j][k]))));
      row.forEach((p, j) => {
        points.push(p);
        middles.push(behind ? behind(p) : middle);
        const c = paint(ss[j], t, p);
        this.position.push(...p);
        this.color.push(c.r ?? c[0], c.g ?? c[1], c.b ?? c[2]);
        const across = closed ? 1 - Math.abs(2 * ss[j] - 1) : ss[j];
        const [u, v] = texel ? texel(ss[j], t, p) : [across, area.repeat ? along / area.repeat : t];
        this.uv.push(area.u + area.width * (0.04 + 0.92 * clamp(u)), area.repeat ? v : area.v + area.height * (0.02 + 0.96 * clamp(v)));
        this.weights(weigh(ss[j], t, p));
      });
    });
    const quads = [];
    for (let i = 0; i + 1 < ts.length; i++) {
      for (let j = 0; j < (closed ? n : n - 1); j++) {
        const k = (j + 1) % n;
        const [a, b, c, d] = [i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j];
        // The shorter diagonal keeps folds smooth.
        const len = (p, q) => Math.hypot(points[p][0] - points[q][0], points[p][1] - points[q][1], points[p][2] - points[q][2]);
        if (len(a, c) <= len(b, d)) quads.push([a, b, c], [a, c, d]);
        else quads.push([a, b, d], [b, c, d]);
      }
    }
    // Normals: triangle areas gathered per place, so that poles and seams stay smooth.
    const place = new Map();
    const at0 = points.map((p, i) => {
      if (!weld) return i;
      const key = p.map((v) => Math.round(v * 2e4)).join();
      if (!place.has(key)) place.set(key, i);
      return place.get(key);
    });
    const sums = new Float64Array(points.length * 3);
    let side = 0;
    const kept = [];
    for (const tri of quads) {
      const [a, b, c] = tri.map((i) => points[i]);
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const x = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      if (Math.hypot(...x) < 1e-9) continue;
      kept.push(tri);
      for (const i of tri) for (let k = 0; k < 3; k++) sums[at0[i] * 3 + k] += x[k];
      const o = middles[tri[0]];
      side += x[0] * (a[0] - o[0]) + x[1] * (a[1] - o[1]) + x[2] * (a[2] - o[2]);
    }
    const sign = side < 0 ? -1 : 1;
    points.forEach((_, i) => {
      const o = at0[i] * 3;
      const size = Math.hypot(sums[o], sums[o + 1], sums[o + 2]);
      if (!size) { // no triangle left here: straight out
        const out = points[i].map((v, k) => v - middles[i][k]);
        const d = Math.hypot(...out);
        this.normal.push(...(d ? out.map((v) => v / d) : [0, 1, 0]));
        return;
      }
      const l = sign / size;
      this.normal.push(sums[o] * l, sums[o + 1] * l, sums[o + 2] * l);
    });
    for (const [a, b, c] of kept) this.index.push(first + a, first + (sign < 0 ? c : b), first + (sign < 0 ? b : c));
    this.parts.push({ name, first, count: points.length, cols: n, rows: ts.length, closed, soft });
  }

  weights(map) {
    const best = Object.entries(map).filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = best.reduce((s, [, w]) => s + w, 0);
    for (let k = 0; k < 4; k++) {
      const [name, w] = best[k] ?? [null, 0];
      if (name !== null && !this.ids.has(name)) this.ids.set(name, Object.keys(this.joints).indexOf(name));
      const id = name === null ? 0 : this.ids.get(name);
      if (id < 0) throw new Error(`people: no bone "${name}"`);
      this.skinIndex.push(id);
      this.skinWeight.push(w / sum);
    }
  }

  /** Darkens places that other surfaces enclose: under the chin, between arm and body, below hems. */
  shade(strength = 0.55) {
    const cell = 0.022;
    const filled = new Set();
    const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    const p = this.position;
    for (let t = 0; t < this.index.length; t += 3) {
      const [a, b, c] = [this.index[t] * 3, this.index[t + 1] * 3, this.index[t + 2] * 3];
      const size = Math.max(Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]), Math.hypot(p[a] - p[c], p[a + 1] - p[c + 1], p[a + 2] - p[c + 2]));
      const n = Math.min(8, Math.ceil(size / cell));
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n - i; j++) {
          const [u, v] = [i / n, j / n];
          filled.add(key(...[0, 1, 2].map((k) => p[a + k] * (1 - u - v) + p[b + k] * u + p[c + k] * v)));
        }
      }
    }
    const rays = Array.from({ length: 26 }, (_, i) => {
      const y = 1 - (2 * i + 1) / 26;
      const a = i * 2.399963;
      return [Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y)];
    });
    const open = new Float32Array(p.length / 3);
    for (let i = 0; i < open.length; i++) {
      const o = i * 3;
      const n = [this.normal[o], this.normal[o + 1], this.normal[o + 2]];
      let whole = 0;
      let free = 0;
      for (const d of rays) {
        const w = (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) * (d[1] < 0 ? 0.6 : 1);
        if (w < 0.12) continue;
        whole += w;
        let clear = 1;
        for (const r of [0.05, 0.075, 0.11, 0.16]) {
          if (filled.has(key(p[o] + n[0] * 0.02 + d[0] * r, p[o + 1] + n[1] * 0.02 + d[1] * r, p[o + 2] + n[2] * 0.02 + d[2] * r))) { clear = r * 3; break; }
        }
        free += w * clear;
      }
      open[i] = whole ? free / whole : 1;
    }
    for (const { first, count, cols, rows, closed, soft } of this.parts) {
      const raw = open.slice(first, first + count);
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
          let sum = 0;
          let n = 0;
          for (let di = -1; di <= 1; di++) {
            for (let dj = -1; dj <= 1; dj++) {
              const r = i + di;
              const c = closed ? (j + dj + cols) % cols : j + dj;
              if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
              sum += raw[r * cols + c];
              n++;
            }
          }
          const o = (first + i * cols + j) * 3;
          const light = 1 - strength * soft * (1 - sum / n);
          for (let k = 0; k < 3; k++) this.color[o + k] *= light;
        }
      }
    }
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.color), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(this.skinIndex), 4));
    g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(this.skinWeight), 4));
    g.setIndex(this.index);
    return g;
  }
}

const cache = new Map();
/** Working-space colour of a hex value; shared, do not change it. */
export function dye(value) {
  if (value?.isColor) return value;
  if (!cache.has(value)) cache.set(value, new Color(value));
  return cache.get(value);
}
export const shadeOf = (color, k) => [color.r * k, color.g * k, color.b * k];
