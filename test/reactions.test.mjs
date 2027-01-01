import test from 'node:test';
import assert from 'node:assert/strict';
import { sameData } from './compare.mjs';
import * as THREE from 'three';
import { bakeModel, column, createCrowd, createPath, follow, scatter, sequence, shuffle, vary } from '../src/index.js';
import { createStandIn } from './figures.js';

const person = createStandIn();
const model = bakeModel(person.scene, person.animations);

const uniforms = (crowd) => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  crowd.materials[0].color.onBeforeCompile(shader, null);
  return shader.uniforms;
};
const rowOf = (crowd, f) => {
  const { data } = uniforms(crowd).crowdTurns.value.image;
  return Array.from({ length: 9 }, (_, i) => data.slice(((f.row - 1) * 9 + i) * 4, ((f.row - 1) * 9 + i) * 4 + 4));
};

function facing(crowd, f) {
  const m = model.texture.image.data;
  const { head, front } = model.joints;
  const row = rowOf(crowd, f);
  const v = new THREE.Vector3();
  const [c0, c1, cm, cw] = row[0];
  const layers = [[f.a0, (1 - cw) * (1 - f.mix) * (1 - f.am)], [f.a1, (1 - cw) * (1 - f.mix) * f.am], [f.b0, (1 - cw) * f.mix * (1 - f.bm)], [f.b1, (1 - cw) * f.mix * f.bm], [c0, cw * (1 - cm)], [c1, cw * cm]];
  for (const [frame, w] of layers) {
    const o = (frame * model.bones + head) * 12;
    for (const [k, a] of ['x', 'y', 'z'].entries()) v[a] += w * (m[o + k * 4] * front[0] + m[o + k * 4 + 1] * front[1] + m[o + k * 4 + 2] * front[2]);
  }
  return v.applyQuaternion(new THREE.Quaternion(...row[3])).applyQuaternion(new THREE.Quaternion(...row[1]))
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), f.facing).normalize();
}

const state = (crowd) => crowd.object.children.map((mesh) => [mesh.name, mesh.shown, mesh.casting,
  ...[mesh.instanceMatrix, mesh.geometry.attributes.crowdA, mesh.geometry.attributes.crowdB].map((a) => Buffer.from(a.array.slice(0, mesh.casting * a.itemSize).buffer).toString('base64')),
]).concat([Buffer.from(uniforms(crowd).crowdTurns.value.image.data.slice(0, Math.max(0, ...crowd.figures.map((f) => f.row ?? 0)) * 36).buffer).toString('base64')]);

const crowdOf = (count, options = {}) => createCrowd({
  models: { a: model }, seed: 3, reactions: true,
  figures: vary(scatter({ count, radius: Math.sqrt(count) * 0.95, seed: 2 }).spots, { models: 'a', seed: 2, motion: () => shuffle({ idle: 2, talk: 1, arms: 1 }) }),
  ...options,
});

function walkers() {
  const path = createPath([[0, 0], [30, 8], [60, 0]]);
  return column({ path, ranks: 16, files: 2, spacing: [1.4, 5], seed: 1 }).spots.map((s) => ({ motion: follow(s.lane, { start: s.start, idle: 'idle' }), scale: 1, girth: 1 }));
}

test('without reactions the crowd keeps its small buffers and shader', () => {
  const crowd = createCrowd({ models: { a: model }, figures: [{}] }).setTime(0);
  assert.ok(crowd.events === null);
  assert.equal(crowd.object.children[0].geometry.attributes.crowdB.itemSize, 3);
  assert.ok(uniforms(crowd).crowdTurns === undefined);
});

test('people notice by distance and view, not all of them and not at once', () => {
  const crowd = crowdOf(600);
  const { id } = crowd.events.add({ kind: 'noise', at: 2, position: [0, 1, 0], reach: 18 });
  const list = crowd.events.reactions(id);
  const share = list.length / 600;
  assert.ok(share > 0.15 && share < 0.9, `${share}`);
  assert.ok(list.every((r) => r.start > 2.1 && r.end > r.start));
  const starts = list.map((r) => r.start).sort((a, b) => a - b);
  assert.ok(starts.at(-1) - starts[0] > 0.8);
  assert.ok(new Set(starts.map((t) => t.toFixed(2))).size > list.length * 0.25);
  const rate = (from, to) => {
    const inside = crowd.figures.filter((f) => Math.hypot(f.x, f.z) >= from && Math.hypot(f.x, f.z) < to);
    return inside.filter((f) => list.some((r) => r.figure === f.id && !r.caught)).length / inside.length;
  };
  assert.ok(rate(0, 8) > rate(12, 18) + 0.1, `${rate(0, 8)} ${rate(12, 18)}`);
  // A silent sight behind the back is missed.
  const one = (heading) => {
    const c = createCrowd({ models: { a: model }, reactions: true, figures: Array.from({ length: 200 }, (_, i) => ({ position: [i * 20, 0, 0], heading })) });
    return c.events.reactions(c.events.add({ kind: 'sky', at: 0, position: [2000, 1.7, 1e5], reach: 1e6 }).id).length;
  };
  assert.ok(one(0) > 110 && one(Math.PI) === 0, `${one(0)} ${one(Math.PI)}`);
});

test('looking is catching', () => {
  const figures = Array.from({ length: 300 }, (_, i) => ({ position: [(i % 20) * 1.2, 0, Math.floor(i / 20) * 1.2] }));
  const run = (spread) => {
    const c = createCrowd({ models: { a: model }, figures, reactions: { kinds: { sky: { spread } } } });
    return c.events.reactions(c.events.add({ kind: 'sky', at: 0, strength: 0.25, position: [10, 30, 60] }).id);
  };
  const alone = run(0);
  const together = run(0.6);
  assert.ok(alone.every((r) => !r.caught));
  assert.ok(together.length > alone.length * 1.2, `${alone.length} ${together.length}`);
  const caught = together.filter((r) => r.caught);
  assert.ok(caught.length > 20);
  for (const r of caught) {
    assert.ok(together.some((o) => o.start < r.start - 0.3 && o.end > r.start - 1.5 && Math.hypot(...[0, 2].map((k) => figures[o.figure].position[k] - figures[r.figure].position[k])) < 4.5));
  }
});

test('heads meet the target, also a moving one, on top of any clip', () => {
  const crowd = createCrowd({
    models: { a: model }, reactions: { kinds: { sky: { point: 0, stop: 0 } }, profile: { body: { glance: 0 } } },
    figures: Array.from({ length: 60 }, (_, i) => ({ position: [i * 3 - 90, 0, 0], clip: ['idle', 'talk', 'arms'][i % 3], scale: 1, girth: 1, character: { attention: 1 } })),
  });
  const at = (t) => [-60 + 20 * t, 25, 45];
  const { id } = crowd.events.add({ kind: 'sky', at: 0, duration: 6, position: at });
  const list = crowd.events.reactions(id);
  let checked = 0;
  for (const t of [2.5, 3.5, 4.5]) {
    crowd.setTime(t);
    for (const r of list) {
      if (t < r.start + 1 || t > r.end) continue;
      const f = crowd.figures[r.figure];
      const want = new THREE.Vector3(...at(t)).sub(new THREE.Vector3(f.px, 0.92 * model.height, f.pz)).normalize();
      const side = Math.abs(Math.atan2(want.x, want.z) - f.facing);
      if (side > 1.1) continue;
      const off = facing(crowd, f).angleTo(want);
      assert.ok(off < 0.05, `figure ${r.figure} at ${t}: ${off}`);
      checked++;
    }
  }
  assert.ok(checked > 60, `${checked}`);
});

const script = (crowd) => {
  crowd.events.add({ kind: 'sky', at: 1, duration: 5, position: [{ at: 0, position: [-60, 30, 40] }, { at: 5, position: [60, 30, 30] }] });
  crowd.events.add({ kind: 'noise', at: 3, position: [3, 0, 2] });
  crowd.events.add({ kind: 'pass', at: 5, duration: 3, position: (t) => [-20 + 14 * t, 1.5, 1] });
};

test('a jump gives the same state as the full run, whatever came before', () => {
  const mixed = () => createCrowd({ models: { a: model }, seed: 3, reactions: true, figures: [...vary(scatter({ count: 150, radius: 12, seed: 2 }).spots, { models: 'a', seed: 2 }), ...walkers()] });
  const run = mixed();
  script(run);
  for (let i = 0; i <= 210; i++) run.setTime(i / 30);
  const jump = mixed();
  script(jump);
  jump.setTime(7);
  assert.ok(jump.stats.turned > 20);
  sameData(state(jump), state(run));
  run.setTime(30).setTime(2).setTime(7);
  sameData(state(jump), state(run));
});

test('an event that arrives late changes nothing before it', () => {
  const planned = crowdOf(200);
  script(planned);
  const live = crowdOf(200);
  for (let i = 0; i <= 240; i++) {
    const t = i / 30;
    if (i === 29) live.events.add({ kind: 'sky', at: 1, duration: 5, position: [{ at: 0, position: [-60, 30, 40] }, { at: 5, position: [60, 30, 30] }] });
    if (i === 89) live.events.add({ kind: 'noise', at: 3, position: [3, 0, 2] });
    if (i === 149) live.events.add({ kind: 'pass', at: 5, duration: 3, position: (s) => [-20 + 14 * s, 1.5, 1] });
    if (i % 10 === 0) sameData(state(live.setTime(t)), state(planned.setTime(t)), `${t}`);
  }
});

test('a visitor who moves and leaves never changes the past', () => {
  const crowd = crowdOf(200);
  crowd.setTime(1);
  const visitor = crowd.events.add({ kind: 'greet', duration: Infinity, position: [0, 1.7, 0], reach: 12 });
  const seen = new Map();
  for (let i = 30; i < 300; i++) {
    const t = i / 30;
    if (i % 20 === 0) visitor.moveTo([Math.sin(t) * 5, 1.7, t], t);
    if (i === 240) visitor.end(t);
    crowd.setTime(t);
    if (i % 15 === 7) seen.set(t, state(crowd));
  }
  for (const [t, s] of seen) sameData(state(crowd.setTime(t)), s, `${t}`);
  // The list is plain data: a new crowd replays the visit.
  const replay = crowdOf(200);
  for (const e of JSON.parse(JSON.stringify(crowd.events.list))) replay.events.add(e);
  for (const [t, s] of seen) sameData(state(replay.setTime(t)), s, `replay ${t}`);
});

test('walkers come upon a visitor late and the past still holds', () => {
  const crowd = createCrowd({ models: { a: model }, seed: 1, reactions: true, figures: walkers() });
  const visitor = crowd.events.add({ kind: 'greet', at: 0, duration: Infinity, position: [40, 1.7, 300] });
  const early = new Map();
  for (let t = 0; t < 20; t += 0.5) early.set(t, state(crowd.setTime(t)));
  visitor.moveTo([85, 1.7, -5.5], 20);
  assert.ok(crowd.events.reactions(visitor.id).length > 2);
  for (const [t, s] of early) sameData(state(crowd.setTime(t)), s, `${t}`);
});

test('nobody jumps, everyone returns to the own place', () => {
  const crowd = createCrowd({ models: { a: model }, seed: 3, reactions: true, figures: [...vary(scatter({ count: 150, radius: 12, seed: 2 }).spots, { models: 'a', seed: 2 }), ...walkers()] });
  script(crowd);
  const still = createCrowd({ models: { a: model }, seed: 3, figures: [...vary(scatter({ count: 150, radius: 12, seed: 2 }).spots, { models: 'a', seed: 2 }), ...walkers()] });
  let last = null;
  let farthest = 0;
  const dt = 1 / 60;
  for (let t = 0; t < 14; t += dt) {
    crowd.setTime(t);
    const now = crowd.figures.map((f) => [f.px, f.pz, f.facing]);
    if (last) {
      now.forEach((p, i) => {
        assert.ok(Math.hypot(p[0] - last[i][0], p[1] - last[i][1]) < 2.6 * dt, `figure ${i} jumps at ${t}: ${Math.hypot(p[0] - last[i][0], p[1] - last[i][1]) / dt} m/s`);
        assert.ok(Math.abs(Math.sin((p[2] - last[i][2]) / 2)) < 2.2 * dt, `figure ${i} spins at ${t}`);
        if (i < 150) farthest = Math.max(farthest, Math.hypot(p[0] - crowd.figures[i].x, p[1] - crowd.figures[i].z));
      });
    }
    last = now;
  }
  assert.ok(farthest > 0.5 && farthest < 2, `${farthest}`);
  crowd.setTime(60);
  still.setTime(60);
  assert.equal(crowd.stats.reacting, 0);
  crowd.figures.forEach((f, i) => assert.ok(Math.hypot(f.px - still.figures[i].px, f.pz - still.figures[i].pz) < 1e-6));
});

test('stepping aside keeps people apart and respects forbidden ground', () => {
  const accept = (x) => x < 6;
  const crowd = crowdOf(300, { reactions: { accept } });
  crowd.events.add({ kind: 'pass', at: 0, duration: 4, position: (t) => [-20 + 10 * t, 1.5, 0] });
  let least = Infinity;
  let moved = 0;
  for (let t = 0; t < 12; t += 0.2) {
    crowd.setTime(t);
    const p = crowd.figures;
    for (let i = 0; i < p.length; i++) {
      const own = Math.hypot(p[i].px - p[i].x, p[i].pz - p[i].z);
      if (own > 0.3) { moved++; assert.ok(p[i].px < 6.05 || p[i].x > 6, `${p[i].px}`); }
      for (let j = 0; j < i; j++) least = Math.min(least, Math.hypot(p[i].px - p[j].px, p[i].pz - p[j].pz));
    }
  }
  assert.ok(moved > 50, `${moved}`);
  assert.ok(least > 0.33, `${least}`);
});

test('walkers halt, look and catch up without sliding ahead', () => {
  const crowd = createCrowd({ models: { a: model }, seed: 1, reactions: { kinds: { sky: { stop: 1 } } }, figures: walkers().filter((_, i) => i % 5 === 0) });
  const free = createCrowd({ models: { a: model }, seed: 1, figures: walkers().filter((_, i) => i % 5 === 0) });
  const { id } = crowd.events.add({ kind: 'sky', at: 1, duration: 2, position: [30, 20, 40] });
  const halts = crowd.events.reactions(id).filter((r) => r.does.includes('stop'));
  assert.ok(halts.length > 0);
  const r = halts[0];
  const place = (c, t) => { c.setTime(t); const f = c.figures[r.figure]; return [f.px, f.pz]; };
  const a = place(crowd, r.start + 0.5);
  const b = place(crowd, r.end - 0.05);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02);
  assert.ok(Math.hypot(...place(crowd, r.end).map((v, i) => v - place(free, r.end)[i])) > 1);
  assert.ok(Math.hypot(...place(crowd, 60).map((v, i) => v - place(free, 60)[i])) < 1e-6);
});

test('a plan by hand wins over reactions', () => {
  const figures = (motion) => Array.from({ length: 80 }, (_, i) => ({ position: [i * 2, 0, 0], motion, character: { attention: 1 } }));
  const event = { kind: 'noise', at: 2, position: [80, 1, 5], reach: 500 };
  const run = (list) => { const c = createCrowd({ models: { a: model }, figures: list, reactions: true }); c.events.add(event); return c.setTime(3.2); };
  assert.equal(run(figures(sequence([{ at: 0, clip: 'cheer' }]))).stats.turned, 0);
  assert.ok(run(figures(sequence([{ at: 0, clip: 'cheer' }], { react: true }))).stats.turned > 20);
  assert.equal(run(figures(undefined).map((f) => ({ ...f, react: 0 }))).stats.reacting, 0);
  // Taking over in the middle fades the reaction out.
  const c = run(figures(sequence([{ at: 0, clip: 'idle', react: true }, { at: 3, clip: 'cheer', fade: 0.4 }])));
  assert.ok(c.stats.turned > 5);
  assert.equal(c.setTime(3.5).stats.turned, 0);
});

test('an open event and its source survive JSON', () => {
  const crowd = crowdOf(80);
  crowd.events.add({ kind: 'greet', at: 0, duration: Infinity, position: [0, 1.7, 0], source: 5 });
  const copy = crowdOf(80);
  for (const e of JSON.parse(JSON.stringify(crowd.events.list))) copy.events.add(e);
  sameData(copy.events.list, crowd.events.list);
  sameData(copy.events.reactions(0), crowd.events.reactions(0));
  assert.ok(crowd.events.reactions(0).every((r) => r.figure !== 5));
});

test('wrong events are refused with a reason', () => {
  const crowd = crowdOf(20);
  assert.throws(() => crowd.events.add({ kind: 'noise', position: [0, 0, 0] }), /needs a time/);
  crowd.setTime(1);
  assert.throws(() => crowd.events.add({ kind: 'dragon', position: [0, 0, 0] }), /unknown kind.*sky/);
  assert.throws(() => crowd.events.add({ kind: 'noise' }), /position/);
  assert.throws(() => crowd.events.add({ kind: 'sky', position: [0, 9, 0], duration: -1 }), /positive/);
  crowd.events.add({ kind: 'noise', position: [0, 0, 0] });
  crowd.setTime(100);
  crowd.events.clear(90);
  assert.equal(crowd.events.list.length, 0);
});

test('joints are found by the usual names or named by the host', () => {
  const rename = (names) => {
    const { scene, animations } = createStandIn();
    scene.traverse((o) => { if (names[o.name]) o.name = names[o.name]; });
    for (const clip of animations) for (const track of clip.tracks) { const [bone, rest] = track.name.split('.'); if (names[bone]) track.name = `${names[bone]}.${rest}`; }
    return { scene, animations };
  };
  const forms = [
    { head: 'rigHead', neck: 'rigNeck', spine: 'rigSpine', chest: 'rigSpine1', armR: 'rigRightArm', foreR: 'rigRightForeArm', handR: 'rigRightHand', armL: 'rigLeftArm' },
    { head: 'Head', neck: 'neck_01', spine: 'spine_01', chest: 'spine_02', armR: 'upperarm_r', foreR: 'lowerarm_r', handR: 'hand_r', armL: 'upperarm_l' },
    { head: 'Head', neck: 'NeckTwist01', spine: 'Waist', chest: 'Spine01', armR: 'R_Upperarm', foreR: 'R_Forearm', handR: 'R_Hand', armL: 'L_Upperarm' },
  ];
  for (const names of forms) {
    const { scene, animations } = rename(names);
    assert.deepEqual({ ...bakeModel(scene, animations).joints, weights: 0 }, { ...model.joints, weights: 0 });
  }
  const { scene, animations } = rename({ head: 'Crown' });
  assert.ok(bakeModel(scene, animations).joints === null);
  assert.equal(bakeModel(scene, animations, { joints: { head: 'Crown' } }).joints.head, model.joints.head);
  assert.throws(() => bakeModel(scene, animations, { joints: { head: 'Missing' } }), /no bone named Missing/);
  assert.ok(bakeModel(person.scene, person.animations, { joints: false }).joints === null);
});

test('only used lines of the texture are uploaded, one range per line', () => {
  const crowd = crowdOf(900);
  crowd.events.add({ kind: 'noise', at: 0, position: [0, 1, 0], strength: 3 });
  crowd.setTime(1.5);
  const texture = uniforms(crowd).crowdTurns.value;
  const { width } = texture.image;
  assert.ok(crowd.stats.turned > 250);
  assert.equal(texture.updateRanges.length, Math.ceil((crowd.stats.turned * 9) / width));
  for (const { start, count } of texture.updateRanges) assert.ok(count > 0 && Math.floor(start / 4 / width) === Math.floor((start + count - 1) / 4 / width));
});
