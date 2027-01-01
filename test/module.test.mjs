import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Group } from 'three';
import { createCrowdModule } from '../src/index.js';

test('mount, camera-specific samples, explicit null reflection and borrowed ownership', () => {
  const calls = [], scene = new Scene(), camera = {}, lights = [{}];
  const crowd = { object: new Group(), setTime(...args) { calls.push(args); } };
  const module = createCrowdModule({ crowd, lights });
  const context = { engine: { scene, camera }, signals: { time: 7 } };
  module.init(context);
  assert.ok(crowd.object.parent === scene);
  module.prepareView();
  module.prepareView({ sceneTime: 0, camera: null, lights: null });
  assert.deepEqual(calls, [[7, camera, lights], [0, null, null]]);
  assert.throws(() => module.prepareView({ sceneTime: Infinity }), TypeError);
  module.dispose();
  assert.ok(crowd.object.parent === null);
  const group = new Group();
  group.add(crowd.object);
  module.init(context);
  module.dispose();
  assert.ok(crowd.object.parent === group);
});

test('owned crowd is disposed once', () => {
  let n = 0;
  const crowd = { object: new Group(), setTime() {}, dispose() { n++; } };
  const module = createCrowdModule({ crowd, disposeCrowd: true });
  module.init({});
  module.dispose();
  module.dispose();
  assert.equal(n, 1);
  assert.throws(() => module.init({}));
  assert.throws(() => createCrowdModule({}), TypeError);
});
