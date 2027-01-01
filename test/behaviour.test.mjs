import test from 'node:test';
import assert from 'node:assert/strict';
import { sameData } from './compare.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { createAnswer, createBehaviour, jointAngles, PRIORITY } from '../src/behaviour/index.js';
import { hash } from '../src/random.js';

const field = (n, more = () => ({})) => Array.from({ length: n }, (_, i) => ({
  position: [(i % 20) * 1.3, 0, Math.floor(i / 20) * 1.3], heading: hash(4, i) * 6.28, ...more(i),
}));
const all = (b, t) => b.figures.map((_, i) => { const o = createAnswer(); b.query(i, t, o); return o; });
const noise = { kind: 'noise', at: 1, position: [12, 1, 9], strength: 2 };
const does = (b, id, name) => b.events.reactions(id).filter((r) => r.does.includes(name));

test('the behaviour needs no three.js', () => {
  const walk = (file, seen = new Set()) => {
    if (seen.has(file.href)) return seen;
    seen.add(file.href);
    for (const [, from] of readFileSync(file, 'utf8').matchAll(/from '([^']+)'/g)) {
      assert.ok(from.startsWith('.'), `${file} imports ${from}`);
      walk(new URL(from, file), seen);
    }
    return seen;
  };
  assert.ok(walk(new URL('../src/behaviour/index.js', import.meta.url)).size >= readdirSync(new URL('../src/behaviour', import.meta.url)).length);
});

test('a jump, any order of figures and any order of times give the same answers', () => {
  const make = () => {
    const b = createBehaviour({ figures: field(200), seed: 5 });
    b.events.add(noise);
    b.events.add({ kind: 'pass', at: 3, duration: 4, position: (t) => [-10 + 9 * t, 1.5, 8] });
    return b;
  };
  const run = make();
  for (let t = 0; t < 6; t += 1 / 30) all(run, t);
  const jump = make();
  const o = createAnswer();
  for (let i = 199; i >= 0; i--) jump.query(i, 6, o);
  sameData(all(jump, 6), all(run, 6));
  all(run, 20);
  sameData(all(run, 2.3), all(make(), 2.3));
});

test('a live session can be recorded and played back as a plan', () => {
  const live = createBehaviour({ figures: field(120), seed: 5, live: true });
  const shown = [];
  let visitor;
  for (let i = 0; i <= 300; i++) {
    const t = i / 30;
    if (i === 30) visitor = live.events.add({ kind: 'greet', at: t, duration: Infinity, position: [5, 1.6, 5], id: 'visitor' });
    if (i > 30 && i < 200 && i % 9 === 0) visitor.moveTo([5 + i / 30, 1.6, 5], t);
    if (i === 100) live.events.add({ ...noise, at: 2 }); // late over the network: happens now, not in the past
    if (i === 150) live.reserve(3, t, t + 2);
    if (i === 200) visitor.end(t);
    if (i % 10 === 0) shown.push([t, all(live, t)]);
    else all(live, t);
  }
  assert.ok(live.events.list.find((e) => e.kind === 'noise').at > 3.2);
  const replay = createBehaviour({ figures: field(120), seed: 5 });
  replay.replay(JSON.parse(JSON.stringify(live.record())));
  for (const [t, answers] of shown.reverse()) sameData(all(replay, t), answers, `${t}`);
});

test('one figure alone works, and without an event nothing is asked of it', () => {
  const b = createBehaviour({ figures: [{ position: [0, 0, 0], heading: -1.3 }] });
  const o = createAnswer();
  assert.equal(b.quiet, true);
  assert.equal(b.query(0, 5, o), false);
  b.events.add({ kind: 'greet', at: 5, duration: 8, position: [-4, 1.6, 1], strength: 9 });
  assert.equal(b.query(0, 4.9, o), false);
  assert.equal(b.query(0, 8, o), true);
  assert.ok(o.look > 0.9);
  const angles = jointAngles(o);
  assert.ok(Math.abs(angles.bodyYaw + angles.headYaw - o.yaw) < 1e-9);
  assert.equal(b.query(0, 60, o), false);
  assert.equal(o.look, 0);
});

test('hands, posture and missing clips decide about the gesture', () => {
  const run = (more, options = {}) => {
    const b = createBehaviour({ figures: field(300, more), ...options });
    b.events.add({ kind: 'greet', at: 0, duration: 5, position: [12, 1.6, 9], strength: 3, reach: 60, id: 1 });
    b.events.add({ kind: 'sky', at: 40, duration: 5, position: [12, 40, 60], id: 2 });
    b.events.add({ kind: 'noise', at: 80, position: [12, 1, 9], id: 3 });
    return b;
  };
  const names = (b, id) => new Set(b.events.reactions(id).map((r) => r.gesture));
  assert.ok(names(run(), 1).has('wave') && names(run(), 2).has('point'));
  // An umbrella in the hand: nod or only look.
  const full = run(() => ({ hands: false }));
  assert.ok(!names(full, 1).has('wave') && names(full, 1).has('nod'));
  assert.deepEqual([...names(full, 2)], [null]);
  assert.ok(does(full, 2, 'look').length > 100 && !does(full, 2, 'point').length);
  // No arm to pose and no clip for it.
  const bare = run(() => ({ arm: false, motions: ['idle'] }));
  assert.deepEqual([...names(bare, 2)], [null]);
  // The clip under another name, with a second choice.
  const clips = run(() => ({ motions: { Hello_02: 1.5, Walk: null } }), { profile: { motions: { wave: ['Hello_01', 'Hello_02'], walk: 'Walk' } } });
  const greeting = clips.events.reactions(1).find((r) => r.gesture === 'wave');
  const seen = new Set();
  const o = createAnswer();
  for (let t = greeting.start; t < greeting.end; t += 0.1) { clips.query(greeting.figure, t, o); if (o.motion) seen.add(o.motion); assert.equal(o.arm, 0); }
  assert.ok(seen.has('Hello_02'));
  // Whoever sits stays seated.
  const seated = run(() => ({ posture: 'sit' }));
  assert.ok(does(seated, 3, 'flinch').length > 0 && !does(seated, 3, 'back').length);
  for (const t of [1, 2, 3, 81, 82]) for (const a of all(seated, t)) assert.ok(a.turn === 0 && a.dx === 0 && a.motion === null);
});

test('profiles exchange manners, not rules', () => {
  const courtly = { gestures: { greet: [
    { name: 'bow', bow: 0.5, duration: 1.4, when: (c) => c.role === 'servant' },
    { name: 'lift hat', motion: 'hat', hands: true, when: (c) => c.role !== 'servant' },
  ] } };
  const wolf = { gestures: { greet: [], point: [] }, body: { view: [2, 3.2], room: 0.9 } };
  const b = createBehaviour({
    figures: field(300, (i) => (i % 3 === 2 ? { profile: 'wolf', eye: 0.7, arm: false } : { role: i % 3 ? 'servant' : 'guest', motions: { hat: 1.6, walk: null } })),
    profile: courtly, profiles: { wolf },
  });
  b.events.add({ kind: 'greet', at: 0, duration: 4, position: [12, 1.6, 9], strength: 3, reach: 60, id: 1 });
  const list = b.events.reactions(1);
  const of = (k) => new Set(list.filter((r) => r.figure % 3 === k).map((r) => r.gesture));
  assert.deepEqual(of(0), new Set(['lift hat', null]));
  assert.deepEqual(of(1), new Set(['bow', null]));
  assert.deepEqual(of(2), new Set([null]));
  const bowing = list.find((r) => r.gesture === 'bow');
  const o = createAnswer();
  b.query(bowing.figure, bowing.start + 1, o);
  assert.ok(o.lean > 0.3);
});

test('a rule of the host joins in with its own trigger, condition, weight and duration', () => {
  const b = createBehaviour({
    figures: field(200, (i) => ({ age: i % 2 ? 8 : 40 })),
    kinds: { parade: { sense: 'both', reach: 90, danger: 0, tire: 0 } },
    rules: [{ name: 'cheer', channel: 'gesture', on: 'notice', priority: PRIORITY.reaction + 0.5, gesture: 'cheer', when: (c) => c.age < 12 && c.event.kind === 'parade', weight: 0.8, duration: [1, 2] }],
    profile: { gestures: { cheer: [{ name: 'cheer', arm: 'wave' }] } },
  });
  b.events.add({ kind: 'parade', at: 0, duration: 9, position: [12, 2, 40], strength: 2, id: 1 });
  const cheering = does(b, 1, 'cheer');
  assert.ok(cheering.length > 40 && cheering.every((r) => r.figure % 2 === 1));
  assert.throws(() => createBehaviour({ figures: [], rules: [{ name: 'x' }] }), /channel/);
});

test('people who belong together react together, but not at once', () => {
  const b = createBehaviour({ figures: field(200, (i) => ({ group: `family ${i >> 2}` })), kinds: { sky: { spread: 0 } } });
  b.events.add({ kind: 'sky', at: 0, position: [12, 30, 90], strength: 0.4, id: 1 });
  const byGroup = Map.groupBy(b.events.reactions(1), (r) => r.figure >> 2);
  assert.ok(byGroup.size > 5);
  for (const members of byGroup.values()) {
    assert.equal(members.length, 4);
    const starts = members.map((r) => r.start);
    assert.ok(Math.max(...starts) - Math.min(...starts) < 0.86);
    assert.ok(new Set(starts).size === 4);
  }
});

test('a walking family halts as one or not at all, and the delay can be read', () => {
  const figures = Array.from({ length: 60 }, (_, i) => ({
    moves: true, speed: 1.2, group: i >> 1,
    place(t, out) { out.x = (i >> 1) * 25 + 1.2 * t; out.z = i % 2; out.y = 0; out.heading = Math.PI / 2; },
  }));
  const b = createBehaviour({ figures, kinds: { sky: { stop: 0.5 } } });
  b.events.add({ kind: 'sky', at: 1, duration: 3, position: [900, 300, 0], reach: 1e4, id: 1 });
  const halts = Map.groupBy(does(b, 1, 'stop'), (r) => r.figure >> 1);
  assert.ok(halts.size > 4 && halts.size < 28, `${halts.size}`);
  for (const members of halts.values()) assert.equal(members.length, 2);
  const o = createAnswer();
  const r = [...halts.values()][0][0];
  let before = 0;
  for (let t = 0; t < 90; t += 0.02) {
    b.query(r.figure, t, o);
    assert.ok(o.delay >= 0 && Math.abs(o.delay - before) < 0.0201, 'the way is continuous');
    before = o.delay;
  }
  assert.equal(before, 0);
});

test('limits hold for each moment, repetition dulls', () => {
  const b = createBehaviour({ figures: field(400), profile: { limits: { wave: 7 } } });
  for (let k = 0; k < 6; k++) b.events.add({ kind: 'greet', at: k * 15, duration: 5, position: [12, 1.6, 9], strength: 3, reach: 60, id: k });
  const rows = Array.from({ length: 6 }, (_, k) => b.events.reactions(k));
  assert.ok(rows[0].filter((r) => r.gesture === 'wave').length >= 7);
  for (let t = 0; t < 30; t += 0.25) assert.ok(all(b, t).filter((o) => o.arm > 0).length <= 7);
  assert.ok(rows[5].length < rows[0].length * 0.6, `${rows.map((r) => r.length)}`);
  // Another kind is new to them.
  b.events.add({ kind: 'noise', at: 95, position: [12, 1, 9], id: 'bang' });
  assert.ok(b.events.reactions('bang').length > rows[5].length);
});

test('two blend slots are enough: no clip of ours while the own motion blends', () => {
  // Every four seconds another clip, blended in over half a second.
  const blending = (t) => t - Math.floor(t / 4) * 4 < 0.5;
  const settled = (i, t) => (blending(t) ? Math.floor(t / 4) * 4 + 0.5 + 1e-9 : t);
  const b = createBehaviour({ figures: field(150, () => ({ arm: false, motions: { walk: null, wave: 2 } })), settled });
  b.events.add({ kind: 'pass', at: 3, duration: 4, position: (t) => [-10 + 9 * t, 1.5, 8] });
  b.events.add({ kind: 'greet', at: 12.1, duration: 6, position: [12, 1.6, 9], strength: 3, reach: 60 });
  const last = b.figures.map(() => ({ share: 0, own: 0 }));
  let used = 0;
  for (let t = 0; t < 45; t += 1 / 60) {
    all(b, t).forEach((o, i) => {
      const own = t - o.pause;
      if (o.share > 0) { used++; assert.ok(!blending(own), `figure ${i} at ${t}`); }
      assert.ok(own >= last[i].own - 1e-6 && own - last[i].own < 1 / 60 + 1e-6, 'the own motion never jumps');
      // Another clip only by way of the own motion, never straight.
      const step = o.motion === last[i].motion || !o.share || !last[i].share ? Math.abs(o.share - last[i].share) : o.share + last[i].share;
      assert.ok(step < 0.17, `figure ${i} at ${t}: ${last[i].share} ${o.share}`);
      last[i] = { share: o.share, own, motion: o.motion };
    });
  }
  assert.ok(used > 5000);
  // Dropping old events leaves the own motion where it is.
  const pauses = all(b, 60).map((o) => o.pause);
  b.events.clear(59);
  assert.equal(b.events.list.length, 0);
  all(b, 60).forEach((o, i) => assert.ok(Math.abs(o.pause - pauses[i]) < 1e-9));
});

test('danger comes before curiosity, a plan by hand before both', () => {
  const figures = field(200, () => ({ character: { nerve: 0 } }));
  const b = createBehaviour({ figures, kinds: { noise: { back: 1 } } });
  b.events.add({ kind: 'greet', at: 0, duration: 10, position: [12, 1.6, 30], reach: 90, strength: 3, id: 1 });
  b.events.add({ kind: 'noise', at: 3, position: [12, 1, 9], strength: 2, id: 2 });
  const both = does(b, 2, 'back').filter((r) => does(b, 1, 'look').some((o) => o.figure === r.figure && o.start < 2 && o.end > 5));
  assert.ok(both.length > 3);
  const at = all(b, 4.6);
  for (const r of both) { assert.equal(at[r.figure].priority, PRIORITY.avoid); }
  assert.ok(both.some((r) => Math.hypot(at[r.figure].dx, at[r.figure].dz) > 0.3));
  const id = both[0].figure;
  b.reserve(id, 4.8);
  assert.equal(all(b, 5.3)[id].react, 0);
  assert.equal(all(b, 5.3)[id].look, 0);
  sameData(all(b, 4.6), at);
  b.events.add({ kind: 'noise', at: 9, position: [12, 1, 9], strength: 5, id: 3 });
  assert.ok(!b.events.reactions(3).some((r) => r.figure === id));
});

test('the work of a large event is spread over the time in which people notice it', () => {
  const b = createBehaviour({ figures: field(3000), seed: 2 });
  const o = createAnswer();
  b.query(0, 0, o);
  b.events.add({ kind: 'sky', at: 1, duration: 6, position: [10, 60, 80] });
  let seen = 0;
  let asked = 0;
  // Counts how often places are looked at, not milliseconds, so it holds on any machine.
  for (const f of b.figures) f.place = () => { asked++; };
  let most = 0;
  for (let t = 1; t < 4; t += 1 / 60) {
    asked = 0;
    b.query(0, t, o);
    most = Math.max(most, asked);
    seen += asked;
  }
  assert.ok(seen >= 3000 && most < 3000 / 3, `${most} of ${seen} at once`);
});

test('people differ in how they look, and look away now and then', () => {
  const run = (body) => {
    const b = createBehaviour({ figures: field(200), seed: 2, profile: { body } });
    b.events.add({ kind: 'sky', at: 0, duration: 20, position: [10, 60, 80] });
    return b;
  };
  const spread = (list) => Math.max(...list) - Math.min(...list);
  const own = all(run({}), 4).filter((a) => a.look > 0.9);
  assert.ok(own.length > 30);
  assert.ok(spread(own.map((a) => a.bend)) > 0.3 && spread(own.map((a) => a.roll)) > 0.05);
  const alike = all(run({ vary: 0 }), 4).filter((a) => a.look > 0.9);
  assert.ok(spread(alike.map((a) => a.bend)) === 0 && spread(alike.map((a) => a.roll)) === 0);
  // Nobody jerks: the gaze leaves and comes back smoothly.
  const b = run({});
  const o = createAnswer();
  let before = 0;
  let away = 0;
  for (let i = 0; i < 40; i++) for (let t = 0; t < 12; t += 1 / 30) {
    b.query(i, t, o);
    if (t > 0) assert.ok(Math.abs(o.look - before) < 0.25);
    if (before > 0.9 && o.look <= 0.9) away++;
    before = o.look;
  }
  assert.ok(away > 20);
});
