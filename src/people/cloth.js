import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RGBAFormat, RepeatWrapping, SRGBColorSpace } from 'three';
import { hash } from '../random.js';

// One small picture per person, made in code: worn cloth, hair, stripes, wicker
// and the painted part of the face. The left quarter is what a tint may colour.

const SIZE = 512;
/** Places in the picture, 0 to 1. `repeat` is the length in metres after which cloth starts again. */
export const REGIONS = {
  tint: { u: 0, width: 0.25, repeat: 0.7 },
  plain: { u: 0.25, width: 0.25, repeat: 0.7 },
  face: { u: 0.5, width: 0.5, v: 0, height: 0.5 },
  hair: { u: 0.5, width: 0.125, v: 0.5, height: 0.5 },
  stripe: { u: 0.625, width: 0.125, v: 0.5, height: 0.5 },
  wicker: { u: 0.75, width: 0.25, v: 0.5, height: 0.5 },
};
/** The face is painted from the front: metres around the middle of the chin. */
export const FACE = { left: -0.09, width: 0.18, bottom: -0.012, height: 0.246 };

/** Value noise that repeats after `nx`, `ny` cells. */
function tile(seed, x, y, nx, ny) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const u = (x - ix) ** 2 * (3 - 2 * (x - ix));
  const v = (y - iy) ** 2 * (3 - 2 * (y - iy));
  const h = (a, b) => hash(seed, (a + nx) % nx, (b + ny) % ny);
  return (h(ix, iy) * (1 - u) + h(ix + 1, iy) * u) * (1 - v) + (h(ix, iy + 1) * (1 - u) + h(ix + 1, iy + 1) * u) * v;
}

let ground = null;
function groundPicture() {
  if (ground) return ground;
  const data = new Uint8ClampedArray(SIZE * SIZE * 4).fill(255);
  const set = (x, y, v) => { const o = (y * SIZE + x) * 4; data[o] = data[o + 1] = data[o + 2] = v * 255; };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < 128; x++) {
      const wear = tile(1, x / 32, y / 128, 4, 4) * 0.55 + tile(2, x / 11.636, y / 56.889, 11, 9) * 0.45;
      const crease = Math.abs(tile(3, x / 21.4, y / 102.4, 6, 5) * 2 - 1);
      const thread = hash(5, x, y >> 1) * 0.5 + hash(6, x >> 1, y) * 0.5;
      const v = 0.86 + 0.10 * wear + 0.05 * thread - 0.02 * (1 - Math.min(1, crease * 4)) * wear;
      set(x, y, v);
      set(x + 128, y, v);
    }
  }
  for (let y = 256; y < SIZE; y++) {
    for (let x = 0; x < 64; x++) {
      const wave = x + 3 * Math.sin(y / 40 + x / 9);
      set(256 + x, y, 0.66 + 0.24 * tile(7, wave / 3.05, y / 64, 21, 8) + 0.16 * tile(8, wave / 1.4, y / 32, 46, 16));
      set(320 + x, y, x % 8 < 3 ? 0.42 : 0.95);
    }
    for (let x = 0; x < 128; x++) {
      const post = (x % 8) / 8;
      const strand = (y % 5) / 5;
      const over = ((x >> 3) + Math.floor((y - 256) / 5)) % 2;
      const bulge = Math.sin(Math.PI * strand) * (0.6 + 0.4 * Math.sin(Math.PI * post));
      set(384 + x, y, (over ? 0.52 : 0.40) + 0.36 * bulge + 0.12 * hash(9, x >> 3, Math.floor(y / 5)));
    }
  }
  ground = data;
  return data;
}

const spot = (x, y, cx, cy, sx, sy) => Math.exp(-0.5 * (((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Colours of the face in working space: skin, lids, eyes, brows, lips, cheeks, stubble. */
function paintFace(data, look, seed) {
  const { skin, hair, iris, eyes, brow, lips, stubble, blush, age, soft } = look;
  const to = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  const c = [0, 0, 0];
  const blend = (r, g, b, k) => { c[0] += (r - c[0]) * k; c[1] += (g - c[1]) * k; c[2] += (b - c[2]) * k; };
  const scale = (r, g, b) => { c[0] *= r; c[1] *= g; c[2] *= b; };
  for (let j = 0; j < 256; j++) {
    for (let i = 0; i < 256; i++) {
      // The same insets as in the mesh, so that metres match.
      const x = FACE.left + FACE.width * (((i + 0.5) / 256 - 0.04) / 0.92);
      const y = FACE.bottom + FACE.height * (((j + 0.5) / 256 - 0.02) / 0.96);
      const ax = Math.abs(x);
      const mottle = 0.9 + 0.07 * tile(11 + seed, i / 16, j / 16, 16, 16) + 0.04 * hash(12, i, j);
      c[0] = skin.r * mottle; c[1] = skin.g * mottle; c[2] = skin.b * mottle;
      let k = blush * (spot(ax, y, 0.041, 0.079, 0.016, 0.012) + 0.7 * spot(x, y, 0, 0.076, 0.01, 0.007));
      scale(1 + 0.02 * k, 1 - 0.24 * k, 1 - 0.24 * k);
      k = stubble * step(0.075, 0.045, y - 0.35 * Math.max(0, ax - 0.03)) * (1 - 0.6 * spot(x, y, 0, eyes.mouth, 0.02, 0.006)) * (0.7 + 0.3 * hash(13, i, j));
      scale(1 - 0.34 * k, 1 - 0.28 * k, 1 - 0.2 * k);
      // Sockets, folds beside the nose, under the lip, under the nose.
      k = (0.34 - 0.12 * soft) * spot(ax, y, eyes.x - 0.005, eyes.y + 0.004, 0.015, 0.008) + 0.22 * spot(ax, y, eyes.x, eyes.y - 0.011, 0.012, 0.004) * (0.5 + age)
        + (0.12 - 0.09 * soft + 0.3 * age) * spot(ax - 0.016 - (0.07 - y) * 0.35, 0, 0, 0, 0.0026, 1) * step(0.044, 0.05, y) * step(0.078, 0.07, y)
        + 0.25 * spot(x, y, 0, eyes.mouth - 0.013, 0.012, 0.003);
      scale(1 - 0.62 * k, 1 - 0.78 * k, 1 - 0.85 * k);
      if (age > 0.4) {
        const line = Math.max(0, Math.sin((y - 0.147) * 900)) ** 4 * step(0.145, 0.15, y) * step(0.17, 0.163, y) * step(0.045, 0.02, ax);
        scale(1 - 0.14 * line * age, 1 - 0.18 * line * age, 1 - 0.2 * line * age);
      }
      // Lips.
      const half = lips.width;
      if (ax < half) {
        const bow = Math.sqrt(1 - (ax / half) ** 2);
        const upper = 0.0062 * bow * lips.full * (1 - 0.25 * spot(x, 0, 0, 0, 0.003, 1));
        const lower = 0.0078 * bow * lips.full;
        const d = y - eyes.mouth - lips.smile * (ax / half) ** 2;
        k = step(upper, upper - 0.002, d) * step(-lower, -lower + 0.0025, d);
        blend(skin.r * 0.74, skin.g * 0.46, skin.b * 0.5, Math.min(1, k * lips.colour));
        k = step(0.0014, 0.0003, Math.abs(d));
        blend(skin.r * 0.22, skin.g * 0.12, skin.b * 0.11, 0.85 * k);
      }
      k = 0.75 * look.nose * spot(ax, y, 0.0062 * look.noseWide, 0.0682 + look.noseTip, 0.0024, 0.0009);
      blend(skin.r * 0.16, skin.g * 0.09, skin.b * 0.08, Math.min(1, k));
      // Eyes.
      const e = (ax - eyes.x) / eyes.half;
      if (Math.abs(e) < 1.25) {
        const open = eyes.open * Math.sqrt(Math.max(0, 1 - e * e));
        const d = y - eyes.y - eyes.tilt * e;
        const inside = Math.abs(e) < 1 ? step(0.0008, -0.0004, d - open) * step(0.0008, -0.0004, -d - open * 0.72) : 0;
        blend(0.5, 0.45, 0.4, inside * 0.92);
        const r = Math.hypot(ax - eyes.x + 0.0004, d - 0.0004);
        blend(iris.r, iris.g, iris.b, inside * step(0.0064, 0.0055, r));
        blend(0.012, 0.01, 0.01, inside * step(0.0032, 0.0024, r));
        if (inside) scale(...Array(3).fill(1 - 0.5 * step(open - 0.0035, open, d)));
        k = Math.abs(e) < 1.1 ? step(0.0017, 0.0004, Math.abs(d - Math.max(open, 0.0004) - 0.0004)) : 0;
        blend(skin.r * 0.12, skin.g * 0.08, skin.b * 0.07, 0.9 * k);
        k = Math.abs(e) < 1 ? step(0.0014, 0.0003, Math.abs(d + open * 0.72 + 0.0004)) : 0;
        blend(skin.r * 0.45, skin.g * 0.27, skin.b * 0.24, 0.6 * k);
        k = step(0.0014, 0.0002, Math.abs(d - open - 0.0042)) * step(1.15, 0.8, Math.abs(e));
        blend(skin.r * 0.5, skin.g * 0.33, skin.b * 0.29, 0.5 * k);
        k = r < 0.004 ? step(0.0014, 0.0007, Math.hypot(x - Math.sign(x) * eyes.x - 0.0018, d - 0.002)) : 0;
        blend(0.75, 0.75, 0.75, 0.8 * k * inside);
      }
      // Brows: short hairs in an arch.
      const f = (ax - 0.012) / 0.036;
      if (f > 0 && f < 1) {
        const arch = eyes.brow + eyes.arch * Math.sin(Math.PI * f ** 0.8) - 0.0035 * f;
        const thick = 0.0034 * brow * (1 - 0.65 * f) * Math.min(1, f * 6 + 0.4);
        k = step(thick + 0.0012, thick - 0.0014, Math.abs(y - arch)) * (0.72 + 0.28 * hash(14, i >> 1, j)) * step(1, 0.86, f);
        blend(hair.r * 0.55, hair.g * 0.55, hair.b * 0.55, 0.85 * k);
      }
      const o = (j * SIZE + 256 + i) * 4;
      for (let n = 0; n < 3; n++) data[o + n] = to(c[n]);
    }
  }
}

let mask = null;
/** 1 where a tint may colour the cloth. Shared by all people and never disposed by them. */
export function clothMask() {
  if (mask) return mask;
  mask = new DataTexture(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]), 4, 1, RGBAFormat);
  mask.magFilter = mask.minFilter = NearestFilter;
  mask.wrapT = RepeatWrapping;
  mask.needsUpdate = true;
  return mask;
}

export function clothPicture(look, seed) {
  const data = new Uint8ClampedArray(groundPicture());
  paintFace(data, look, seed & 1023);
  const texture = new DataTexture(new Uint8Array(data.buffer), SIZE, SIZE, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
