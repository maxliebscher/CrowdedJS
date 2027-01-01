import { AnimationClip, Matrix4, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { createRandom } from '../random.js';
import { PANELS, SIDES } from './figure.js';
import { bell, clamp, lerp, smooth } from './skin.js';

// Movements as formulas. Feet are placed first, then the pelvis, and the legs
// are solved between them, so that a resting foot stays where it is.

const TAU = Math.PI * 2;
const FPS = 30;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const turn = (x, y = 0, z = 0) => new Quaternion().setFromAxisAngle(Y, y).multiply(new Quaternion().setFromAxisAngle(X, x)).multiply(new Quaternion().setFromAxisAngle(Z, z));
const vec = (p) => new Vector3(p[0], p[1], p[2]);

/** Rotation that takes one pair of direction and hinge to another. */
function between(from, hingeFrom, to, hingeTo) {
  const basis = (u, h) => new Matrix4().makeBasis(u, h, new Vector3().crossVectors(u, h));
  return new Quaternion().setFromRotationMatrix(basis(to, hingeTo).multiply(basis(from, hingeFrom).transpose()));
}

/** Two bones that reach from `root` to `target` and bend towards `pole`. Returns both directions, the hinge and what is missing. */
function reach(root, target, pole, a, b) {
  const way = target.clone().sub(root);
  const whole = way.length();
  const d = clamp(whole, Math.abs(a - b) + 1e-4, (a + b) * 0.9998);
  way.normalize();
  const side = pole.clone().addScaledVector(way, -pole.dot(way)).normalize();
  const cos = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const upper = way.clone().multiplyScalar(cos).addScaledVector(side, Math.sqrt(1 - cos * cos));
  const middle = root.clone().addScaledVector(upper, a);
  const lower = root.clone().addScaledVector(way, d).sub(middle).normalize();
  return { upper, lower, hinge: new Vector3().crossVectors(way, side).normalize(), missing: whole - d };
}

class Poser {
  constructor(figure, bones) {
    this.f = figure;
    this.bones = new Map(bones.map((b) => [b.name, b]));
    this.rest = new Map(Object.entries(figure.joints).map(([name, [, p]]) => [name, vec(p)]));
    this.world = new Map(); // name -> { p, q }
    this.limbs = {};
    for (const [side] of SIDES) {
      const j = (n) => this.rest.get(side + n);
      const part = (a, b) => ({ dir: b.clone().sub(a).normalize(), length: b.distanceTo(a) });
      const leg = [part(j('UpLeg'), j('Leg')), part(j('Leg'), j('Foot'))];
      const arm = [part(j('Arm'), j('ForeArm')), part(j('ForeArm'), j('Hand'))];
      const hinge = (dir, pole) => new Vector3().crossVectors(dir, pole.clone().addScaledVector(dir, -pole.dot(dir))).normalize();
      this.limbs[side] = { leg, arm, legHinge: leg.map((l) => hinge(l.dir, Z)), armHinge: arm.map((l) => hinge(l.dir, Z.clone().negate())) };
    }
    this.solver = figure.skirt ? new SkirtSolver(this) : null;
    this.legLength = this.limbs.Left.leg[0].length + this.limbs.Left.leg[1].length;
  }

  /** Sets a bone from a rotation relative to its parent; parents first. */
  local(name, q, position = null) {
    const [parent] = this.f.joints[name];
    const bone = this.bones.get(name);
    bone.quaternion.copy(q);
    const from = parent ? this.world.get(parent) : null;
    const p = position ?? (from ? this.rest.get(name).clone().sub(this.rest.get(parent)).applyQuaternion(from.q).add(from.p) : this.rest.get(name).clone());
    this.world.set(name, { p, q: from ? from.q.clone().multiply(q) : q.clone() });
    if (!parent) bone.position.copy(p);
  }

  global(name, q) {
    const [parent] = this.f.joints[name];
    this.local(name, this.world.get(parent).q.clone().invert().multiply(q));
  }

  leg(side, ankle, pitch, yaw, toe) {
    const { leg, legHinge } = this.limbs[side];
    const root = this.rest.get(`${side}UpLeg`).clone().sub(this.rest.get('Hips')).applyQuaternion(this.world.get('Hips').q).add(this.world.get('Hips').p);
    const pole = new Vector3(Math.sin(yaw * 0.8), 0, Math.cos(yaw * 0.8));
    const r = reach(root, ankle, pole, leg[0].length, leg[1].length);
    this.global(`${side}UpLeg`, between(leg[0].dir, legHinge[0], r.upper, r.hinge));
    this.global(`${side}Leg`, between(leg[1].dir, legHinge[1], r.lower, r.hinge));
    this.global(`${side}Foot`, turn(-pitch, yaw));
    this.local(`${side}ToeBase`, turn(-toe));
    return r.missing;
  }

  /** Arm by angles: forward swing, distance from the body, inward turn, bend of the elbow, turn of the hand, bend of the wrist. */
  arm(side, { swing = 0, apart = 0.12, inward = 0.15, bend = 0.25, roll = 0, wrist = 0, curl = 0, shrug = 0 }) {
    const k = side === 'Left' ? 1 : -1;
    this.local(`${side}Shoulder`, turn(0, 0, k * shrug));
    const set = (away) => {
      this.local(`${side}Arm`, new Quaternion().setFromAxisAngle(X, -swing).multiply(new Quaternion().setFromAxisAngle(Z, k * (away - 0.2))).multiply(new Quaternion().setFromAxisAngle(Y, -k * inward)));
      this.local(`${side}ForeArm`, new Quaternion().setFromAxisAngle(X, -bend).multiply(new Quaternion().setFromAxisAngle(Y, -k * roll)));
      this.local(`${side}Hand`, turn(-wrist));
      this.local(`${side}Fingers`, turn(0));
    };
    set(apart);
    // Hands hang outside a wide skirt.
    if (this.solver && this.solver.depth(side) < 0) {
      let [low, high] = [apart, apart + 0.7];
      for (let i = 0; i < 9; i++) {
        const middle = (low + high) / 2;
        set(middle);
        if (this.solver.depth(side) < 0) low = middle; else high = middle;
      }
      set(high);
    }
    this.local(`${side}Hand`, turn(-wrist));
    this.local(`${side}Fingers`, this.curl(side, curl));
  }

  curl(side, amount) {
    // Fingers close towards the palm, which faces the body.
    return new Quaternion().setFromAxisAngle(Z, -amount * (side === 'Left' ? 1 : -1));
  }

  /** Arm whose hand holds something fixed to the chest or, with `still`, something that glides along with the walker. */
  grip(side, { target, pole, curl = 0.5, hand = null, still = false }) {
    const { arm, armHinge } = this.limbs[side];
    const chest = this.world.get('Spine1');
    this.local(`${side}Shoulder`, turn(0));
    const root = this.rest.get(`${side}Arm`).clone().sub(this.rest.get('Spine1')).applyQuaternion(chest.q).add(chest.p);
    const goal = still ? vec(target) : vec(target).sub(this.rest.get('Spine1')).applyQuaternion(chest.q).add(chest.p);
    const r = reach(root, goal, vec(pole).applyQuaternion(chest.q), arm[0].length, arm[1].length);
    this.global(`${side}Arm`, between(arm[0].dir, armHinge[0], r.upper, r.hinge));
    this.global(`${side}ForeArm`, between(arm[1].dir, armHinge[1], r.lower, r.hinge));
    if (hand) {
      // The hand lies as the thing asks for: where the fingers point and where the palm looks.
      const { down, out } = this.f.axes[side];
      this.global(`${side}Hand`, chest.q.clone().multiply(between(vec(down), vec(out).negate(), vec(hand.along), vec(hand.palm))));
    } else this.local(`${side}Hand`, turn(0));
    this.local(`${side}Fingers`, this.curl(side, curl));
  }
}

/** How far the ring of skirt bones must lean out so that the legs stay inside. */
class SkirtSolver {
  constructor(poser) {
    this.poser = poser;
    const { f } = poser;
    const { point, hem, long, gap } = f.skirt;
    this.long = long;
    this.gap = gap;
    this.rows = Array.from({ length: 12 }, (_, i) => {
      const r = lerp(1.02, hem, i / 11);
      const ring = Array.from({ length: 32 }, (_, k) => { const p = point((k / 32) * TAU, r); return [Math.atan2(p[0], p[2]), Math.hypot(p[0], p[2])]; }).sort((a, b) => a[0] - b[0]);
      return { y: f.y(r), r, ring };
    });
    this.low = this.rows[11].y;
    this.pivots = ['PanelA', 'PanelB'].map((name) => Array.from({ length: PANELS }, (_, i) => poser.rest.get(`${name}${i}`)).filter(Boolean));
  }

  radius(angle, y) {
    const at = ({ ring }) => {
      const n = ring.length;
      let i = ring.findIndex((e) => e[0] > angle);
      if (i < 0) i = 0;
      const [a, b] = [ring[(i + n - 1) % n], ring[i]];
      const span = (b[0] - a[0] + TAU) % TAU || 1;
      return lerp(a[1], b[1], clamp(((angle - a[0] + TAU) % TAU) / span));
    };
    let i = 0;
    while (i < 10 && y < this.rows[i + 1].y) i++;
    const [a, b] = [this.rows[i], this.rows[i + 1]];
    return lerp(at(a), at(b), clamp((a.y - y) / (a.y - b.y)));
  }

  /** Points around both legs, in the space of the resting hips. */
  points() {
    const { f, world, rest } = this.poser;
    const hips = world.get('Hips');
    const back = hips.q.clone().invert();
    const out = [];
    const size = f.wide;
    for (const [side] of SIDES) {
      const at = (n) => world.get(side + n).p;
      const parts = [[at('UpLeg'), at('Leg'), 0.092, 0.064, 9], [at('Leg'), at('Foot'), 0.064, 0.05, 6]];
      if (this.long) parts.push([at('Foot'), at('ToeBase'), 0.045, 0.045, 2]);
      for (const [a, b, ra, rb, n] of parts) {
        for (let i = 1; i <= n; i++) {
          const c = a.clone().lerp(b, i / n).sub(hips.p).applyQuaternion(back).add(rest.get('Hips'));
          const r = lerp(ra, rb, i / n) * size;
          for (let k = 0; k < 8; k++) out.push([c.x + r * Math.sin(k * TAU / 8), c.y, c.z + r * Math.cos(k * TAU / 8)]);
        }
      }
    }
    return out;
  }

  /** Room between a hand and the skirt at rest; negative inside. */
  depth(side) {
    const { world, rest, f } = this.poser;
    const hips = world.get('Hips');
    const back = hips.q.clone().invert();
    let room = Infinity;
    const [a, b] = [world.get(`${side}Hand`).p, world.get(`${side}Fingers`).p];
    for (const [t, thick] of [[0, 0.034], [1, 0.042], [1.8, 0.034]]) {
      const p = a.clone().lerp(b, t).sub(hips.p).applyQuaternion(back).add(rest.get('Hips'));
      if (p.y > this.rows[0].y || p.y < this.low) continue;
      room = Math.min(room, Math.hypot(p.x, p.z) - this.radius(Math.atan2(p.x, p.z), p.y) - thick * f.size);
    }
    return room;
  }

  solve(margin = 0.02) {
    const points = this.points();
    const result = [new Float64Array(PANELS), new Float64Array(PANELS)];
    const middle = this.pivots[1]?.[0]?.y ?? -1;
    for (let ring = 0; ring < (this.long ? 2 : 1); ring++) {
      const need = result[ring];
      for (const [x, y, z] of points) {
        if (y < this.low - 0.02 || y > this.pivots[ring][0].y - 0.08) continue;
        const share = ring === 0 && this.long && y < middle ? 0.55 : 1; // the upper part follows the feet halfway
        const angle = Math.atan2(x, z);
        if (this.gap && Math.abs(angle) < this.gap(y) - 0.25) continue;
        const u = ((angle / TAU) * PANELS + PANELS) % PANELS;
        const i = Math.floor(u) % PANELS;
        const pivot = this.pivots[ring];
        const inner = lerp(Math.hypot(pivot[i].x, pivot[i].z), Math.hypot(pivot[(i + 1) % PANELS].x, pivot[(i + 1) % PANELS].z), u - Math.floor(u));
        const depth = pivot[0].y - y;
        // The lower ring starts where the upper one has carried it.
        let shift = 0;
        let lean = 0;
        if (ring) {
          lean = lerp(result[0][i], result[0][(i + 1) % PANELS], u - Math.floor(u));
          shift = Math.sin(lean) * (this.pivots[0][0].y - pivot[0].y);
        }
        const wanted = Math.atan2(Math.hypot(x, z) + margin - inner - shift, depth);
        const has = Math.atan2(this.radius(angle, y) - inner, depth);
        const push = Math.min(1.15, wanted - has - lean);
        if (push <= 0) continue;
        for (let k = 0; k < PANELS; k++) {
          const d = Math.abs(((k - u + PANELS * 1.5) % PANELS) - PANELS / 2) * 45;
          need[k] = Math.max(need[k], push * share * smooth(105, 45, d));
        }
      }
    }
    return result;
  }

  /** Every panel tips forward as a whole, by an angle for its direction and ring. */
  drape(angle) {
    for (let i = 0; i < PANELS; i++) {
      for (const [ring, name] of (this.long ? ['PanelA', 'PanelB'] : ['PanelA']).entries()) this.poser.local(`${name}${i}`, turn(-angle((i / PANELS) * TAU, ring, Boolean(this.gap))));
    }
  }

  apply(lean) {
    for (let i = 0; i < PANELS; i++) {
      const a = (i / PANELS) * TAU;
      // Leaning out turns around the level line across the panel.
      const axis = new Vector3(-Math.cos(a), 0, Math.sin(a));
      this.poser.local(`PanelA${i}`, new Quaternion().setFromAxisAngle(axis, lean[0][i]));
      if (this.long) this.poser.local(`PanelB${i}`, new Quaternion().setFromAxisAngle(axis, lean[1][i]));
    }
  }
}

/** Widest lean around each moment, then rounded: cloth is pushed at once and falls back slowly. */
function calm(frames, loop) {
  const n = frames.length;
  const at = (i) => (loop ? frames[(i + n * 4) % n] : frames[clamp(i, 0, n - 1)]);
  const wide = frames.map((_, i) => at(i).map((ring, r) => ring.map((_, k) => Math.max(...[-2, -1, 0, 1, 2, 3].map((d) => at(i - d)[r][k])))));
  const get = (i) => (loop ? wide[(i + n * 4) % n] : wide[clamp(i, 0, n - 1)]);
  const weights = [-3, -2, -1, 0, 1, 2, 3].map((d) => [d, Math.exp(-(d * d) / 6)]);
  const sum = weights.reduce((s, [, w]) => s + w, 0);
  return wide.map((rings, i) => rings.map((ring, r) => ring.map((_, k) => weights.reduce((s, [d, w]) => s + w * get(i + d)[r][k], 0) / sum)));
}

/** Runs `pose(time)` for every frame and collects the tracks. */
function record(poser, name, duration, pose, extra = null) {
  const { f, bones } = poser;
  const count = Math.round(duration * FPS);
  const times = new Float32Array(count + 1).map((_, i) => i / FPS);
  const { solver } = poser;
  const leans = [];
  const values = new Map([...bones.keys()].map((n) => [n, new Float32Array((count + 1) * 4)]));
  const hips = new Float32Array((count + 1) * 3);
  const last = new Map();
  let slack = 0;
  const run = (i, lean) => {
    slack = Math.max(slack, pose(i / count, (i / count) * duration) ?? 0);
    if (lean) solver.apply(lean);
    else if (solver && extra?.drape) solver.drape(extra.drape);
    if (f.joints.Basket) {
      const yaw = new Vector3(0, 0, 1).applyQuaternion(poser.world.get('Hips').q);
      const swing = extra?.swing?.(i / count) ?? [0, 0];
      poser.global('Basket', turn(swing[0], Math.atan2(yaw.x, yaw.z) + 0.25, swing[1]));
    }
  };
  if (solver && !extra?.drape) {
    for (let i = 0; i < count; i++) { run(i); leans.push(solver.solve()); }
  }
  const soft = !solver ? null : extra?.drape ? null : calm(leans.map((l) => l.map((r) => [...r])), true);
  for (let i = 0; i <= count; i++) {
    const t = (i % count) / count;
    const lean = soft?.[i % count].map((ring, r) => ring.map((v, k) => v + (extra?.sway?.(t, (k / PANELS) * TAU, r) ?? 0)));
    run(i % count, lean);
    for (const [n, bone] of bones) {
      const q = bone.quaternion;
      const before = last.get(n);
      if (before && before.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      last.set(n, q.clone());
      q.toArray(values.get(n), i * 4);
    }
    bones.get('Hips').position.toArray(hips, i * 3);
  }
  const tracks = [new VectorKeyframeTrack('Hips.position', times, hips)];
  for (const [n, v] of values) {
    const still = v.every((x, i) => Math.abs(x - (i % 4 === 3 ? 1 : 0)) < 1e-7);
    if (!still) tracks.push(new QuaternionKeyframeTrack(`${n}.quaternion`, times, v));
  }
  const clip = new AnimationClip(name, duration, tracks);
  clip.userData = { missing: slack };
  return clip;
}

// ------------------------------------------------------------------ walking

/** Path of one foot: the heel lands, the sole rolls down, rests and rolls off over the ball. */
function stepPath({ stride, ahead, foot, ankle, duty = 0.61, land = 0.32, push = 0.98 }) {
  const ball = { z: 0.137 * foot, y: ankle - 0.02 * foot };
  const heel = { z: -0.062 * foot, y: ankle };
  const pitchAt = (t) => {
    if (t < 0.10) return land * (1 - smooth(0, 0.10, t));
    if (t < 0.34) return 0;
    if (t < duty) { const u = (t - 0.34) / (duty - 0.34); return -push * u * u * (1.6 - 0.6 * u); }
    const u = (t - duty) / (1 - duty);
    return lerp(-push, land, smooth(0.02, 0.86, u));
  };
  const stance = (t) => {
    const z = ahead - stride * t; // the ankle if the sole were flat
    const p = pitchAt(t);
    const c = Math.cos(p);
    const s = Math.sin(p);
    if (p >= 0) return [heel.y * c - heel.z * s, z + heel.z - heel.z * c - heel.y * s]; // around the heel
    return [ball.y * c + ball.z * -s + 0.02 * foot, z + ball.z - ball.z * c - ball.y * s];
  };
  const e = 1e-3;
  const [y0, z0] = stance(duty);
  const [y0b, z0b] = stance(duty - e);
  const [y1, z1] = stance(0);
  const [y1b, z1b] = stance(e);
  const air = 1 - duty;
  const v0 = [(y0 - y0b) / e * air, (z0 - z0b) / e * air];
  // The heel comes down in the last moment instead of skimming over the ground.
  const v1 = [(y1b - y1) / e * air - 0.13 * foot, (z1b - z1) / e * air];
  const hermite = (a, b, va, vb, u) => a * (1 + 2 * u) * (1 - u) ** 2 + va * u * (1 - u) ** 2 + b * u * u * (3 - 2 * u) + vb * u * u * (u - 1);
  return (phase) => {
    const t = ((phase % 1) + 1) % 1;
    const pitch = pitchAt(t);
    if (t <= duty) {
      const [y, z] = stance(t);
      return { y, z, pitch, toe: pitch < 0 ? -pitch : 0, down: true };
    }
    const u = (t - duty) / air;
    let y = hermite(y0, y1, v0[0] * 0.5, v1[0], u);
    const z = hermite(z0, z1, v0[1], v1[1], u);
    const toe = -Math.min(0, pitch) * smooth(0.45, 0, u);
    // Room below the toes.
    const tip = ball.y * Math.cos(pitch) - ball.z * Math.sin(pitch) + 0.07 * foot * Math.max(0, Math.sin(-(pitch + toe)));
    y = Math.max(y, tip + 0.02 * foot + foot * (0.014 * Math.sin(Math.PI * u) + 0.024 * smooth(0, 0.1, u) * smooth(1, 0.6, u)));
    return { y, z, pitch, toe, down: false };
  };
}

function walking(poser, { name, stride, period, swing, lean, hold, sway = 1, bend = 0.28 }) {
  const { f } = poser;
  const L = poser.legLength;
  const ankle = poser.rest.get('LeftFoot').y;
  const frames = Math.round(period * FPS);
  const length = stride * L;
  const path = stepPath({ stride: length, ahead: length * 0.248, foot: f.foot, ankle });
  const track = 0.062 * f.wide;
  const hip = poser.rest.get('Hips').y;
  const pelvis = (t, drop) => {
    const p = new Vector3(0.018 * f.wide * sway * Math.cos(TAU * (t - 0.32)), hip - drop + 0.007 * L * Math.cos(2 * TAU * (t - 0.33)), 0.012 * Math.cos(2 * TAU * (t - 0.05)) * L);
    const q = turn(lean * 0.35, -0.085 * Math.cos(TAU * (t - 0.02)), 0.038 * Math.cos(TAU * (t - 0.17)) * sway);
    return { p, q };
  };
  const feet = (t) => [['Left', 1, 0], ['Right', -1, 0.5]].map(([side, k, shift]) => ({ side, k, ...path(t + shift) }));
  const legs = (t, drop) => {
    const { p, q } = pelvis(t, drop);
    poser.local('Hips', q, p);
    let missing = 0;
    for (const s of feet(t)) missing = Math.max(missing, poser.leg(s.side, new Vector3(s.k * track, s.y, s.z), s.pitch, s.k * 0.11, s.toe));
    return missing;
  };
  // How far the pelvis must sink at each moment so that both feet reach the ground, rounded over time.
  const need = Array.from({ length: frames }, (_, i) => {
    let drop = 0;
    for (let k = 0; k < 40; k++) {
      const missing = legs(i / frames, drop);
      if (missing <= 0) break;
      drop += missing * 1.05 + 1e-5;
    }
    return drop;
  });
  const at = (list, i) => list[((i % frames) + frames) % frames];
  const wide = need.map((_, i) => Math.max(...[-2, -1, 0, 1, 2].map((d) => at(need, i + d))));
  const drops = wide.map((_, i) => [-2, -1, 0, 1, 2].reduce((sum, d) => sum + at(wide, i + d) * [0.38, 0.24, 0.07][Math.abs(d)], 0) + 0.002 * L);
  return record(poser, name, frames / FPS, (t) => {
    const missing = legs(t, drops[Math.round(t * frames) % frames]);
    const c = Math.cos(TAU * (t - 0.02));
    poser.local('Spine', turn(lean * 0.4 + 0.012 * Math.cos(2 * TAU * t), 0.07 * c, -0.03 * Math.cos(TAU * (t - 0.17)) * sway));
    poser.local('Spine1', turn(lean * 0.45, 0.085 * c, -0.018 * Math.cos(TAU * (t - 0.17)) * sway));
    poser.local('Neck', turn(-lean * 0.45, -0.035 * c, 0));
    poser.local('Head', turn(-lean * 0.55 + 0.012 * Math.cos(2 * TAU * (t - 0.1)), -0.035 * c, 0.006 * Math.cos(TAU * t)));
    for (const [side, k] of SIDES) {
      if (hold[side]) { poser.grip(side, typeof hold[side] === 'function' ? hold[side](t) : hold[side]); continue; }
      const s = -k * Math.cos(TAU * (t - 0.04)); // against the leg of the same side
      poser.arm(side, { swing: 0.02 + lean * 0.3 + swing * (s > 0 ? 0.85 : 1.05) * s, apart: 0.15 + 0.015 * s, inward: 0.22, bend: bend + swing * 0.55 * smooth(-0.8, 1, s), roll: 0.25, wrist: 0.05 + 0.08 * s, curl: 0.28 });
    }
    return missing;
  }, {
    sway: (t, a, ring) => (0.022 + 0.02 * ring) * (Math.sin(TAU * t) * Math.sin(a) + 0.6 * Math.cos(2 * TAU * t + 0.6) * Math.cos(a)) + 0.01 * ring * Math.sin(2 * TAU * t + 3 * a),
    swing: (t) => [0.07 * Math.sin(2 * TAU * t + 0.8), 0.03 * Math.sin(TAU * t)],
  });
}

// ------------------------------------------------------------------ standing

/** Sum of a few slow waves that close after one round. */
const drift = (random) => {
  const list = [1, 2, 3].map((n) => [n, random() * TAU, (0.6 + 0.4 * random()) / n]);
  return (t) => list.reduce((s, [n, p, a]) => s + a * Math.sin(TAU * n * t + p), 0);
};

function standing(poser, { name, duration, seed, hold, act }) {
  const { f } = poser;
  const random = createRandom(seed, 5);
  const side = random() < 0.5 ? 1 : -1; // the leg that carries the weight
  const w = f.wide;
  const waves = Array.from({ length: 10 }, () => drift(random));
  const ankle = poser.rest.get('LeftFoot').y;
  const hip = poser.rest.get('Hips').y;
  const forward = 0.07 + 0.05 * random();
  const still = createRandom(seed, 9);
  const arms = Object.fromEntries(SIDES.map(([s]) => [s, { swing: 0.02 + 0.10 * still(), apart: 0.11 + 0.03 * still(), inward: 0.08 + 0.2 * still(), bend: 0.22 + 0.25 * still(), roll: 0.1 + 0.25 * still(), curl: 0.2 + 0.2 * still() }]));
  return record(poser, name, duration, (t, time) => {
    const breath = Math.sin(TAU * t * Math.round(duration / 3.6));
    const x = side * w * (0.030 + 0.010 * waves[0](t));
    poser.local('Hips', turn(0.0, 0.05 * side + 0.02 * waves[1](t), side * (0.045 + 0.012 * waves[0](t))), new Vector3(x, hip - 0.0125 * poser.legLength - 0.002, -0.01 * w + 0.006 * waves[2](t)));
    let missing = 0;
    for (const [s, k] of SIDES) {
      const free = k !== side;
      missing = Math.max(missing, poser.leg(s, new Vector3(k * w * (free ? 0.125 : 0.07), ankle, w * (free ? forward : -0.015)), 0, k * (free ? 0.42 : 0.16), 0));
    }
    const a = act(t, time, waves);
    poser.local('Spine', turn(0.01 + (a.lean ?? 0) * 0.5, 0.35 * (a.twist ?? 0), -side * 0.035 - 0.01 * waves[0](t)));
    poser.local('Spine1', turn(-0.012 * breath + (a.lean ?? 0) * 0.5, 0.65 * (a.twist ?? 0) - 0.03 * side, -side * 0.018));
    poser.local('Neck', turn((a.nod ?? 0) * 0.4, (a.look ?? 0) * 0.4, (a.tip ?? 0) * 0.4));
    poser.local('Head', turn((a.nod ?? 0) * 0.6, (a.look ?? 0) * 0.6, (a.tip ?? 0) * 0.6));
    for (const [s] of SIDES) {
      if (hold[s]) poser.grip(s, hold[s]);
      else {
        const base = arms[s];
        const more = a[s] ?? {};
        poser.arm(s, { ...base, bend: base.bend + 0.02 * waves[4](t), ...more, shrug: 0.008 * breath + (more.shrug ?? 0) });
      }
    }
    return missing;
  }, { sway: (t, a) => 0.006 * Math.sin(TAU * t + a), swing: (t) => [0.02 * Math.sin(TAU * t * 2), 0] });
}

/** Height of the seat for the clip `sit`, for a person of 1.72 m; it grows with the person. */
export const SEAT = 0.46;

/** On a bench or a box, feet on the ground, hands before the body. */
function sitting(poser, { seed, hold }) {
  const { f } = poser;
  const random = createRandom(seed, 15);
  const w = f.wide;
  const waves = Array.from({ length: 6 }, () => drift(random));
  const ankle = poser.rest.get('LeftFoot').y;
  // The hip joints stay over the seat, the shins close to upright.
  const [thigh, shin] = poser.limbs.Left.leg.map((l) => l.length);
  const seat = SEAT * (thigh + shin) / 0.82;
  const drop = poser.rest.get('LeftUpLeg').y - (seat + 0.085 * w);
  const hip = poser.rest.get('Hips').y - drop;
  const down = seat + 0.085 * w - ankle;
  const reach = Math.sqrt(Math.max(0, thigh ** 2 - Math.max(0, down - shin) ** 2)) * 0.99;
  const hands = 0.5 + 0.2 * random();
  return record(poser, 'sit', 8, (t) => {
    const breath = Math.sin(TAU * t * 2);
    poser.local('Hips', turn(-0.10, 0.02 * waves[0](t), 0), new Vector3(0, hip, 0));
    let missing = 0;
    for (const [s, k] of SIDES) missing = Math.max(missing, poser.leg(s, new Vector3(k * w * 0.13, ankle, reach + (k > 0 ? 0.05 : -0.02) * w), 0, k * 0.22, 0));
    poser.local('Spine', turn(0.10, 0.04 * waves[1](t), 0.015 * waves[2](t)));
    poser.local('Spine1', turn(0.10 - 0.012 * breath, 0.05 * waves[1](t), 0));
    poser.local('Neck', turn(-0.05, 0.10 * waves[3](t), 0));
    poser.local('Head', turn(-0.02 + 0.04 * waves[4](t), 0.25 * waves[3](t), 0.02 * waves[5](t)));
    for (const [s] of SIDES) {
      if (hold[s]) poser.grip(s, hold[s]);
      else poser.arm(s, { swing: hands + 0.015 * breath, apart: 0.16, inward: 0.3, bend: 1.0 + 0.03 * waves[2](t), roll: 0.7, curl: 0.45, shrug: 0.006 * breath });
    }
    return missing;
  }, {
    // Cloth lies on the thighs and falls from the knees, behind it hangs down. Open coats fall beside the legs.
    drape: (a, ring, open) => { const front = smooth(-0.5, 0.65, Math.cos(a)); return ring ? -1.42 * front : lerp(-0.12, open ? 0.62 : 1.5, front); },
    swing: () => [0, 0],
  });
}

/** Where the clip `haul` holds the shafts, in metres from the walker: height, distance behind, distance to each side. */
export const SHAFTS = { height: 0.9, behind: 0.2, apart: 0.3 };

/** Both hands low behind the body on a pair of shafts, the wrists just above and before them. */
const shafts = Object.fromEntries(SIDES.map(([side, k]) => [side, { target: [k * SHAFTS.apart, SHAFTS.height + 0.06, 0.03 - SHAFTS.behind], pole: [k * 0.5, 0, -1], curl: 1.1, still: true }]));

/** Point on a closed round of `[moment, x, y, z]`, smooth at every stop. */
function round(stops, t) {
  const n = stops.length;
  let i = stops.findIndex(([at]) => at > t);
  if (i < 0) i = n;
  const at = (k) => stops[(k + n * 2) % n].slice(1);
  const [t0, t1] = [i ? stops[i - 1][0] : stops[n - 1][0] - 1, i < n ? stops[i][0] : stops[0][0] + 1];
  const u = (t - t0) / (t1 - t0);
  const [a, b, c, d] = [at(i - 2), at(i - 1), at(i), at(i + 1)];
  return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u ** 3));
}

/** Broadcasting seed: the left hand holds the apron or bag, the right one reaches in and casts a wide bow with every second step. */
const sower = (size) => ({
  Left: { target: [0.13 * size, 0.98 * size, 0.23 * size], pole: [0.7, -0.4, -0.5], curl: 0.9 },
  Right: (t) => ({ target: round([[0.02, 0.05, 1.0, 0.25], [0.2, -0.12, 1.12, 0.36], [0.38, -0.46, 1.22, 0.38], [0.52, -0.66, 1.2, 0.08], [0.68, -0.52, 1.02, 0.02], [0.85, -0.2, 0.98, 0.2]], t).map((v) => v * size), pole: [-0.6, -0.5, -0.5], curl: lerp(0.15, 0.9, smooth(0.62, 0.95, t) + smooth(0.24, 0.05, t)) }),
});

/** Height of the saddle for the clip `ride`, above the ground the horse walks on. */
export const SADDLE = 1.5;

/** Astride, rocking twice per second or so with a walking horse, both hands on the reins. */
function riding(poser, { seed, hold }) {
  const { f } = poser;
  const random = createRandom(seed, 21);
  const w = f.wide;
  const waves = Array.from({ length: 4 }, () => drift(random));
  const [thigh, shin] = poser.limbs.Left.leg.map((l) => l.length);
  const k0 = (thigh + shin) / 0.82;
  const hipJoint = poser.rest.get('LeftUpLeg').y;
  const drop = hipJoint - (SADDLE + 0.09 * w);
  const hip = poser.rest.get('Hips').y - drop;
  return record(poser, 'ride', 4.4, (t) => {
    const bob = Math.sin(TAU * 8 * t);
    const rock = Math.sin(TAU * 4 * t);
    poser.local('Hips', turn(-0.06 + 0.035 * Math.cos(TAU * 8 * t), 0, 0.025 * rock), new Vector3(0.012 * rock, hip + 0.012 * bob, 0.01 * Math.cos(TAU * 8 * t)));
    let missing = 0;
    for (const [s, k] of SIDES) missing = Math.max(missing, poser.leg(s, new Vector3(k * 0.34 * k0, SADDLE - 0.60 * k0 + 0.006 * bob, 0.10 * k0 + 0.01 * rock * k), 0.12, k * 0.75, 0));
    poser.local('Spine', turn(0.05 - 0.025 * bob, 0.02 * waves[0](t), -0.015 * rock));
    poser.local('Spine1', turn(0.05 - 0.02 * bob, 0.03 * waves[0](t), -0.012 * rock));
    poser.local('Neck', turn(-0.02, 0.1 * waves[1](t), 0));
    poser.local('Head', turn(0.03 + 0.02 * bob, 0.22 * waves[1](t), 0));
    for (const [s, k] of SIDES) poser.grip(s, hold[s] ?? { target: [k * 0.07, SADDLE + 0.24 * k0, 0.34 * k0 + 0.008 * bob], pole: [k * 0.6, -0.6, -0.5], curl: 1.0, still: true });
    return missing;
  }, {
    swing: () => [0, 0],
  });
}

/**
 * Rowing with a pair of oars, facing the stern (+Z). Metres above the floor of the boat, the seat below the hips:
 * height of the thwart, place of the tholes, the oar inside of them, seconds of one stroke.
 */
export const ROWING = { seat: 0.28, thole: [0.84, 0.52, 0.36], inboard: 0.74, stroke: 3.2 };

/** Oars at a moment of the clip `row`, in radians: `sweep` brings the handle towards the stern, `dip` lowers the blade. */
export function oarAt(seconds, out = {}) {
  const t = (((seconds / ROWING.stroke) % 1) + 1) % 1;
  const drive = 0.42;
  const pull = t < drive ? smooth(0, 1, t / drive) : 1 - smooth(0, 1, (t - drive) / (1 - drive));
  const wet = smooth(-0.03, 0.05, t) * smooth(drive + 0.03, drive - 0.05, t) + smooth(0.96, 1.04, t);
  out.sweep = lerp(0.52, -0.22, pull);
  out.dip = lerp(0.08, 0.30, wet);
  out.pull = pull;
  return out;
}

/** Seated with both feet against a stretcher, the back swings with the oars. */
function rowing(poser, { seed }) {
  const { f } = poser;
  const random = createRandom(seed, 33);
  const w = f.wide;
  const waves = Array.from({ length: 2 }, () => drift(random));
  const k0 = poser.limbs.Left.leg.reduce((sum, l) => sum + l.length, 0) / 0.82;
  const hip = poser.rest.get('Hips').y - (poser.rest.get('LeftUpLeg').y - (ROWING.seat + 0.085 * w));
  const oar = {};
  return record(poser, 'row', ROWING.stroke, (t) => {
    const { sweep, dip, pull } = oarAt(t * ROWING.stroke, oar);
    const lean = lerp(0.36, -0.20, pull);
    poser.local('Hips', turn(0.35 * lean, 0, 0), new Vector3(0, hip, 0));
    let missing = 0;
    for (const [side, k] of SIDES) missing = Math.max(missing, poser.leg(side, new Vector3(k * w * 0.13, 0.12 * k0, 0.62 * k0), -0.35, k * 0.2, 0));
    poser.local('Spine', turn(0.45 * lean, 0, 0));
    poser.local('Spine1', turn(0.35 * lean, 0, 0));
    poser.local('Neck', turn(-0.4 * lean, 0.05 * waves[0](t), 0));
    poser.local('Head', turn(-0.4 * lean, 0.12 * waves[1](t), 0));
    const [x, y, z] = ROWING.thole;
    const grip = ROWING.inboard - 0.07; // the hand lies just before the end of the handle
    for (const [side, k] of SIDES) poser.grip(side, { target: [k * (x - grip * Math.cos(sweep) * Math.cos(dip)), y + grip * Math.sin(dip), z + grip * Math.sin(sweep) * Math.cos(dip)], pole: [k * 0.7, -0.7, -0.5], curl: 1.1, still: true });
    return missing;
  }, {
    drape: (a, ring, open) => { const front = smooth(-0.5, 0.65, Math.cos(a)); return ring ? -1.42 * front : lerp(-0.12, open ? 0.62 : 1.2, front); },
    swing: () => [0, 0],
  });
}

/**
 * Pushing a punt along with a pole, facing the bow (+Z), the pole over the right side (-X). Metres above the deck:
 * how far to the side the pole goes down, how far the boat moves over the planted pole, half the distance between the hands,
 * seconds of one stroke and the share of it that pushes.
 */
export const POLING = { side: 0.36, travel: 0.7, grip: 0.17, stroke: 4.4, push: 0.45 };

/**
 * The pole at a moment of the clip `pole`: `y` and `z` of the middle between the hands, `tilt` from the vertical, top end forward,
 * and `push` from 0 to 1 while its foot stands on the bed. `way` is how far the boat has come since second 0: faster under the push,
 * slower in the glide. Move the boat by it and the foot of the pole stays where it was put down.
 */
export function poleAt(seconds, out = {}) {
  const { stroke, travel, push: share } = POLING;
  const turns = Math.floor(seconds / stroke);
  const t = seconds / stroke - turns;
  const rest = (1 - share) / share;
  let back, lift = 0;
  if (t < share) {
    const u = t / share;
    back = u * (0.8 + 0.2 * u);
    out.way = travel * (turns / share + back);
  } else {
    const u = (t - share) / (1 - share);
    back = 1 - smooth(0, 1, u) + 0.7 * (u * (1 - u) ** 2 - u * u * (1 - u)); // draws out aft, comes back to the next place
    lift = Math.sin(Math.PI * u) ** 2;
    out.way = travel * (turns / share + 1 + rest * u * (1.2 - 0.2 * u));
  }
  out.tilt = 0.30 - 0.12 * lift;
  out.y = 1.16 - 0.1 * back + 0.22 * lift;
  out.z = 0.47 - travel * back;
  out.push = t < share ? Math.sin(Math.PI * t / share) : 0;
  return out;
}

/** Feet apart, one behind the other; the weight goes over the pole and the trunk turns with it. */
function poling(poser, { seed }) {
  const { f } = poser;
  const random = createRandom(seed, 39);
  const w = f.wide;
  const waves = Array.from({ length: 2 }, () => drift(random));
  const k0 = poser.limbs.Left.leg.reduce((sum, l) => sum + l.length, 0) / 0.82;
  const hip = poser.rest.get('Hips').y;
  const pole = {};
  return record(poser, 'pole', POLING.stroke, (t) => {
    const { y, z, tilt, push } = poleAt(t * POLING.stroke, pole);
    const ahead = (z - 0.1) / 0.4; // 1 with the hands in front, -1 behind
    const twist = lerp(-1.05, -0.35, 0.5 + 0.5 * ahead);
    poser.local('Hips', turn(0.06 + 0.10 * push, 0.35 * twist, 0), new Vector3(-0.03, hip - (0.065 + 0.03 * push) * k0, (0.05 * ahead - 0.02) * k0));
    let missing = 0;
    for (const [side, k] of SIDES) missing = Math.max(missing, poser.leg(side, new Vector3(k * w * 0.13, 0.085 * k0, -k * -0.17 * k0), 0, k * 0.3 - 0.1, 0));
    poser.local('Spine', turn(0.06 + 0.12 * push, 0.35 * twist, 0));
    poser.local('Spine1', turn(0.05 + 0.10 * push, 0.30 * twist, 0));
    poser.local('Neck', turn(-0.08 * push, -0.4 * twist + 0.05 * waves[0](t), 0));
    poser.local('Head', turn(-0.06, -0.5 * twist + 0.10 * waves[1](t), 0));
    for (const [side, k] of SIDES) { // the right hand above the left
      const along = -k * POLING.grip;
      poser.grip(side, { target: [-POLING.side, y + along * Math.cos(tilt), z + along * Math.sin(tilt)], pole: [k * 0.7, -0.6, -0.5], curl: 1.15, still: true });
    }
    return missing;
  }, {
    swing: (t) => [0.03 * Math.sin(TAU * t), 0],
  });
}

/** On both knees at the edge of the water, rubbing something on a stone just before them. */
function washing(poser, { seed }) {
  const { f } = poser;
  const random = createRandom(seed, 27);
  const w = f.wide;
  const waves = Array.from({ length: 4 }, () => drift(random));
  const [thigh, shin] = poser.limbs.Left.leg.map((l) => l.length);
  const k0 = (thigh + shin) / 0.82;
  const drop = poser.rest.get('LeftUpLeg').y - 0.45 * k0;
  const hip = poser.rest.get('Hips').y - drop;
  return record(poser, 'wash', 6, (t) => {
    // Six strokes, a short rest to turn the cloth, six more.
    const busy = 1 - pulse(t, 0.42, 0.55, 0.04);
    const s = Math.sin(TAU * 14 * t) * busy;
    const up = 1 - busy;
    poser.local('Hips', turn(0.30 + 0.05 * s - 0.1 * up, 0.02 * waves[0](t), 0), new Vector3(0, hip, (-0.06 + 0.02 * s) * k0));
    let missing = 0;
    for (const [side, k] of SIDES) missing = Math.max(missing, poser.leg(side, new Vector3(k * w * 0.10, 0.085 * k0, -0.36 * k0), -1.35, k * 0.1, 0.5));
    poser.local('Spine', turn(0.44 + 0.05 * s - 0.2 * up, 0.03 * waves[1](t), 0));
    poser.local('Spine1', turn(0.42 + 0.05 * s - 0.2 * up, 0.04 * waves[1](t), 0));
    poser.local('Neck', turn(-0.2, 0.05 * waves[2](t), 0));
    poser.local('Head', turn(-0.2 + 0.1 * up, 0.12 * waves[2](t) * up, 0));
    for (const [side, k] of SIDES) poser.grip(side, { target: [k * (0.09 + 0.03 * up), (0.24 + 0.08 * up) * k0, (0.54 + 0.09 * s * (side === 'Left' ? 1 : 0.8) - 0.05 * up) * k0], pole: [k * 0.8, 0.1, -0.4], curl: 0.8, still: true });
    return missing;
  }, {
    drape: (a, ring) => { const front = 0.5 + 0.5 * Math.cos(a); return ring ? lerp(-0.62, -2.0, front) : lerp(-0.34, 0.9, front); },
    swing: () => [0, 0],
  });
}

/** Rises and falls between moments given as shares of the clip. */
const pulse = (t, from, to, edge = 0.05) => smooth(from - edge, from + edge, t) * smooth(to + edge, to - edge, t);

/** Made for everybody; the others only when asked for. */
export const CLIPS = ['idle', 'talk', 'walk', 'carry', 'stand-look'];
const MORE = ['sit', 'haul', 'sow', 'ride', 'wash', 'work', 'row', 'pole'];

export function makeClips(figure, bones, names = CLIPS) {
  const poser = new Poser(figure, bones);
  const { seed, body } = figure;
  const grown = body !== 'child';
  const woman = body === 'woman';
  const always = {};
  const loaded = {};
  for (const [side] of SIDES) {
    const h = figure.hold[side.toLowerCase()];
    if (h && !h.only) always[side] = h;
    if (h) loaded[side] = h;
  }
  const free = (side) => !always[side];
  const make = {
    sit: () => sitting(poser, { seed, hold: always }),
    idle: () => standing(poser, { name: 'idle', duration: 7.2, seed, hold: always, act: (t, _, w) => ({ look: 0.10 * w[5](t), nod: 0.03 + 0.03 * w[6](t), tip: 0.02 * w[7](t), twist: 0.03 * w[8](t) }) }),
    'stand-look': () => standing(poser, {
      name: 'stand-look', duration: 9, seed: seed + 31, hold: always,
      act: (t, _, w) => {
        const look = 0.85 * pulse(t, 0.12, 0.36, 0.045) - 0.75 * pulse(t, 0.5, 0.8, 0.05) + 0.05 * w[5](t);
        return { look, twist: 0.22 * look, nod: -0.05 * Math.abs(look) + 0.10 * pulse(t, 0.84, 0.94, 0.03), tip: -0.05 * look };
      },
    }),
    talk: () => standing(poser, {
      name: 'talk', duration: 8, seed: seed + 57, hold: always,
      act: (t, _, w) => {
        const one = pulse(t, 0.06, 0.40, 0.045);
        const two = pulse(t, 0.55, 0.86, 0.045);
        const up = Math.max(one, two);
        const beat = Math.sin(TAU * 9 * t) * 0.5 + Math.sin(TAU * 13 * t + 1) * 0.35;
        const both = free('Left') ? two : 0;
        const gesture = (k, amount) => ({
          swing: lerp(0.06, 0.34 + 0.05 * beat, amount), apart: lerp(0.15, 0.24, amount), inward: lerp(0.3, 0.12 + 0.22 * w[7](t), amount), bend: lerp(0.35, 1.45 + 0.16 * beat * k, amount),
          roll: lerp(0.35, -0.55 + 0.25 * w[8](t), amount), wrist: 0.12 * beat * amount, curl: lerp(0.35, 0.02, amount), shrug: 0.05 * amount * Math.max(0, w[9](t)),
        });
        return {
          Right: gesture(1, up), Left: gesture(-1, both * 0.9), look: 0.12 * w[5](t), tip: 0.05 * w[6](t), lean: 0.05 * up, twist: 0.07 * w[8](t),
          nod: 0.03 + 0.05 * beat * up + 0.07 * Math.sin(TAU * 6 * t) * bell(t - 0.48, 0.04),
        };
      },
    }),
    walk: () => walking(poser, { name: 'walk', stride: woman ? 1.44 : grown ? 1.66 : 1.62, period: grown ? (woman ? 0.9 : 1.0333) : 0.8, swing: woman ? 0.27 : 0.36, lean: 0.04 + 0.5 * (figure.lean ?? 0), sway: woman ? 1.15 : 1, hold: always }),
    carry: () => walking(poser, { name: 'carry', stride: woman ? 1.34 : grown ? 1.52 : 1.45, period: grown ? (woman ? 0.9333 : 1.0) : 0.8, swing: 0.2, bend: 0.4, lean: 0.17 + (figure.lean ?? 0), sway: 1.5, hold: loaded }),
    haul: () => walking(poser, { name: 'haul', stride: woman ? 1.3 : grown ? 1.46 : 1.4, period: grown ? (woman ? 0.9333 : 1.0) : 0.8, swing: 0, lean: 0.24 + (figure.lean ?? 0), sway: 1.2, hold: shafts }),
    sow: () => walking(poser, { name: 'sow', stride: woman ? 1.2 : 1.34, period: grown ? 1.2 : 1, swing: 0, lean: 0.05 + 0.5 * (figure.lean ?? 0), sway: 1.2, hold: sower(figure.size) }),
    ride: () => riding(poser, { seed, hold: {} }),
    wash: () => washing(poser, { seed }),
    row: () => rowing(poser, { seed }),
    pole: () => poling(poser, { seed }),
    // Both hands busy on a table or a counter of about 0.9 m.
    work: () => standing(poser, {
      name: 'work', duration: 7.2, seed: seed + 83, hold: {},
      act: (t, _, w) => {
        const [a, b] = [Math.sin(TAU * 7 * t), Math.sin(TAU * 7 * t + 1.9)];
        const pause = pulse(t, 0.62, 0.78, 0.05);
        const hand = (s, more) => ({ swing: 0.42 + 0.10 * s * (1 - pause) + 0.04 * more, apart: 0.12, inward: 0.42 + 0.10 * more, bend: 1.12 + 0.12 * s * (1 - pause), roll: 0.55, wrist: 0.08 * s, curl: 0.55 });
        return { Left: hand(b, w[5](t)), Right: hand(a, w[6](t)), lean: 0.17 - 0.1 * pause, nod: 0.30 - 0.34 * pause, look: 0.06 * w[7](t) + 0.35 * pause, twist: 0.05 * w[8](t) };
      },
    }),
  };
  const clips = names.map((name) => {
    if (!make[name]) throw new Error(`people: no clip "${name}"; there are ${[...CLIPS, ...MORE].join(', ')}`);
    return make[name]();
  });
  // Hand the skeleton back in its bind pose.
  for (const [name, bone] of poser.bones) {
    bone.quaternion.identity();
    if (name === 'Hips') bone.position.copy(poser.rest.get('Hips'));
  }
  return clips;
}
