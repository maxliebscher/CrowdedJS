import {
  Box3, BufferGeometry, Color, DynamicDrawUsage, Frustum, Group, InstancedBufferAttribute, InstancedInterleavedBuffer, InstancedMesh,
  InterleavedBufferAttribute, Matrix4, Sphere, Vector3, Vector4,
} from 'three';
import { frameAt } from './bake.js';
import { createCrowdMaterials } from './material.js';
import { hold } from './motion.js';
import { createReactions } from './reactions.js';
import { createRandom, hash, pickWeighted } from './random.js';

/**
 * Turns formation spots into figures with seeded differences.
 * `models` is a name, a list or a map of weights; ranges are `[min, max]`.
 */
export function vary(spots, { models, scale = [0.94, 1.06], girth = [0.94, 1.08], tempo = [0.88, 1.12], tints = null, motion = null, seed = 0 } = {}) {
  for (const [name, range] of Object.entries({ scale, girth, tempo })) {
    if (!Number.isFinite(range?.[0]) || !Number.isFinite(range?.[1])) throw new RangeError(`crowd: ${name} needs two finite numbers`);
  }
  const names = typeof models === 'string' ? [models] : Array.isArray(models) ? models : Object.keys(models ?? {});
  if (!names.length) throw new Error('crowd: vary() needs model names');
  const weights = typeof models === 'object' && !Array.isArray(models) ? Object.values(models) : names.map(() => 1);
  return spots.map((spot, i) => {
    const random = createRandom(seed, 1000 + i);
    const model = names[pickWeighted(weights, random())];
    const figure = {
      model, position: [spot.x, spot.y, spot.z], heading: spot.heading, spot,
      scale: random.range(...scale), girth: random.range(...girth), tempo: random.range(...tempo), phase: random(),
    };
    const list = Array.isArray(tints) ? tints : tints?.[model];
    if (list?.length) figure.tint = new Color(list[random.int(list.length)]).multiplyScalar(random.range(0.82, 1.12));
    if (motion) figure.motion = motion(spot, random, i);
    return figure;
  });
}

function resolveFigure(raw, id, seed, models) {
  const model = models.get(raw.model ?? models.keys().next().value);
  if (!model) throw new Error(`crowd: figure ${id} wants unknown model "${raw.model}"`);
  const p = raw.position ?? [0, 0, 0];
  const motion = raw.motion ?? hold(raw.clip ?? model.baked.clips.keys().next().value);
  for (const clip of motion.clips ?? []) model.baked.clip(clip);
  const tint = new Color(raw.tint ?? 0xffffff);
  return {
    id, model, motion,
    x: p.x ?? p[0], y: p.y ?? p[1], z: p.z ?? p[2], heading: raw.heading ?? 0,
    scale: raw.scale ?? 1, girth: raw.girth ?? 1, tempo: raw.tempo ?? 0.88 + 0.24 * hash(seed, id, 1),
    phase: raw.phase ?? hash(seed, id, 2),
    r: tint.r, g: tint.g, b: tint.b,
    react: raw.react ?? 1,
    traits: { age: raw.age, role: raw.role ?? raw.spot?.role, group: raw.group, posture: raw.posture, hands: raw.hands, seed: raw.seed, profile: raw.profile },
    character: {
      attention: raw.character?.attention ?? hash(seed, id, 4),
      nerve: raw.character?.nerve ?? hash(seed, id, 5),
      sociability: raw.character?.sociability ?? hash(seed, id, 6),
    },
    edge: 0.88 + 0.24 * hash(seed, id, 3), visible: true,
  };
}

/** Vectors of one figure when they share a buffer. */
const INSTANCED = ['crowdA', 'crowdB', 'crowdPlace', 'crowdTurn', 'crowdTint'];
const PACKED = INSTANCED.length * 4;

/** Draws the visible figures in the picture and all casters in the shadow maps. */
class CrowdMesh extends InstancedMesh {
  constructor(geometry, material, instances) {
    super(geometry, material, 0);
    this.instanceMatrix = instances;
    this.shown = 0;
    this.casting = 0;
    this.frustumCulled = false;
    this.castShadow = this.receiveShadow = true;
  }

  onBeforeShadow() { this.count = this.casting; }

  onAfterShadow() { this.count = this.shown; }

  // Shadow passes that swap the material instead of using the one built into three.
  onBeforeRender(renderer, scene, camera, geometry, material) {
    if (material && (material === this.customDepthMaterial || material === this.customDistanceMaterial)) this.count = this.casting;
  }

  onAfterRender() { this.count = this.shown; }

  raycast() {}

  dispose() {
    if (this.instanceMatrix.dispose) super.dispose();
    else this.dispatchEvent({ type: 'dispose' }); // a shared buffer goes with the geometry
    return this;
  }
}

/**
 * Hundreds of figures from baked models.
 *
 * `setTime(seconds, camera, lights)` writes the complete state of one moment and
 * keeps nothing from the call before.
 */
export function createCrowd({ models, figures, seed = 0, detail = 1, minSize = 0.0015, relief = 10, tint = () => 1, reactions = null, materials: maker = { create: createCrowdMaterials } } = {}) {
  if (!models || !Array.isArray(figures)) throw new TypeError('crowd: createCrowd needs models and figures');
  const object = new Group();
  object.name = 'crowd';
  const entries = new Map();
  for (const [name, baked] of models instanceof Map ? models : Object.entries(models)) {
    entries.set(name, { name, baked, levels: [], total: 0, materials: new Map() });
  }
  const people = figures.map((raw, id) => resolveFigure(raw, id, seed, entries));
  for (const f of people) f.model.total++;
  const wanted = reactions || people.some((f) => f.motion.daily);
  const live = wanted ? createReactions(people, reactions && reactions !== true ? reactions : {}, reactions?.seed ?? seed) : null;

  for (const entry of entries.values()) {
    if (!entry.total) continue;
    const { materials, baked } = entry;
    baked.levels.forEach((level, index) => {
      const attribute = (size) => new InstancedBufferAttribute(new Float32Array(entry.total * size), size).setUsage(DynamicDrawUsage);
      // WebGPU allows eight vertex buffers, so there all data of a figure share one.
      const packed = maker.packed ? new InstancedInterleavedBuffer(new Float32Array(entry.total * PACKED), PACKED).setUsage(DynamicDrawUsage) : null;
      const buffers = packed ? { packed } : { matrix: attribute(16), a: attribute(4), b: attribute(live ? 4 : 3), tint: attribute(3) };
      const meshes = level.parts.map((part) => {
        if (!materials.has(part.material)) {
          materials.set(part.material, maker.create(part.material, baked, tint(part.material, part.mesh, entry.name), live?.texture));
        }
        const set = materials.get(part.material);
        // Vertex data is shared with the baked model, instance data between the parts.
        const geometry = new BufferGeometry();
        for (const [key, value] of Object.entries(part.geometry.attributes)) geometry.setAttribute(key, value);
        geometry.setIndex(part.geometry.index);
        if (packed) {
          INSTANCED.forEach((key, i) => geometry.setAttribute(key, new InterleavedBufferAttribute(packed, 4, i * 4)));
        } else {
          geometry.setAttribute('crowdA', buffers.a);
          geometry.setAttribute('crowdB', buffers.b);
          geometry.setAttribute('crowdTint', buffers.tint);
        }
        const mesh = new CrowdMesh(geometry, set.color, packed ?? buffers.matrix);
        mesh.name = `${entry.name}:${index}:${part.mesh.name}`;
        mesh.renderOrder = part.mesh.renderOrder;
        mesh.customDepthMaterial = set.depth;
        mesh.customDistanceMaterial = set.distance;
        object.add(mesh);
        return mesh;
      });
      entry.levels.push({ below: level.below, triangles: level.triangles, buffers, meshes, n: 0, shown: 0 });
    });
  }

  // Scratch values, reused for every figure.
  const pose = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, bank: 0, walked: 0, clip: '', time: 0, clipB: '', timeB: 0, mix: 0, visible: true, react: 1 };
  const frames = { a: 0, b: 0, mix: 0 };
  const toLocal = new Matrix4();
  const clipSpace = new Matrix4();
  const eye = new Vector3();
  const frustum = new Frustum();
  const point = new Vector3();
  const bounds = new Box3();
  const ball = new Sphere();
  const rays = [];
  const late = []; // casters outside the picture, written after the visible figures
  const stats = { figures: people.length, visible: 0, shadowOnly: 0, triangles: 0, shadowTriangles: 0, levels: [], reacting: 0, turned: 0 };
  let now = NaN;

  /** Light rays in the space of the crowd. w = 0: parallel along xyz; w = 1: from the point xyz. */
  function readLights(lights) {
    rays.length = 0;
    for (const light of lights) {
      if (!light.castShadow || !light.visible) continue;
      light.updateWorldMatrix(true, false);
      const from = new Vector3().setFromMatrixPosition(light.matrixWorld);
      if (light.isPointLight || light.isSpotLight) {
        from.applyMatrix4(toLocal);
        rays.push(new Vector4(from.x, from.y, from.z, 1));
        continue;
      }
      point.set(0, 0, 0);
      if (light.target) {
        light.target.updateWorldMatrix(true, false);
        point.setFromMatrixPosition(light.target.matrixWorld);
      }
      point.sub(from).transformDirection(toLocal);
      rays.push(new Vector4(point.x, point.y, point.z, 0));
    }
  }

  /** Can the shadow of this ball fall into the picture? Errs on the side of yes. */
  function shadowInside(x, y, z, r) {
    for (const ray of rays) {
      let dx = ray.x;
      let dy = ray.y;
      let dz = ray.z;
      if (ray.w) { dx = x - dx; dy = y - dy; dz = z - dz; }
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      const reach = dy < -0.02 ? (2 * r + relief) / -dy : 1e9;
      let inside = true;
      for (const { normal: n, constant } of frustum.planes) {
        const along = Math.max(0, n.x * dx + n.y * dy + n.z * dz);
        if (n.x * x + n.y * y + n.z * z + constant + along * reach < -r) { inside = false; break; }
      }
      if (inside) return true;
    }
    return false;
  }

  function writePacked(f, d, o) {
    const wide = f.scale * f.girth;
    d[o] = f.a0; d[o + 1] = f.a1; d[o + 2] = f.am; d[o + 3] = f.mix;
    d[o + 4] = f.b0; d[o + 5] = f.b1; d[o + 6] = f.bm; d[o + 7] = f.row;
    d[o + 8] = f.px; d[o + 9] = f.py; d[o + 10] = f.pz; d[o + 11] = f.pitch;
    d[o + 12] = Math.sin(f.facing); d[o + 13] = Math.cos(f.facing); d[o + 14] = f.scale; d[o + 15] = wide;
    d[o + 16] = f.r; d[o + 17] = f.g; d[o + 18] = f.b; d[o + 19] = f.bank;
  }

  function write(f, level) {
    const slot = level.n++;
    if (level.buffers.packed) return writePacked(f, level.buffers.packed.array, slot * PACKED);
    const { matrix, a, b, tint: c } = level.buffers;
    const wide = f.scale * f.girth;
    const sin = Math.sin(f.facing);
    const cos = Math.cos(f.facing);
    const m = matrix.array;
    let o = slot * 16;
    if (f.pitch === 0 && f.bank === 0) {
      m[o] = cos * wide; m[o + 1] = 0; m[o + 2] = -sin * wide; m[o + 3] = 0;
      m[o + 4] = 0; m[o + 5] = f.scale; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = sin * wide; m[o + 9] = 0; m[o + 10] = cos * wide; m[o + 11] = 0;
    } else {
      // Leaning first, then the nose up or down, then the direction.
      const sp = Math.sin(f.pitch);
      const cp = Math.cos(f.pitch);
      const sb = Math.sin(f.bank);
      const cb = Math.cos(f.bank);
      m[o] = (cos * cb + sin * sp * sb) * wide; m[o + 1] = -cp * sb * wide; m[o + 2] = (cos * sp * sb - sin * cb) * wide; m[o + 3] = 0;
      m[o + 4] = (cos * sb - sin * sp * cb) * f.scale; m[o + 5] = cp * cb * f.scale; m[o + 6] = (-sin * sb - cos * sp * cb) * f.scale; m[o + 7] = 0;
      m[o + 8] = sin * cp * wide; m[o + 9] = sp * wide; m[o + 10] = cos * cp * wide; m[o + 11] = 0;
    }
    m[o + 12] = f.px; m[o + 13] = f.py; m[o + 14] = f.pz; m[o + 15] = 1;
    o = slot * 4;
    a.array[o] = f.a0; a.array[o + 1] = f.a1; a.array[o + 2] = f.am; a.array[o + 3] = f.mix;
    o = slot * b.itemSize;
    b.array[o] = f.b0; b.array[o + 1] = f.b1; b.array[o + 2] = f.bm;
    if (live) b.array[o + 3] = f.row;
    o = slot * 3;
    c.array[o] = f.r; c.array[o + 1] = f.g; c.array[o + 2] = f.b;
  }

  let disposed = false;

  const crowd = {
    object, figures: people, stats, events: null, behaviour: null, ready: Promise.resolve(), detail,
    get time() { return now; },
    /** `{ source, color, depth, distance }` for every material in use. */
    get materials() { return [...entries.values()].flatMap((e) => [...e.materials.values()]); },

    /**
     * Poses the crowd for one moment. With a camera, figures outside its view
     * are left out and far ones get simpler meshes; without one, everybody is
     * drawn in full. Pass the shadow-casting lights to drop casters whose
     * shadow cannot reach the picture; otherwise all casters are kept.
     */
    setTime(seconds, camera = null, lights = null) {
      if (!Number.isFinite(seconds)) throw new TypeError('crowd: setTime needs seconds');
      if (disposed) return crowd;
      now = seconds;
      let lens = 0;
      let flat = false;
      if (camera) {
        object.updateWorldMatrix(true, false);
        camera.updateWorldMatrix(true, false);
        clipSpace.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix).multiply(object.matrixWorld);
        frustum.setFromProjectionMatrix(clipSpace, camera.coordinateSystem, camera.reversedDepth);
        toLocal.copy(object.matrixWorld).invert();
        eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(toLocal);
        lens = camera.projectionMatrix.elements[5] / 2;
        flat = camera.isOrthographicCamera === true;
        if (lights) readLights(lights);
      }
      for (const entry of entries.values()) for (const level of entry.levels) level.n = 0;
      late.length = 0;
      live?.begin();
      bounds.makeEmpty();
      stats.visible = stats.shadowOnly = stats.triangles = stats.shadowTriangles = 0;
      stats.levels.length = 0;

      for (const f of people) {
        if (!f.visible) continue;
        const { baked, levels } = f.model;
        pose.x = f.x; pose.y = f.y; pose.z = f.z; pose.heading = f.heading;
        pose.pitch = pose.bank = pose.mix = 0;
        pose.visible = true;
        pose.react = 1;
        const reacts = live !== null && live.steer(f, seconds);
        f.motion.sample(seconds, pose, f, baked);
        if (!pose.visible) continue;
        if (reacts) live.move(f, seconds, pose);
        const { center, radius } = baked.sphere;
        const leans = pose.pitch !== 0 || pose.bank !== 0;
        const r = (radius + Math.sqrt(center.x * center.x + center.z * center.z) + (leans ? 2 * Math.abs(center.y) : 0)) * f.scale * Math.max(1, f.girth) * (reacts ? 1.3 : 1); // room for a raised arm
        const cy = pose.y + center.y * f.scale;
        let level = 0;
        let shown = true;
        if (camera) {
          const size = baked.height * f.scale * lens;
          const share = flat ? size : size / Math.max(1e-3, Math.sqrt((pose.x - eye.x) ** 2 + (cy - eye.y) ** 2 + (pose.z - eye.z) ** 2));
          if (share < minSize) continue;
          const wanted = share * crowd.detail * f.edge;
          while (level < levels.length - 1 && wanted < levels[level + 1].below) level++;
          for (const { normal: n, constant } of frustum.planes) {
            if (n.x * pose.x + n.y * cy + n.z * pose.z + constant < -r) { shown = false; break; }
          }
          if (!shown && lights && !shadowInside(pose.x, cy, pose.z, r)) continue;
        }
        f.px = pose.x; f.py = pose.y; f.pz = pose.z; f.facing = pose.heading; f.pitch = pose.pitch; f.bank = pose.bank;
        frameAt(baked.clip(pose.clip), pose.time, frames);
        f.a0 = frames.a; f.a1 = frames.b; f.am = frames.mix;
        f.mix = Math.min(1, Math.max(0, pose.mix));
        f.b0 = f.b1 = f.bm = 0;
        if (f.mix > 0) {
          frameAt(baked.clip(pose.clipB), pose.timeB, frames);
          f.b0 = frames.a; f.b1 = frames.b; f.bm = frames.mix;
        }
        f.row = reacts ? live.turn(f) : 0;
        bounds.expandByPoint(point.set(pose.x - r, cy - r, pose.z - r));
        bounds.expandByPoint(point.set(pose.x + r, cy + r, pose.z + r));
        if (shown) {
          write(f, levels[level]);
          stats.visible++;
        } else {
          f.level = levels[level];
          late.push(f);
          stats.shadowOnly++;
        }
      }
      for (const entry of entries.values()) for (const level of entry.levels) level.shown = level.n;
      if (live) { live.finish(); stats.reacting = live.stats.reacting; stats.turned = live.stats.turned; }
      for (const f of late) write(f, f.level);
      bounds.getBoundingSphere(ball);

      for (const entry of entries.values()) {
        entry.levels.forEach((level, i) => {
          for (const attribute of Object.values(level.buffers)) {
            attribute.clearUpdateRanges();
            if (!level.n) continue;
            attribute.addUpdateRange(0, level.n * (attribute.stride ?? attribute.itemSize));
            attribute.needsUpdate = true;
          }
          for (const mesh of level.meshes) {
            mesh.shown = mesh.count = level.shown;
            mesh.casting = level.n;
            mesh.visible = level.n > 0;
            mesh.boundingBox = bounds;
            mesh.boundingSphere = ball;
          }
          stats.levels[i] = (stats.levels[i] ?? 0) + level.shown;
          stats.triangles += level.shown * level.triangles;
          stats.shadowTriangles += level.n * level.triangles;
        });
      }
      return crowd;
    },

    /** Frees what the crowd made. Baked models and source materials stay. */
    dispose() {
      if (disposed) return;
      disposed = true;
      object.removeFromParent();
      live?.dispose();
      for (const mesh of [...object.children]) {
        object.remove(mesh);
        mesh.dispose();
        // Keep the vertex data, another crowd may draw the same model.
        for (const key of Object.keys(mesh.geometry.attributes)) {
          if (!INSTANCED.includes(key)) mesh.geometry.deleteAttribute(key);
        }
        mesh.geometry.setIndex(null);
        mesh.geometry.dispose();
      }
      for (const set of crowd.materials) { set.color.dispose(); set.depth?.dispose(); set.distance?.dispose(); }
    },
  };
  if (live) {
    crowd.behaviour = live.behaviour;
    // Without `at` an event happens now, at the time that is shown.
    crowd.events = Object.create(live.behaviour.events, { add: { value: (event) => live.behaviour.events.add(event, now) } });
  }
  return crowd;
}
