import test from 'node:test';
import assert from 'node:assert/strict';
import { sameData } from './compare.mjs';
import { createAnswer, createBehaviour } from '../src/behaviour/index.js';
import { hash } from '../src/random.js';

const TURN = Math.PI * 2;
const near = (a) => a - Math.round(a / TURN) * TURN;

/** A square with families, pairs and people alone. Every fourth unit has a child. */
function square(n = 36, more = {}) {
  const figures = [];
  for (let g = 0; g < n; g++) {
    const x = (g % 6) * 9;
    const z = Math.floor(g / 6) * 9;
    const size = 1 + (g % 4);
    for (let i = 0; i < size; i++) {
      const a = (i / size) * TURN;
      const r = size > 1 ? 0.65 : 0;
      figures.push({ position: [x + r * Math.sin(a), 0, z + r * Math.cos(a)], heading: a + Math.PI, group: size > 1 ? g : null, age: size > 2 && i === size - 1 ? 8 : 35, ...more });
    }
  }
  return figures;
}
const make = (options = {}, figures = square()) => createBehaviour({ figures, seed: 5, daily: { sights: [{ position: [22, 6, -10], reach: 30 }] }, ...options });
const pose = () => ({ x: 0, y: 0, z: 0, heading: 0, clip: null, time: 0, clipB: null, timeB: 0, mix: 0, stepping: false });
/** Everything there is to draw. */
function shown(b, id, t) {
  const o = createAnswer();
  const p = pose();
  b.life(id, t, p);
  b.query(id, t, o);
  delete p.still;
  return { ...o, ...p, x: p.x + o.dx, z: p.z + o.dz, heading: p.heading + o.turn, own: p.heading };
}
const all = (b, t) => b.figures.map((f) => shown(b, f.id, t));
const EVENTS = [
  { id: 'n', kind: 'noise', at: 20, position: [18, 1, 18], strength: 2 },
  { id: 'p', kind: 'pass', at: 24, duration: 4, position: (t) => [-10 + 14 * t, 1.6, 19] },
  { id: 'g', kind: 'greet', at: 45, duration: 5, position: [20, 1.6, 20], strength: 3 },
];

test('daily life: a jump gives the same as the full run, with reactions in between', () => {
  const run = make();
  for (const e of EVENTS) run.events.add(e);
  for (let t = 0; t < 60; t += 1 / 15) for (let i = 0; i < run.figures.length; i++) shown(run, i, t);
  for (const t of [60, 33.3, 21.7, 0, 47, 400]) {
    const jump = make();
    for (const e of EVENTS) jump.events.add(e);
    sameData(all(jump, t), all(run, t), `${t}`);
  }
});

test('people talk in turns, stroll, look at things and children run about', () => {
  const b = make();
  const did = new Set();
  const speakers = new Set();
  let plays = 0;
  let walks = 0;
  let heard = 0;
  for (let t = 0; t < 240; t += 0.5) for (const f of b.figures) {
    const d = b.doing(f.id, t);
    did.add(d.does);
    plays += d.plays;
    walks += d.walking;
    if (d.speaker === null) continue;
    assert.ok(d.group.includes(d.speaker));
    if (f.group === 3) speakers.add(d.speaker);
    // Whoever listens looks at the one who speaks.
    if (d.speaker === f.id || d.plays || b.doing(f.id, t - 1.3).speaker !== d.speaker) continue;
    const me = shown(b, f.id, t);
    const you = shown(b, d.speaker, t);
    const toward = near(Math.atan2(you.x - me.x, you.z - me.z) - me.heading);
    if (me.look > 0.8) { heard++; assert.ok(Math.abs(near(toward - me.yaw)) < 0.05, `${f.id} at ${t}`); }
  }
  for (const name of ['chat', 'stroll', 'view', 'wait']) assert.ok(did.has(name), name);
  assert.ok(speakers.size >= 2 && plays > 100 && walks > 100 && heard > 1000, `${speakers.size} ${plays} ${walks} ${heard}`);
});

test('nobody jumps, whirls round or slides, also when an event interrupts', () => {
  const b = make();
  for (const e of EVENTS) b.events.add(e);
  const dt = 1 / 30;
  const before = all(b, 0);
  for (let t = dt; t < 90; t += dt) for (const f of b.figures) {
    const o = shown(b, f.id, t);
    const p = before[f.id];
    const way = Math.hypot(o.x - p.x, o.z - p.z);
    assert.ok(way < 3.6 * dt, `${f.id} moves ${way / dt} m/s at ${t}`);
    assert.ok(Math.abs(near(o.heading - p.heading)) < 9 * dt, `${f.id} turns ${near(o.heading - p.heading) / dt} at ${t}`);
    assert.ok(Math.abs(o.look - p.look) < (o.active ? 0.5 : 0.25) && Math.abs(o.mix - p.mix) < 0.35 || o.clipB !== p.clipB, `${f.id} at ${t}: look ${p.look} ${o.look}, ${p.clip} ${p.clipB} ${p.mix}, ${o.clip} ${o.clipB} ${o.mix}`);
    // Whoever moves by itself has the feet going.
    if (!o.active && !p.active && way > 0.5 * dt) assert.ok(o.stepping && o.mix > 0.3, `${f.id} slides at ${t}`);
    before[f.id] = o;
  }
});

test('units keep apart without looking at each other', () => {
  const b = make();
  let least = Infinity;
  for (let t = 0; t < 300; t += 0.25) {
    const now = all(b, t);
    for (const f of b.figures) for (const g of b.figures) {
      if (g.id <= f.id || (f.group !== null && f.group === g.group)) continue;
      least = Math.min(least, Math.hypot(now[f.id].x - now[g.id].x, now[f.id].z - now[g.id].z));
    }
  }
  assert.ok(least > 0.55, `${least}`);
});

test('a reaction interrupts daily life for the whole group, then it goes on where it was', () => {
  const walkers = { profile: { daily: { stroll: 60 } } };
  const calm = make(walkers);
  const b = make(walkers);
  b.events.add({ kind: 'greet', at: 20, duration: 3, position: [18, 1.6, 18], strength: 3, reach: 12 });
  const far = b.figures.filter((f) => Math.hypot(f.x - 18, f.z - 18) > 13).map((f) => f.id);
  for (const id of far) assert.deepEqual(shown(b, id, 70), shown(calm, id, 70));
  let late = 0;
  for (const f of b.figures) {
    if (far.includes(f.id)) continue;
    const now = shown(b, f.id, 70);
    // Somewhere on the same way, only later.
    let best = Infinity;
    let when = 0;
    for (let t = 70; t > 45; t -= 0.02) {
      const o = shown(calm, f.id, t);
      const d = Math.hypot(o.x - now.x, o.z - now.z) + Math.abs(near(o.heading - now.heading));
      if (d < best) { best = d; when = 70 - t; }
    }
    assert.ok(best < 0.08, `${f.id}: ${best}`);
    if (when > 2) late++;
  }
  assert.ok(late > 3, `${late}`);
});

test('live events change nothing before their time and dropping them changes nothing after', () => {
  const live = make({ live: true });
  const plan = make();
  const events = EVENTS.map((e) => ({ ...e, position: typeof e.position === 'function' ? [18, 1.6, 19] : e.position }));
  for (const e of events) plan.events.add(e);
  const waiting = [...events];
  for (let t = 0; t < 70; t += 1 / 30) {
    while (waiting.length && waiting[0].at <= t) live.events.add({ ...waiting.shift(), at: undefined });
    all(live, t);
  }
  const back = make();
  back.replay(JSON.parse(JSON.stringify(live.record())));
  for (const t of [70, 30, 22]) sameData(all(back, t), all(live, t));
  const kept = all(live, 100).map((o) => [o.x, o.z, o.heading]);
  live.events.clear();
  all(live, 100).forEach((o, i) => { assert.ok(Math.abs(o.x - kept[i][0]) < 1e-6 && Math.abs(o.z - kept[i][1]) < 1e-6 && Math.abs(near(o.heading - kept[i][2])) < 1e-6); });
});

test('two blend slots are enough for daily life and reactions', () => {
  let b;
  b = make({ settled: () => 0 });
  for (const e of EVENTS) b.events.add(e);
  for (let t = 0; t < 70; t += 1 / 30) for (const f of b.figures) {
    const o = shown(b, f.id, t);
    const own = o.mix > 0.001 && o.mix < 0.999;
    assert.ok(!(o.share > 0.001 && own), `${f.id} at ${t}: ${o.clip} ${o.clipB} ${o.mix} and ${o.motion} ${o.share}`);
  }
});

test('daily life is data: profiles, rules and sitting people', () => {
  const only = (daily) => make({ profile: { daily: { chat: 0, stroll: 0, view: 0, wait: 0, play: 0, ...daily } } });
  const kinds = (b) => new Set(b.figures.flatMap((f) => [0, 50, 100, 200].map((t) => b.doing(f.id, t).does)));
  assert.deepEqual([...kinds(only({ wait: 1 }))], ['wait']);
  const own = make({ rules: [{ name: 'pray', on: 'daily', when: (c) => c.role === 'monk', weight: 99, duration: 60 }] }, square(12, { role: 'monk' }));
  assert.ok(kinds(own).has('pray'));
  const seated = make({}, square(12, { posture: 'sit' }));
  for (const t of [0, 30, 100]) for (const f of seated.figures) {
    const o = shown(seated, f.id, t);
    assert.ok(o.x === f.x && o.z === f.z && o.heading === f.heading);
  }
  // Forbidden ground is respected, a single figure is enough, and nothing needs an event.
  const fenced = createBehaviour({ figures: [{ position: [0, 0, 0] }], seed: 1, daily: { roam: 8 }, accept: (x) => x < 1, profile: { daily: { stroll: 50 } } });
  assert.equal(fenced.quiet, false);
  let far = 0;
  for (let t = 0; t < 300; t += 0.2) { const o = shown(fenced, 0, t); assert.ok(o.x < 1); far = Math.max(far, Math.hypot(o.x, o.z)); }
  assert.ok(far > 3);
});

test('the crowd draws daily life, the feet of walkers on the ground', async () => {
  const { bakeModel, createCrowd, daily } = await import('../src/index.js');
  const { createStandIn } = await import('./figures.js');
  const { scene, animations } = createStandIn();
  const model = bakeModel(scene, animations);
  const build = () => createCrowd({ models: { a: model }, seed: 3, figures: square(12).map((f) => ({ ...f, motion: daily() })) });
  const state = (crowd, t) => { crowd.setTime(t); return crowd.figures.map((f) => [f.px, f.pz, f.facing, f.a0, f.b0, f.mix, f.row]); };
  const run = build();
  for (let t = 0; t < 40; t += 0.1) run.setTime(t);
  sameData(state(run, 40), state(build(), 40));
  assert.ok(run.figures.some((f) => Math.hypot(f.px - f.x, f.pz - f.z) > 1));
  assert.equal(run.stats.reacting, 0);
  run.events.add({ kind: 'greet', at: 41, duration: 4, position: [9, 1.6, 9], strength: 3 });
  run.setTime(43);
  assert.ok(run.stats.reacting > 0);
});
