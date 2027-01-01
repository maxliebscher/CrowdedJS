import test from 'node:test';
import assert from 'node:assert/strict';
import { sameData } from './compare.mjs';
import * as THREE from 'three';
import { bakeModel, createCrowd, createLane, createPath, follow, poseVertex, vary } from '../src/index.js';
import { bakePerson, CLIPS, oarAt, poleAt, POLING, ROWING, SADDLE, SHAFTS, clothTint, COSTUMES, createPerson, dyesFor, ERAS, GARMENTS } from '../src/people/index.js';

const NAMES = Object.keys(COSTUMES);
const people = Object.fromEntries(NAMES.map((costume) => [costume, createPerson({ costume, seed: 3 })]));
const models = Object.fromEntries(NAMES.map((name) => {
  const p = people[name];
  return [name, bakeModel(p.scene, p.animations, { lodRoots: p.lodRoots, lods: p.lods, height: p.height })];
}));
const partOf = (geometry, name) => geometry.userData.parts.filter((p) => p.name === name);
const LONG = ['townswoman', 'maid', 'girl', 'medieval-woman', 'baroque-woman'];

test('every costume has sound geometry on all levels', () => {
  for (const name of NAMES) {
    const { scene, lodRoots, triangles } = people[name];
    for (const [level, mesh] of [scene, ...lodRoots].entries()) {
      const g = mesh.geometry;
      const count = g.attributes.position.count;
      for (const [key, attribute] of Object.entries(g.attributes)) assert.ok(attribute.array.every(Number.isFinite), `${name} ${level} ${key}`);
      assert.ok(g.index.array.every((i) => i < count));
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          sum += g.attributes.skinWeight.getComponent(i, k);
          assert.ok(g.attributes.skinIndex.getComponent(i, k) < mesh.skeleton.bones.length);
        }
        assert.ok(Math.abs(sum - 1) < 1e-5, `${name}: weights of vertex ${i} give ${sum}`);
        const n = g.attributes.normal;
        assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-3, `${name}: normal ${i}`);
      }
      g.computeBoundingBox();
      if (level === 0) assert.ok(Math.abs(g.boundingBox.min.y) < 0.01, `${name} stands on the ground`);
    }
    assert.ok(triangles[0] > 5000 && triangles[0] < 11000, `${name}: ${triangles}`);
    assert.ok(triangles[1] < 4500 && triangles[2] < 1600 && triangles[3] < 480, `${name}: ${triangles}`);
  }
});

test('normals point out of the body and agree with the triangles', () => {
  for (const name of NAMES) {
    const g = people[name].scene.geometry;
    const { position, normal } = g.attributes;
    const [a, b, c, n] = Array.from({ length: 4 }, () => new THREE.Vector3());
    let wrong = 0;
    for (let t = 0; t < g.index.count; t += 3) {
      const [i, j, k] = [0, 1, 2].map((d) => g.index.getX(t + d));
      a.fromBufferAttribute(position, i); b.fromBufferAttribute(position, j); c.fromBufferAttribute(position, k);
      n.fromBufferAttribute(normal, i).add(new THREE.Vector3().fromBufferAttribute(normal, j)).add(new THREE.Vector3().fromBufferAttribute(normal, k));
      if (b.sub(a).cross(c.sub(a)).dot(n) <= 0) wrong++;
    }
    assert.ok(wrong < (g.index.count / 3) * 0.02, `${name}: ${wrong} triangles look inwards`);
    for (const part of ['head', 'neck', 'coat', 'bodice', 'skirt', 'waistcoat', 'stockingLeft', 'sleeveRight', 'palmLeft'].flatMap((p) => partOf(g, p))) {
      const middle = new THREE.Vector3();
      for (let i = 0; i < part.count; i++) middle.add(a.fromBufferAttribute(position, part.first + i));
      middle.divideScalar(part.count);
      let out = 0;
      for (let i = 0; i < part.count; i++) {
        a.fromBufferAttribute(position, part.first + i).sub(middle).setY(0);
        if (a.dot(n.fromBufferAttribute(normal, part.first + i)) > 0) out++;
      }
      assert.ok(out > part.count * 0.75, `${name} ${part.name}: ${out} of ${part.count}`);
    }
  }
});

test('the same options give the same person, another seed a different one', () => {
  const make = (seed) => createPerson({ costume: 'labourer', seed, clips: ['walk'], levels: 1 });
  const [a, b, c] = [make(8), make(8), make(9)];
  for (const key of ['position', 'color', 'skinWeight']) sameData(a.scene.geometry.attributes[key].array, b.scene.geometry.attributes[key].array);
  sameData(a.material.map.image.data, b.material.map.image.data);
  sameData(a.animations[0].tracks.map((t) => t.values), b.animations[0].tracks.map((t) => t.values));
  assert.notDeepEqual(a.scene.geometry.attributes.position.array, c.scene.geometry.attributes.position.array);
});

test('the skeleton is left in its bind pose and its bones are recognised', () => {
  for (const name of NAMES) {
    const { skeleton, animations } = people[name];
    for (const clip of animations) assert.equal(clip.userData.missing, 0, `${name} ${clip.name}: the legs reach the feet`);
    for (const bone of skeleton.bones) assert.ok(Math.abs(bone.quaternion.w - 1) < 1e-9, `${name} ${bone.name}`);
    const { joints } = models[name];
    const at = (i) => skeleton.bones[i]?.name;
    assert.deepEqual([joints.head, joints.neck, joints.spine, joints.arm, joints.forearm, joints.hand].map(at), ['Head', 'Neck', 'Spine', 'RightArm', 'RightForeArm', 'RightHand']);
  }
});

test('levels share one skeleton, so the texture holds every pose once', () => {
  for (const name of NAMES) {
    assert.equal(models[name].bones, people[name].skeleton.bones.length);
    assert.equal(models[name].levels.length, 4);
    for (const level of models[name].levels) assert.equal(level.parts.length, 1);
  }
});

test('walking speed is plausible and measured from the feet', () => {
  for (const name of NAMES) {
    const child = COSTUMES[name].body === 'child';
    const { speed, direction } = models[name].clip('walk');
    assert.ok(child ? speed > 0.9 && speed < 1.3 : speed > 1.2 && speed < 1.5, `${name}: ${speed}`);
    assert.ok(Math.abs(direction) < 0.02);
    assert.ok(models[name].clip('carry').speed < speed);
    for (const clip of ['idle', 'talk', 'stand-look']) assert.equal(models[name].clip(clip).speed, 0);
  }
});

test('resting soles neither slide nor sink', () => {
  const p = new THREE.Vector3();
  for (const name of ['labourer', 'townswoman', 'boy', 'girl']) {
    const model = models[name];
    const part = model.levels[0].parts[0];
    for (const clipName of ['walk', 'carry']) {
      const clip = model.clip(clipName);
      for (const shoe of ['shoeLeft', 'shoeRight']) {
        const [{ first, count }] = partOf(people[name].scene.geometry, shoe);
        for (let v = first; v < first + count; v += 3) {
          // World track of one point of the sole while it rests.
          let from = null;
          let slide = 0;
          for (let i = 0; i <= 120; i++) {
            const time = (i / 120) * clip.duration;
            poseVertex(model, part, v, { clip: clipName, time }, p);
            assert.ok(p.y > -0.012, `${name} ${clipName}: ${p.y}`);
            if (p.y > 0.004) { from = null; continue; }
            const z = p.z + clip.speed * time;
            from ??= [p.x, z];
            slide = Math.max(slide, Math.hypot(p.x - from[0], z - from[1]));
          }
          assert.ok(slide < 0.02, `${name} ${clipName} ${shoe}: slides ${slide}`);
        }
      }
    }
  }
});

test('standing feet stay in place', () => {
  const p = new THREE.Vector3();
  for (const name of ['gentleman', 'girl']) {
    const model = models[name];
    const part = model.levels[0].parts[0];
    const [{ first }] = partOf(people[name].scene.geometry, 'shoeLeft');
    for (const clip of ['idle', 'talk', 'stand-look']) {
      const box = new THREE.Box3();
      for (let i = 0; i < 60; i++) box.expandByPoint(poseVertex(model, part, first + 20, { clip, time: (i / 60) * model.clip(clip).duration }, p));
      assert.ok(box.getSize(p).length() < 0.004, `${name} ${clip}: ${p.length()}`);
    }
  }
});

test('legs stay inside long skirts and coat skirts cover the thighs', () => {
  const p = new THREE.Vector3();
  const sectors = 36;
  const check = (name, cloth, inner, skip) => {
    const model = models[name];
    const part = model.levels[0].parts[0];
    const geometry = people[name].scene.geometry;
    const [skirt] = partOf(geometry, cloth);
    for (const clip of ['walk', 'carry', 'idle']) {
      for (let f = 0; f < 12; f++) {
        const time = (f / 12) * model.clip(clip).duration;
        const grid = [];
        for (let i = 0; i < skirt.count; i++) grid.push(poseVertex(model, part, skirt.first + i, { clip, time }).clone());
        const middle = new THREE.Vector3();
        for (const g of grid) middle.addScaledVector(g, 1 / grid.length);
        const { cols } = skirt;
        for (const { first, count } of inner.flatMap((n) => partOf(geometry, n))) {
          for (let v = first; v < first + count; v += 2) {
            poseVertex(model, part, v, { clip, time }, p);
            const angle = Math.atan2(p.x - middle.x, p.z - middle.z);
            if (skip?.(angle)) continue;
            const r = Math.hypot(p.x - middle.x, p.z - middle.z);
            // Radius of the cloth at this height, from the nearest columns.
            let reach = -1;
            let near = Infinity;
            for (let c = 0; c < cols; c++) {
              for (let i = c + cols; i < grid.length; i += cols) {
                const [a, b] = [grid[i - cols], grid[i]];
                if ((a.y - p.y) * (b.y - p.y) > 0) continue;
                const t = (p.y - a.y) / (b.y - a.y || 1);
                const [x, z] = [a.x + (b.x - a.x) * t - middle.x, a.z + (b.z - a.z) * t - middle.z];
                const d = Math.abs(Math.atan2(Math.sin(Math.atan2(x, z) - angle), Math.cos(Math.atan2(x, z) - angle)));
                if (d < near) { near = d; reach = Math.hypot(x, z); }
              }
            }
            if (near > Math.PI / sectors) continue; // below the hem or in an opening
            assert.ok(r < reach + 0.004, `${name} ${clip} ${f}: leg ${(r - reach).toFixed(3)} outside at height ${p.y.toFixed(2)}`);
          }
        }
      }
    }
  };
  for (const name of LONG) check(name, 'skirt', ['stockingLeft', 'stockingRight']);
  check('gentleman', 'coat', ['breechesLeft', 'breechesRight'], (a) => Math.abs(a) < 1.15);
});

test('long skirts hide the knees at every moment', () => {
  for (const name of LONG) {
    const model = models[name];
    const { skeleton, scene } = people[name];
    const part = model.levels[0].parts[0];
    const [skirt] = partOf(scene.geometry, 'skirt');
    const knees = ['LeftLeg', 'RightLeg'].map((n) => skeleton.bones.findIndex((b) => b.name === n));
    const clip = model.clip('walk');
    for (let f = 0; f < clip.steps; f += 2) {
      let hem = -Infinity;
      for (let i = skirt.count - skirt.cols; i < skirt.count; i++) hem = Math.max(hem, poseVertex(model, part, skirt.first + i, { clip: 'walk', time: f / model.fps }).y);
      for (const k of knees) assert.ok(model.origins[((clip.first + f) * model.bones + k) * 3 + 1] > hem + 0.03, `${name} ${f}`);
    }
  }
});

test('people walk, react and take tints in a crowd', () => {
  const baked = { a: bakePerson({ costume: 'maid', seed: 1, undyed: true }), b: bakePerson({ costume: 'soldier', seed: 2, options: { musket: true } }) };
  const lane = createLane(createPath([[-10, 0], [10, 0]]));
  const figures = vary([{ x: 0, y: 0, z: 2, heading: 0 }, { x: 1, y: 0, z: 2, heading: 0 }], { models: ['a'], tints: dyesFor(baked), seed: 1 });
  figures.push({ model: 'b', motion: follow(lane, { start: 0, idle: 'idle' }) });
  const crowd = createCrowd({ models: baked, figures, tint: clothTint, reactions: { walk: 'walk', idle: 'idle' } });
  const camera = new THREE.PerspectiveCamera(45, 1.6, 0.1, 100);
  camera.position.set(0, 1.6, 9);
  camera.lookAt(0, 1, 0);
  crowd.events.add({ kind: 'greet', at: 0, duration: 5, position: [0, 1.6, 6] });
  crowd.setTime(2, camera, []);
  assert.equal(crowd.stats.figures, 3);
  assert.ok(crowd.stats.visible > 0);
  assert.ok(baked.b.box.max.y > 2.2, 'the musket stands above the hat');
  assert.ok(clothTint(baked.a.person.material).isTexture);
  assert.equal(clothTint(new THREE.MeshStandardMaterial()), 1);
});

test('the soldier holds the butt of the musket in every clip', () => {
  const person = createPerson({ costume: 'soldier', seed: 3, options: { musket: true } });
  const model = bakeModel(person.scene, person.animations, { lodRoots: [], height: person.height });
  const part = model.levels[0].parts[0];
  const points = (name, clip, time) => partOf(person.scene.geometry, name).flatMap(({ first, count }) => Array.from({ length: count }, (_, i) => poseVertex(model, part, first + i, { clip, time }).clone()));
  const gap = (a, b) => Math.min(...a.flatMap((p) => b.map((q) => p.distanceTo(q))));
  for (const clip of CLIPS) {
    for (const share of [0, 0.3, 0.7]) {
      const time = share * model.clip(clip).duration;
      const stock = points('stock', clip, time).slice(0, 5 * partOf(person.scene.geometry, 'stock')[0].cols);
      assert.ok(gap(points('palmLeft', clip, time), stock) < 0.02, `${clip}: palm`);
      const digits = points('fingerLeft', clip, time);
      const size = digits.length / 5;
      for (let i = 0; i < 5; i++) assert.ok(gap(digits.slice(i * size, (i + 1) * size), stock) < 0.03, `${clip}: digit ${i}`);
    }
  }
});

test('uniforms take their colours from data', () => {
  for (const coat of ['#8c2f28', '#34435e', '#cfc8b6']) {
    const { scene } = createPerson({ costume: 'soldier', colors: { coat, facings: '#4b5a72' }, clips: [], levels: 0 });
    const mean = (name) => {
      const [{ first, count }] = partOf(scene.geometry, name);
      const sum = new THREE.Vector3();
      for (let i = first; i < first + count; i++) sum.add(new THREE.Vector3().fromBufferAttribute(scene.geometry.attributes.color, i));
      return sum.normalize();
    };
    const want = (c) => { const { r, g, b } = new THREE.Color(c); return new THREE.Vector3(r, g, b).normalize(); };
    assert.ok(mean('sleeveLeft').distanceTo(want(coat)) < 0.01, coat);
    assert.ok(mean('cuffLeft').distanceTo(want('#4b5a72')) < 0.01);
  }
});

test('faces differ by seed', () => {
  const faces = Array.from({ length: 6 }, (_, seed) => {
    const { scene } = createPerson({ costume: 'maid', seed, height: 1.61, build: 1, clips: [], levels: 0 });
    const [{ first, count }] = partOf(scene.geometry, 'head');
    return scene.geometry.attributes.position.array.slice(first * 3, (first + count) * 3);
  });
  for (let a = 0; a < 6; a++) for (let b = 0; b < a; b++) assert.ok(Math.max(...faces[a].map((v, i) => Math.abs(v - faces[b][i]))) > 0.0015, `${a} and ${b}`);
});

test('costumes are data: own colours, pieces and derived costumes', () => {
  const plain = createPerson({ costume: { extends: 'labourer', body: 'man', pieces: [['breeches'], ['stockings'], ['shoes'], ['shirt'], ['hair', { style: 'short' }], ['beard']] }, clips: [], levels: 0, colors: { linen: '#ffffff' } });
  assert.equal(partOf(plain.scene.geometry, 'shirt').length, 1);
  assert.equal(partOf(plain.scene.geometry, 'coat').length, 0);
  assert.equal(plain.animations.length, 0);
  assert.throws(() => createPerson({ costume: 'nobody' }), /no costume/);
  assert.throws(() => createPerson({ pieces: [['wings']] }), /no garment/);
  assert.throws(() => createPerson({ clips: ['fly'] }), /no clip/);
  assert.ok(GARMENTS.includes('hat') && CLIPS.includes('walk'));
});

test('every costume belongs to one time and all its options can be worn', () => {
  assert.deepEqual(Object.values(ERAS).flat().sort(), [...NAMES].sort());
  const plain = { clips: [], levels: 3 };
  const has = (costume, options, part) => {
    const { scene, lodRoots } = createPerson({ costume, options, ...plain });
    for (const mesh of [scene, ...lodRoots]) for (const { array } of [mesh.geometry.attributes.position, mesh.geometry.attributes.normal]) assert.ok(array.every(Number.isFinite), `${costume} ${part}`);
    assert.ok(partOf(scene.geometry, part).length > 0, `${costume}: ${part}`);
  };
  has('medieval-townsman', { hood: false }, 'hoodroll');
  has('medieval-labourer', { hat: false, load: 'basket' }, 'basket');
  has('medieval-guard', { weapon: 'spear' }, 'point');
  has('medieval-guard', { weapon: 'crossbow' }, 'prod');
  has('medieval-cleric', { order: 'friar' }, 'hoodroll');
  has('medieval-cleric', { order: 'priest' }, 'cap');
  has('baroque-cavalier', { cloak: true }, 'cloak');
  has('baroque-pikeman', { weapon: 'musket' }, 'stock');
  has('modern-man', { pack: true, jacket: false }, 'pack');
});

test('a guard holds the shaft in every clip', () => {
  for (const [costume, weapon, held] of [['medieval-guard', 'halberd', 'shaft'], ['medieval-guard', 'crossbow', 'tiller'], ['baroque-pikeman', 'pike', 'shaft']]) {
    const person = createPerson({ costume, seed: 3, options: { weapon } });
    const model = bakeModel(person.scene, person.animations, { lodRoots: [], height: person.height });
    const part = model.levels[0].parts[0];
    for (const clip of CLIPS) {
      const points = (name) => partOf(person.scene.geometry, name).flatMap(({ first, count }) => Array.from({ length: count }, (_, i) => poseVertex(model, part, first + i, { clip, time: 0.4 }).clone()));
      const shaft = points(held);
      const gap = Math.min(...points('palmLeft').flatMap((p) => shaft.map((q) => p.distanceTo(q))));
      assert.ok(gap < 0.02, `${costume} ${clip}: ${gap}`);
    }
  }
});

test('sitting: feet on the ground, hips over the seat, only made when asked for', () => {
  assert.ok(!CLIPS.includes('sit'));
  for (const costume of ['labourer', 'townswoman', 'boy', 'modern-woman']) {
    const { scene, animations } = createPerson({ costume, seed: 4, clips: ['sit'], levels: 0 });
    assert.equal(animations[0].name, 'sit');
    assert.ok(animations[0].userData.missing < 1e-3, `${costume}: a foot does not reach the ground`);
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(animations[0]).play();
    const rest = scene.getObjectByName('LeftFoot').getWorldPosition(new THREE.Vector3()).y;
    for (const t of [0, 2, 5]) {
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      const at = (n) => scene.getObjectByName(n).getWorldPosition(new THREE.Vector3());
      assert.ok(Math.abs(at('LeftFoot').y - rest) < 0.01);
      assert.ok(Math.abs(at('LeftUpLeg').y - at('LeftLeg').y) < 0.12, `${costume}: thighs lie level`);
      assert.ok(at('LeftLeg').z > at('LeftUpLeg').z + 0.15, `${costume}: knees point forward`);
    }
  }
});

test('hauling: the hands stay on the shafts while the feet walk, only made when asked for', () => {
  assert.ok(!CLIPS.includes('haul'));
  for (const costume of ['labourer', 'townswoman', 'medieval-labourer', 'baroque-labourer', 'modern-man']) {
    const { scene, animations, lodRoots, height } = createPerson({ costume, seed: 4, clips: ['haul'] });
    assert.ok(animations[0].userData.missing < 1e-3, `${costume}: a foot does not reach the ground`);
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(animations[0]).play();
    for (const t of [0, 0.2, 0.45, 0.7, 0.9]) {
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      for (const [side, k] of [['Left', 1], ['Right', -1]]) {
        const hand = scene.getObjectByName(`${side}Hand`).getWorldPosition(new THREE.Vector3());
        const gap = hand.distanceTo(new THREE.Vector3(k * SHAFTS.apart, SHAFTS.height, -SHAFTS.behind));
        assert.ok(gap < 0.09, `${costume} ${side} at ${t}: ${gap}`);
      }
    }
    mixer.stopAllAction();
    const { speed } = bakeModel(scene, animations, { lodRoots, height }).clip('haul');
    assert.ok(speed > 0.9 && speed < 1.35, `${costume}: ${speed}`);
  }
});

test('work clips: sowing walks, riding sits at the saddle, washing kneels, all joints reach', () => {
  const at = (scene, n) => scene.getObjectByName(n).getWorldPosition(new THREE.Vector3());
  for (const costume of ['medieval-labourer', 'medieval-woman', 'medieval-child', 'baroque-woman']) {
    const { scene, animations, lodRoots, height } = createPerson({ costume, seed: 6, clips: ['sow', 'ride', 'wash', 'work'] });
    const mixer = new THREE.AnimationMixer(scene);
    const pose = (name, t) => { mixer.stopAllAction(); mixer.clipAction(animations.find((c) => c.name === name)).play(); mixer.setTime(t); scene.updateMatrixWorld(true); };
    for (const clip of animations) {
      assert.ok(!CLIPS.includes(clip.name));
      assert.ok(clip.userData.missing < 2e-3, `${costume} ${clip.name}: ${clip.userData.missing}`);
      for (const track of clip.tracks) { // closes without a jump
        const n = track.getValueSize(); const v = track.values;
        const dot = n === 4 ? Math.abs([0, 1, 2, 3].reduce((s, k) => s + v[k] * v[v.length - 4 + k], 0)) : 1;
        assert.ok(dot > 0.999, `${costume} ${clip.name} ${track.name}`);
      }
    }
    const reach = [0.1, 0.4, 0.6].map((t) => { pose('sow', t); return at(scene, 'RightHand').x; });
    assert.ok(Math.max(...reach) - Math.min(...reach) > 0.25, `${costume}: the casting hand swings wide`);
    pose('ride', 1);
    assert.ok(Math.abs(at(scene, 'LeftUpLeg').y - SADDLE) < 0.16);
    assert.ok(at(scene, 'LeftFoot').x - at(scene, 'RightFoot').x > 0.35, `${costume}: a leg on each side of the horse`);
    pose('wash', 1);
    assert.ok(at(scene, 'LeftLeg').y < 0.16 && at(scene, 'RightLeg').y < 0.16, `${costume}: knees on the ground`);
    assert.ok(at(scene, 'LeftHand').y < 0.33 && at(scene, 'LeftHand').z > 0.3);
    mixer.stopAllAction();
    const { speed } = bakeModel(scene, animations, { lodRoots, height }).clip('sow');
    assert.ok(speed > 0.5 && speed < 1.2, `${costume}: ${speed}`);
  }
});

test('a veil hides the knot of hair, a bare head shows it', () => {
  const size = (pieces) => createPerson({ costume: 'medieval-woman', seed: 3, clips: ['idle'], levels: 0, pieces }).triangles[0];
  const hair = ['hair', { style: 'up' }];
  assert.equal(size([hair, ['veil']]), size([['hair', { style: 'loose' }], ['veil']]));
  assert.ok(size([hair]) > size([['hair', { style: 'loose' }]]));
});

test('rowing: the hands stay on the oars through the whole stroke', () => {
  const [x, y, z] = ROWING.thole;
  for (const costume of ['medieval-labourer', 'medieval-townsman']) {
    const { scene, animations } = createPerson({ costume, seed: 6, clips: ['row'] });
    const [clip] = animations;
    assert.ok(clip.userData.missing < 2e-3, `${costume}: feet ${clip.userData.missing}`);
    assert.ok(Math.abs(clip.duration - ROWING.stroke) < 0.04);
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(clip).play();
    for (let i = 0; i < 16; i++) {
      const t = i / 16 * ROWING.stroke;
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      const { sweep, dip } = oarAt(t);
      for (const [name, k] of [['LeftHand', 1], ['RightHand', -1]]) {
        const hand = scene.getObjectByName(name).getWorldPosition(new THREE.Vector3());
        const along = new THREE.Vector3(-k * Math.cos(sweep) * Math.cos(dip), Math.sin(dip), Math.sin(sweep) * Math.cos(dip));
        const off = hand.sub(new THREE.Vector3(k * x, y, z));
        const away = off.clone().addScaledVector(along, -off.dot(along)).length();
        assert.ok(away < 0.12, `${costume} ${name} at ${t.toFixed(1)}: ${away.toFixed(3)} beside the oar`);
      }
    }
  }
});

test('poling: feet stay on the deck, both hands on the pole, no slip while it stands on the bed', () => {
  for (const costume of ['medieval-labourer', 'medieval-townsman']) {
    const { scene, animations: [clip] } = createPerson({ costume, seed: 6, clips: ['pole'] });
    assert.ok(clip.userData.missing < 2e-3, `${costume}: feet ${clip.userData.missing}`);
    assert.ok(Math.abs(clip.duration - POLING.stroke) < 0.04);
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(clip).play();
    for (let i = 0; i < 16; i++) {
      const t = i / 16 * POLING.stroke;
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      const { y, z, tilt, push } = poleAt(t);
      if (push > 0.01) assert.ok(Math.abs(tilt - 0.30) < 1e-9);
      const along = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt));
      for (const name of ['LeftHand', 'RightHand']) {
        const off = scene.getObjectByName(name).getWorldPosition(new THREE.Vector3()).sub(new THREE.Vector3(-POLING.side, y, z));
        const away = off.clone().addScaledVector(along, -off.dot(along)).length();
        assert.ok(away < 0.12, `${costume} ${name} at ${t.toFixed(1)}: ${away.toFixed(3)} beside the pole`);
      }
    }
  }
  // The foot stands still over the bed while the boat goes by, and the boat never stops or jumps.
  const foot = (t) => { const { z, way } = poleAt(t); return z + way; };
  for (const turn of [0, 3]) for (let i = 0; i <= 10; i++) assert.ok(Math.abs(foot((turn + 0.0449 * i) * POLING.stroke) - foot(turn * POLING.stroke)) < 0.02 && Math.abs(poleAt((turn + 0.0449 * i) * POLING.stroke).tilt - 0.30) < 1e-9);
  for (let t = -2; t < 12; t += 0.05) { const v = (poleAt(t + 0.05).way - poleAt(t).way) / 0.05; assert.ok(v > 0.2 && v < 0.5, `${v} m/s at ${t}`); }
});
