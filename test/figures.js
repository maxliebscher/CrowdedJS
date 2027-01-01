// Small skinned rigs with clips for animation tests that need no external files.
import * as THREE from 'three';

const JOINTS = [
  // name, parent, rest position relative to the parent (arms hang down)
  ['hips', null, [0, 0.95, 0]], ['spine', 'hips', [0, 0.16, 0]], ['chest', 'spine', [0, 0.2, 0]], ['neck', 'chest', [0, 0.22, 0]], ['head', 'neck', [0, 0.09, 0]],
  ['armL', 'chest', [0.2, 0.15, 0]], ['foreL', 'armL', [0, -0.28, 0]], ['handL', 'foreL', [0, -0.25, 0]],
  ['armR', 'chest', [-0.2, 0.15, 0]], ['foreR', 'armR', [0, -0.28, 0]], ['handR', 'foreR', [0, -0.25, 0]],
  ['legL', 'hips', [0.095, -0.05, 0]], ['shinL', 'legL', [0, -0.41, 0]], ['footL', 'shinL', [0, -0.41, 0]],
  ['legR', 'hips', [-0.095, -0.05, 0]], ['shinR', 'legR', [0, -0.41, 0]], ['footR', 'shinR', [0, -0.41, 0]],
];
const THIGH = 0.41;
const SHIN = 0.41;
const ANKLE = 0.08;
const HIP_DROP = 0.05;

/** Rounds a stack of rings; bone weights are blended along with the shape. */
function refine(rings, parts) {
  const curve = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const out = [];
  rings.forEach((ring, i) => {
    if (i + 1 === rings.length) return out.push(ring);
    const four = [rings[Math.max(0, i - 1)], ring, rings[i + 1], rings[Math.min(rings.length - 1, i + 2)]];
    for (let k = 0; k < parts; k++) {
      const t = k / parts;
      const value = (read) => curve(...four.map(read), t);
      const weights = new Map();
      for (const [list, share] of [[ring[3], 1 - t], [rings[i + 1][3], t]]) {
        for (const [name, w] of list) weights.set(name, (weights.get(name) ?? 0) + w * share);
      }
      const largest = [...weights].sort((a, b) => b[1] - a[1]).slice(0, 4);
      out.push([[0, 1, 2].map((axis) => value((r) => r[0][axis])), Math.max(0.005, value((r) => r[1])), Math.max(0.005, value((r) => r[2])), largest]);
    }
  });
  return out;
}

/** Rings of points around a line of bones, with weights blended at the joints. */
class Skin {
  constructor(bones) {
    Object.assign(this, { bones, position: [], index: [], skinIndex: [], skinWeight: [], color: [] });
  }

  id(name) { return this.bones.findIndex((b) => b.name === name); }

  tube(coarse, color, { sides = 14, power = 1 } = {}) {
    sides *= 2;
    const rings = refine(coarse, 3);
    const first = this.position.length / 3;
    const c = new THREE.Color(color);
    const add = (x, y, z, weights) => {
      this.position.push(x, y, z);
      this.color.push(c.r, c.g, c.b);
      const w = [...weights, ['hips', 0], ['hips', 0], ['hips', 0]].slice(0, 4);
      this.skinIndex.push(...w.map(([n]) => this.id(n)));
      this.skinWeight.push(...w.map(([, v]) => v));
    };
    for (const [[x, y, z], rx, rz, weights] of rings) {
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const sx = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** power;
        const sz = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** power;
        add(x + sx * rx, y, z + sz * rz, weights);
      }
    }
    const turn = rings[0][0][1] < rings[rings.length - 1][0][1]; // outward faces for either direction
    const face = (a, b, d) => this.index.push(...(turn ? [a, b, d] : [a, d, b]));
    for (let r = 0; r + 1 < rings.length; r++) {
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const a = first + r * sides;
        const b = a + sides;
        face(a + i, a + j, b + j);
        face(a + i, b + j, b + i);
      }
    }
    const caps = [[0, true], [rings.length - 1, false]];
    for (const [r, low] of caps) {
      const [p, , , weights] = rings[r];
      add(...p, weights);
      const m = this.position.length / 3 - 1;
      const a = first + r * sides;
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        if (low) face(m, a + j, a + i); else face(m, a + i, a + j);
      }
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinWeight, 4));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

/**
 * A plain person. `robe` is a long garment, `hat` a brimmed hat, `pack` a
 * bundle on the back. Returns `{ scene, animations }`, as a GLTF loader does.
 */
export function createStandIn({ robe = false, hat = false, pack = false, build = 1 } = {}) {
  const bones = JOINTS.map(([name, , p]) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(...p);
    return bone;
  });
  JOINTS.forEach(([, parent], i) => parent && bones.find((b) => b.name === parent).add(bones[i]));
  const scene = new THREE.Group();
  scene.name = 'StandIn';
  scene.add(bones[0]);
  scene.updateMatrixWorld(true);
  const at = Object.fromEntries(bones.map((b) => [b.name, b.getWorldPosition(new THREE.Vector3()).toArray()]));
  const on = (name, dx, dy, dz) => [at[name][0] + dx, at[name][1] + dy, at[name][2] + dz];

  const cloth = new Skin(bones);
  const body = new Skin(bones);
  const white = 0xffffff;
  const b = build;
  // Torso and belly, light cloth that takes the tint.
  cloth.tube([
    [on('hips', 0, -0.1, 0), 0.15 * b, 0.11 * b, [['hips', 1]]],
    [on('hips', 0, 0.02, 0), 0.165 * b, 0.125 * b, [['hips', 1]]],
    [on('spine', 0, 0, 0), 0.15 * b, 0.115 * b, [['hips', 0.5], ['spine', 0.5]]],
    [on('chest', 0, -0.04, 0), 0.165 * b, 0.12 * b, [['spine', 0.5], ['chest', 0.5]]],
    [on('chest', 0, 0.1, 0), 0.19 * b, 0.125 * b, [['chest', 1]]],
    [on('chest', 0, 0.18, 0), 0.165, 0.1, [['chest', 1]]],
    [on('neck', 0, 0, 0), 0.065, 0.065, [['chest', 0.5], ['neck', 0.5]]],
  ], white, { sides: 18, power: 0.85 });
  for (const s of ['L', 'R']) {
    const arm = `arm${s}`;
    const fore = `fore${s}`;
    const hand = `hand${s}`;
    cloth.tube([
      [on(arm, 0, 0.055, 0), 0.04, 0.045, [['chest', 0.6], [arm, 0.4]]],
      [on(arm, 0, 0, 0), 0.062, 0.066, [['chest', 0.25], [arm, 0.75]]],
      [on(arm, 0, -0.14, 0), 0.055, 0.058, [[arm, 1]]],
      [on(fore, 0, 0.03, 0), 0.049, 0.05, [[arm, 0.75], [fore, 0.25]]],
      [on(fore, 0, -0.03, 0), 0.048, 0.049, [[arm, 0.25], [fore, 0.75]]],
      [on(hand, 0, 0.05, 0), 0.045, 0.045, [[fore, 1]]],
    ], white);
    body.tube([
      [on(hand, 0, 0.06, 0), 0.026, 0.03, [[fore, 1]]],
      [on(hand, 0, 0, 0), 0.026, 0.036, [[hand, 1]]],
      [on(hand, 0, -0.08, 0.005), 0.022, 0.042, [[hand, 1]]],
      [on(hand, 0, -0.15, 0.01), 0.013, 0.026, [[hand, 1]]],
    ], 0xb98a68, { sides: 10 });
    const leg = `leg${s}`;
    const shin = `shin${s}`;
    const foot = `foot${s}`;
    body.tube([
      [on(leg, 0, 0.04, 0), 0.085, 0.095, [['hips', 0.6], [leg, 0.4]]],
      [on(leg, 0, -0.1, 0), 0.085, 0.092, [[leg, 1]]],
      [on(shin, 0, 0.05, 0), 0.06, 0.064, [[leg, 0.75], [shin, 0.25]]],
      [on(shin, 0, -0.05, 0), 0.056, 0.062, [[leg, 0.25], [shin, 0.75]]],
      [on(foot, 0, 0.05, 0), 0.045, 0.048, [[shin, 1]]],
    ], 0x3a332c);
    body.tube([
      [on(foot, 0, 0.06, -0.005), 0.046, 0.05, [[shin, 0.6], [foot, 0.4]]],
      [on(foot, 0, -0.01, 0.015), 0.048, 0.085, [[foot, 1]]],
      [on(foot, 0, -0.045, 0.05), 0.05, 0.13, [[foot, 1]]],
      [on(foot, 0, -0.078, 0.05), 0.05, 0.135, [[foot, 1]]],
    ], 0x241c16, { sides: 14, power: 0.8 });
  }
  if (robe) {
    const legs = (low) => [['legL', low / 2], ['legR', low / 2], ['hips', 1 - low]];
    cloth.tube([
      [on('hips', 0, 0.06, 0), 0.17 * b, 0.13 * b, [['hips', 1]]],
      [on('hips', 0, -0.15, 0), 0.19 * b, 0.155 * b, legs(0.25)],
      [on('hips', 0, -0.4, 0), 0.215 * b, 0.21 * b, legs(0.5)],
      [on('hips', 0, -0.66, 0), 0.245 * b, 0.28 * b, legs(0.6)],
    ], white, { sides: 24 });
  }
  body.tube([
    [on('neck', 0, -0.04, 0), 0.055, 0.058, [['neck', 1]]],
    [on('head', 0, 0.0, 0.01), 0.056, 0.066, [['neck', 0.4], ['head', 0.6]]],
    [on('head', 0, 0.05, 0.015), 0.072, 0.09, [['head', 1]]],
    [on('head', 0, 0.12, 0.01), 0.079, 0.098, [['head', 1]]],
  ], 0xb98a68);
  body.tube([
    [on('head', 0, 0.115, -0.004), 0.083, 0.1, [['head', 1]]],
    [on('head', 0, 0.17, -0.006), 0.078, 0.092, [['head', 1]]],
    [on('head', 0, 0.215, -0.008), 0.05, 0.06, [['head', 1]]],
    [on('head', 0, 0.228, -0.008), 0.015, 0.02, [['head', 1]]],
  ], 0x2a1f18);
  if (hat) {
    body.tube([
      [on('head', 0, 0.14, 0), 0.2, 0.21, [['head', 1]]],
      [on('head', 0, 0.155, 0), 0.2, 0.21, [['head', 1]]],
      [on('head', 0, 0.16, 0), 0.1, 0.115, [['head', 1]]],
      [on('head', 0, 0.26, 0), 0.085, 0.095, [['head', 1]]],
    ], 0x6b4f2f, { sides: 20 });
  }
  const material = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  const skeleton = new THREE.Skeleton(bones);
  for (const [name, skin] of [['cloth', cloth], ['body', body]]) {
    const mesh = new THREE.SkinnedMesh(skin.geometry(), material());
    mesh.name = name;
    mesh.material.name = name;
    scene.add(mesh);
    mesh.bind(skeleton);
  }
  if (pack) {
    // A rigid part that hangs on a bone.
    const bundle = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.2, 6, 14).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7a6244, roughness: 1 }));
    bundle.name = 'pack';
    bundle.material.name = 'pack';
    bundle.position.set(0, 0.08, -0.2);
    bones.find((x) => x.name === 'chest').add(bundle);
  }
  return { scene, animations: createClips() };
}

const q = new THREE.Quaternion();
const e = new THREE.Euler();

/** A clip from a function that gives angles per bone and the place of the hips. */
function clip(name, duration, pose) {
  const steps = Math.round(duration * 30);
  const times = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * duration);
  const turns = new Map();
  const hips = [];
  for (let i = 0; i <= steps; i++) {
    const p = pose(i / steps);
    hips.push(...(p.at ?? [0, 0.95, 0]));
    for (const [bone] of JOINTS) {
      if (!turns.has(bone)) turns.set(bone, []);
      q.setFromEuler(e.set(...(p[bone] ?? [0, 0, 0]))).toArray(turns.get(bone), i * 4);
    }
  }
  return new THREE.AnimationClip(name, duration, [
    new THREE.VectorKeyframeTrack('hips.position', times, hips),
    ...[...turns].map(([bone, values]) => new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, values)),
  ]);
}

/** Hip and knee angles that put the ankle at `(z, y)` below and before the hip. */
function leg(z, y) {
  const d = Math.min(THIGH + SHIN - 1e-4, Math.hypot(z, y));
  const knee = Math.PI - Math.acos((THIGH ** 2 + SHIN ** 2 - d ** 2) / (2 * THIGH * SHIN));
  const lift = Math.acos((THIGH ** 2 + d ** 2 - SHIN ** 2) / (2 * THIGH * d));
  return { hip: -(Math.atan2(z, -y) + lift), knee };
}

export const WALK_SPEED = 1.15;
const WALK_TIME = 0.92;

/** Feet on the ground move backwards at exactly WALK_SPEED, so nothing slides. */
function walk(u) {
  const duration = WALK_TIME;
  const stance = 0.54;
  const reach = WALK_SPEED * duration * stance;
  const out = {};
  const hip = 0.905 - 0.018 * Math.cos(u * Math.PI * 4);
  for (const [s, shift, sign] of [['L', 0, 1], ['R', 0.5, -1]]) {
    const p = (u + shift) % 1;
    let z;
    let y = ANKLE;
    let pitch = 0;
    if (p < stance) z = reach / 2 - (p / stance) * reach;
    else {
      const w = (p - stance) / (1 - stance);
      // Leaves and meets the ground at ground speed.
      const slope = (reach * (1 - stance)) / stance;
      const h = w * w * (3 - 2 * w);
      z = -reach / 2 + reach * h - slope * (w * (1 - w) * (1 - w) - w * w * (1 - w));
      y += 0.11 * Math.sin(Math.PI * w) ** 2;
      pitch = 0.5 * Math.sin(Math.PI * 2 * w) * (1 - w) - 0.15 * Math.sin(Math.PI * w);
    }
    const { hip: a, knee } = leg(z, y - (hip - HIP_DROP));
    out[`leg${s}`] = [a, 0, 0];
    out[`shin${s}`] = [knee, 0, 0];
    out[`foot${s}`] = [-a - knee + pitch, 0, 0];
    const swing = Math.sin((u + shift) * Math.PI * 2 + Math.PI / 2);
    out[`arm${s}`] = [0.42 * swing, 0, sign * 0.09];
    out[`fore${s}`] = [-0.3 - 0.18 * (1 - swing), 0, 0];
  }
  const roll = Math.sin(u * Math.PI * 2);
  out.at = [0.018 * roll, hip, 0];
  out.spine = [0.05, 0.07 * Math.cos(u * Math.PI * 2), 0];
  out.chest = [0.02, 0.06 * Math.cos(u * Math.PI * 2), 0];
  out.head = [-0.04, -0.1 * Math.cos(u * Math.PI * 2), 0];
  return out;
}

/** Standing with the weight moving from side to side; feet stay where they are. */
function stand(u, extra = () => ({}), sway = 1) {
  const a = u * Math.PI * 2;
  const breath = Math.sin(a * 3);
  const x = 0.028 * Math.sin(a) * sway;
  const out = { at: [x, 0.938, 0] };
  for (const s of ['L', 'R']) {
    const side = Math.atan2(-x, 0.82);
    const { hip, knee } = leg(0, ANKLE - (0.938 - HIP_DROP));
    out[`leg${s}`] = [hip, 0, side];
    out[`shin${s}`] = [knee, 0, 0];
    out[`foot${s}`] = [-hip - knee, 0, -side];
  }
  out.spine = [0.02 + 0.012 * breath, 0.05 * Math.sin(a + 1), 0.03 * Math.sin(a) * sway];
  out.chest = [0.012 * breath, 0.04 * Math.sin(a + 1.4), 0];
  out.head = [0.03 * Math.sin(a * 2), 0.28 * Math.sin(a + 0.6) + 0.12 * Math.sin(a * 3), 0];
  out.armL = [0.04 * Math.sin(a), 0, 0.1];
  out.armR = [-0.04 * Math.sin(a), 0, -0.1];
  out.foreL = out.foreR = [-0.22, 0, 0];
  return { ...out, ...extra(a) };
}

export function createClips() {
  const wave = (a, k, p) => Math.sin(a * k + p);
  return [
    clip('idle', 5, (u) => stand(u)),
    clip('arms', 6, (u) => stand(u, (a) => ({
      armL: [-0.55, 0, 0.12], foreL: [-1.45, 0, -1.05 + 0.02 * Math.sin(a)], armR: [-0.5, 0, -0.12], foreR: [-1.6, 0, 1.05],
      head: [0.06, 0.35 * Math.sin(a + 2), 0],
    }), 0.7)),
    clip('talk', 4, (u) => stand(u, (a) => ({
      armR: [-0.5 - 0.22 * wave(a, 2, 0), 0, -0.22 - 0.1 * wave(a, 3, 1)], foreR: [-1.15 - 0.35 * wave(a, 4, 0.5), 0, 0.25 * wave(a, 2, 2)],
      armL: [-0.2 - 0.18 * wave(a, 1, 1), 0, 0.14], foreL: [-0.8 - 0.4 * wave(a, 3, 2), 0, 0],
      head: [0.07 * wave(a, 4, 0), 0.14 * wave(a, 1, 0), 0.05 * wave(a, 2, 1)],
    }))),
    clip('cheer', 1.6, (u) => stand(u, (a) => ({
      armL: [-2.6 + 0.3 * wave(a, 1, 0), 0, 0.25], armR: [-2.7 + 0.3 * wave(a, 1, 2.4), 0, -0.25],
      foreL: [-0.5 - 0.3 * wave(a, 1, 1), 0, 0], foreR: [-0.5 - 0.3 * wave(a, 1, 3), 0, 0], head: [-0.2, 0.1 * wave(a, 1, 0), 0],
    }))),
    clip('walk', WALK_TIME, walk),
  ];
}
