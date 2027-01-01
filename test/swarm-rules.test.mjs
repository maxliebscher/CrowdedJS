// What holds at every moment of a minute, for all four kinds, checked without the swarm's own grid and world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AnimationClip, BoxGeometry, Group, Matrix4, Mesh, NumberKeyframeTrack, Vector3 } from 'three';
import { bakeModel, createCrowd } from '../src/index.js';
import { createSwarm, perchArea, perchLine, SPECIES } from '../src/swarm/index.js';
import { createGrid } from '../src/swarm/grid.js';

const SCENES = {
  bird: {
    count: 130, center: [0, 16, -40], ground: (x) => 0.5 * Math.sin(x / 9), home: { position: [0, 16, 0], radius: 40, height: [6, 28] },
    obstacles: [{ box: [0, 8, 0], size: [10, 16, 8], turn: 0.4 }, { sphere: [25, 16, 10], radius: 6 }, { box: [-25, 6, 5], size: [0.3, 12, 20] }],
    perches: perchArea({ size: [5, 5], count: 80, spacing: 0.35, height: () => 16, seed: 1 }),
  },
  fish: {
    count: 130, center: [0, -2, -3], ground: () => -4, ceiling: 0, home: { position: [0, -2, 0], radius: 4, height: [-3.6, -0.4] },
    obstacles: [{ box: [0, -3, 0], size: [1, 2, 0.8], turn: 0.4 }, { sphere: [2, -2, 1], radius: 0.6 }],
    perches: perchArea({ center: [-2, 0], size: [2, 2], count: 60, spacing: 0.15, height: () => -3.99, seed: 1 }),
  },
  insect: {
    count: 130, center: [0, 1.6, -4], ground: () => 0, home: { position: [0, 1.5, 0], radius: 5, height: [0.5, 3] },
    obstacles: [{ box: [0, 0.6, 0], size: [1.6, 1.2, 1], turn: 0.4 }, { sphere: [2.5, 1.2, 1], radius: 0.5 }],
    perches: [...perchLine([-0.7, 1.2, 0.3], [0.7, 1.2, -0.3], { spacing: 0.12 }), ...perchArea({ center: [-3, 0], size: [2, 2], count: 50, spacing: 0.2, seed: 1 })],
  },
  person: {
    count: 110, center: [0, 0, -12], ground: () => 0, home: { position: [0, 0, 0], radius: 14 },
    obstacles: [{ box: [0, 1, 0], size: [5, 2, 3], turn: 0.4 }, { sphere: [7, 0.5, 2], radius: 1.5 }, { box: [-6, 0.2, 3], size: [2, 0.4, 2] }],
    attractors: [[-12, 0, 0], [12, 0, 0], [0, 0, 12], [0, 0, -12]].map((position) => ({ position, radius: 2.5 })),
  },
};
/** Distance to an obstacle, written down once more on its own. */
function distance({ sphere, radius, box, size, turn = 0 }, x, y, z) {
  if (sphere) return Math.hypot(x - sphere[0], y - sphere[1], z - sphere[2]) - radius;
  const [s, c] = [Math.sin(turn), Math.cos(turn)];
  const [dx, dz] = [x - box[0], z - box[2]];
  const [a, b, d] = [Math.abs(c * dx - s * dz) - size[0] / 2, Math.abs(y - box[1]) - size[1] / 2, Math.abs(s * dx + c * dz) - size[2] / 2];
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(0, Math.max(a, b, d));
}

for (const [species, { perches, ...scene }] of Object.entries(SCENES)) {
  test(`${species}: a minute with two frights${perches ? ', a landing and a take-off' : ''} breaks no rule`, () => {
    const swarm = createSwarm({ species, seed: 2, ...scene });
    const { state: q, count: n, species: kind, step } = swarm;
    const walks = kind.medium === 'ground';
    swarm.startle({ position: scene.center, radius: kind.spacing * 3, at: 3 });
    swarm.startle({ position: scene.home.position, radius: kind.spacing * 6, at: 50 });
    if (perches) swarm.land({ perches, at: 8 }).takeOff({ at: 52 }); // the second fright meets them on their perches
    const was = Array.from({ length: 6 }, () => new Float64Array(n));
    const now = [q.x, q.y, q.z, q.directionX, q.directionY, q.directionZ];
    const keep = () => was.forEach((a, k) => a.set(now[k]));
    const levels = walks ? [0.3, 0.9, 1.6] : [0];
    const sits = Math.min(kind.gap, kind.perchGap * 0.9);
    let perched = 0;
    let flown = 0;
    keep();
    for (let k = 1; k <= 62 / step; k++) {
      swarm.setTime(k * step);
      const at = () => `at ${swarm.time.toFixed(3)}`;
      for (let i = 0; i < n; i++) {
        const flies = q.mode[i] === 0;
        for (let j = 0; j < i; j++) {
          const dx = q.x[i] - q.x[j];
          const dy = walks ? 0 : q.y[i] - q.y[j];
          const dz = q.z[i] - q.z[j];
          const least = (flies && q.mode[j] === 0 ? kind.gap : sits) - 1e-6;
          if (dx * dx + dy * dy + dz * dz < least * least) assert.fail(`${i} (${q.mode[i]}) and ${j} (${q.mode[j]}) only ${Math.hypot(dx, dy, dz)} apart ${at()}`);
        }
        for (const o of scene.obstacles) for (const up of levels) {
          const d = distance(o, q.x[i], q.y[i] + up, q.z[i]);
          if (d < (flies ? kind.body : 0) - 1e-6) assert.fail(`${i} (${q.mode[i]}) ${d} from an obstacle ${at()}`);
        }
        if (!walks) {
          const room = (flies ? kind.body : 0) - 1e-6;
          if (q.y[i] - scene.ground(q.x[i], q.z[i]) < room || (scene.ceiling ?? Infinity) - q.y[i] < room) assert.fail(`${i} below the ground or above the surface ${at()}`);
        }
        // Speed as it says and as it really moved, and the change of direction. Only those sitting or taking off are slower than the slowest.
        const way = Math.hypot(q.x[i] - was[0][i], walks ? 0 : q.y[i] - was[1][i], q.z[i] - was[2][i]) / step;
        if (Math.max(way, q.speed[i]) > kind.speed[1] * (1 + 1e-6)) assert.fail(`${i} moved at ${way}, says ${q.speed[i]}, ${at()}`);
        if (flies && q.speed[i] < kind.speed[0] - 1e-9) assert.fail(`${i} too slow ${at()}`);
        const turned = 2 * Math.asin(Math.min(1, Math.hypot(q.directionX[i] - was[3][i], q.directionY[i] - was[4][i], q.directionZ[i] - was[5][i]) / 2)) / step;
        if (turned > kind.turn * (1 + 1e-6)) assert.fail(`${i} (${q.mode[i]}) turned at ${turned} ${at()}`);
        flown += way * step;
      }
      keep();
      perched = Math.max(perched, swarm.stats.perched);
    }
    assert.ok(flown / n > 62 * kind.cruise * (walks || perches ? 0.3 : 0.6), `moved only ${flown / n} m each`);
    if (!perches) return;
    assert.ok(perched >= perches.length * 0.9, `${perched} of ${perches.length} perches used`);
    assert.equal(swarm.stats.perched + swarm.stats.landing, 0, 'all in the air again');
  });
}

for (const [species, count] of [['bird', 900], ['fish', 900], ['insect', 600], ['person', 400]]) {
  test(`${species}: a fright arrives later the further away, and drives away from where it began`, () => {
    const kind = SPECIES[species];
    const y = { air: 60, water: 0, ground: 0 }[kind.medium];
    const make = () => createSwarm({ species, seed: 7, count, center: [0, y, 0], spread: kind.spacing * (species === 'person' ? 9 : 4), home: { position: [0, y, 0], radius: kind.cruise * 8 } }).setTime(1);
    const swarm = make();
    const calm = make();
    const { state: q } = swarm;
    let first = 0;
    for (let i = 0; i < count; i++) if (q.x[i] < q.x[first]) first = i;
    const from = [q.x[first], q.y[first], q.z[first]];
    const away = (s, i) => Math.hypot(s.x[i] - from[0], s.y[i] - from[1], s.z[i] - from[2]);
    const before = Array.from({ length: count }, (_, i) => away(q, i));
    swarm.startle({ position: from, radius: kind.spacing * 2 });
    // The first moment a member moves otherwise than in the calm swarm is the moment the fright has reached it.
    const met = new Float64Array(count).fill(NaN);
    // It is handed on from neighbour to neighbour and not in a straight line.
    const end = 1 + 1.5 * Math.max(...before) / kind.wave + 1;
    for (let k = 61; k <= end * 60; k++) {
      swarm.setTime(k / 60); calm.setTime(k / 60);
      for (let i = 0; i < count; i++) if (Number.isNaN(met[i]) && Math.hypot(q.x[i] - calm.state.x[i], q.y[i] - calm.state.y[i], q.z[i] - calm.state.z[i]) > 0.01 * kind.spacing) met[i] = k / 60 - 1;
    }
    const order = before.map((d, i) => [d, met[i], i]).filter((e) => e[1] === e[1]).sort((a, b) => a[0] - b[0]);
    assert.ok(order.length > count * 0.6, `reached ${order.length}`);
    const mean = (part, k) => part.reduce((a, e) => a + e[k], 0) / part.length;
    const third = Math.floor(order.length / 3);
    const [close, far] = [order.slice(0, third), order.slice(-third)];
    const pace = (mean(far, 0) - mean(close, 0)) / (mean(far, 1) - mean(close, 1));
    assert.ok(pace > 0.4 * kind.wave && pace < 2.5 * kind.wave, `ran at ${pace}, meant ${kind.wave}`);
    const gained = close.reduce((a, e) => a + away(q, e[2]) - away(calm.state, e[2]), 0) / close.length;
    assert.ok(gained > 0.1 * kind.spacing, `only ${gained} m further away than without a fright`);
  });
}

test('people who go the same way keep company', () => {
  const together = (align) => {
    const swarm = createSwarm({
      species: { like: 'person', align, cohere: align ? SPECIES.person.cohere : 0 }, count: 160, seed: 1, home: { position: [0, 0, 0], radius: 12 },
      attractors: [[-14, 0, 0], [14, 0, 0]].map((position) => ({ position, radius: 3 })),
    });
    const { state: q } = swarm;
    let sum = 0;
    let pairs = 0;
    for (let t = 5; t < 60; t++) {
      swarm.setTime(t);
      for (let i = 0; i < 160; i++) for (let j = 0; j < i; j++) {
        if (q.speed[i] < 0.5 || q.speed[j] < 0.5 || Math.hypot(q.x[i] - q.x[j], q.z[i] - q.z[j]) > 2) continue;
        if (q.directionX[i] * q.directionX[j] + q.directionZ[i] * q.directionZ[j] < 0.3) continue;
        sum += Math.abs(q.speed[i] - q.speed[j]); pairs++;
      }
    }
    return sum / pairs;
  };
  const [company, alone] = [together(SPECIES.person.align), together(0)];
  assert.ok(company < 0.92 * alone, `paces differ by ${company}, without company by ${alone}`);
});

test('the frame rate changes nothing, for any kind and with requests at any time', () => {
  for (const [species, { perches, ...scene }] of Object.entries(SCENES)) {
    const run = (rate) => {
      const swarm = createSwarm({ species, seed: 5, ...scene, count: 60 });
      swarm.startle({ position: scene.center, at: 1 });
      if (perches) swarm.land({ perches, at: 3 }).takeOff({ at: 11 });
      if (rate) for (let t = 0; t < 14; t += 1 / rate) swarm.setTime(t);
      swarm.setTime(14);
      return swarm;
    };
    const jump = run(0);
    for (const rate of [24, 60, 144]) {
      const other = run(rate);
      for (const key of Object.keys(jump.state)) assert.deepEqual(other.state[key], jump.state[key], `${species} at ${rate}: ${key}`);
      assert.deepEqual(other.sample(7, {}), jump.sample(7, {}));
    }
  }
});

test('live frames of any length come to the same as one jump', () => {
  const a = createSwarm({ count: 50, seed: 1 });
  for (let k = 0; k < 600; k++) a.update(k % 2 ? 1 / 50 : 1 / 75);
  const b = createSwarm({ count: 50, seed: 1 }).setTime(a.time);
  assert.deepEqual(a.state.x, b.state.x);
});

test('a second call to land keeps those who sit on a perch that is in both lists', () => {
  const one = perchLine([-6, 16, 0], [6, 16, 0], { spacing: 0.3, jitter: 0, seed: 1 });
  const two = [...perchLine([-6, 16, 3], [6, 16, 3], { spacing: 0.3, jitter: 0, seed: 1 }), ...one.slice(0, 20)];
  const swarm = createSwarm({ count: 100, seed: 4, center: [0, 20, -30], home: { position: [0, 20, 0], radius: 30, height: [12, 30] }, ground: () => 0 });
  swarm.land({ perches: one, at: 1 });
  const { state: q } = swarm;
  let t = 1;
  while (swarm.stats.perched < 30 && t < 60) swarm.setTime(t += 0.1);
  const on = (list, i) => { const p = list[q.perch[i]]?.position; return p && q.x[i] === p[0] && q.y[i] === p[1] && q.z[i] === p[2]; };
  const stayers = [];
  for (let i = 0; i < 100; i++) if (q.mode[i] === 2 && q.perch[i] < 20) stayers.push(i);
  assert.ok(stayers.length > 3);
  const place = [q.x.slice(), q.y.slice(), q.z.slice()];
  swarm.land({ perches: two });
  for (let k = 0; k < 60 * 40; k++) {
    swarm.setTime(t += swarm.step);
    for (let i = 0; i < 100; i++) {
      const way = Math.hypot(q.x[i] - place[0][i], q.y[i] - place[1][i], q.z[i] - place[2][i]);
      if (k && way > swarm.species.speed[1] * swarm.step * (1 + 1e-6)) assert.fail(`${i} jumped ${way} at ${t}`);
    }
    place[0].set(q.x); place[1].set(q.y); place[2].set(q.z);
    if (k % 60 === 0) for (const i of stayers) assert.ok(q.mode[i] === 2 && on(two, i), 'stays');
  }
  const used = new Set();
  for (let i = 0; i < 100; i++) if (q.mode[i] === 2) { assert.ok(on(two, i)); assert.ok(!used.has(q.perch[i])); used.add(q.perch[i]); }
  assert.ok(used.size > 0.8 * two.length, `${used.size} of ${two.length}`);
});

test('createCrowd draws every member where it is, its nose in the direction of flight', () => {
  const root = new Group();
  const body = new Mesh(new BoxGeometry(0.1, 0.1, 0.3));
  body.name = 'body';
  root.add(body);
  const model = bakeModel(root, [new AnimationClip('fly', 1, [new NumberKeyframeTrack('body.position[y]', [0, 1], [0, 0])])], { lods: false });
  const swarm = createSwarm({ count: 40, seed: 1 });
  const crowd = createCrowd({ models: { bird: model }, figures: swarm.figures({ model: 'bird', vary: 0 }) });
  const t = 300 * swarm.step; // the picture at this time shows the last but one step worked out
  swarm.setTime(t - swarm.step);
  const { state: q } = swarm;
  const want = Array.from({ length: 40 }, (_, i) => [q.x[i], q.y[i], q.z[i], q.directionX[i], q.directionY[i], q.directionZ[i]]);
  swarm.setTime(t);
  crowd.setTime(t);
  const meshes = [];
  crowd.object.traverse((o) => { if (o.isInstancedMesh && o.count) meshes.push(o); });
  assert.equal(meshes.reduce((a, o) => a + o.count, 0), 40);
  const m = new Matrix4();
  for (const mesh of meshes) for (let k = 0; k < mesh.count; k++) {
    mesh.getMatrixAt(k, m);
    const p = new Vector3().setFromMatrixPosition(m);
    const nose = new Vector3().setFromMatrixColumn(m, 2).normalize();
    assert.ok(want.some((w) => Math.hypot(p.x - w[0], p.y - w[1], p.z - w[2]) < 1e-4 && nose.x * w[3] + nose.y * w[4] + nose.z * w[5] > 0.9999), `figure ${k}`);
  }
  crowd.dispose();
  model.dispose();
});

test('the grid finds the very nearest, and every close pair once', () => {
  for (const [flat, size] of [[false, 2], [false, 8], [true, 30]]) {
    const n = 500;
    const [x, y, z] = [1, 2, 3].map((k) => Float64Array.from({ length: n }, (_, i) => (flat && k === 2 ? 0 : (Math.sin(i * 12.9898 * k + k) * 43758.5453 % 1) * size)));
    const grid = createGrid(n, 1, flat);
    grid.build(x, y, z);
    const d2 = (i, j) => (x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2 + (z[i] - z[j]) ** 2;
    for (let s = 0; s < n; s++) {
      const found = grid.nearest(s, 7, 3, 0.81);
      const i = grid.order[s];
      const all = Array.from({ length: n }, (_, j) => d2(i, j)).filter((d, j) => j !== i && d < 9).sort((a, b) => a - b).slice(0, 7);
      assert.deepEqual([...grid.far.slice(0, found)].map((d) => d.toFixed(12)), all.map((d) => d.toFixed(12)));
    }
    let close = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (d2(i, j) < 0.81) close++;
    assert.equal(grid.pairCount, close);
  }
});

test('after warm-up a frame allocates nothing', async () => {
  // A young generation so large that nothing is collected: the heap then grows by exactly what was allocated.
  const script = `
    import { createSwarm, perchLine } from ${JSON.stringify(new URL('../src/swarm/index.js', import.meta.url).href)};
    const species = process.argv[1];
    const swarm = createSwarm({ species, count: 120, seed: 1, center: [0, 3, 0], obstacles: [{ sphere: [3, 3, 0], radius: 1 }, { box: [-4, 1, 0], size: [1, 2, 1] }] });
    if (species !== 'person') swarm.land({ perches: perchLine([0, 2, -6], [6, 2, -6], { spacing: 0.3 }), at: 5 });
    for (let t = 2; t < 90; t += 15) swarm.startle({ position: [0, 3, 0], radius: 50, at: t });
    const out = {}; const grown = [];
    const steps = (count) => { for (let k = 0; k < count; k++) { swarm.update(0.0167); for (let i = 0; i < 120; i++) swarm.sample(i, out); } };
    steps(4000);
    for (let b = 0; b < 5; b++) { gc(); const before = process.memoryUsage().heapUsed; steps(300); grown.push((process.memoryUsage().heapUsed - before) / 300); }
    console.log(grown.sort((a, b) => a - b)[2]);`;
  await Promise.all(Object.keys(SPECIES).map(async (species) => {
    const { stdout } = await promisify(execFile)(process.execPath, ['--expose-gc', '--min-semi-space-size=64', '--max-semi-space-size=64', '--input-type=module', '-e', script, species]);
    // Reading the heap itself costs a little. One number for every member would be 1,920 bytes.
    assert.ok(Number(stdout) < 400, `${species}: ${stdout.trim()} bytes a frame`);
  }));
});

test('wrong options are refused, and the message names them', () => {
  const refused = (options, message) => assert.throws(() => createSwarm(options), message);
  refused({ cuont: 5 }, /unknown option "cuont".*count/);
  refused({ count: 2.5 }, /count must be a whole number.*2\.5/);
  refused({ step: 0.5 }, /step/);
  refused({ seed: 'a' }, /seed.*"a"/);
  refused({ heading: '0' }, /heading/);
  refused({ roam: 2 }, /roam/);
  refused({ center: [0, 1] }, /center needs three finite numbers/);
  refused({ spread: -1 }, /spread/);
  refused({ ceiling: NaN }, /ceiling/);
  refused({ ground: 3 }, /ground must be a function/);
  refused({ home: { position: [0, 0, 0], height: [5, 1] } }, /home\.height/);
  refused({ home: { radius: 4 } }, /home\.position/);
  refused({ obstacles: {} }, /obstacles must be an array/);
  refused({ obstacles: [{ sphere: [0, 0, 0] }] }, /radius of a sphere/);
  refused({ obstacles: [{ cone: 1 }] }, /an obstacle is/);
  refused({ flyways: [{ points: [[0, 0, 0]] }] }, /two points/);
  refused({ attractors: [{ position: [0, 0, 0], radius: 0 }] }, /radius of an attractor/);
  refused({ species: { like: 'bat' } }, /"bat".*bird, fish, insect, person/);
  refused({ species: { cruse: 3 } }, /"cruse"/);
  refused({ species: { neighbours: 40 } }, /neighbours/);
  refused({ count: 40, spread: 0.3, center: [0, 5, 0], distance: (x, y, z) => 0.6 - Math.hypot(x, y - 5, z) }, /no room for 40 members/);
  const swarm = createSwarm({ count: 3 });
  assert.throws(() => swarm.startle({}), /startle needs three/);
  assert.throws(() => swarm.startle({ position: [0, 0, 0], radius: -1 }), /radius of startle/);
  assert.throws(() => swarm.startle({ position: [0, 0, 0], at: -1 }), /at must be/);
  assert.throws(() => swarm.land({ perches: [[0, 0, 0]], share: 3 }), /share of land/);
  assert.throws(() => swarm.land({ perches: [{ position: [0, 0, 0], heading: 'n' }] }), /heading of a perch/);
  assert.throws(() => swarm.takeOff({ speed: 0 }), /speed of takeOff/);
  assert.throws(() => swarm.replay([{}]), /record/);
  assert.throws(() => createSwarm({ count: 3, species: 'person' }).land({ perches: [[0, 0, 0]] }), /fly or swim/);
});
