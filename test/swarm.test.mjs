import test from 'node:test';
import assert from 'node:assert/strict';
import { createSwarm, perchLine, SPECIES } from '../src/swarm/index.js';

const near = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

/** Smallest distance between any two, by brute force and not by the swarm's own grid. */
function closest(state, n, pick = () => true) {
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    if (!pick(i)) continue;
    for (let j = 0; j < i; j++) {
      if (!pick(j)) continue;
      const d = (state.x[i] - state.x[j]) ** 2 + (state.y[i] - state.y[j]) ** 2 + (state.z[i] - state.z[j]) ** 2;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}
/** Runs for some seconds and looks at every step. */
function watch(swarm, seconds, look) {
  const from = Math.round(swarm.time / swarm.step);
  for (let k = 1; k <= Math.round(seconds / swarm.step); k++) look(swarm.setTime((from + k) * swarm.step), k);
}

const tower = [{ box: [0, 20, 0], size: [8, 40, 8], turn: 0.4 }, { sphere: [30, 20, 10], radius: 6 }];
const inside = (x, y, z) => {
  const [s, c] = [Math.sin(0.4), Math.cos(0.4)];
  const box = Math.abs(c * x - s * z) < 4 && y < 40 && Math.abs(s * x + c * z) < 4;
  return box || Math.hypot(x - 30, y - 20, z - 10) < 6;
};
const birds = (more) => createSwarm({
  count: 400, seed: 3, center: [0, 22, -45], heading: 0, spread: 7, obstacles: tower, ground: () => 0,
  home: { position: [0, 22, 0], radius: 45, height: [10, 34] }, ...more,
});

test('birds keep their distance, stay out of walls and ground, and keep their limits', () => {
  const swarm = birds();
  const { state, species } = swarm;
  const before = new Float64Array(swarm.count * 3);
  const keep = () => { for (let i = 0; i < swarm.count; i++) before.set([state.directionX[i], state.directionY[i], state.directionZ[i]], i * 3); };
  keep();
  let worst = 0;
  const px = new Float64Array(state.x);
  const pz = new Float64Array(state.z);
  const py = new Float64Array(state.y);
  let corrected = 0;
  watch(swarm, 30, (_, step) => {
    if (step % 6 === 0) assert.ok(closest(state, swarm.count) >= species.gap - 1e-6, `too close at ${swarm.time}`);
    for (let i = 0; i < swarm.count; i++) {
      assert.ok(!inside(state.x[i], state.y[i], state.z[i]), `member ${i} in the tower at ${swarm.time}`);
      assert.ok(state.y[i] >= species.body - 1e-9, 'below the ground');
      const d = state.directionX[i] * before[i * 3] + state.directionY[i] * before[i * 3 + 1] + state.directionZ[i] * before[i * 3 + 2];
      worst = Math.max(worst, Math.acos(Math.min(1, d)) / swarm.step);
      assert.ok(state.speed[i] >= species.speed[0] - 1e-9 && state.speed[i] <= species.speed[1] + 1e-9);
      const way = (state.x[i] - px[i]) * state.directionX[i] + (state.y[i] - py[i]) * state.directionY[i] + (state.z[i] - pz[i]) * state.directionZ[i];
      if (way < 0) corrected++;
      px[i] = state.x[i]; py[i] = state.y[i]; pz[i] = state.z[i];
    }
    keep();
  });
  assert.ok(worst <= species.turn * 1.001, `turned at ${worst}`);
  assert.ok(corrected < 5, `${corrected} moves against the own direction`);
});

test('a flock holds together and flies in one direction, and finds together behind the tower', () => {
  const swarm = birds();
  const { state, count } = swarm;
  let least = 1;
  let split = 0;
  watch(swarm, 24, (_, k) => {
    if (swarm.time > 2.5 && swarm.time < 6) {
      const sides = [0, 0];
      for (let i = 0; i < count; i++) if (Math.abs(state.z[i]) < 6) sides[state.x[i] > 0 ? 1 : 0]++;
      split = Math.max(split, Math.min(...sides));
    }
    if (k % 30 || swarm.time < 1) return;
    let [a, b, c] = [0, 0, 0];
    for (let i = 0; i < count; i++) { a += state.directionX[i]; b += state.directionY[i]; c += state.directionZ[i]; }
    least = Math.min(least, Math.hypot(a, b, c) / count);
  });
  assert.ok(split > count * 0.08, `only ${split} on the smaller side`);
  assert.ok(least > 0.45, `order fell to ${least}`);
  // Nobody is lost: everyone within a few spacings of somebody, in one connected group or nearly so.
  const group = new Int32Array(count).fill(-1);
  const sizes = [];
  for (let i = 0; i < count; i++) {
    if (group[i] >= 0) continue;
    const todo = [i];
    group[i] = sizes.length;
    let size = 0;
    while (todo.length) {
      const a = todo.pop();
      size++;
      for (let j = 0; j < count; j++) if (group[j] < 0 && Math.hypot(state.x[a] - state.x[j], state.y[a] - state.y[j], state.z[a] - state.z[j]) < 5) { group[j] = group[a]; todo.push(j); }
    }
    sizes.push(size);
  }
  assert.ok(Math.max(...sizes) > 0.8 * count, `groups ${sizes}`);
});

test('the same seed gives the same flight, however the time is asked for', () => {
  const play = (swarm) => swarm.startle({ position: [0, 22, -10], radius: 5, at: 2 });
  const a = play(birds());
  const b = play(birds());
  a.setTime(6);
  for (let t = 0; t < 6; t += 0.037) b.setTime(t);
  b.setTime(8);
  b.setTime(6);
  for (const key of ['x', 'y', 'z', 'heading', 'bank', 'beat']) assert.ok(a.state[key].every((v, i) => v === b.state[key][i]), key);
  const c = birds({ seed: 4 }).setTime(6);
  assert.ok(c.state.x.some((v, i) => Math.abs(v - a.state.x[i]) > 1));
  const d = birds().setTime(5).replay(a.record()).setTime(6);
  assert.ok(a.state.x.every((v, i) => v === d.state.x[i]), 'replay');
});

test('long and uneven pictures do not add energy', () => {
  const swarm = birds();
  let fastest = 0;
  for (let k = 0; k < 400; k++) {
    swarm.update(k % 7 ? 0.1 : 5);
    for (const v of swarm.state.speed) fastest = Math.max(fastest, v);
  }
  assert.ok(Math.abs(swarm.time - 40) < 1e-6, 'a pause of five seconds counts as a tenth');
  assert.ok(fastest <= swarm.species.speed[1]);
  assert.ok(swarm.state.x.every((v) => Math.abs(v) < 120));
});

test('landing ends exactly on the perch, and everyone leaves again', () => {
  const perches = perchLine([-14, 9, 20], [14, 9, 20], { spacing: 0.3, seed: 2 });
  const swarm = birds({ count: 120, obstacles: [{ box: [0, 4.5, 22], size: [30, 9, 4] }] });
  swarm.land({ perches, at: 2 });
  const { state, species } = swarm;
  const was = new Uint8Array(120);
  const before = new Float64Array(120);
  const place = new Float64Array(360);
  watch(swarm, 45, () => {
    for (let i = 0; i < 120; i++) {
      if (was[i] === state.mode[i]) assert.ok(Math.abs(near(state.heading[i] - before[i])) <= (Math.PI / 2 + species.turn) * swarm.step || was[i] !== 0 || Math.abs(state.directionY[i]) > 0.5, `turned at ${swarm.time}`);
      const d = Math.hypot(state.x[i] - place[i * 3], state.y[i] - place[i * 3 + 1], state.z[i] - place[i * 3 + 2]);
      if (swarm.time > 0.1) assert.ok(d <= species.speed[1] * swarm.step * 1.6, `jumped ${d} at ${swarm.time}, ${was[i]} to ${state.mode[i]}`);
      place.set([state.x[i], state.y[i], state.z[i]], i * 3);
      was[i] = state.mode[i]; before[i] = state.heading[i];
    }
  });
  assert.ok(swarm.stats.perched >= Math.min(perches.length, 120) * 0.9, `${swarm.stats.perched} down, ${swarm.stats.landing} on the way, of ${perches.length}`);
  const used = new Set();
  for (let i = 0; i < 120; i++) {
    if (state.mode[i] !== 2) continue;
    const p = perches[state.perch[i]].position;
    assert.ok(state.x[i] === p[0] && state.y[i] === p[1] && state.z[i] === p[2]);
    assert.ok(!used.has(state.perch[i]), 'two on one perch');
    used.add(state.perch[i]);
  }
  swarm.takeOff({ from: [-14, 9, 20] });
  watch(swarm, 8, () => {});
  assert.equal(swarm.stats.perched, 0);
  assert.ok(closest(state, 120) >= species.gap - 1e-6);
});

test('a fright runs through the flock at the speed of its kind', () => {
  const swarm = createSwarm({ count: 1500, seed: 5, center: [0, 60, 0], home: { position: [0, 60, 0], radius: 80 } });
  swarm.setTime(3);
  const { state, species } = swarm;
  let first = 0;
  for (let i = 0; i < 1500; i++) if (state.x[i] < state.x[first]) first = i;
  const from = [state.x[first], state.y[first], state.z[first]];
  const far = Array.from({ length: 1500 }, (_, i) => Math.hypot(state.x[i] - from[0], state.y[i] - from[1], state.z[i] - from[2]));
  swarm.startle({ position: from, radius: 2 });
  const counts = [];
  watch(swarm, 3, () => counts.push(swarm.stats.alarmed));
  const peak = counts.indexOf(Math.max(...counts)) * swarm.step;
  assert.ok(Math.max(...counts) > 300, `never more than ${Math.max(...counts)}`);
  assert.ok(counts[0] < 60, 'not all at once');
  assert.ok(peak > 0.25 * Math.max(...far) / species.wave, `peak after ${peak}`);
  assert.equal(counts.at(-1), 0, 'and it ends');
});

test('fish stay under the surface, insects out of the ground', () => {
  const fish = createSwarm({ count: 300, species: 'fish', seed: 1, center: [0, -2, 0], ceiling: 0, ground: () => -4, home: { position: [0, -2, 0], radius: 5, height: [-3.4, -0.5] } });
  watch(fish, 20, (_, k) => {
    for (const y of fish.state.y) assert.ok(y <= -fish.species.body + 1e-9 && y >= -4 + fish.species.body - 1e-9);
    if (k % 20 === 0) assert.ok(closest(fish.state, 300) >= fish.species.gap - 1e-6);
  });
  const flies = createSwarm({ count: 200, species: 'insect', seed: 1, center: [0, 1.5, 0], ground: (x) => 0.2 * Math.sin(x), home: { position: [0, 1.5, 0], radius: 6, height: [0.5, 3] } });
  watch(flies, 20, () => { for (let i = 0; i < 200; i++) assert.ok(flies.state.y[i] >= 0.2 * Math.sin(flies.state.x[i]) + flies.species.body - 1e-9); });
});

test('people on a square never overlap, never enter a wall and never walk backwards', () => {
  const swarm = createSwarm({
    count: 150, species: 'person', seed: 2, center: [0, 0, 0], home: { position: [0, 0, 0], radius: 16 },
    obstacles: [{ box: [0, 1, 0], size: [3, 2, 3], turn: 0.3 }],
    attractors: [[-14, 0, 0], [14, 0, 0], [0, 0, 14], [0, 0, -14]].map((position) => ({ position, radius: 3 })),
  });
  const { state, species } = swarm;
  const before = Float64Array.from(state.heading);
  let way = 0;
  watch(swarm, 40, (_, k) => {
    if (k % 5 === 0) assert.ok(closest(state, 150) >= species.gap - 2e-3, `overlap ${closest(state, 150)} at ${swarm.time}`);
    for (let i = 0; i < 150; i++) {
      const [s, c] = [Math.sin(0.3), Math.cos(0.3)];
      assert.ok(Math.abs(c * state.x[i] - s * state.z[i]) > 1.5 || Math.abs(s * state.x[i] + c * state.z[i]) > 1.5, 'in the wall');
      assert.ok(Math.abs(near(state.heading[i] - before[i])) <= species.turn * swarm.step + 1e-9);
      before[i] = state.heading[i];
      way += state.speed[i] * swarm.step;
    }
  });
  assert.ok(way / 150 > 20, `walked only ${way / 150} m each`);
});

test('a distance function of the host works like an obstacle', () => {
  const column = (x, y, z) => Math.hypot(x, z) - 3;
  const swarm = birds({ obstacles: [], distance: column, count: 200 });
  watch(swarm, 15, () => { for (let i = 0; i < 200; i++) assert.ok(column(swarm.state.x[i], 0, swarm.state.z[i]) > 0.1); });
});

test('flyways carry the members along', () => {
  const points = [[-60, 20, 0], [0, 26, 20], [60, 20, 0], [0, 24, -40]];
  const swarm = createSwarm({ count: 200, seed: 1, center: [-60, 20, 0], home: { position: [0, 22, 0], radius: 200 }, flyways: [{ points, closed: true, radius: 5 }] });
  let right = 0;
  watch(swarm, 25, () => { right = Math.max(right, swarm.state.x.reduce((a, b) => a + b, 0) / 200); });
  assert.ok(right > 35, `came as far as ${right}`);
});

test('wrong values are refused with their name', () => {
  assert.throws(() => createSwarm({ count: 0 }), /count/);
  assert.throws(() => createSwarm({ species: 'dragon' }), /dragon/);
  assert.throws(() => createSwarm({ species: { ...SPECIES.bird, turn: 0 } }), /turn/);
  assert.throws(() => createSwarm({ obstacles: [{ box: [0, 0, 0], size: [1, 0, 1] }] }), /size/);
  assert.throws(() => createSwarm().land({ perches: [] }), /perches/);
  assert.throws(() => createSwarm().setTime(NaN), /seconds/);
});
