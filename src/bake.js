import {
  AnimationClip, AnimationMixer, Box3, BufferAttribute, BufferGeometry, DataTexture, FloatType, LoopOnce, Matrix4,
  NearestFilter, RGBAFormat, Sphere, Vector3,
} from 'three';
import { findJoints, jointWeights } from './body/joints.js';
import { clusterGeometry, meshoptGeometry } from './simplify.js';
import { wrap } from './random.js';

const TEXELS = 3; // one affine bone matrix is three RGBA rows
const MAX_WIDTH = 4095; // a multiple of three, so a bone never straddles two texture rows

/** Distance levels made from the model itself, as a share of its height. */
const DEFAULT_LODS = [
  { below: 0.22, cell: 0.012, ratio: 0.4, error: 0.01 },
  { below: 0.075, cell: 0.03, ratio: 0.12, error: 0.03 },
  { below: 0.03, cell: 0.06, ratio: 0.03, error: 0.08 },
];

function clipList(animations, clips) {
  if (!clips) return animations.map((clip) => ({ name: clip.name, clip }));
  return Object.entries(clips).map(([name, value]) => {
    const spec = typeof value === 'string' || value instanceof AnimationClip ? { clip: value } : { ...value };
    const wanted = spec.clip ?? name;
    const clip = typeof wanted === 'string' ? animations.find((a) => a.name === wanted) : wanted;
    if (!clip) throw new Error(`crowd: no clip "${wanted}"; the file has ${animations.map((a) => a.name).join(', ') || 'none'}`);
    return { ...spec, name, clip };
  });
}

/** One bone palette per skeleton and bind pose; rigid meshes ride on a bone of their own. */
function collectParts(root, level, slots) {
  const parts = [];
  root.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.visible) return;
    if (mesh.isInstancedMesh || mesh.isBatchedMesh) throw new Error('crowd: instanced meshes cannot be baked');
    const source = mesh.geometry;
    const count = source.attributes.position.count;
    const index = new Uint16Array(count * 4);
    const weight = new Float32Array(count * 4);
    let base;
    if (mesh.isSkinnedMesh) {
      const same = slots.find((s) => s.skeleton === mesh.skeleton && s.mesh.bindMode === mesh.bindMode && s.mesh.parent === mesh.parent
        && s.mesh.matrix.equals(mesh.matrix) && s.mesh.bindMatrix.equals(mesh.bindMatrix));
      base = same ? same.base : slots.length;
      if (!same) {
        mesh.skeleton.bones.forEach((bone, i) => slots.push({
          base, root, mesh, bone, skeleton: mesh.skeleton,
          inverse: mesh.skeleton.boneInverses[i].clone().multiply(mesh.bindMatrix), box: new Box3(),
        }));
      }
      const { skinIndex, skinWeight } = source.attributes;
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += skinWeight.getComponent(i, k);
        for (let k = 0; k < 4; k++) {
          index[i * 4 + k] = base + skinIndex.getComponent(i, k);
          weight[i * 4 + k] = sum > 0 ? skinWeight.getComponent(i, k) / sum : k === 0 ? 1 : 0;
        }
      }
    } else {
      base = slots.length;
      slots.push({ base, root, mesh, bone: null, inverse: new Matrix4(), box: new Box3() });
      for (let i = 0; i < count; i++) { index[i * 4] = base; weight[i * 4] = 1; }
    }
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(source.attributes)) {
      if (name !== 'skinIndex' && name !== 'skinWeight') geometry.setAttribute(name, attribute);
    }
    geometry.setAttribute('crowdIndex', new BufferAttribute(index, 4));
    geometry.setAttribute('crowdWeight', new BufferAttribute(weight, 4));
    geometry.setIndex(source.index);
    const p = new Vector3();
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(source.attributes.position, i);
      for (let k = 0; k < 4; k++) if (weight[i * 4 + k] > 0) slots[index[i * 4 + k]].box.expandByPoint(p);
    }
    const groups = Array.isArray(mesh.material) ? source.groups : [];
    if (!groups.length) {
      parts.push({ level, mesh, geometry, material: Array.isArray(mesh.material) ? mesh.material[0] : mesh.material });
    }
    for (const group of groups) {
      const all = source.index ? source.index.array : Uint32Array.from({ length: count }, (_, i) => i);
      const own = new BufferGeometry();
      for (const [name, attribute] of Object.entries(geometry.attributes)) own.setAttribute(name, attribute);
      own.setIndex(new BufferAttribute(new Uint32Array(all.slice(group.start, Math.min(all.length, group.start + group.count))), 1));
      parts.push({ level, mesh, geometry: own, material: mesh.material[group.materialIndex] });
    }
  });
  return parts;
}

/**
 * Samples clips of a skinned model into one texture of bone matrices.
 *
 * The scene graph is read in its present pose and handed back unchanged. Bones
 * that a clip does not move keep the pose the model was passed in.
 */
export function bakeModel(root, animations = [], options = {}) {
  const { clips, fps = 30, lods, lodRoots = [], simplifier = null, turn = 0, height: givenHeight, joints: jointNames } = options;
  if (!Number.isFinite(fps) || fps <= 0) throw new RangeError('crowd: fps must be finite and above 0');
  if (!Number.isFinite(turn)) throw new RangeError('crowd: turn must be a finite angle');
  if (givenHeight !== undefined && !(Number.isFinite(givenHeight) && givenHeight > 0)) throw new RangeError('crowd: height must be finite and above 0');
  const list = clipList(animations, clips);
  if (!list.length) throw new Error('crowd: a model needs at least one clip');
  const roots = [root, ...lodRoots];
  const slots = [];
  const levels = roots.map((r, level) => {
    r.updateWorldMatrix(true, true);
    return collectParts(r, level, slots);
  });
  if (!levels.every((parts) => parts.length)) throw new Error('crowd: the model has no visible mesh');
  const bones = slots.length;

  let frames = 0;
  const baked = list.map(({ name, clip, loop = true, rootMotion = 'keep', speed }) => {
    const known = clip.tracks.some((track) => {
      const node = track.name.replace(/\.[^.]*$/, '');
      return roots.some((r) => r.name === node || r.uuid === node || r.getObjectByName(node) || r.getObjectByProperty('uuid', node));
    });
    if (clip.tracks.length && !known) throw new Error(`crowd: clip "${clip.name}" moves no bone of this model`);
    const steps = Math.max(1, Math.round(clip.duration * fps));
    const entry = {
      name, loop, duration: Math.max(clip.duration, 1e-6), steps, first: frames, frames: loop ? steps : steps + 1,
      rootMotion, speed: speed ?? null, direction: 0, box: new Box3(), source: clip,
    };
    frames += entry.frames;
    return entry;
  });

  const stride = bones * TEXELS;
  const width = Math.min(MAX_WIDTH, stride * frames);
  const rows = Math.ceil((stride * frames) / width);
  if (!(rows <= 2048)) throw new RangeError('crowd: reduce fps or clip duration to fit 2048 bone texture rows');
  const data = new Float32Array(width * rows * 4);
  const base = new Matrix4().makeRotationY(turn);
  const joints = findJoints(slots, root, base, jointNames);
  if (joints) {
    for (const part of levels.flat()) {
      const { crowdIndex, crowdWeight } = part.geometry.attributes;
      part.geometry.setAttribute('crowdJoints', new BufferAttribute(jointWeights(joints, crowdIndex.array, crowdWeight.array), 4));
    }
  }
  const toRoot = new Map(roots.map((r) => [r, new Matrix4()]));
  const m = new Matrix4();
  const corner = new Box3();
  const origins = new Float32Array(frames * bones * 3); // bone origins, for strides

  for (const entry of baked) {
    const mixers = roots.map((r) => {
      const mixer = new AnimationMixer(r);
      const action = mixer.clipAction(entry.source);
      if (!entry.loop) { action.setLoop(LoopOnce, 1); action.clampWhenFinished = true; }
      action.play();
      return mixer;
    });
    const pose = (time) => {
      mixers.forEach((mixer) => mixer.setTime(time));
      for (const r of roots) {
        r.updateWorldMatrix(true, true);
        toRoot.get(r).copy(r.matrixWorld).invert().premultiply(base);
      }
    };
    // Travel of the clip: the bone nearest to the root that moves between both ends.
    const drift = new Vector3();
    if (entry.rootMotion === 'strip') {
      const lead = slots.find((s) => s.bone)?.skeleton.bones ?? [];
      const at = (time) => {
        pose(time);
        return lead.map((b) => new Vector3().setFromMatrixPosition(b.matrixWorld).applyMatrix4(toRoot.get(root)));
      };
      const start = at(0);
      const end = at(entry.duration * (1 - 1e-6));
      const depth = (b) => { let d = 0; for (let o = b; o; o = o.parent) d++; return d; };
      let best = -1;
      for (let i = 0; i < lead.length; i++) {
        const d = Math.hypot(end[i].x - start[i].x, end[i].z - start[i].z);
        if (d > 0.02 && (best < 0 || depth(lead[i]) < depth(lead[best]))) best = i;
      }
      if (best >= 0) drift.subVectors(end[best], start[best]).setY(0);
      entry.speed ??= drift.length() / entry.duration;
      entry.direction = drift.lengthSq() > 0 ? Math.atan2(drift.x, drift.z) : 0;
    }
    for (let f = 0; f < entry.frames; f++) {
      const share = f / entry.steps;
      pose(share >= 1 ? entry.duration : share * entry.duration);
      for (let b = 0; b < bones; b++) {
        const slot = slots[b];
        // matrixWorld * bindMatrixInverse is the identity for attached skins.
        m.copy(toRoot.get(slot.root));
        if (slot.bone) {
          if (slot.mesh.bindMode === 'detached') m.multiply(slot.mesh.matrixWorld).multiply(slot.mesh.bindMatrixInverse);
          m.multiply(slot.bone.matrixWorld);
        } else m.multiply(slot.mesh.matrixWorld);
        const o = (entry.first + f) * bones + b;
        origins[o * 3] = m.elements[12] - drift.x * share;
        origins[o * 3 + 1] = m.elements[13];
        origins[o * 3 + 2] = m.elements[14] - drift.z * share;
        m.multiply(slot.inverse);
        const e = m.elements;
        e[12] -= drift.x * share;
        e[14] -= drift.z * share;
        data.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], o * TEXELS * 4);
        // A skinned point is a mean of points inside these boxes, so the sum is safe.
        if (!slot.box.isEmpty()) entry.box.union(corner.copy(slot.box).applyMatrix4(m));
      }
    }
    mixers.forEach((mixer) => { mixer.stopAllAction(); mixer.uncacheRoot(mixer.getRoot()); });
    roots.forEach((r) => r.updateWorldMatrix(false, true));
    delete entry.source;
  }

  const texture = new DataTexture(data, width, rows, RGBAFormat, FloatType);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  const box = baked.reduce((all, c) => all.union(c.box), new Box3());
  const height = givenHeight ?? Math.max(1e-3, baked[0].box.max.y - baked[0].box.min.y);
  const steps = lods === false ? [] : lods ?? (lodRoots.length ? [0.3, 0.1, 0.04].slice(0, lodRoots.length).map((below) => ({ below })) : DEFAULT_LODS);
  if (lodRoots.length && steps.length !== lodRoots.length) throw new Error('crowd: give one lods entry per lodRoots entry');
  steps.forEach((s, i) => {
    if (!(s.below > 0) || (i > 0 && s.below >= steps[i - 1].below)) throw new Error('crowd: lods need falling "below" values');
  });
  const made = [{ below: Infinity, parts: levels[0] }];
  steps.forEach((spec, i) => {
    const parts = lodRoots.length ? levels[i + 1] : levels[0].map((part) => {
      const geometry = simplifier
        ? meshoptGeometry(part.geometry, simplifier, spec.ratio ?? 0.5 ** (i + 1), spec.error ?? 0.02 * (i + 1))
        : clusterGeometry(part.geometry, (spec.cell ?? 0.015 * 2 ** i) * height);
      return { ...part, level: i + 1, geometry };
    }).filter((part) => part.geometry.index.count > 0);
    made.push({ below: spec.below, parts });
  });
  for (const level of made) {
    level.triangles = level.parts.reduce((n, p) => n + (p.geometry.index ?? p.geometry.attributes.position).count / 3, 0);
  }

  const model = {
    clips: new Map(baked.map((c) => [c.name, c])), texture, bones, frames, stride, levels: made, box, height, fps,
    sphere: box.getBoundingSphere(new Sphere()), origins, joints, bytes: data.byteLength,
    clip(name) {
      const found = this.clips.get(name);
      if (!found) throw new Error(`crowd: unknown clip "${name}"; baked are ${[...this.clips.keys()].join(', ')}`);
      return found;
    },
    dispose() { texture.dispose(); },
  };
  for (const entry of baked) {
    if (entry.speed === null) Object.assign(entry, measureStride(model, entry.name));
  }
  return model;
}

/** The two baked frames around a clip time, and the share of the second one. */
export function frameAt(clip, time, out = { a: 0, b: 0, mix: 0 }) {
  if (clip.loop) {
    const f = (wrap(time, clip.duration) / clip.duration) * clip.steps;
    const i = Math.min(clip.steps - 1, Math.floor(f));
    out.a = clip.first + i;
    out.b = clip.first + ((i + 1) % clip.steps);
    out.mix = Math.min(1, f - i);
  } else {
    const f = Math.min(1, Math.max(0, time / clip.duration)) * clip.steps;
    const i = Math.min(clip.steps - 1, Math.floor(f));
    out.a = clip.first + i;
    out.b = out.a + 1;
    out.mix = f - i;
  }
  return out;
}

/**
 * Ground speed at which a walk cycle played in place does not slide, in model
 * units per second. The bone that carries the figure is the lowest one; while
 * it rests on the ground it moves backwards at exactly the walking speed.
 */
export function measureStride(model, name) {
  const clip = model.clip(name);
  const { bones, origins } = model;
  if (clip.frames < 3) return { speed: 0, direction: 0 };
  const at = (f, b, k) => origins[((clip.first + (clip.loop ? f % clip.steps : f)) * bones + b) * 3 + k];
  const dt = clip.duration / clip.steps;
  const floor = new Float32Array(bones).fill(Infinity);
  for (let b = 0; b < bones; b++) for (let f = 0; f < clip.frames; f++) floor[b] = Math.min(floor[b], at(f, b, 1));
  // A root bone often lies on the ground without moving: it is not a foot.
  const steps = [...floor.keys()].filter((b) => {
    let far = 0;
    for (const k of [0, 2]) {
      let min = Infinity;
      let max = -Infinity;
      for (let f = 0; f < clip.frames; f++) { min = Math.min(min, at(f, b, k)); max = Math.max(max, at(f, b, k)); }
      far = Math.max(far, max - min);
    }
    return far > model.height * 0.05;
  });
  const lowest = Math.min(...steps.map((b) => floor[b]));
  const feet = steps.filter((b) => floor[b] < lowest + model.height * 0.035);
  const samples = [];
  for (let f = 0; f < clip.steps - (clip.loop ? 0 : 1); f++) {
    for (const b of feet) {
      const rise = Math.max(at(f, b, 1), at(f + 1, b, 1)) - floor[b];
      if (rise > model.height * 0.008) continue;
      samples.push([(at(f, b, 0) - at(f + 1, b, 0)) / dt, (at(f, b, 2) - at(f + 1, b, 2)) / dt]);
    }
  }
  if (!samples.length) return { speed: 0, direction: 0 };
  const median = (k) => samples.map((s) => s[k]).sort((a, b) => a - b)[samples.length >> 1];
  const x = median(0);
  const z = median(1);
  const speed = Math.hypot(x, z);
  return speed < model.height * 0.05 ? { speed: 0, direction: 0 } : { speed, direction: Math.atan2(x, z) };
}

/** Reference skinning on the CPU: where the shader puts one vertex, in model space. */
export function poseVertex(model, part, vertex, pose, target = new Vector3()) {
  const { position, crowdIndex, crowdWeight } = part.geometry.attributes;
  const p = new Vector3().fromBufferAttribute(position, vertex);
  const data = model.texture.image.data;
  const layers = [[pose.clip, pose.time, 1 - (pose.mix ?? 0)]];
  if (pose.mix > 0) layers.push([pose.clipB, pose.timeB, pose.mix]);
  target.set(0, 0, 0);
  for (const [name, time, share] of layers) {
    const { a, b, mix } = frameAt(model.clip(name), time);
    for (const [frame, near] of [[a, 1 - mix], [b, mix]]) {
      for (let k = 0; k < 4; k++) {
        const w = crowdWeight.getComponent(vertex, k) * near * share;
        if (!w) continue;
        const o = (frame * model.bones + crowdIndex.getComponent(vertex, k)) * 12;
        target.x += w * (data[o] * p.x + data[o + 1] * p.y + data[o + 2] * p.z + data[o + 3]);
        target.y += w * (data[o + 4] * p.x + data[o + 5] * p.y + data[o + 6] * p.z + data[o + 7]);
        target.z += w * (data[o + 8] * p.x + data[o + 9] * p.y + data[o + 10] * p.z + data[o + 11]);
      }
    }
  }
  return target;
}
