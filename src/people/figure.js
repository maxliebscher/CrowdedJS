import { Bone } from 'three';
import { createRandom } from '../random.js';
import { bell, curve, dye, lerp, mixWeights, shadeOf, Skin, smooth, weightsAlong } from './skin.js';
import { FACE } from './cloth.js';

// The body under the clothes. All heights are written for one reference figure
// 1.72 m tall and moved to the proportions of the person by `y()`, so that a
// coat pattern fits a man and a boy. Left is +x, forward +z.

const MARKS = [0, 0.085, 0.475, 0.80, 0.90, 1.06, 1.22, 1.40, 1.465, 1.50];
// Height, half width, depth to the front, depth to the back, middle, squareness.
const BODIES = {
  man: {
    height: 1.72, head: 0.226, marks: [0, 0.085, 0.475, 0.80, 0.90, 1.06, 1.22, 1.40, 1.465, 1.496], arm: [0.285, 0.25, 0.186], wide: 1,
    shoulder: [0.158, 1.372], hip: 0.086, limb: 1, neck: 1,
    torso: [
      [0.78, 0.055, 0.040, 0.050, -0.010, 2.2], [0.85, 0.132, 0.073, 0.092, -0.005, 2.2], [0.93, 0.149, 0.091, 0.113, 0, 2.2], [1.06, 0.133, 0.095, 0.082, 0.005, 2.2],
      [1.18, 0.142, 0.105, 0.092, 0, 2.3], [1.28, 0.155, 0.108, 0.103, -0.002, 2.4], [1.345, 0.167, 0.097, 0.105, -0.008, 2.4], [1.39, 0.167, 0.082, 0.096, -0.014, 2.3],
      [1.42, 0.145, 0.068, 0.084, -0.016, 2.1], [1.45, 0.092, 0.060, 0.070, -0.015, 2], [1.47, 0.076, 0.057, 0.063, -0.014, 2], [1.52, 0.060, 0.056, 0.058, -0.008, 2],
    ],
  },
  woman: {
    height: 1.61, head: 0.216, marks: [0, 0.08, 0.445, 0.75, 0.845, 1.0, 1.145, 1.312, 1.366, 1.396], arm: [0.262, 0.23, 0.17], wide: 1,
    shoulder: [0.136, 1.366], hip: 0.088, limb: 0.86, neck: 0.84,
    torso: [
      [0.78, 0.110, 0.070, 0.100, -0.010, 2.1], [0.85, 0.158, 0.090, 0.125, -0.005, 2.1], [0.93, 0.166, 0.095, 0.124, 0, 2.1], [1.06, 0.116, 0.090, 0.080, 0.004, 2.1],
      [1.15, 0.124, 0.101, 0.083, 0.003, 2.1], [1.25, 0.139, 0.121, 0.091, 0, 2.2], [1.32, 0.143, 0.110, 0.095, -0.004, 2.3], [1.375, 0.138, 0.085, 0.092, -0.010, 2.3],
      [1.415, 0.112, 0.067, 0.081, -0.013, 2.2], [1.45, 0.076, 0.053, 0.064, -0.013, 2], [1.47, 0.056, 0.047, 0.054, -0.011, 2], [1.52, 0.050, 0.047, 0.050, -0.007, 2],
    ],
  },
  child: {
    height: 1.24, head: 0.203, marks: [0, 0.066, 0.330, 0.555, 0.622, 0.735, 0.848, 0.968, 1.012, 1.037], arm: [0.192, 0.17, 0.132], wide: 0.735,
    shoulder: [0.158, 1.37], hip: 0.088, limb: 0.72, neck: 0.98,
  },
};
BODIES.child.torso = BODIES.man.torso.map(([y, x, f, b, z, n]) => [y, x * (y > 1.2 && y < 1.43 ? 0.95 : 1.02), f * 1.06, b, z, n]);

const LEG = [ // height, half width, front, back, middle x, middle z
  [0.06, 0.0335, 0.0391, 0.0428, 0.0768, -0.012], [0.11, 0.0298, 0.0335, 0.0391, 0.0768, -0.012], [0.18, 0.0353, 0.0363, 0.0465, 0.0778, -0.008], [0.27, 0.0465, 0.0409, 0.0632, 0.0797, -0.002],
  [0.35, 0.0493, 0.0428, 0.0651, 0.0816, 0.003], [0.43, 0.0456, 0.0446, 0.0502, 0.0826, 0.008], [0.48, 0.0477, 0.0504, 0.0468, 0.0826, 0.008], [0.56, 0.054, 0.0558, 0.054, 0.0835, 0.006],
  [0.7, 0.0666, 0.0684, 0.0666, 0.0854, 0.002], [0.82, 0.0747, 0.0774, 0.0828, 0.0864, 0], [0.95, 0.072, 0.0756, 0.081, 0.0845, -0.002],
];
const ARM = [ // share of the arm (0 shoulder, 1 elbow, 2 wrist), half width across, half width fore and aft
  [-0.17, 0.002, 0.004], [-0.15, 0.014, 0.018], [-0.11, 0.028, 0.034], [-0.05, 0.0425, 0.048], [0.05, 0.050, 0.054], [0.16, 0.050, 0.053], [0.4, 0.046, 0.050], [0.75, 0.041, 0.043], [1, 0.039, 0.040], [1.2, 0.041, 0.043],
  [1.6, 0.034, 0.035], [1.9, 0.026, 0.029], [2.1, 0.025, 0.031],
];
const PALM = curve([ // along the hand from the wrist: half width, half thickness, middle
  [-0.03, 0.0225, 0.017, 0, 0], [0, 0.0265, 0.0185, 0, 0], [0.025, 0.0345, 0.0185, 0.002, -0.001], [0.055, 0.0405, 0.0165, 0.001, 0], [0.085, 0.0405, 0.0125, 0, 0.0005], [0.100, 0.036, 0.0085, 0, -0.001],
]);
export const SIDES = [['Left', 1], ['Right', -1]];
const SKIRT_TOP = 1.02;
const SKIRT_KNEE = 0.53;
export const PANELS = 8;

const HEAD_LOW = curve([ // height above the chin, half width, front, back, squareness of the front
  [-0.030, 0.045, 0.030, 0.052, 2.0], [-0.012, 0.045, 0.056, 0.054, 1.85], [0, 0.0475, 0.079, 0.056, 1.65], [0.012, 0.0510, 0.0875, 0.060, 1.62], [0.030, 0.0565, 0.089, 0.064, 1.72],
  [0.050, 0.0615, 0.0895, 0.072, 1.86], [0.070, 0.0663, 0.089, 0.082, 2.05], [0.095, 0.071, 0.088, 0.092, 2.15], [0.115, 0.0735, 0.0875, 0.097, 2.25], [0.135, 0.075, 0.0905, 0.099, 2.3],
  [0.152, 0.0755, 0.0905, 0.099, 2.25],
]);
const HEAD_TOP = 0.226;
/** Cross-section of the head; the skull closes in a round vault. */
function HEAD(height) {
  if (height <= 0.152) return HEAD_LOW(height);
  const k = Math.sqrt(Math.max(0, 1 - ((height - 0.152) / (HEAD_TOP - 0.152)) ** 2));
  return [0.0755 * k, 0.0905 * k, 0.099 * k, lerp(2.25, 2, smooth(0.152, 0.2, height))];
}

export class Figure {
  constructor({ body, build = 1, height, seed = 0, colors, look }) {
    const base = BODIES[body];
    if (!base) throw new Error(`people: unknown body "${body}"; there are ${Object.keys(BODIES).join(', ')}`);
    Object.assign(this, { base, body, seed, colors, look, random: createRandom(seed, 77) });
    this.size = (height ?? base.height) / base.height;
    this.wide = base.wide * this.size * build;
    this.build = build;
    this.warp = curve(MARKS.map((m, i) => [m, base.marks[i]]));
    this.section = curve(base.torso);
    this.leg = curve(LEG);
    this.arm = curve(ARM);
    this.limb = base.limb * this.size * (0.5 + 0.5 * build);
    this.arms = base.arm.map((l) => l * this.size);
    this.headScale = (base.head * this.size ** 0.5) / HEAD_TOP;
    this.headAt = [0, this.y(1.50), 0.012 * this.size];
    this.hold = {}; // what an arm carries, filled by the pieces
    this.skirt = null; // outer surface of a coat skirt or gown, for the clips
    this.layers = [];
    this.joints = this.#joints();
    this.torsoWeights = weightsAlong([
      [0.99, { Hips: 1 }], [1.08, { Spine: 1 }], [1.15, { Spine: 1 }], [1.26, { Spine1: 1 }], [1.445, { Spine1: 1 }], [1.485, { Neck: 1 }], [1.51, { Neck: 1 }], [1.545, { Head: 1 }],
    ]);
  }

  /** Height of the person at a height of the reference figure. */
  y(reference) {
    const top = MARKS[MARKS.length - 1];
    return (reference > top ? this.base.marks[MARKS.length - 1] + (reference - top) * 0.9 : this.warp(reference)[0]) * this.size;
  }

  #joints() {
    const { wide } = this;
    const [sx, sy] = this.base.shoulder;
    const at = {
      Hips: [null, [0, this.y(0.95), 0]], Spine: ['Hips', [0, this.y(1.06), -0.01 * wide]], Spine1: ['Spine', [0, this.y(1.20), -0.015 * wide]],
      Neck: ['Spine1', [0, this.y(1.455), -0.014 * wide]], Head: ['Neck', [0, this.headAt[1] + 0.035 * this.headScale, 0]],
    };
    this.axes = {};
    for (const [side, k] of SIDES) {
      const a = 0.2;
      const down = [Math.sin(a) * k, -Math.cos(a), 0.0];
      const out = [Math.cos(a) * k, Math.sin(a), 0];
      const shoulder = [sx * wide * k, this.y(sy), -0.012 * wide];
      this.axes[side] = { down, out, shoulder };
      const along = (l) => shoulder.map((v, i) => v + down[i] * l);
      const [upper, fore, hand] = this.arms;
      at[`${side}Shoulder`] = ['Spine1', [0.05 * wide * k, this.y(1.41), -0.012 * wide]];
      at[`${side}Arm`] = [`${side}Shoulder`, shoulder];
      at[`${side}ForeArm`] = [`${side}Arm`, along(upper)];
      at[`${side}Hand`] = [`${side}ForeArm`, along(upper + fore)];
      at[`${side}Fingers`] = [`${side}Hand`, along(upper + fore + hand * 0.52)];
      const x = (r) => this.leg(r)[3] * wide * k;
      at[`${side}UpLeg`] = ['Hips', [this.base.hip * wide * k, this.y(0.90), 0]];
      at[`${side}Leg`] = [`${side}UpLeg`, [x(0.475), this.y(0.475), 0.008 * wide]];
      at[`${side}Foot`] = [`${side}Leg`, [x(0.085), this.y(0.085), -0.012 * wide]];
      at[`${side}ToeBase`] = [`${side}Foot`, [x(0.085), 0.02 * this.size, 0.125 * this.foot]];
    }
    return at;
  }

  get foot() { return this.size * (this.body === 'child' ? 0.72 : this.body === 'woman' ? 0.9 : 1); }

  /** Extra bones around the hips that carry coat skirts and gowns: an upper and, for long ones, a lower ring. */
  addPanels(point, hem) {
    if (this.skirt) return;
    const long = hem < 0.4;
    this.skirt = { point, hem, long };
    for (let i = 0; i < PANELS; i++) {
      const a = (i / PANELS) * Math.PI * 2;
      const at = (r) => { const p = point(a, r); return [p[0], this.y(r), p[2]]; };
      this.joints[`PanelA${i}`] = ['Hips', at(SKIRT_TOP)];
      if (long) this.joints[`PanelB${i}`] = [`PanelA${i}`, at(SKIRT_KNEE)];
    }
  }

  panelWeights(angle, reference) {
    const u = (((angle / (Math.PI * 2)) % 1) + 1) % 1 * PANELS;
    const i = Math.floor(u) % PANELS;
    const f = u - Math.floor(u);
    const j = (i + 1) % PANELS;
    const ring = (name) => ({ [`${name}${i}`]: 1 - f, [`${name}${j}`]: f });
    let w = mixWeights({ Hips: 1 }, ring('PanelA'), smooth(1.05, 0.9, reference));
    if (this.skirt.long) w = mixWeights(w, ring('PanelB'), smooth(0.60, 0.46, reference));
    return reference > 1.03 ? mixWeights(this.torsoWeights(reference), w, smooth(1.08, 1.03, reference)) : w;
  }

  begin(level, count) {
    this.level = level;
    this.levels = count;
    this.quality = [0.74, 0.46, 0.28, 0.14][Math.min(3, level)];
    this.layers = [];
    this.skin = new Skin(this.joints);
  }

  /** Number of rows or columns at the present level of detail. */
  n(count, least = 3) { return Math.max(this.level > 2 ? Math.max(3, Math.round(least * 0.62)) : least, Math.round(count * this.quality)); }

  color(name) {
    const entry = this.colors[name];
    if (!entry) throw new Error(`people: the costume has no colour "${name}"`);
    return entry;
  }

  /** Cross-section of the clothed trunk, `ease` metres outside everything put on so far. */
  trunk(angle, reference, ease = 0) {
    let [x, f, b, z, n] = this.section(reference);
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    let extra = ease;
    for (const layer of this.layers) extra += layer(angle, reference);
    const px = Math.sign(s) * Math.abs(s) ** (2 / n);
    const pz = Math.sign(c) * Math.abs(c) ** (2 / n);
    const w = this.wide;
    return [px * (x * w + extra), this.y(reference), pz * ((c > 0 ? f : b) * w * (this.build > 1 && c > 0 && reference < 1.3 ? lerp(1, this.build, 0.8) : 1) + extra) + z * w];
  }

  layer(ease, from = 0.78, to = 1.47) {
    this.layers.push((_, r) => ease * smooth(from - 0.02, from, r) * smooth(to + 0.02, to - 0.02, r));
  }

  // ------------------------------------------------------------ limbs

  /** Point on an arm. `along`: 0 shoulder, 1 elbow, 2 wrist. */
  armPoint(side, along, turn, ease = 0) {
    const { down, out, shoulder } = this.axes[side];
    const [a, b] = this.arm(along);
    const l = along <= 1 ? along * this.arms[0] : this.arms[0] + (along - 1) * this.arms[1];
    const x = Math.cos(turn) * (a * this.limb + ease); // the top runs on from the line of the shoulder
    const z = Math.sin(turn) * (b * this.limb + ease);
    return [0, 1, 2].map((k) => shoulder[k] + down[k] * l + out[k] * x + (k === 2 ? z : 0));
  }

  armWeights(side) {
    const upper = { [`${side}Arm`]: 1 };
    const fore = { [`${side}ForeArm`]: 1 };
    return weightsAlong([[-0.17, { Spine1: 0.5, [`${side}Shoulder`]: 0.5 }], [-0.04, { [`${side}Shoulder`]: 0.45, [`${side}Arm`]: 0.55 }], [0.14, upper], [0.82, upper], [1.18, fore], [1.9, fore], [2.06, { [`${side}Hand`]: 1 }]]);
  }

  legPoint(side, reference, turn, ease = 0) {
    const [a, f, b, x, z] = this.leg(reference);
    const k = side === 'Left' ? 1 : -1;
    const c = Math.cos(turn);
    const l = this.body === 'man' ? 1 : this.body === 'woman' ? 0.93 : 1;
    return [x * this.wide * k + Math.sin(turn) * (a * l * this.wide + ease), this.y(reference), z * this.wide + c * ((c > 0 ? f : b) * l * this.wide + ease)];
  }

  legWeights(side) {
    const foot = { [`${side}Foot`]: 1 };
    const shin = { [`${side}Leg`]: 1 };
    const thigh = { [`${side}UpLeg`]: 1 };
    return weightsAlong([[0.07, foot], [0.12, shin], [0.425, shin], [0.535, thigh], [0.82, thigh], [0.95, { Hips: 1 }]]);
  }

  // ------------------------------------------------------------ head

  /** Point of the head for a direction around the vertical and a height above the chin (both unscaled), pushed out by `lift`. */
  headPoint(angle, height, lift = 0, features = true) {
    let [w, f, b, n] = HEAD(height);
    const { nose, noseWide, noseTip, bridge, jaw, chin, soft, cheek, browBone, eyes, lips, round } = this.look;
    w *= 1 + (jaw - 1) * smooth(0.085, 0.03, height) + round * bell(height - 0.055, 0.025) + (chin - 1) * smooth(0.045, 0.012, height) * smooth(-0.03, -0.005, height);
    f -= 0.004 * soft * smooth(0.034, 0.008, height) * smooth(-0.03, -0.01, height);
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    const e = c > 0 ? n : 2.1;
    let x = Math.sign(s) * Math.abs(s) ** (2 / e) * w;
    let z = Math.sign(c) * Math.abs(c) ** (2 / e) * (c > 0 ? f : b);
    let y = height;
    if (features && c > 0) {
      const ax = Math.abs(x);
      const m = eyes.mouth;
      const t = y - noseTip * smooth(0.12, 0.08, y); // the tip sits higher or lower
      const length = smooth(0.0655, 0.074, t) * smooth(0.126, 0.079, t);
      const across = lerp(0.0062, 0.0100 * noseWide, smooth(0.105, 0.075, t));
      let d = nose * (0.0245 * length + 0.0035 * smooth(0.075, 0.105, t) * smooth(0.135, 0.115, t)) * bell(x, across);
      d += bridge * 0.0045 * bell(t - 0.097, 0.009) * bell(x, 0.006);
      d += nose * 0.0050 * bell(ax - 0.0108 * noseWide, 0.0042) * bell(t - 0.0725, 0.0055);
      d -= 0.0095 * bell(ax - 0.0325, 0.0125) * bell(y - eyes.y, 0.0095);
      d += 0.0062 * bell(ax - eyes.x, 0.0085) * bell(y - eyes.y, 0.0065);
      d += browBone * 0.0045 * bell(ax - 0.026, 0.017) * bell(y - eyes.brow - 0.001, 0.0065);
      d += cheek * 0.0045 * bell(ax - 0.043, 0.014) * bell(y - 0.084, 0.013);
      d += 0.0048 * lips.full * bell(x, 0.0145) * (bell(y - m - 0.0055, 0.0036) + 1.05 * bell(y - m + 0.0065, 0.0042));
      d -= 0.0035 * bell(x, 0.017) * bell(y - m + 0.0165, 0.0048);
      d += 0.0045 * bell(x, 0.015) * bell(y - 0.0125, 0.0085);
      z += d;
      // The nose droops a little over the lip.
      y -= nose * 0.0015 * bell(x, 0.009) * bell(t - 0.072, 0.006);
    }
    if (lift) {
      const l = Math.hypot(x, y - 0.12, z) || 1;
      const up = [x / l, (y - 0.12) / l, z / l];
      x += up[0] * lift; y += up[1] * lift; z += up[2] * lift;
    }
    return this.fromHead([x, y, z]);
  }

  /** Head space (metres of the reference head, chin at 0) to the figure. */
  fromHead(p) { return p.map((v, k) => this.headAt[k] + v * this.headScale * this.look.shape[k]); }

  /** Point of the neck: 0 between the shoulders, 1 under the skull. */
  neckPoint(angle, t, ease = 0) {
    const size = (this.base.neck * (1 + this.build)) / 2 * this.wide / this.base.wide * (this.body === 'child' ? 0.8 : 1);
    const top = this.fromHead([0, 0.028, -0.012]);
    const r = lerp(0.062, 0.056, smooth(0, 0.7, t)) * size + ease;
    const y = lerp(this.y(1.455) - 0.02, top[1] + (Math.cos(angle) < 0 ? 0.02 : 0), t);
    return [Math.sin(angle) * r, y, lerp(-0.016 * this.wide, top[2], t) + Math.cos(angle) * r * 1.04];
  }

  neckWeights(t) {
    return mixWeights({ Spine1: 1 }, mixWeights({ Neck: 1 }, { Head: 1 }, smooth(0.5, 1, t)), smooth(0, 0.45, t));
  }

  /** A cap or hair: from the crown down to an edge whose height depends on the direction. */
  shell({ edge, lift, rows, cols, paint, region = 'hair', name, extra = [], weigh = () => ({ Head: 1 }), texel }) {
    const ts = [...Array.from({ length: rows }, (_, i) => i / (rows - 1)), ...extra];
    this.skin.surface({
      name, rows: ts, cols, closed: true, region, paint, weigh, texel, behind: () => this.fromHead([0, 0.12, 0]),
      at: (s, t) => {
        const a = s * Math.PI * 2;
        const e = edge(a);
        const k = Math.min(1, t);
        const h = lerp(e, HEAD_TOP, Math.cos(k * Math.PI / 2));
        return this.headPoint(a, h, lift(a, t, h), false);
      },
    });
  }

  head() {
    const { skin, level } = this;
    const { look } = this;
    const face = dye(0xffffff);
    const angles = [
      [0, 3.6, 7.2, 11.5, 16.5, 22, 28, 35, 43, 53, 66, 84, 106, 132, 158, 180], [0, 6, 13, 22, 33, 48, 70, 100, 140, 180], [0, 12, 34, 70, 120, 180], [0, 60, 125, 180],
    ][Math.min(3, level)];
    const cols = [...angles.map((a) => a / 360), ...angles.slice(1, -1).reverse().map((a) => 1 - a / 360)];
    const heights = [
      [-0.03, -0.014, -0.004, 0.004, 0.013, 0.022, 0.0305, 0.036, 0.0405, 0.0465, 0.0525, 0.058, 0.064, 0.0685, 0.0735, 0.080, 0.088, 0.097, 0.105, 0.112, 0.119, 0.127, 0.134, 0.143, 0.157, 0.172, 0.188, 0.203, 0.215, 0.223, 0.226],
      [-0.03, -0.006, 0.010, 0.024, 0.040, 0.052, 0.064, 0.076, 0.092, 0.110, 0.130, 0.152, 0.180, 0.206, 0.221, 0.226], [-0.03, 0.004, 0.030, 0.062, 0.078, 0.110, 0.140, 0.185, 0.215, 0.226], [-0.02, 0.012, 0.075, 0.16, 0.226],
    ][Math.min(3, level)];
    const [wide, tall] = look.shape.map((v) => v * this.headScale);
    skin.surface({
      name: 'head', soft: 0.5, rows: heights, cols, closed: true, region: 'face', behind: () => this.fromHead([0, 0.1, 0]),
      at: (s, t) => this.headPoint(s * Math.PI * 2, t),
      texel: (s, t, p) => [(p[0] / wide - FACE.left) / FACE.width, ((p[1] - this.headAt[1]) / tall - FACE.bottom) / FACE.height],
      paint: () => face,
      weigh: (s, t) => mixWeights({ Neck: 1 }, { Head: 1 }, smooth(-0.03, 0.03, t + 0.03 * Math.cos(s * Math.PI * 2))),
    });
    skin.surface({
      name: 'neck', rows: level < 2 ? 5 : 2, cols: this.n(16, 6), closed: true, region: 'plain', paint: () => shadeOf(look.skin, 1.02),
      at: (s, t) => this.neckPoint(s * Math.PI * 2, t), weigh: (s, t) => this.neckWeights(t),
    });
    if (level > 1 || look.ears === false) return;
    for (const [side, k] of SIDES) {
      const profile = [[0, 0.004], [0.42, 0.002], [0.78, 0.0075], [1, 0.0065], [0.94, 0.0005], [0.5, -0.006]];
      skin.surface({
        name: `ear${side}`, rows: profile.map((_, i) => i / 5), cols: this.n(12, 7), closed: true, region: 'plain',
        paint: (s, t) => { const c = shadeOf(look.skin, t < 0.3 ? 0.72 : 0.98); return [c[0], c[1] * 0.92, c[2] * 0.92]; },
        weigh: () => ({ Head: 1 }), behind: () => this.fromHead([0.06 * k, 0.098, 0.02]),
        at: (s, t) => {
          const [r, out] = profile[Math.round(t * 5)];
          const a = s * Math.PI * 2;
          const y = Math.cos(a) * 0.031 * r;
          const z = Math.sin(a) * (0.0175 + 0.004 * Math.cos(a)) * r;
          // Hinged at its front edge, the back stands off the head.
          const off = (0.016 - z) * 0.38 + out;
          return this.fromHead([(0.0695 + off) * k, 0.099 + y, -0.006 + z - y * 0.2]);
        },
      });
    }
  }

  // ------------------------------------------------------------ hands

  /** Point around the wrist on the surface of the hand; `along` as for the arm, 2 at the joint. */
  wristPoint(side, along, turn, ease = 0) {
    const { down, out, shoulder } = this.axes[side];
    const l = this.arms[0] + (along - 1) * this.arms[1];
    const u = this.arms[2] / 0.186;
    const [b, c, zb, zc] = PALM(((along - 2) * this.arms[1]) / u);
    const x = Math.cos(turn) * (c * u + ease) + zc * u;
    const z = Math.sin(turn) * (b * u + ease) + zb * u;
    return [0, 1, 2].map((k) => shoulder[k] + down[k] * l + out[k] * x + (k === 2 ? z : 0));
  }

  hands(color = this.look.skin) {
    for (const [side] of SIDES) {
      const { down, out, shoulder } = this.axes[side];
      const [upper, fore, hand] = this.arms;
      const u = hand / 0.186;
      const wrist = shoulder.map((v, i) => v + down[i] * (upper + fore));
      // Along the hand, towards the thumb, out of the back of the hand.
      const at = (a, b, c) => [0, 1, 2].map((i) => wrist[i] + (down[i] * a + (i === 2 ? b : 0) + out[i] * c) * u);
      const paint = (dark = 1) => () => shadeOf(color, dark);
      const bones = { Hand: { [`${side}Hand`]: 1 }, Fingers: { [`${side}Fingers`]: 1 } };
      // Closed around something, if a piece asks for it.
      const grip = this.hold[side.toLowerCase()]?.hand;
      const coarse = this.level > 0;
      const end = coarse ? 0.175 : 0.100;
      const rows = coarse ? (this.level > 2 ? [0, 0.55, 1] : [0, 0.25, 0.5, 0.8, 1]) : [0, 0.22, 0.4, 0.6, 0.8, 0.94, 1];
      this.skin.surface({
        name: `palm${side}`, rows, cols: this.n(12, 5), closed: true, paint: paint(1),
        at: (s, t) => {
          const l = lerp(-0.03, end, t);
          const [b, c, zb, zc] = PALM(Math.min(l, 0.1));
          const close = coarse ? 1 - 0.65 * smooth(0.09, end, l) : 1;
          const a = s * Math.PI * 2;
          const bend = coarse && l > 0.1 ? (l - 0.1) ** 2 * 5 : 0;
          if (grip && l > 0.1) return at(0.1 + (l - 0.1) * 0.3, Math.cos(a) * b * close + zb, Math.sin(a) * c * close + zc - (l - 0.1) * 0.8);
          return at(l, Math.cos(a) * b * close + zb, Math.sin(a) * c * close + zc - bend);
        },
        weigh: (s, t) => mixWeights(bones.Hand, bones.Fingers, coarse ? smooth(0.085, 0.115, lerp(-0.03, end, t)) : 0),
      });
      const digit = (base, bend, lengths, radius, weigh, spread, dark) => {
        // A chain of bones in one plane, rounded at the tip.
        const chain = [base];
        let angle = bend[0];
        for (let i = 0; i < lengths.length; i++) {
          const [a, b, c] = chain[i];
          chain.push([a + Math.cos(angle) * lengths[i], b + spread * lengths[i], c - Math.sin(angle) * lengths[i]]);
          angle += bend[i + 1] ?? 0;
        }
        const last = chain.length - 1;
        this.skin.surface({
          name: `finger${side}`, rows: this.level > 0 ? [0, 0.5, 1, 1.01] : [0, 1 / 3, 2 / 3, 0.93, 1, 1.01], cols: this.n(6, 4), closed: true, paint: paint(dark), weigh,
          at: (s, t) => {
            const f = Math.min(1, t) * last;
            const i = Math.min(last - 1, Math.floor(f));
            const p = [0, 1, 2].map((q) => lerp(chain[i][q], chain[i + 1][q], f - i));
            const r = radius * lerp(1.06, 0.80, t) * (t > 1 ? 0 : t > 0.97 ? 0.45 : 1);
            const a = s * Math.PI * 2;
            return at(p[0] + Math.sin(a) * r * 0.35, p[1] + Math.cos(a) * r, p[2] + Math.sin(a) * r);
          },
        });
      };
      if (!coarse) {
        const fingers = [[0.0290, 0.083, 0.0096, 0.03], [0.0098, 0.092, 0.0100, 0.01], [-0.0095, 0.086, 0.0096, -0.01], [-0.0275, 0.068, 0.0086, -0.05]];
        fingers.forEach(([b, length, r, spread], i) => {
          if (grip) {
            digit([0.080, b, 0.001], [0.22, 1.35, 0.75], [length * 0.42, length * 0.33, length * 0.25], r, () => bones.Hand, 0, 0.98);
            return;
          }
          const curl = 0.2 + 0.07 * i;
          digit([0.078, b, 0.001], [curl * 0.8, 0.34, 0.3], [length * 0.45, length * 0.32, length * 0.23], r, (s, t) => mixWeights(bones.Hand, bones.Fingers, smooth(0, 0.25, t)), spread, 0.98);
        });
      }
      if (this.level < 3 && grip) digit([0.026, 0.033, -0.003], [0.8, 0.6, 0.35], [0.036, 0.032, 0.024], 0.0125, () => bones.Hand, 0.16, 1);
      else if (this.level < 3) digit([0.010, 0.017, -0.005], [0.42, -0.05, 0.05], [0.036, 0.032, 0.024], 0.0125, () => bones.Hand, 0.52, 1);
    }
  }

  /** Bones as objects, each with the rotation 0 in the bind pose. */
  skeletonBones() {
    const bones = new Map();
    for (const [name, [parent, p]] of Object.entries(this.joints)) {
      const bone = new Bone();
      bone.name = name;
      const from = parent ? this.joints[parent][1] : [0, 0, 0];
      bone.position.set(p[0] - from[0], p[1] - from[1], p[2] - from[2]);
      if (parent) bones.get(parent).add(bone);
      bones.set(name, bone);
    }
    return [...bones.values()];
  }
}
