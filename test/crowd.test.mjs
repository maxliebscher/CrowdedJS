import test from 'node:test';
import assert from 'node:assert/strict';
import { sameData } from './compare.mjs';
import * as THREE from 'three';
import {
  bakeModel, block, camp, column, createCrowd, createLane, createOccupancy, createPath, follow, hash, market, measureStride, pace, poseVertex,
  scatter, sequence, shuffle, stream, vary,
} from '../src/index.js';
import { createStandIn, WALK_SPEED } from './figures.js';

const person = createStandIn({ pack: true });
const model = bakeModel(person.scene, person.animations);
const hill = (x, z) => Math.sin(x * 0.11) * 1.4 + Math.cos(z * 0.09) * 1.1;

function boneAt(m, clip, time, name, skeleton) {
  // The foot joint as a baked vertex would see it.
  const b = skeleton.bones.findIndex((x) => x.name === name);
  const c = m.clip(clip);
  const f = ((time / c.duration) % 1 + 1) % 1 * c.steps;
  const i = Math.floor(f) % c.steps;
  const j = (i + 1) % c.steps;
  const at = (k) => new THREE.Vector3().fromArray(m.origins, ((c.first + k) * m.bones + b) * 3);
  return at(i).lerp(at(j), f - Math.floor(f));
}
const skeleton = person.scene.getObjectByName('body').skeleton;

const buffers = (crowd) => crowd.object.children.map((mesh) => [
  mesh.name, mesh.shown, mesh.casting,
  ...[mesh.instanceMatrix, mesh.geometry.attributes.crowdA, mesh.geometry.attributes.crowdB, mesh.geometry.attributes.crowdTint]
    .map((a) => Buffer.from(a.array.slice(0, mesh.casting * a.itemSize).buffer).toString('base64')),
]);

function camera(position, target, fov = 45) {
  const c = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 500);
  c.position.set(...position);
  c.lookAt(...target);
  return c;
}

function bigCrowd(seed = 4) {
  const path = createPath([[-30, -10], [0, 4], [25, -6], [40, 20]], { height: hill });
  const occupancy = createOccupancy(0.55);
  const standing = [
    ...block({ center: [-20, 20], rows: 10, files: 14, height: hill, occupancy, seed }).spots,
    ...camp({ center: [15, 30], height: hill, occupancy, seed }).spots,
  ];
  return createCrowd({
    seed, models: { a: model },
    figures: [
      ...vary(standing, { models: 'a', seed, motion: () => shuffle(['idle', 'talk', 'arms'], { seed }) }),
      ...vary(column({ path, seed }).spots, { models: 'a', seed: seed + 1, motion: (s) => follow(s.lane, { start: s.start, idle: 'idle', sway: 0.2, seed }) }),
    ],
  });
}

test('baked skinning matches a SkinnedMesh, also below a moved parent', () => {
  const { scene, animations } = createStandIn({ robe: true, pack: true });
  const parent = new THREE.Group();
  parent.position.set(3, 1, -2);
  parent.rotation.set(0.2, 1, 0.1);
  parent.scale.setScalar(1.7);
  parent.add(scene);
  const baked = bakeModel(scene, animations, { clips: { walk: 'walk', talk: 'talk' }, lods: false });
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(animations.find((c) => c.name === 'walk')).play();
  for (const frame of [0, 5, 17]) {
    const time = (frame / baked.clip('walk').steps) * baked.clip('walk').duration;
    mixer.setTime(time);
    parent.updateMatrixWorld(true);
    const back = scene.matrixWorld.clone().invert();
    for (const part of baked.levels[0].parts) {
      for (let v = 0; v < part.geometry.attributes.position.count; v += 41) {
        const want = part.mesh.getVertexPosition(v, new THREE.Vector3()).applyMatrix4(part.mesh.matrixWorld).applyMatrix4(back);
        const got = poseVertex(baked, part, v, { clip: 'walk', time });
        assert.ok(want.distanceTo(got) < 1e-4, `${part.mesh.name} ${v}: ${want.distanceTo(got)}`);
        assert.ok(baked.clip('walk').box.clone().expandByScalar(1e-4).containsPoint(got));
      }
    }
  }
});

test('baking hands the model back as it was', () => {
  const { scene, animations } = createStandIn();
  const state = () => { const s = []; scene.traverse((o) => s.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray())); return s; };
  const before = state();
  bakeModel(scene, animations);
  sameData(state(), before);
});

test('wrong clips are named in the error', () => {
  const { scene, animations } = createStandIn();
  assert.throws(() => bakeModel(scene, animations, { clips: { run: 'Run' } }), /no clip "Run".*idle/);
  const foreign = new THREE.AnimationClip('x', 1, [new THREE.NumberKeyframeTrack('nobody.position', [0, 1], [0, 0, 0, 1, 1, 1])]);
  assert.throws(() => bakeModel(scene, [foreign]), /moves no bone/);
  assert.throws(() => createCrowd({ models: { a: model }, figures: [{ clip: 'fly' }] }), /unknown clip "fly"/);
});

test('ground speed of a walk is measured, standing has none', () => {
  const walk = measureStride(model, 'walk');
  assert.ok(Math.abs(walk.speed - WALK_SPEED) < 0.03 * WALK_SPEED, `${walk.speed}`);
  assert.ok(Math.abs(walk.direction) < 0.02);
  assert.equal(measureStride(model, 'idle').speed, 0);
});

test('a still bone on the ground is not taken for a foot', () => {
  const { scene, animations } = createStandIn();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial()));
  const baked = bakeModel(scene, animations, { clips: { walk: 'walk' } });
  assert.ok(Math.abs(baked.clip('walk').speed - WALK_SPEED) < 0.04, `${baked.clip('walk').speed}`);
});

test('root motion can be taken out and gives the speed', () => {
  const { scene, animations } = createStandIn();
  const walk = animations.find((c) => c.name === 'walk').clone();
  const hips = walk.tracks.find((t) => t.name === 'hips.position');
  hips.times.forEach((t, i) => { hips.values[i * 3 + 2] += t * WALK_SPEED; });
  const baked = bakeModel(scene, [walk], { clips: { walk: { clip: 'walk', rootMotion: 'strip' } } });
  assert.ok(Math.abs(baked.clip('walk').speed - WALK_SPEED) < 1e-3);
  assert.ok(Math.abs(measureStride(baked, 'walk').speed - WALK_SPEED) < 0.04);
});

test('a resting foot stays where it is, also on a bend, with sway and at other speeds', () => {
  const path = createPath([[0, 0], [12, 2], [20, 14], [10, 24], [-6, 14]], { closed: true });
  const lane = createLane(path, { offset: 1.8, wander: 0.15, seed: 3, id: 5 });
  for (const speed of [0.6, 1.15, 1.9]) {
    const crowd = createCrowd({ models: { a: model }, figures: [{ scale: 1.1, girth: 0.95, phase: 0.3, motion: follow(lane, { sway: 0.4, speed }) }] });
    const [f] = crowd.figures;
    const out = {};
    const foot = (t) => {
      f.motion.sample(t, out, f, model);
      const p = boneAt(model, 'walk', out.time, 'footL', skeleton);
      const low = p.y < 0.0815;
      p.multiply(new THREE.Vector3(f.scale * f.girth, f.scale, f.scale * f.girth)).applyAxisAngle(new THREE.Vector3(0, 1, 0), out.heading);
      return { low, x: p.x + out.x, z: p.z + out.z };
    };
    let slid = 0;
    let walked = 0;
    const dt = 1 / 120;
    let last = foot(0);
    for (let t = dt; t < 40; t += dt) {
      const now = foot(t);
      const d = Math.hypot(now.x - last.x, now.z - last.z);
      if (now.low && last.low) slid += d;
      walked += d;
      last = now;
    }
    assert.ok(slid / walked < 0.04, `at ${speed} m/s ${(slid / walked * 100).toFixed(1)} % of the way is sliding`);
  }
});

test('a frame after a direct jump is identical to the full run', () => {
  const view = (t) => camera([20 - t * 3, 6, 45 - t * 4], [0, 1, 10]);
  const sun = new THREE.DirectionalLight();
  sun.position.set(30, 20, 10);
  sun.castShadow = true;
  const run = bigCrowd();
  for (let i = 0; i <= 90; i++) run.setTime(i / 30, view(i / 30), [sun]);
  const jump = bigCrowd();
  jump.setTime(3, view(3), [sun]);
  sameData(buffers(jump), buffers(run));
  run.setTime(100, view(1), [sun]);
  run.setTime(-5);
  run.setTime(3, view(3), [sun]);
  run.setTime(3, view(3), [sun]); // no time passes
  sameData(buffers(jump), buffers(run));
  assert.notDeepEqual(buffers(bigCrowd(5).setTime(3, view(3), [sun])), buffers(run));
});

test('nobody moves in lockstep', () => {
  const crowd = bigCrowd();
  for (const t of [0, 7, 61]) {
    crowd.setTime(t);
    let same = 0;
    let pairs = 0;
    for (let i = 1; i < crowd.figures.length; i++) {
      const [a, b] = [crowd.figures[i - 1], crowd.figures[i]];
      pairs++;
      if (Math.abs(a.a0 + a.am - b.a0 - b.am) < 1.5) same++;
    }
    assert.ok(same / pairs < 0.06, `${same} of ${pairs} neighbours share a pose at ${t} s`);
  }
});

test('poses never jump: shuffle, sequence, stop and go', () => {
  const path = createPath([[0, 0], [10, 0]], {});
  const lane = createLane(path, { offset: 0.2 });
  const motions = [
    shuffle({ idle: 2, talk: 1, arms: 1 }, { every: [1, 4], fade: 0.5 }),
    sequence([{ at: 0, clip: 'idle' }, { at: 5, clip: 'cheer', fade: 0.4 }, { at: 5.2, clip: 'talk', fade: 1 }, { at: 9, clip: 'idle' }]),
    follow(lane, { idle: 'idle', travel: pace([{ at: 0, speed: 0 }, { at: 2, speed: 1.2, ease: 1.5 }, { at: 6, speed: 0, ease: 1 }, { at: 9, speed: 1 }]), end: 'stop' }),
  ];
  const part = model.levels[0].parts.find((p) => p.mesh.name === 'body');
  const { crowdIndex } = part.geometry.attributes;
  const wrist = skeleton.bones.findIndex((b) => b.name === 'handR');
  const hand = Array.from({ length: crowdIndex.count }, (_, v) => v).find((v) => crowdIndex.getX(v) === wrist);
  assert.ok(hand >= 0);
  for (const [n, motion] of motions.entries()) {
    const { figures: [f] } = createCrowd({ models: { a: model }, figures: [{ motion, phase: 0.2, tempo: 1 }] });
    const out = { x: 0, z: 0 };
    const at = (t) => {
      motion.sample(t, out, f, model);
      const p = poseVertex(model, part, hand, out);
      return p.add(new THREE.Vector3(out.x, 0, out.z));
    };
    let last = at(0);
    for (let t = 0.005; t < 30; t += 0.005) {
      const p = at(t);
      assert.ok(p.distanceTo(last) < 0.06, `motion ${n} jumps ${p.distanceTo(last)} at ${t}`);
      last = p.clone();
    }
  }
});

test('pace is the integral of its speeds', () => {
  const travel = pace([{ at: 1, speed: 0.5 }, { at: 3, speed: 1.4, ease: 2 }, { at: 8, speed: 0, ease: 1 }]);
  assert.ok(Math.abs(travel(3) - 1) < 1e-9);
  assert.ok(Math.abs(travel(5) - (1 + 1.9)) < 1e-9);
  assert.ok(Math.abs(travel(8) - (2.9 + 4.2)) < 1e-9);
  assert.ok(Math.abs(travel(20) - (7.1 + 0.7)) < 1e-9);
  assert.throws(() => pace([{ at: 0, speed: 1 }, { at: 1, speed: 2, ease: 3 }, { at: 2, speed: 0 }]), /before the last one ended/);
});

test('formations keep distance, follow the ground and respect forbidden places', () => {
  const accept = (x, z) => Math.hypot(x - 2, z) > 3;
  const common = { height: hill, accept, minDistance: 0.55 };
  const layouts = {
    block: (seed) => block({ rows: 12, files: 14, ...common, seed }),
    camp: (seed) => camp({ ...common, seed }),
    market: (seed) => market({ ...common, seed }),
    scatter: (seed) => scatter({ count: 120, ...common, seed }),
  };
  for (const [name, make] of Object.entries(layouts)) {
    const { spots } = make(1);
    assert.ok(spots.length > 40, `${name} has ${spots.length}`);
    for (const [i, a] of spots.entries()) {
      assert.ok(accept(a.x, a.z));
      assert.equal(a.y, hill(a.x, a.z));
      assert.ok(Number.isFinite(a.heading));
      for (let j = 0; j < i; j++) assert.ok(Math.hypot(a.x - spots[j].x, a.z - spots[j].z) >= 0.55, name);
    }
    sameData(make(1), make(1));
    assert.notDeepEqual(make(1).spots[0], make(2).spots[0]);
  }
  const occupancy = createOccupancy(0.6);
  const a = scatter({ count: 80, radius: 8, occupancy, minDistance: 0.6, seed: 1 }).spots;
  const b = scatter({ count: 80, radius: 8, occupancy, minDistance: 0.6, seed: 2 }).spots;
  for (const p of a) for (const q of b) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 0.6);
});

test('walkers on one path do not run into each other', () => {
  const path = createPath([[0, 0], [20, 5], [35, -10], [10, -25]], { closed: true });
  for (const { spots } of [column({ path, ranks: 12, files: 4, seed: 2 }), stream({ path, count: 40, seed: 2 })]) {
    for (let d = 0; d < 120; d += 3) {
      const at = spots.map((s) => ({ ...s.lane.sample(s.start + d) }));
      for (let i = 0; i < at.length; i++) {
        for (let j = 0; j < i; j++) assert.ok(Math.hypot(at[i].x - at[j].x, at[i].z - at[j].z) > 0.42, `${spots[i].role} ${i} ${j}`);
      }
    }
  }
});

test('a closed lane meets itself, an open one goes on', () => {
  const closed = createLane(createPath([[0, 0], [20, 0], [10, 15]], { closed: true, height: hill }), { offset: 1, wander: 0.3, id: 2 });
  const a = closed.sample(closed.length - 1e-7);
  const b = closed.sample(closed.length + 1e-7);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-4 && Math.abs(a.walked - b.walked) < 1e-4);
  const open = createLane(createPath([[0, 0], [10, 0]], { height: hill }));
  const c = open.sample(13);
  assert.ok(Math.abs(c.x - 13) < 1e-6 && Math.abs(c.walked - 13) < 1e-6 && Math.abs(c.y - hill(13, 0)) < 1e-6);
  assert.ok(Math.abs(open.sample(-2).x + 2) < 1e-6);
});

test('culling loses no figure and no shadow that the picture can show', () => {
  const figures = Array.from({ length: 1500 }, (_, i) => ({ position: [hash(1, i, 1) * 160 - 80, 0, hash(1, i, 2) * 160 - 80], scale: 1, girth: 1 }));
  const crowd = createCrowd({ models: { a: model }, figures, minSize: 0 });
  const sun = new THREE.DirectionalLight();
  sun.position.set(-30, 14, 12);
  sun.castShadow = true;
  const lamp = new THREE.PointLight();
  lamp.position.set(-4, 6, 22);
  lamp.castShadow = true;
  for (const light of [sun, lamp]) {
    const cam = camera([0, 3, 0], [20, 1, 20], 40);
    crowd.setTime(0.5, cam, [light]);
    const { visible, shadowOnly } = crowd.stats;
    assert.ok(visible > 20 && visible < 600 && shadowOnly > 5 && visible + shadowOnly < 1400, `${visible} ${shadowOnly}`);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse.copy(cam.matrixWorld).invert()));
    const drawn = new Set();
    const cast = new Set();
    for (const mesh of crowd.object.children) {
      for (let i = 0; i < mesh.casting; i++) {
        const key = `${mesh.instanceMatrix.array[i * 16 + 12]},${mesh.instanceMatrix.array[i * 16 + 14]}`;
        cast.add(key);
        if (i < mesh.shown) drawn.add(key);
      }
    }
    for (const f of figures) {
      const key = `${Math.fround(f.position[0])},${Math.fround(f.position[2])}`;
      for (const y of [0.05, 0.9, 1.7]) {
        const p = new THREE.Vector3(f.position[0], y, f.position[2]);
        if (frustum.containsPoint(p)) assert.ok(drawn.has(key));
        const from = light.position;
        const ray = light === sun ? from.clone().negate() : p.clone().sub(from);
        if (ray.y >= 0) continue;
        const hit = p.clone().addScaledVector(ray, p.y / -ray.y);
        if (frustum.containsPoint(hit)) assert.ok(cast.has(key), `shadow of ${key} is missing`);
      }
    }
    // Without lights nothing may be dropped from the shadow maps.
    crowd.setTime(0.5, cam);
    assert.equal(crowd.stats.visible + crowd.stats.shadowOnly, figures.length);
  }
});

test('shadow passes draw casters outside the picture, the picture does not', () => {
  const crowd = createCrowd({ models: { a: model }, figures: [{ position: [0, 0, -5] }, { position: [0, 0, 9] }] });
  crowd.setTime(0, camera([0, 1, 0], [0, 1, -5]));
  const mesh = crowd.object.children.find((m) => m.casting);
  const total = () => crowd.object.children.filter((m) => m.name.endsWith('body')).reduce((n, m) => n + m.count, 0);
  assert.equal(total(), 1);
  crowd.object.children.forEach((m) => m.onBeforeShadow());
  assert.equal(total(), 2);
  crowd.object.children.forEach((m) => m.onAfterShadow());
  assert.equal(total(), 1);
  mesh.onBeforeRender(null, null, null, null, mesh.customDepthMaterial);
  assert.equal(mesh.count, mesh.casting);
});

test('far figures get simpler meshes that stay closed', () => {
  const triangles = model.levels.map((l) => l.triangles);
  for (let i = 1; i < triangles.length; i++) assert.ok(triangles[i] < triangles[i - 1] * 0.75, triangles.join());
  for (const level of model.levels) {
    for (const { geometry: g } of level.parts) {
      const n = g.attributes.position.count;
      assert.ok(g.index.array.every((i) => i < n));
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += g.attributes.crowdWeight.getComponent(i, k);
        assert.ok(Math.abs(sum - 1) < 1e-5);
      }
    }
  }
  const crowd = createCrowd({ models: { a: model }, figures: Array.from({ length: 100 }, (_, i) => ({ position: [0, 0, -2 - i] })) });
  crowd.setTime(0, camera([0, 1, 0], [0, 1, -5]));
  assert.ok(crowd.stats.levels.every((n) => n > 0), crowd.stats.levels.join());
});

test('several models, weights and tints', () => {
  const other = createStandIn({ robe: true });
  const b = bakeModel(other.scene, other.animations, { lods: false });
  const spots = scatter({ count: 300, radius: 30, seed: 1 }).spots;
  const figures = vary(spots, { models: { a: 3, b: 1 }, tints: { a: ['#804020'], b: ['#204080', '#208040'] }, seed: 8 });
  const share = figures.filter((f) => f.model === 'b').length / figures.length;
  assert.ok(share > 0.17 && share < 0.33, `${share}`);
  const crowd = createCrowd({ models: { a: model, b }, figures }).setTime(1);
  assert.equal(crowd.stats.visible, 300);
  assert.ok(new Set(crowd.figures.map((f) => f.r)).size > 250);
  crowd.dispose();
  assert.equal(crowd.object.children.length, 0);
});

test('every built-in mesh material takes the patch', () => {
  const types = ['MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshLambertMaterial', 'MeshPhongMaterial', 'MeshToonMaterial', 'MeshBasicMaterial'];
  const names = { MeshStandardMaterial: 'physical', MeshPhysicalMaterial: 'physical', MeshLambertMaterial: 'lambert', MeshPhongMaterial: 'phong', MeshToonMaterial: 'toon', MeshBasicMaterial: 'basic', MeshDepthMaterial: 'depth', MeshDistanceMaterial: 'distance' };
  for (const type of types) {
    const { scene, animations } = createStandIn();
    let hooks = 0;
    scene.traverse((o) => { if (o.isMesh) { o.material = new THREE[type](); o.material.onBeforeCompile = () => hooks++; } });
    const crowd = createCrowd({ models: { a: bakeModel(scene, animations) }, figures: [{}] });
    for (const set of crowd.materials) {
      for (const material of [set.color, set.depth, set.distance]) {
        const lib = THREE.ShaderLib[names[material.type]];
        const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
        material.onBeforeCompile(shader, null);
        assert.match(shader.vertexShader, /mat4 crowdSkin = crowdMatrix\(\)/);
        assert.match(shader.vertexShader, /transformed = \( crowdSkin/);
        assert.equal(shader.uniforms.crowdStride.value % 3, 0);
      }
    }
    assert.ok(hooks > 0, 'the hook of the source material is kept');
  }
});

test('dispose is idempotent and setTime after dispose is a safe no-op', () => {
  const crowd = createCrowd({ models: { a: model }, figures: [{ position: [0, 0, 0] }] }).setTime(1);
  let materialDisposes = 0;
  for (const set of crowd.materials) set.color.addEventListener('dispose', () => materialDisposes++);
  crowd.dispose();
  crowd.dispose();
  assert.equal(materialDisposes, crowd.materials.length);
  const timeAfterDispose = crowd.time;
  assert.ok(crowd.setTime(2) === crowd);
  assert.equal(crowd.time, timeAfterDispose);
  assert.equal(crowd.object.children.length, 0);
});
